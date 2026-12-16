// SearchApi Google SERP API.
// GET https://www.searchapi.io/api/v1/search?engine=google&q=... with a Bearer key;
// billed per request, so this engine is keyed and stays explicit-only (never in the default fallback chain).
import { SERPBASE_LOCALE, uniqueSources } from "./shared.js";
import { proxyFetch } from "../proxy_fetch.js";

export const SEARCHAPI_URL = "https://www.searchapi.io/api/v1/search";
const SEARCHAPI_USER_AGENT = "dsh-free-search (+https://github.com/DDDMUC/dsh-free-search)";
// Google answers with at most 10 organic results per request (`num` above 10 is not honoured,
// and the next page would be a second billed request).
const MAX_RESULTS = 10;
// Google wraps most organic result links as encrypted redirects and returns a
// `link_token` for them. The Resolve API turns tokens into destination URLs for
// free; without it the blocklist and de-duplication only see google.com/goto.
const RESOLVE_TIMEOUT_MS = 15_000;
const RESOLVE_URL = `${SEARCHAPI_URL}?engine=google_resolve`;
// A search Google answers with nothing is HTTP 200 with only this `error` and no `organic_results`.
const NO_RESULTS = /didn't return any results/i;
const RELATIVE_DATE = /^(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i;

function searchapiErrorMessage(status, detail) {
  let upstream = "";
  try {
    upstream = JSON.parse(detail)?.error ?? "";
  } catch {}
  const suffix = upstream ? `: ${String(upstream).slice(0, 200)}` : "";
  if (status === 401) {
    return "SearchApi API key is invalid (HTTP 401); update it on the Free Search page";
  }
  if (status === 402) return `SearchApi account has no requests left (HTTP 402)${suffix}`;
  if (status === 429) return `SearchApi rate limited (HTTP 429)${suffix}`;
  return `SearchApi API error (HTTP ${status})${suffix}`;
}

/** Time filter: Google's time_period buckets, or time_period_min (MM/DD/YYYY) for an `after` date. */
export function buildSearchapiTimeParams(timeRange) {
  if (!timeRange) return {};
  const after = typeof timeRange.after === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(timeRange.after) : null;
  if (after) return { time_period_min: `${after[2]}/${after[3]}/${after[1]}` };
  const days = Number(timeRange.days);
  if (!Number.isFinite(days) || days <= 0) return {};
  if (days <= 1) return { time_period: "last_day" };
  if (days <= 7) return { time_period: "last_week" };
  if (days <= 31) return { time_period: "last_month" };
  return { time_period: "last_year" };
}

/** Local calendar date, so an absolute text date never slips a day across time zones. */
const isoDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Google's `date` is human text ("Dec 1, 2026" or "3 days ago"). Both normalise to
 * YYYY-MM-DD so `publishedAt` matches the other engines; anything else stays empty.
 */
export function searchapiPublishedAt(value, now = Date.now()) {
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

/**
 * Resolve Google redirect tokens to destination URLs. Best-effort: a failed or
 * partial resolve keeps the original link, so a search never fails for this.
 * Rows come back with the `id` we sent; a row without a link is still pending.
 */
async function resolveSearchapiLinks(items, apiKey, signal) {
  const pending = [];
  items.forEach((item, index) => {
    const token = typeof item?.link_token === "string" ? item.link_token.trim() : "";
    if (token !== "") pending.push({ token, id: String(index) });
  });
  if (pending.length === 0) return new Map();

  let response;
  try {
    response = await proxyFetch(RESOLVE_URL, {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": SEARCHAPI_USER_AGENT,
      },
      body: JSON.stringify({
        engine: "google_resolve",
        results: pending.map(({ token, id }) => ({ link_token: token, id })),
      }),
      signal: AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(RESOLVE_TIMEOUT_MS)]),
    });
  } catch (error) {
    // A caller cancellation must stay a cancellation; any other failure is
    // best-effort and keeps the original redirect links.
    if (signal?.aborted) throw error;
    return new Map();
  }
  if (!response.ok) {
    if (signal?.aborted) throw signal.reason ?? new Error("aborted");
    return new Map();
  }

  const data = await response.json().catch(() => null);
  if (signal?.aborted) throw signal.reason ?? new Error("aborted");
  const rows = Array.isArray(data?.results) ? data.results : [];
  const resolved = new Map();
  for (const row of rows) {
    const index = Number(row?.id);
    const link = String(row?.link ?? "").trim();
    // A token without a link (pending) or with an error keeps the original URL.
    if (Number.isInteger(index) && link !== "" && row?.error === undefined) resolved.set(index, link);
  }
  return resolved;
}

export async function searchSearchApi(query, maxResults, apiKey, options, timeRange, signal) {
  if (!apiKey) throw new Error("SearchApi search requires SEARCHAPI_API_KEY");
  const limit = Math.min(Math.max(Number(maxResults) || 10, 1), MAX_RESULTS);
  // hl/gl follow the settings-page lang, the same Google locale table SerpBase and Serply use (default en/us).
  const locale = SERPBASE_LOCALE[options?.lang] ?? SERPBASE_LOCALE.en;
  const params = new URLSearchParams({
    engine: "google",
    q: String(query),
    num: String(limit),
    hl: locale.hl,
    gl: locale.gl,
    ...buildSearchapiTimeParams(timeRange),
  });

  let response;
  try {
    response = await proxyFetch(`${SEARCHAPI_URL}?${params}`, {
      method: "GET",
      redirect: "error",
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: "application/json",
        "user-agent": SEARCHAPI_USER_AGENT,
      },
      signal: AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(30000)]),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error?.name === "TimeoutError") throw new Error("SearchApi request timed out");
    throw new Error(`SearchApi request failed: ${error?.message ?? String(error)}`);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(searchapiErrorMessage(response.status, detail));
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("SearchApi returned an invalid JSON response");
  }

  const items = Array.isArray(data?.organic_results) ? data.organic_results : [];
  // No hits is a 200 whose only payload is the `error` text; any other 200 with an error is a real failure.
  if (items.length === 0 && typeof data?.error === "string" && data.error && !NO_RESULTS.test(data.error)) {
    throw new Error(`SearchApi error: ${data.error.slice(0, 200)}`);
  }
  // Google returns encrypted redirect links for most organic results; resolve
  // their tokens first so the URL the caller sees is the destination.
  const resolved = await resolveSearchapiLinks(items, apiKey, signal);
  const sources = items
    .map((item, index) => {
      const link = String(resolved.get(index) ?? item?.link ?? "").trim();
      if (!link) return null;
      const snippet = String(item?.snippet ?? "").trim();
      const date = searchapiPublishedAt(item?.date);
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
