// SerpApi Google Search API.
// GET https://serpapi.com/search.json?engine=google&q=...&api_key=...
// The free plan covers 250 searches a month; every request after that is billed,
// so this engine is explicit-only (never in the default fallback chain).
// SerpApi does not accept a `num` parameter: one request is one Google page of
// 10 organic results, and a second page would be a second billed search.
import { SERPBASE_LOCALE, uniqueSources } from "./shared.js";
import { proxyFetch } from "../proxy_fetch.js";

export const SERPAPI_URL = "https://serpapi.com/search.json";
const SERPAPI_USER_AGENT = "dsh-free-search (+https://github.com/DDDMUC/dsh-free-search)";
const MAX_RESULTS = 10;
// A query Google answers with nothing is HTTP 200 with only this `error` and no `organic_results`.
const NO_RESULTS = /(?:didn't|did not|hasn't|has not)\s+return(?:ed)?\s+any\s+results/i;
const RELATIVE_DATE = /^(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i;

function serpapiErrorMessage(status, detail) {
  let upstream = "";
  try {
    upstream = JSON.parse(detail)?.error ?? "";
  } catch {}
  const suffix = upstream ? `: ${String(upstream).slice(0, 200)}` : "";
  if (status === 401) {
    return "SerpApi API key is invalid (HTTP 401); update it on the Free Search page";
  }
  // 429 is either the hourly throughput or the monthly allowance; only the
  // upstream text tells them apart, and the two need different cooldowns.
  if (status === 429) {
    if (/run out of searches|no searches left|quota/i.test(upstream)) {
      return `SerpApi quota exceeded (HTTP 429)${suffix}`;
    }
    return `SerpApi rate limited (HTTP 429)${suffix}`;
  }
  return `SerpApi API error (HTTP ${status})${suffix}`;
}

/**
 * Time filter: Google's `tbs` buckets, or `cdr:1,cd_min` (M/D/YYYY) for an `after` date.
 * SerpApi passes `tbs` through to Google unchanged.
 */
export function buildSerpapiTimeParams(timeRange) {
  if (!timeRange) return {};
  const after = typeof timeRange.after === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(timeRange.after) : null;
  if (after) {
    const month = Number(after[2]);
    const day = Number(after[3]);
    return { tbs: `cdr:1,cd_min:${month}/${day}/${after[1]}` };
  }
  const days = Number(timeRange.days);
  if (!Number.isFinite(days) || days <= 0) return {};
  if (days <= 1) return { tbs: "qdr:d" };
  if (days <= 7) return { tbs: "qdr:w" };
  if (days <= 31) return { tbs: "qdr:m" };
  return { tbs: "qdr:y" };
}

/** Local calendar date, so an absolute text date never slips a day across time zones. */
const isoDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Google's `date` is human text ("Dec 1, 2026" or "3 days ago"). Both normalise to
 * YYYY-MM-DD so `publishedAt` matches the other engines; anything else stays empty.
 */
export function serpapiPublishedAt(value, now = Date.now()) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const relative = RELATIVE_DATE.exec(text);
  if (relative) {
    const date = new Date(now);
    const amount = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    if (unit === "second") date.setUTCSeconds(date.getUTCSeconds() - amount);
    else if (unit === "minute") date.setUTCMinutes(date.getUTCMinutes() - amount);
    else if (unit === "hour") date.setUTCHours(date.getUTCHours() - amount);
    else if (unit === "day") date.setUTCDate(date.getUTCDate() - amount);
    else if (unit === "week") date.setUTCDate(date.getUTCDate() - 7 * amount);
    else if (unit === "month") date.setUTCMonth(date.getUTCMonth() - amount);
    else date.setUTCFullYear(date.getUTCFullYear() - amount);
    return date.toISOString().slice(0, 10);
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? isoDate(new Date(parsed)) : "";
}

export async function searchSerpApi(query, maxResults, apiKey, options, timeRange, signal) {
  if (!apiKey) throw new Error("SerpApi search requires SERPAPI_API_KEY");
  const limit = Math.min(Math.max(Number(maxResults) || 10, 1), MAX_RESULTS);
  // hl/gl follow the settings-page lang, the same Google locale table SerpBase and Serply use (default en/us).
  const locale = SERPBASE_LOCALE[options?.lang] ?? SERPBASE_LOCALE.en;
  const params = new URLSearchParams({
    engine: "google",
    q: String(query),
    hl: locale.hl,
    gl: locale.gl,
    api_key: apiKey,
    ...buildSerpapiTimeParams(timeRange),
  });

  let response;
  try {
    response = await proxyFetch(`${SERPAPI_URL}?${params}`, {
      method: "GET",
      redirect: "error",
      headers: {
        accept: "application/json",
        "user-agent": SERPAPI_USER_AGENT,
      },
      signal: AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(30000)]),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error?.name === "TimeoutError") throw new Error("SerpApi request timed out");
    // This engine authenticates in the query string, and some fetch errors quote
    // the URL - never let a stored key end up in a user-visible error.
    const message = String(error?.message ?? error).split(apiKey).join("***");
    throw new Error(`SerpApi request failed: ${message}`);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(serpapiErrorMessage(response.status, detail));
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("SerpApi returned an invalid JSON response");
  }

  const items = Array.isArray(data?.organic_results) ? data.organic_results : [];
  // No hits is a 200 whose only payload is the `error` text; any other 200 with an error is a real failure.
  if (items.length === 0 && typeof data?.error === "string" && data.error && !NO_RESULTS.test(data.error)) {
    throw new Error(`SerpApi error: ${data.error.slice(0, 200)}`);
  }
  const sources = items
    .map((item) => {
      const link = String(item?.link ?? "").trim();
      if (!link) return null;
      const snippet = String(item?.snippet ?? "").trim();
      const date = serpapiPublishedAt(item?.date);
      return {
        url: link,
        ...(item?.title ? { title: String(item.title) } : {}),
        ...(snippet ? { snippet } : {}),
        ...(date ? { publishedAt: date } : {}),
      };
    })
    .filter(Boolean);

  return { sources: uniqueSources(sources, limit), truncated: false };
}
