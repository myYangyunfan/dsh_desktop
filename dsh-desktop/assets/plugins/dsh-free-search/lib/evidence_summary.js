// Deterministic, zero-request evidence summary line for search outputs (#69 Phase 2.1).
// Reuses existing URL normalization, registrable domain extraction, and quality coverage helpers.
import { normalizeUrlForDedupe } from "./url_norm.js";
import { domainOf } from "./multi_policy.js";
import { assessResultQuality } from "./result_quality.js";

const EVIDENCE_PREFIX = "Evidence: ";
const EVIDENCE_LINE_RE = /(?:^|\n\n)Evidence: [^\n]*$/;
const DATE_YM_RE = /\b(\d{4})-(0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?\b/;
const TITLE_MIN_CLUSTER_LEN = 6;

function clusterUrlKey(rawUrl) {
  const norm = normalizeUrlForDedupe(rawUrl);
  if (!norm) return "";
  try {
    const parsed = new URL(norm);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www|m|mobile)\./, "");
    return `${parsed.protocol}//${host}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return norm;
  }
}

function normClusterTitle(title) {
  const clean = String(title ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
  return clean.length >= TITLE_MIN_CLUSTER_LEN ? clean : "";
}

function extractYearMonth(publishedAt) {
  const raw = String(publishedAt ?? "").trim();
  if (!raw) return "";
  const isoMatch = raw.match(DATE_YM_RE);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return "";
  const dt = new Date(ts);
  const year = dt.getUTCFullYear();
  if (year < 1970 || year > 2100) return "";
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Compute deterministic diversity, deduplication-cluster, freshness, and query-coverage metrics.
 */
export function summarizeEvidence({ query = "", sources = [], quality = null, seenInNote = false } = {}) {
  const list = Array.isArray(sources) ? sources.filter((item) => item && typeof item === "object") : [];
  const total = list.length;
  if (total === 0) {
    return {
      total: 0,
      uniqueDomains: 0,
      clusterCount: 0,
      datedCount: 0,
      minDate: "",
      maxDate: "",
      coverage: 0,
      lowConfidence: false,
      hasSeenIn: false,
    };
  }

  const domains = new Set();
  const seenUrls = new Set();
  const titleToCluster = new Map();
  let clusterCount = 0;
  let datedCount = 0;
  let minDate = "";
  let maxDate = "";
  let hasSeenIn = Boolean(seenInNote);

  for (const source of list) {
    const rawUrl = String(source.url ?? "").trim();
    const dom = domainOf(rawUrl);
    if (dom) domains.add(dom);

    const urlKey = clusterUrlKey(rawUrl);
    const titleKey = normClusterTitle(source.title);
    const isDuplicateUrl = urlKey !== "" && seenUrls.has(urlKey);
    if (urlKey !== "") seenUrls.add(urlKey);

    if (!isDuplicateUrl) {
      if (titleKey !== "" && titleToCluster.has(titleKey)) {
        // Same normalized title as an earlier unique URL: repost / mirror cluster.
      } else {
        clusterCount += 1;
        if (titleKey !== "") titleToCluster.set(titleKey, clusterCount);
      }
    }

    const ym = extractYearMonth(source.publishedAt);
    if (ym) {
      datedCount += 1;
      if (!minDate || ym < minDate) minDate = ym;
      if (!maxDate || ym > maxDate) maxDate = ym;
    }

    if (!hasSeenIn) {
      if (Array.isArray(source.seenIn) && source.seenIn.length > 0) hasSeenIn = true;
      else if (Array.isArray(source.engines) && source.engines.length > 0) hasSeenIn = true;
    }
  }

  const assessed =
    quality && typeof quality.coverage === "number" && Number.isFinite(quality.coverage)
      ? quality
      : assessResultQuality({ query, sources: list });
  const coverage = Math.round(Math.max(0, Math.min(1, Number(assessed.coverage) || 0)) * 100) / 100;
  const lowConfidence = Boolean(quality?.lowConfidence || quality?.level === "low" || assessed.lowConfidence);

  return {
    total,
    uniqueDomains: domains.size,
    clusterCount,
    datedCount,
    minDate,
    maxDate,
    coverage,
    lowConfidence,
    hasSeenIn,
  };
}

/**
 * Render a single concise line describing evidence quality/diversity.
 * Deliberately avoids words matched by assessUncertainty ("fail", "error", "fallback", "skipped").
 */
export function formatEvidenceSummary(stats) {
  if (!stats || !(stats.total > 0)) return "";
  const pct = Math.round(Math.max(0, Math.min(1, Number(stats.coverage) || 0)) * 100);
  const resultWord = stats.total === 1 ? "result" : "results";
  const domainWord = stats.uniqueDomains === 1 ? "domain" : "domains";
  const clusterWord = stats.clusterCount === 1 ? "cluster" : "clusters";
  let datePart = `${stats.datedCount}/${stats.total} dated`;
  if (stats.datedCount > 0 && stats.minDate) {
    datePart += stats.maxDate && stats.maxDate !== stats.minDate
      ? ` (${stats.minDate}..${stats.maxDate})`
      : ` (${stats.minDate})`;
  }
  const parts = [
    `${stats.total} ${resultWord} / ${stats.uniqueDomains} ${domainWord} / ${stats.clusterCount} ${clusterWord}`,
    datePart,
    `coverage ${pct}%`,
  ];
  if (stats.lowConfidence) parts.push("low confidence");
  if (stats.hasSeenIn) parts.push("seenIn = multi-engine hits, not independent corroboration");
  return `${EVIDENCE_PREFIX}${parts.join("; ")}.`;
}

/**
 * Append an evidence summary line to a search result content string without duplicating an existing one.
 */
export function appendEvidenceSummary(content, summaryLine) {
  const base = stripEvidenceSummary(content);
  const line = String(summaryLine ?? "").trim();
  if (!line) return base || undefined;
  return base ? `${base}\n\n${line}` : line;
}

/**
 * Remove a trailing Evidence summary line (used when tools render the summary outside <untrusted-web-content>).
 */
export function stripEvidenceSummary(content) {
  const raw = typeof content === "string" ? content.trim() : "";
  if (!raw) return "";
  return raw.replace(EVIDENCE_LINE_RE, "").trim();
}
