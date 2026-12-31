// trace.moe：动漫截图溯源（免 key，独立显式引擎）。
//
// 只支持以图搜图，且只认动漫画面截图：返回最相似的动画条目、集数、时间点、
// 相似度与预览帧/预览视频。auto 永远不会选它，必须显式 engine=tracemoe。
//
// API：https://soruly.github.io/trace.moe-api/
//   POST https://api.trace.moe/search?cutBorders&anilistInfo   body = 图片字节
//   GET  https://api.trace.moe/search?cutBorders&anilistInfo&url=<图片地址>
// 响应：{ quota, quotaUsed, error, result: [{ anilist, filename, episode, from, to,
//        similarity, image, video, ... }] }
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput } from "./image_input.js";

export const TRACEMOE_PROVIDER = "tracemoe";
export const TRACEMOE_SEARCH_URL = "https://api.trace.moe/search";
export const TRACEMOE_MAX_SIMILARITY = Symbol("tracemoeMaxSimilarity");
const TRACEMOE_UA = "deepseek-harness/free-search";

/** Extract top similarity (0..1) from a searchTracemoe() result without polluting JSON schemas. */
export function tracemoeMaxSimilarity(result) {
  if (result && typeof result[TRACEMOE_MAX_SIMILARITY] === "number" && Number.isFinite(result[TRACEMOE_MAX_SIMILARITY])) {
    return result[TRACEMOE_MAX_SIMILARITY];
  }
  const snippet = String(result?.sources?.[0]?.snippet ?? "");
  const m = snippet.match(/similarity\s+(\d+(?:\.\d+)?)%/i);
  if (m) {
    const pct = Number(m[1]);
    if (Number.isFinite(pct)) return pct / 100;
  }
  return null;
}

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

function timeoutSignal(signal, ms) {
  return AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(ms)]);
}

/** 秒 → mm:ss（超过一小时 h:mm:ss）。 */
export function formatTimestamp(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * trace.moe 响应 → 统一的 sources。
 * 同一个动画同一集只留相似度最高的一条（API 已按相似度降序），避免同一页面重复出现。
 */
export function mapTracemoeResults(payload, count = 10) {
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const rows = Array.isArray(payload?.result) ? payload.result : [];
  const sources = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const anilist = row.anilist && typeof row.anilist === "object" ? row.anilist : {};
    const title = anilist.title && typeof anilist.title === "object" ? anilist.title : {};
    const name = String(title.chinese || title.romaji || title.english || title.native || "").trim();
    const siteUrl = typeof anilist.siteUrl === "string" && anilist.siteUrl.trim() !== ""
      ? anilist.siteUrl.trim()
      : anilist.id !== undefined && anilist.id !== null
        ? `https://anilist.co/anime/${anilist.id}`
        : "";
    if (siteUrl === "") continue;
    const episode = Number.isFinite(Number(row.episode)) ? Number(row.episode) : 0;
    const key = `${anilist.id ?? siteUrl}#${episode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const similarity = typeof row.similarity === "number" && Number.isFinite(row.similarity) ? row.similarity : null;
    const from = Number.isFinite(Number(row.from)) ? Number(row.from) : 0;
    const to = Number.isFinite(Number(row.to)) ? Number(row.to) : 0;
    const parts = [];
    if (episode > 0) parts.push(`episode ${episode}`);
    if (to > from) {
      const start = formatTimestamp(from);
      const end = formatTimestamp(to);
      parts.push(start === end ? start : `${start}-${end}`);
    }
    if (similarity !== null) parts.push(`similarity ${(similarity * 100).toFixed(1)}%`);
    if (typeof row.filename === "string" && row.filename.trim() !== "") {
      const filename = row.filename.trim();
      parts.push(filename.length > 80 ? `${filename.slice(0, 79)}…` : filename);
    }
    const image = typeof row.image === "string" && /^https?:\/\//i.test(row.image.trim()) ? row.image.trim() : "";
    const video = typeof row.video === "string" && /^https?:\/\//i.test(row.video.trim()) ? row.video.trim() : "";
    sources.push({
      url: siteUrl,
      ...(name !== "" ? { title: name, imageAlt: name } : {}),
      ...(parts.length > 0 ? { snippet: parts.join(" · ") } : {}),
      ...(image !== "" ? { imageUrl: image } : {}),
      ...(video !== "" ? { content: [{ type: "text", text: `preview video: ${video}` }] } : {}),
    });
    if (sources.length >= limit) break;
  }
  return sources;
}

/**
 * trace.moe 以图搜图。
 * @returns { provider, type, content, sources }
 */
export async function searchTracemoe(image, { count = 10, signal } = {}) {
  const resolved = resolveImageInput(image);
  let response;
  if (resolved.url) {
    const url = `${TRACEMOE_SEARCH_URL}?cutBorders&anilistInfo&url=${encodeURIComponent(resolved.url)}`;
    response = await proxyFetch(url, {
      headers: { "user-agent": TRACEMOE_UA, accept: "application/json" },
      redirect: "follow",
      signal: timeoutSignal(signal, 20000),
    });
  } else {
    const mime = resolved.meta?.mime || "image/png";
    response = await proxyFetch(`${TRACEMOE_SEARCH_URL}?cutBorders&anilistInfo`, {
      method: "POST",
      redirect: "follow",
      headers: { "user-agent": TRACEMOE_UA, "content-type": mime, accept: "application/json" },
      body: Buffer.from(resolved.base64, "base64"),
      signal: timeoutSignal(signal, 20000),
    });
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 160);
    const tail = detail ? `: ${detail}` : "";
    if (response.status === 429) {
      throw tagged("trace.moe quota or rate limit exceeded (HTTP 429) - retry later", "quota");
    }
    if (response.status >= 500) {
      throw tagged(`trace.moe failed (HTTP ${response.status})${tail}`, "transient");
    }
    throw tagged(`trace.moe rejected the image (HTTP ${response.status})${tail}`, "invalid-response");
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw tagged("trace.moe returned invalid JSON", "invalid-response");
  }
  if (typeof data?.error === "string" && data.error.trim() !== "") {
    const message = data.error.trim().slice(0, 160);
    throw tagged(`trace.moe error: ${message}`, /quota|limit|exceed/i.test(message) ? "quota" : "invalid-response");
  }
  const rows = Array.isArray(data?.result) ? data.result : [];
  let maxSim = null;
  for (const row of rows) {
    if (typeof row?.similarity === "number" && Number.isFinite(row.similarity)) {
      if (maxSim === null || row.similarity > maxSim) maxSim = row.similarity;
    }
  }
  const out = {
    provider: TRACEMOE_PROVIDER,
    type: "image_to_image",
    content: "",
    sources: mapTracemoeResults(data, count),
  };
  Object.defineProperty(out, TRACEMOE_MAX_SIMILARITY, { value: maxSim, enumerable: false });
  return out;
}
