// SauceNAO API reverse image search (requires free SAUCENAO_API_KEY).
//
// Official JSON API: https://saucenao.com/search.php
//   - GET  https://saucenao.com/search.php?output_type=2&numres=<n>&api_key=<key>&url=<url>
//   - POST https://saucenao.com/search.php  (multipart: output_type=2, numres, api_key, file)
//
// Quota notes:
//   - Anonymous API calls return HTTP 403 (key is mandatory).
//   - Free tier is rate-limited by BOTH key and IP (typically 4 / 30s and 100-150 / day);
//     always inspect `header.short_remaining` / `header.long_remaining` for cooldowns.
import { randomBytes } from "node:crypto";
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput } from "./image_input.js";
import { buildMultipart } from "./multipart.js";

export const SAUCENAO_PROVIDER = "saucenao";
export const SAUCENAO_SEARCH_URL = "https://saucenao.com/search.php";
const SAUCENAO_UA = "deepseek-harness/free-search";
const SHORT_COOLDOWN_MS = 30_000;
const LONG_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour conservative cooldown when daily quota hits 0

let cooldownUntil = 0;
let cooldownReason = "";

export function isSaucenaoCoolingDown(now = Date.now()) {
  return cooldownUntil > now;
}

export function saucenaoCooldownRemainingMs(now = Date.now()) {
  return Math.max(0, cooldownUntil - now);
}

export function saucenaoCooldownReason() {
  return isSaucenaoCoolingDown() ? cooldownReason : "";
}

export function resetSaucenaoCooldown() {
  cooldownUntil = 0;
  cooldownReason = "";
}

function setSaucenaoCooldown(ms, reason, now = Date.now()) {
  const target = now + Math.max(0, ms);
  if (target > cooldownUntil) {
    cooldownUntil = target;
    cooldownReason = reason;
  }
}

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

function timeoutSignal(signal, ms) {
  return AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(ms)]);
}

function httpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

/** Update process-local cooldown from SauceNAO response header quota fields. */
export function updateSaucenaoQuota(header, now = Date.now()) {
  if (!header || typeof header !== "object") return;
  const shortRem = Number(header.short_remaining);
  const longRem = Number(header.long_remaining);
  if (Number.isFinite(longRem) && longRem <= 0) {
    setSaucenaoCooldown(LONG_COOLDOWN_MS, "SauceNAO daily quota exhausted (long_remaining=0)", now);
  } else if (Number.isFinite(shortRem) && shortRem <= 0) {
    setSaucenaoCooldown(SHORT_COOLDOWN_MS, "SauceNAO burst limit reached (short_remaining=0)", now);
  }
}

function pickPrimaryUrl(data) {
  const ext = Array.isArray(data?.ext_urls) ? data.ext_urls : [];
  for (const candidate of ext) {
    const clean = httpUrl(candidate);
    if (clean) return clean;
  }
  if (data?.pixiv_id) return `https://www.pixiv.net/artworks/${data.pixiv_id}`;
  if (data?.danbooru_id) return `https://danbooru.donmai.us/posts/${data.danbooru_id}`;
  if (data?.gelbooru_id) return `https://gelbooru.com/index.php?page=post&s=view&id=${data.gelbooru_id}`;
  if (data?.seiga_id) return `https://seiga.nicovideo.jp/seiga/im${data.seiga_id}`;
  if (data?.yandere_id) return `https://yande.re/post/show/${data.yandere_id}`;
  if (data?.konachan_id) return `https://konachan.com/post/show/${data.konachan_id}`;
  if (data?.twitter_user_handle && data?.tweet_id) {
    return `https://x.com/${data.twitter_user_handle}/status/${data.tweet_id}`;
  }
  return "";
}

/** Map SauceNAO JSON response into unified image_search `sources[]`. */
export function mapSaucenaoResults(payload, count = 10) {
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const rows = Array.isArray(payload?.results) ? payload.results : [];
  const sources = [];
  const seen = new Set();

  for (const row of rows) {
    const header = row?.header && typeof row.header === "object" ? row.header : {};
    const data = row?.data && typeof row.data === "object" ? row.data : {};
    const url = pickPrimaryUrl(data);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const similarity = Number.parseFloat(String(header.similarity ?? ""));
    const score = Number.isFinite(similarity) ? Number((similarity / 100).toFixed(4)) : undefined;
    const title = String(data.title || data.eng_name || data.jp_name || data.source || header.index_name || "").trim();
    const author = String(data.member_name || data.author_name || data.creator || data.twitter_user_handle || "").trim();
    const thumbnailUrl = httpUrl(header.thumbnail);

    const parts = [];
    if (Number.isFinite(similarity)) parts.push(`similarity ${similarity.toFixed(1)}%`);
    if (author) parts.push(`by ${author}`);
    if (data.part !== undefined && data.part !== "") parts.push(`part ${data.part}`);
    if (data.material) parts.push(String(data.material).trim());
    if (Array.isArray(data.ext_urls) && data.ext_urls.length > 1) {
      const extras = data.ext_urls.map(httpUrl).filter((u) => u && u !== url).slice(0, 2);
      if (extras.length > 0) parts.push(`mirrors: ${extras.join(", ")}`);
    }

    sources.push({
      url,
      ...(title ? { title, imageAlt: title } : {}),
      ...(parts.length > 0 ? { snippet: parts.join(" · ") } : {}),
      ...(thumbnailUrl ? { thumbnailUrl, imageUrl: thumbnailUrl } : {}),
      ...(score !== undefined ? { score } : {}),
    });
    if (sources.length >= limit) break;
  }
  return sources;
}

