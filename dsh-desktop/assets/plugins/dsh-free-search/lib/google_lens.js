// Google Lens reverse image search via SerpApi (reuses SERPAPI_API_KEY).
//
// Endpoint: GET https://serpapi.com/search.json?engine=google_lens&url=<url>&api_key=<key>
// Free plan: 250 searches/month (50/hour), no credit card required; returns HTTP 429
// instead of silent overage billing. Because api_key travels in the query string,
// every error and message is scrubbed through `redactSerpapiKey`.
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput } from "./image_input.js";

export const GOOGLE_LENS_PROVIDER = "google-lens";
export const GOOGLE_LENS_URL = "https://serpapi.com/search.json";
const LENS_UA = "dsh-free-search (+https://github.com/DDDMUC/dsh-free-search)";
const NO_RESULTS = /(?:didn't|did not|hasn't|has not)\s+return(?:ed)?\s+any\s+results/i;

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

/** Scrub SerpApi credentials from URLs, errors, and upstream messages. */
export function redactSerpapiKey(text, apiKey = "") {
  let out = String(text ?? "");
  if (apiKey) out = out.split(apiKey).join("***");
  return out.replace(/([?&]api_key=)[^&\s"']+/gi, "$1***");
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

function timeoutSignal(signal, ms) {
  return AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(ms)]);
}

function pickLocale(query = "") {
  if (/[\u4e00-\u9fff]/.test(String(query ?? ""))) return { hl: "zh-cn", gl: "cn" };
  return { hl: "en", gl: "us" };
}

/**
 * Map SerpApi Google Lens JSON payload into unified image_search `{ content, sources }`.
 * Priority: exact_matches -> visual_matches -> related_content.
 */
export function mapGoogleLensResults(payload, count = 10) {
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const sources = [];
  const seen = new Set();

  const pushEntry = (item, kind) => {
    const url = httpUrl(item?.link);
    if (!url || seen.has(url) || sources.length >= limit) return;
    seen.add(url);
    const title = String(item?.title || item?.query || "").trim();
    const site = String(item?.source || "").trim();
    const thumb = httpUrl(item?.thumbnail);
    const imageUrl = httpUrl(item?.image) || thumb;
    const parts = [kind];
    if (site) parts.push(site);
    const price = item?.price?.value ?? (typeof item?.price === "string" ? item.price : "");
    if (price) parts.push(String(price).trim());
    if (item?.in_stock === true) parts.push("in stock");

    sources.push({
      url,
      ...(title ? { title, imageAlt: title } : {}),
      ...(site ? { site } : {}),
      snippet: parts.join(" · "),
      ...(imageUrl ? { imageUrl } : {}),
      ...(thumb ? { thumbnailUrl: thumb } : {}),
    });
  };

  for (const row of Array.isArray(payload?.exact_matches) ? payload.exact_matches : []) {
    pushEntry(row, "exact match");
  }
  for (const row of Array.isArray(payload?.visual_matches) ? payload.visual_matches : []) {
    pushEntry(row, "visual match");
  }
  for (const row of Array.isArray(payload?.related_content) ? payload.related_content : []) {
    pushEntry(row, "related");
  }

  const kg = (Array.isArray(payload?.knowledge_graph) ? payload.knowledge_graph : [])
    .map((entry) => [entry?.title, entry?.subtitle].filter(Boolean).join(" — ").trim())
    .filter(Boolean)
    .slice(0, 3);
  const content = kg.length > 0 ? `Knowledge graph: ${kg.join("; ")}` : "";

  return { sources, content };
}

/**
 * Search Google Lens via SerpApi. Accepts public http(s) image URLs only.
 * @returns { provider, type, content, sources }
 */
export async function searchGoogleLens(image, { apiKey = "", query = "", count = 10, signal } = {}) {
  const key = String(apiKey ?? "").trim();
  if (!key) {
    throw tagged(
      "Google Lens (SerpApi) requires SERPAPI_API_KEY (free tier: 250/month, 50/hour, no credit card required; stops cleanly at HTTP 429)",
      "auth",
    );
  }
  const resolved = resolveImageInput(image);
  if (!resolved.url) {
    throw tagged(
      "Google Lens (via SerpApi) requires a public http(s) image URL; use google-vision, saucenao, iqdb, or baidu-shitu for local files/base64",
      "invalid-response",
    );
  }

  const { hl, gl } = pickLocale(query);
  const params = new URLSearchParams({
    engine: "google_lens",
    url: resolved.url,
    hl,
    gl,
    api_key: key,
  });

  let response;
  try {
    response = await proxyFetch(`${GOOGLE_LENS_URL}?${params.toString()}`, {
      method: "GET",
      redirect: "error",
      headers: { accept: "application/json", "user-agent": LENS_UA },
      signal: timeoutSignal(signal, 30000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error?.name === "TimeoutError") throw tagged("Google Lens (SerpApi) request timed out", "transient");
    throw tagged(`Google Lens (SerpApi) request failed: ${redactSerpapiKey(error?.message ?? error, key)}`, "transient");
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let upstream = "";
    try {
      upstream = JSON.parse(raw)?.error ?? "";
    } catch {}
    const safe = redactSerpapiKey(upstream || raw, key).slice(0, 200);
    const suffix = safe ? `: ${safe}` : "";
    if (response.status === 401 || response.status === 403) {
      throw tagged("SerpApi API key is invalid (HTTP 401); update SERPAPI_API_KEY in Settings", "auth");
    }
    if (response.status === 429) {
      const cls = /run out of searches|no searches left|quota/i.test(safe) ? "quota" : "quota";
      throw tagged(`SerpApi Google Lens quota/rate limit reached (HTTP 429)${suffix}`, cls);
    }
    if (response.status >= 500) {
      throw tagged(`Google Lens (SerpApi) failed (HTTP ${response.status})${suffix}`, "transient");
    }
    throw tagged(`Google Lens (SerpApi) rejected the request (HTTP ${response.status})${suffix}`, "invalid-response");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw tagged("Google Lens (SerpApi) returned invalid JSON", "invalid-response");
  }

  if (typeof data?.error === "string" && data.error.trim() !== "") {
    const msg = redactSerpapiKey(data.error, key).slice(0, 200);
    if (NO_RESULTS.test(msg)) {
      return { provider: GOOGLE_LENS_PROVIDER, type: "image_to_image", content: "", sources: [] };
    }
    const cls = /run out of searches|no searches left|quota|rate limit/i.test(msg)
      ? "quota"
      : /invalid api key|api key/i.test(msg)
        ? "auth"
        : "invalid-response";
    throw tagged(`Google Lens (SerpApi) error: ${msg}`, cls);
  }

  const mapped = mapGoogleLensResults(data, count);
  return {
    provider: GOOGLE_LENS_PROVIDER,
    type: "image_to_image",
    content: mapped.content,
    sources: mapped.sources,
  };
}
