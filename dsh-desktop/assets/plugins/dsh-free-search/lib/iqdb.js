// IQDB keyless reverse image search (multipart file-byte upload preferred).
//
// Why bytes over URL: IQDB occasionally hits bot-check when fetching remote URLs
// itself, so when the caller passes an http(s) URL we fetch the image bytes
// through `proxyFetch` (with SSRF guard) and upload them directly as `file`.
//
// Format limits (upstream):
//   - JPEG, PNG, or GIF only
//   - max 8,192 KB (8 MiB)
//   - max 7500 x 7500 px
import { randomBytes } from "node:crypto";
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput, sniffImage } from "./image_input.js";
import { buildMultipart } from "./multipart.js";
import { createNetGuard } from "./net_guard.js";

export const IQDB_PROVIDER = "iqdb";
export const IQDB_URL = "https://iqdb.org/";
export const IQDB_MAX_BYTES = 8192 * 1024;
export const IQDB_MAX_SIDE = 7500;
export const IQDB_ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/gif"]);

const IQDB_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

function timeoutSignal(signal, ms) {
  return AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(ms)]);
}

function decodeHtml(text) {
  return String(text ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function normalizeIqdbUrl(raw) {
  const clean = decodeHtml(String(raw ?? "").trim());
  if (!clean) return "";
  if (clean.startsWith("//")) return `https:${clean}`;
  if (clean.startsWith("/")) return `https://iqdb.org${clean}`;
  if (/^https?:\/\//i.test(clean)) return clean;
  return "";
}

function validateIqdbImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw tagged("IQDB received empty image data", "invalid-response");
  }
  if (buffer.length > IQDB_MAX_BYTES) {
    throw tagged(
      `IQDB supports images up to 8,192 KB (got ${(buffer.length / 1024).toFixed(0)} KB)`,
      "invalid-response",
    );
  }
  const info = sniffImage(buffer);
  if (!info || !IQDB_ALLOWED_MIMES.has(info.mime)) {
    throw tagged(
      `IQDB only accepts JPEG, PNG, or GIF (got ${info?.mime || "unknown"})`,
      "invalid-response",
    );
  }
  if ((info.width && info.width > IQDB_MAX_SIDE) || (info.height && info.height > IQDB_MAX_SIDE)) {
    throw tagged(
      `IQDB supports images up to ${IQDB_MAX_SIDE}x${IQDB_MAX_SIDE} px (got ${info.width}x${info.height})`,
      "invalid-response",
    );
  }
  return info;
}

/**
 * Parse IQDB HTML response tables into unified `sources[]`.
 * Keeps Best match first, then Additional matches; skips "Your image" and "No relevant matches".
 */
export function parseIqdbResults(html, count = 10) {
  const text = String(html ?? "");
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const sources = [];
  const seen = new Set();

  for (const match of text.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const table = match[1];
    const headerMatch = table.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i);
    const label = decodeHtml(String(headerMatch?.[1] ?? "").replace(/<[^>]+>/g, "")).trim();
    if (!label || /your image|no relevant matches/i.test(label)) continue;

    const hrefMatch = table.match(/<td\s+class=["']image["'][^>]*>[\s\S]*?<a\s+[^>]*href=["']([^"']+)["']/i)
      || table.match(/<a\s+[^>]*href=["']([^"']+)["']/i);
    const url = normalizeIqdbUrl(hrefMatch?.[1]);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const imgMatch = table.match(/<img\s+[^>]*src=["']([^"']+)["'](?:[^>]*alt=["']([^"']*)["'])?/i);
    const thumb = normalizeIqdbUrl(imgMatch?.[1]);
    const alt = decodeHtml(imgMatch?.[2] ?? "").replace(/\s+/g, " ").trim();

    const simMatch = table.match(/(\d+(?:\.\d+)?)%\s*similarity/i);
    const similarity = simMatch ? Number.parseFloat(simMatch[1]) : NaN;
    const score = Number.isFinite(similarity) ? Number((similarity / 100).toFixed(4)) : undefined;

    const dimMatch = table.match(/(\d+[×x]\d+)\s*(?:\[([^\]]+)\])?/i);
    const siteMatch = table.match(/<span\s+class=["']el["'][^>]*>([\s\S]*?)<\/span>/i);
    const site = decodeHtml(String(siteMatch?.[1] ?? "").replace(/<[^>]+>/g, "")).trim();

    const parts = [label];
    if (Number.isFinite(similarity)) parts.push(`similarity ${similarity}%`);
    if (dimMatch?.[1]) parts.push(dimMatch[1]);
    if (dimMatch?.[2]) parts.push(dimMatch[2]);
    if (site) parts.push(site);

    let title = site ? `${site} (${label})` : label;
    if (alt && !/^\[/.test(alt) && alt.length <= 120) title = alt;

    sources.push({
      url,
      title,
      ...(site ? { site } : {}),
      snippet: parts.join(" · "),
      ...(thumb ? { thumbnailUrl: thumb, imageUrl: thumb } : {}),
      ...(score !== undefined ? { score } : {}),
    });
    if (sources.length >= limit) break;
  }
  return sources;
}

function extFromMime(mime) {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/gif") return "gif";
  return "png";
}

async function fetchImageBytes(url, { signal, allowedCidrs = [] } = {}) {
  const guard = createNetGuard({ allowedCidrs });
  let currentUrl = url;
  for (let hop = 0; hop <= 3; hop += 1) {
    await guard.assertUrl(currentUrl);
    const res = await proxyFetch(currentUrl, {
      redirect: "manual",
      headers: { "user-agent": IQDB_UA, accept: "image/jpeg,image/png,image/gif,*/*" },
      signal: timeoutSignal(signal, 15000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers?.get?.("location");
      if (!loc || hop === 3) {
        throw tagged(`failed to download image URL for IQDB upload (redirect HTTP ${res.status})`, "transient");
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }
    if (!res.ok) {
      throw tagged(`failed to download image URL for IQDB upload (HTTP ${res.status})`, "transient");
    }
    const ab = await res.arrayBuffer();
    if (ab.byteLength > IQDB_MAX_BYTES) {
      throw tagged(`IQDB supports images up to 8,192 KB (got ${(ab.byteLength / 1024).toFixed(0)} KB)`, "invalid-response");
    }
    return Buffer.from(ab);
  }
  throw tagged("too many redirects downloading image URL for IQDB upload", "transient");
}

/**
 * Search IQDB by uploading image bytes (fetches URL safely first to avoid IQDB bot-checks).
 * @returns { provider, type, content, sources }
 */
export async function searchIqdb(image, { count = 10, signal, allowedCidrs = [] } = {}) {
  const resolved = resolveImageInput(image);
  const data = resolved.url
    ? await fetchImageBytes(resolved.url, { signal, allowedCidrs })
    : Buffer.from(resolved.base64, "base64");
  const info = validateIqdbImage(data);

  const boundary = `----dshfs${randomBytes(12).toString("hex")}`;
  const body = buildMultipart(
    { MAX_FILE_SIZE: String(IQDB_MAX_BYTES) },
    {
      field: "file",
      filename: `image.${extFromMime(info.mime)}`,
      mime: info.mime,
      data,
    },
    boundary,
  );

  const response = await proxyFetch(IQDB_URL, {
    method: "POST",
    redirect: "follow",
    headers: {
      "user-agent": IQDB_UA,
      "content-type": `multipart/form-data; boundary=${boundary}`,
      accept: "text/html,application/xhtml+xml",
    },
    body,
    signal: timeoutSignal(signal, 30000),
  });

  if (!response.ok) {
    if (response.status === 429) throw tagged("IQDB rate limit exceeded (HTTP 429) - retry later", "quota");
    if (response.status === 403) throw tagged("IQDB rejected the request (HTTP 403)", "bot-wall");
    throw tagged(`IQDB failed (HTTP ${response.status})`, "transient");
  }

  const html = await response.text();
  if (/captcha|cf-turnstile|just a moment|bot check|checking your browser/i.test(html)) {
    throw tagged("IQDB returned a bot-check / challenge page", "bot-wall");
  }
  if (/file is too large|unsupported file type|not a valid image/i.test(html)) {
    throw tagged("IQDB rejected the uploaded image format or size", "invalid-response");
  }

  return {
    provider: IQDB_PROVIDER,
    type: "image_to_image",
    content: "",
    sources: parseIqdbResults(html, count),
  };
}
