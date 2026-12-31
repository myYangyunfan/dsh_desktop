// Google Cloud Vision API WEB_DETECTION reverse image search.
//
// Official REST endpoint: POST https://vision.googleapis.com/v1/images:annotate
// Auth: `x-goog-api-key` header (keeps the API key out of URLs and access logs).
// Billing note: GCP requires an attached Billing Account even for the free tier
// (1,000 requests/month free per feature; $3.50 / 1,000 requests thereafter).
import { proxyFetch } from "./proxy_fetch.js";
import { resolveImageInput } from "./image_input.js";

export const GOOGLE_VISION_PROVIDER = "google-vision";
export const GOOGLE_VISION_URL = "https://vision.googleapis.com/v1/images:annotate";
const VISION_UA = "deepseek-harness/free-search";

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

function redactKey(text, apiKey) {
  let out = String(text ?? "");
  if (apiKey) out = out.split(apiKey).join("***");
  return out.replace(/([?&]key=)[^&\s"']+/gi, "$1***");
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

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

/**
 * Map Vision `WEB_DETECTION` response into unified image_search `{ content, sources }`.
 * Priority: pagesWithMatchingImages -> fullMatchingImages -> partialMatchingImages -> visuallySimilarImages.
 */
export function mapGoogleVisionResults(payload, count = 10) {
  const limit = Number.isFinite(Number(count)) ? Math.max(1, Math.trunc(Number(count))) : 10;
  const web = payload?.responses?.[0]?.webDetection ?? {};
  const sources = [];
  const seen = new Set();

  const pushSource = (rawUrl, { title = "", imageUrl = "", snippet = "" } = {}) => {
    const url = httpUrl(rawUrl);
    if (!url || seen.has(url) || sources.length >= limit) return;
    seen.add(url);
    const site = hostOf(url);
    const cleanImg = httpUrl(imageUrl);
    const cleanTitle = String(title ?? "").replace(/<[^>]+>/g, "").trim();
    sources.push({
      url,
      ...(cleanTitle ? { title: cleanTitle, imageAlt: cleanTitle } : {}),
      ...(site ? { site } : {}),
      ...(snippet ? { snippet } : {}),
      ...(cleanImg ? { imageUrl: cleanImg, thumbnailUrl: cleanImg } : {}),
    });
  };

  for (const page of Array.isArray(web.pagesWithMatchingImages) ? web.pagesWithMatchingImages : []) {
    const full = Array.isArray(page?.fullMatchingImages) ? page.fullMatchingImages : [];
    const partial = Array.isArray(page?.partialMatchingImages) ? page.partialMatchingImages : [];
    const preview = full[0]?.url || partial[0]?.url || "";
    const snippet = full.length > 0 ? "full matching image on page" : partial.length > 0 ? "partial matching image on page" : "matching page";
    pushSource(page?.url, { title: page?.pageTitle || "", imageUrl: preview, snippet });
  }

  for (const img of Array.isArray(web.fullMatchingImages) ? web.fullMatchingImages : []) {
    pushSource(img?.url, { imageUrl: img?.url, snippet: "full matching image" });
  }
  for (const img of Array.isArray(web.partialMatchingImages) ? web.partialMatchingImages : []) {
    pushSource(img?.url, { imageUrl: img?.url, snippet: "partial matching image" });
  }
  for (const img of Array.isArray(web.visuallySimilarImages) ? web.visuallySimilarImages : []) {
    pushSource(img?.url, { imageUrl: img?.url, snippet: "visually similar image" });
  }

  const notes = [];
  const guesses = (Array.isArray(web.bestGuessLabels) ? web.bestGuessLabels : [])
    .map((g) => String(g?.label ?? "").trim())
    .filter(Boolean);
  if (guesses.length > 0) notes.push(`Best guess: ${guesses.slice(0, 3).join(", ")}`);
  const entities = (Array.isArray(web.webEntities) ? web.webEntities : [])
    .filter((e) => e?.description)
    .slice(0, 5)
    .map((e) => {
      const desc = String(e.description).trim();
      const score = Number(e.score);
      return Number.isFinite(score) ? `${desc} (${score.toFixed(2)})` : desc;
    });
  if (entities.length > 0) notes.push(`Entities: ${entities.join(", ")}`);

  return { sources, content: notes.join("\n") };
}

/**
 * Search Google Cloud Vision WEB_DETECTION by image URL, local file, or base64.
 * @returns { provider, type, content, sources }
 */
export async function searchGoogleVision(image, { apiKey = "", count = 10, signal } = {}) {
  const key = String(apiKey ?? "").trim();
  if (!key) {
    throw tagged(
      "Google Cloud Vision requires GOOGLE_VISION_API_KEY (GCP Billing Account required even for the 1,000/month free tier; $3.50 per 1,000 after)",
      "auth",
    );
  }
  const maxResults = Math.min(50, Math.max(1, Math.trunc(Number(count) || 10)));
  const resolved = resolveImageInput(image);
  const body = {
    requests: [
      {
        image: resolved.url ? { source: { imageUri: resolved.url } } : { content: resolved.base64 },
        features: [{ type: "WEB_DETECTION", maxResults }],
      },
    ],
  };

  let response;
  try {
    response = await proxyFetch(GOOGLE_VISION_URL, {
      method: "POST",
      redirect: "error",
      headers: {
        "x-goog-api-key": key,
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": VISION_UA,
      },
      body: JSON.stringify(body),
      signal: timeoutSignal(signal, 25000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error?.name === "TimeoutError") throw tagged("Google Cloud Vision request timed out", "transient");
    throw tagged(`Google Cloud Vision request failed: ${redactKey(error?.message ?? error, key)}`, "transient");
  }

  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let detail = raw;
    try {
      const parsed = JSON.parse(raw);
      detail = parsed?.error?.message ?? raw;
    } catch {}
    const safe = redactKey(detail, key).slice(0, 200);
    const tail = safe ? `: ${safe}` : "";
    if (response.status === 401 || response.status === 403) {
      throw tagged(`Google Cloud Vision rejected the request (HTTP ${response.status}) — check GOOGLE_VISION_API_KEY, Vision API enabled, and GCP billing${tail}`, "auth");
    }
    if (response.status === 429) {
      throw tagged(`Google Cloud Vision quota exceeded (HTTP 429)${tail}`, "quota");
    }
    if (response.status >= 500) {
      throw tagged(`Google Cloud Vision failed (HTTP ${response.status})${tail}`, "transient");
    }
    throw tagged(`Google Cloud Vision rejected the request (HTTP ${response.status})${tail}`, "invalid-response");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw tagged("Google Cloud Vision returned invalid JSON", "invalid-response");
  }

  const itemError = data?.responses?.[0]?.error;
  if (itemError) {
    const code = Number(itemError.code);
    const msg = redactKey(itemError.message || `error code ${code}`, key).slice(0, 200);
    const cls = code === 7 || code === 16 ? "auth" : code === 8 ? "quota" : "invalid-response";
    throw tagged(`Google Cloud Vision error: ${msg}`, cls);
  }

  const mapped = mapGoogleVisionResults(data, count);
  return {
    provider: GOOGLE_VISION_PROVIDER,
    type: "image_to_image",
    content: mapped.content,
    sources: mapped.sources,
  };
}
