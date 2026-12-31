// 百度识图（graph.baidu.com）免 key 以图搜图。
//
// 页面接口逆向，非官方 API：流程分三步——
//   1) POST https://graph.baidu.com/upload?uptime=<ms>
//      本地图片/ base64 用 multipart（字段 image=文件，image_source=PC_UPLOAD_FILE）；
//      图片 URL 用表单（image=<url>，image_source=PC_UPLOAD_URL）。
//      需要 acs-token 头（任意值）、UA 与 Referer。
//      成功返回 { status: 0, data: { url, sign } }，url 是结果页地址。
//   2) GET 结果页（HTML），页面内嵌 `window.cardData = [...]`：
//      - cardName === "same"     → tplData.list[] = 图片来源（{ url, image_src, title[] }）
//      - cardName === "simipic"  → tplData.firstUrl = 相似图片 JSON 接口
//   3) GET firstUrl（/ajax/pcsimi?...）→ data.list[] = 相似图片（thumbUrl / fromUrl / width / height）
//
// 只支持以图搜图：没有文字辅助、局部框选、摘要与质量分；图片会被上传到百度。
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput } from "./image_input.js";
import { buildMultipart } from "./multipart.js";

export const BAIDU_SHITU_PROVIDER = "baidu-shitu";
export const BAIDU_UPLOAD_URL = "https://graph.baidu.com/upload";
const BAIDU_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const BAIDU_REFERER = "https://graph.baidu.com/pcpage/index?tpl_from=pc";

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

function timeoutSignal(signal, ms) {
  return AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(ms)]);
}

/** Re-exported shared multipart builder (kept for compatibility with existing callers/tests). */
export const buildBaiduMultipart = buildMultipart;

/**
 * 从结果页 HTML 里取出 `window.cardData = [...]`。
 * 数组后面还有 `window.M = ...` 之类的脚本，所以按括号配对 + 字符串转义扫描，
 * 不能拿非贪婪正则截到第一个 `]`。
 */
export function extractBaiduCards(html) {
  const text = String(html ?? "");
  const at = text.indexOf("window.cardData");
  if (at < 0) return [];
  const start = text.indexOf("[", at);
  if (start < 0) return [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(text.slice(start, i + 1));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
    }
  }
  return [];
}

function httpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** 百度识图的同源/相似结果 → 统一的 sources（同源在前，按来源页去重，截到 count）。 */
export function mapBaiduShituResults({ same = [], similar = [] } = {}, count = 10) {
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const sources = [];
  const seen = new Set();
  const push = (source) => {
    if (seen.has(source.url)) return;
    seen.add(source.url);
    sources.push(source);
  };
  for (const item of Array.isArray(same) ? same : []) {
    const url = httpUrl(item?.url);
    if (url === "") continue;
    const title = Array.isArray(item?.title)
      ? item.title.map((part) => String(part ?? "")).join("").trim()
      : String(item?.title ?? "").trim();
    const image = httpUrl(item?.image_src);
    push({
      url,
      ...(title !== "" ? { title, imageAlt: title } : {}),
      ...(image !== "" ? { imageUrl: image } : {}),
      snippet: "same image (exact match)",
    });
  }
  for (const item of Array.isArray(similar) ? similar : []) {
    const url = httpUrl(item?.fromUrl);
    if (url === "") continue;
    const image = httpUrl(item?.thumbUrl);
    const width = Number(item?.width) || 0;
    const height = Number(item?.height) || 0;
    const size = width > 0 && height > 0 ? `${width}x${height} ` : "";
    push({
      url,
      ...(image !== "" ? { imageUrl: image } : {}),
      snippet: `${size}similar image`,
    });
  }
  return sources.slice(0, limit);
}

/**
 * 百度识图：图片（URL / 本地文件 / base64）→ 来源页与相似图片。
 * @returns { provider, type, content, sources }
 */
export async function searchBaiduShitu(image, { count = 10, signal } = {}) {
  const resolved = resolveImageInput(image);
  const uploadUrl = `${BAIDU_UPLOAD_URL}?uptime=${Date.now()}`;
  const baseHeaders = {
    "user-agent": BAIDU_UA,
    "acs-token": "a",
    referer: BAIDU_REFERER,
    accept: "*/*",
  };
  let upload;
  if (resolved.url) {
    const form = new URLSearchParams({
      image: resolved.url,
      tn: "pc",
      from: "pc",
      image_source: "PC_UPLOAD_URL",
    }).toString();
    upload = await proxyFetch(uploadUrl, {
      method: "POST",
      redirect: "error",
      headers: { ...baseHeaders, "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: timeoutSignal(signal, 20000),
    });
  } else {
    const boundary = `----dshfs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const mime = resolved.meta?.mime || "image/png";
    const ext = mime.split("/")[1] || "png";
    const body = buildBaiduMultipart(
      { tn: "pc", from: "pc", image_source: "PC_UPLOAD_FILE" },
      { field: "image", filename: `image.${ext}`, mime, data: Buffer.from(resolved.base64, "base64") },
      boundary,
    );
    upload = await proxyFetch(uploadUrl, {
      method: "POST",
      redirect: "error",
      headers: { ...baseHeaders, "content-type": `multipart/form-data; boundary=${boundary}` },
      body,
      signal: timeoutSignal(signal, 20000),
    });
  }
  if (!upload.ok) {
    const cls = upload.status === 429 || upload.status >= 500 ? "transient" : "invalid-response";
    throw tagged(`Baidu 识图 upload failed (HTTP ${upload.status})`, cls);
  }
  let data;
  try {
    data = await upload.json();
  } catch {
    throw tagged("Baidu 识图 returned invalid JSON", "invalid-response");
  }
  if (!data || data.status !== 0 || !data.data?.url) {
    const message = String(data?.msg ?? "unknown error").slice(0, 120);
    throw tagged(
      `Baidu 识图 rejected the request: ${message}`,
      /reject|captcha|blocked|forbid/i.test(message) ? "bot-wall" : "invalid-response",
    );
  }
  const pageUrl = String(data.data.url).replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
  const page = await proxyFetch(pageUrl, {
    headers: { "user-agent": BAIDU_UA, referer: "https://graph.baidu.com/", accept: "text/html,*/*" },
    redirect: "follow",
    signal: timeoutSignal(signal, 20000),
  });
  if (!page.ok) {
    const cls = page.status === 429 || page.status >= 500 ? "transient" : "invalid-response";
    throw tagged(`Baidu 识图 result page failed (HTTP ${page.status})`, cls);
  }
  const cards = extractBaiduCards(await page.text());
  const same = cards.find((card) => card?.cardName === "same")?.tplData?.list ?? [];
  const firstUrl = cards.find((card) => card?.cardName === "simipic")?.tplData?.firstUrl ?? "";
  let similar = [];
  if (typeof firstUrl === "string" && firstUrl.trim() !== "") {
    try {
      const simi = await proxyFetch(firstUrl.replace(/\\\//g, "/"), {
        headers: { "user-agent": BAIDU_UA, referer: pageUrl, accept: "application/json,*/*" },
        redirect: "follow",
        signal: timeoutSignal(signal, 20000),
      });
      if (simi.ok) {
        const json = await simi.json();
        similar = Array.isArray(json?.data?.list) ? json.data.list : [];
      }
    } catch {
      // 相似图片拿不到不影响同源结果
    }
  }
  return {
    provider: BAIDU_SHITU_PROVIDER,
    type: "image_to_image",
    content: "",
    sources: mapBaiduShituResults({ same: Array.isArray(same) ? same : [], similar }, count),
  };
}