function extFromMime(mime) {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/gif") return "gif";
  if (mime === "image/webp") return "webp";
  return "png";
}

/**
 * Search SauceNAO by URL or local file / base64.
 * @returns { provider, type, content, sources }
 */
export async function searchSaucenao(image, { apiKey = "", count = 10, signal } = {}) {
  const key = String(apiKey ?? "").trim();
  if (!key) {
    throw tagged(
      "SauceNAO API requires SAUCENAO_API_KEY (register a free key at https://saucenao.com/user.php; rate-limited per key + IP)",
      "auth",
    );
  }
  if (isSaucenaoCoolingDown()) {
    const secs = Math.ceil(saucenaoCooldownRemainingMs() / 1000);
    throw tagged(`SauceNAO is cooling down (${secs}s remaining): ${saucenaoCooldownReason()}`, "quota");
  }

  const numres = Math.min(32, Math.max(1, Math.trunc(Number(count) || 10)));
  const resolved = resolveImageInput(image);
  let response;

  if (resolved.url) {
    const params = new URLSearchParams({
      output_type: "2",
      numres: String(numres),
      api_key: key,
      url: resolved.url,
    });
    response = await proxyFetch(`${SAUCENAO_SEARCH_URL}?${params.toString()}`, {
      headers: { "user-agent": SAUCENAO_UA, accept: "application/json" },
      redirect: "error",
      signal: timeoutSignal(signal, 25000),
    });
  } else {
    const mime = resolved.meta?.mime || "image/png";
    const boundary = `----dshfs${randomBytes(12).toString("hex")}`;
    const body = buildMultipart(
      { output_type: "2", numres: String(numres), api_key: key },
      {
        field: "file",
        filename: `image.${extFromMime(mime)}`,
        mime,
        data: Buffer.from(resolved.base64, "base64"),
      },
      boundary,
    );
    response = await proxyFetch(SAUCENAO_SEARCH_URL, {
      method: "POST",
      redirect: "error",
      headers: {
        "user-agent": SAUCENAO_UA,
        "content-type": `multipart/form-data; boundary=${boundary}`,
        accept: "application/json",
      },
      body,
      signal: timeoutSignal(signal, 25000),
    });
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 180);
    const tail = detail ? `: ${detail}` : "";
    if (response.status === 403) {
      throw tagged(`SauceNAO rejected the API key (HTTP 403) — check SAUCENAO_API_KEY${tail}`, "auth");
    }
    if (response.status === 429) {
      setSaucenaoCooldown(SHORT_COOLDOWN_MS, "SauceNAO returned HTTP 429");
      throw tagged(`SauceNAO rate/quota limit exceeded (HTTP 429) — key + IP combined limit${tail}`, "quota");
    }
    if (response.status >= 500) {
      throw tagged(`SauceNAO failed (HTTP ${response.status})${tail}`, "transient");
    }
    throw tagged(`SauceNAO rejected the request (HTTP ${response.status})${tail}`, "invalid-response");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw tagged("SauceNAO returned invalid JSON", "invalid-response");
  }

  const header = data?.header ?? {};
  updateSaucenaoQuota(header);
  if (Number(header.status) < 0) {
    const msg = String(header.message || `status ${header.status}`).slice(0, 180);
    const cls = /limit|quota/i.test(msg) ? "quota" : /key/i.test(msg) ? "auth" : "invalid-response";
    if (cls === "quota") setSaucenaoCooldown(SHORT_COOLDOWN_MS, msg);
    throw tagged(`SauceNAO error: ${msg}`, cls);
  }

  const quotaParts = [];
  if (header.short_remaining !== undefined && header.short_limit !== undefined) {
    quotaParts.push(`short ${header.short_remaining}/${header.short_limit}`);
  }
  if (header.long_remaining !== undefined && header.long_limit !== undefined) {
    quotaParts.push(`daily ${header.long_remaining}/${header.long_limit}`);
  }
  const content = quotaParts.length > 0 ? `SauceNAO quota remaining: ${quotaParts.join(", ")}.` : "";

  return {
    provider: SAUCENAO_PROVIDER,
    type: "image_to_image",
    content,
    sources: mapSaucenaoResults(data, count),
  };
}
