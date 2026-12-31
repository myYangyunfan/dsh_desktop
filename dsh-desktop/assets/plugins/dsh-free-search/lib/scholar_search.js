// Cross-source scholarly search (Phase 2).
//
// The individual academic adapters already return the same optional fields.
// This module runs several of them, merges duplicates by DOI or normalised
// title, ranks with reciprocal rank fusion, and applies the year filter.
// Pure functions are exported so the tests never touch the network.
import {
  SCHOLAR_SOURCES,
  SCHOLAR_CORE_SOURCES,
  SCHOLAR_BIOMEDICAL_SOURCES,
  SCHOLAR_EXTRA_SOURCES,
  SCHOLAR_ALL_SOURCES,
  DEFAULT_SCHOLAR_SOURCES,
  SCHOLAR_SORTS,
  SCHOLAR_DEFAULT_MAX_RESULTS,
  SCHOLAR_MAX_RESULTS,
  SCHOLAR_SOURCE_TIMEOUT_MS,
} from "./scholar_sources.js";
import { arxivIdentifier, withoutArxivVersion } from "./scholar_identifiers.js";
import { extractCodeUrl, isPreprintVenue } from "./scholar_meta.js";

export {
  SCHOLAR_SOURCES,
  SCHOLAR_CORE_SOURCES,
  SCHOLAR_BIOMEDICAL_SOURCES,
  SCHOLAR_EXTRA_SOURCES,
  SCHOLAR_ALL_SOURCES,
  DEFAULT_SCHOLAR_SOURCES,
  SCHOLAR_SORTS,
  SCHOLAR_DEFAULT_MAX_RESULTS,
  SCHOLAR_MAX_RESULTS,
  SCHOLAR_SOURCE_TIMEOUT_MS,
};

// Topic routing: a CS query should not spend requests on PubMed just because
// the words overlap. These stems are intentionally broad, but "cell"/"health"
// alone stay out of the strong list to avoid matching "cell phone" or "health
// tech"; their compounds (cellular, healthcare) are listed explicitly.
const BIOMEDICAL_TERMS = [
  "bio", "biomed", "biological", "biology", "biotech", "biochem", "biomedical",
  "medical", "medicine", "clinical", "clinic", "patient", "patients",
  "gene", "genes", "genome", "genomic", "genomics", "crispr",
  "protein", "proteins", "enzyme", "enzymes", "metabol", "metabolism", "metabolic",
  "cancer", "tumor", "tumour", "oncology", "oncolog",
  "disease", "diseases", "virus", "viral", "bacteria", "bacterial", "microbio", "microbial",
  "neuro", "neuroscience", "immune", "immun", "vaccine", "vaccines", "antibody", "antibodies",
  "pharma", "pharmaceutical", "drug", "drugs", "therapy", "therapeutic", "treatment",
  "diagnosis", "diagnostic", "surgery", "surgical", "epidemi", "pathology", "pathol",
  "cardio", "cardiac", "pediatric", "pediatrics", "nursing", "nurse", "dentistry", "dental",
  "psychiatry", "psychiatric", "physiology", "anatomy", "healthcare", "clinicaltrials",
  "pubmed", "pmid", "fda",
];
const ZH_BIOMEDICAL_TERMS = [
  "医学", "医疗", "临床", "生物", "基因", "基因组", "蛋白", "细胞", "患者", "癌症", "肿瘤",
  "疾病", "健康", "药物", "病毒", "细菌", "免疫", "疫苗", "抗体", "酶", "代谢", "流行病",
  "手术", "诊断", "治疗", "药理", "护理", "口腔", "精神", "心血管", "儿科", "微生物",
  "生化", "生物技术", "生理", "解剖", "病理", "中医",
];
const BIOMEDICAL_RE = new RegExp(`\\b(?:${BIOMEDICAL_TERMS.join("|")})`, "i");
const CJK_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

export function isBiomedicalQuery(query) {
  const text = String(query ?? "").toLowerCase();
  if (BIOMEDICAL_RE.test(text)) return true;
  return ZH_BIOMEDICAL_TERMS.some((term) => text.includes(term));
}

export function isCjkQuery(query) {
  return CJK_RE.test(String(query ?? ""));
}

/** Default source set before an explicit `sources` argument is considered. */
export function scholarDefaultSources(query) {
  const base = isCjkQuery(query)
    ? [...SCHOLAR_CORE_SOURCES, "openaire"]
    : [...SCHOLAR_CORE_SOURCES];
  const sources = isBiomedicalQuery(query)
    ? [...base, ...SCHOLAR_BIOMEDICAL_SOURCES]
    : base;
  return [...new Set(sources)];
}

const RRF_K = 60;
const SOURCE_WEIGHTS = {
  openalex: 1,
  crossref: 0.95,
  s2: 0.95,
  arxiv: 0.85,
  pubmed: 0.85,
  europepmc: 0.85,
  doaj: 0.75,
  chinaxiv: 0.8,
  openaire: 0.8,
  dblp: 0.95,
};
const S2_KEYLESS_WEIGHT = 0.45;
export const S2_KEYLESS_TIMEOUT_MS = 4000;
const VENUE_AUTHORITY = {
  dblp: 4,
  acl: 4,
  crossref: 3,
  openalex: 2,
  s2: 2,
  pubmed: 2,
  europepmc: 2,
  doaj: 1,
  openaire: 1,
  chinaxiv: 1,
  arxiv: 0,
};
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 100;
const COOLDOWN_RATE_LIMIT_MS = 60_000;
const COOLDOWN_QUOTA_MS = 10 * 60_000;
const COOLDOWN_TRANSIENT_MS = 30_000;
const COOLDOWN_DBLP_UNAVAILABLE_MS = 60_000;

const scholarCache = new Map();
const sourceCooldowns = new Map();

export function clearScholarCache() {
  scholarCache.clear();
}

export function clearScholarCooldowns() {
  sourceCooldowns.clear();
}

function cacheKey(query, sources, sort, yearFrom, yearTo, maxResults) {
  return JSON.stringify({
    query: String(query ?? "").trim().toLowerCase(),
    sources,
    sort,
    yearFrom: yearFrom ?? null,
    yearTo: yearTo ?? null,
    maxResults,
  });
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function cooldownMsFor(error) {
  const text = String(error?.message ?? error).toLowerCase();
  const retryAfter = /retry-after:\s*(\d+)\s*s/i.exec(text);
  if (retryAfter) return Math.min(Number(retryAfter[1]) * 1000, 6 * 60 * 60_000);
  if (/no_more_credits|quota|out of searches|credits|payment required|\b402\b/.test(text)) return COOLDOWN_QUOTA_MS;
  if (/bot challenge|empty pool|\bhttp 202\b|\bhttp 503\b/.test(text)) return COOLDOWN_DBLP_UNAVAILABLE_MS;
  if (/\b429\b|rate limit|too many requests/.test(text)) return COOLDOWN_RATE_LIMIT_MS;
  if (/timeout|timed out|econn|network|socket|http 5\d\d/.test(text)) return COOLDOWN_TRANSIENT_MS;
  return 0;
}

export function normalizeScholarSources(value) {
  if (!Array.isArray(value) || value.length === 0) return [...DEFAULT_SCHOLAR_SOURCES];
  const ids = [...new Set(
    value
      .map((entry) => String(entry ?? "").trim().toLowerCase())
      .filter((id) => SCHOLAR_ALL_SOURCES.includes(id)),
  )];
  if (ids.length === 0) {
    throw new Error(`scholar sources must be one of: ${SCHOLAR_ALL_SOURCES.join(", ")}`);
  }
  return ids;
}

export function normalizeScholarSort(value) {
  const id = String(value ?? "").trim().toLowerCase();
  return SCHOLAR_SORTS.includes(id) ? id : "relevance";
}

export function normalizeScholarYear(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  const year = Math.floor(n);
  return year >= 1900 && year <= 2100 ? year : undefined;
}

export function normalizeScholarMaxResults(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return SCHOLAR_DEFAULT_MAX_RESULTS;
  return Math.min(Math.max(Math.floor(n), 1), SCHOLAR_MAX_RESULTS);
}

/** Year from the leading YYYY of publishedAt; undefined when the row has no usable date. */
export function scholarYearOf(row) {
  const match = /^(\d{4})/.exec(String(row?.publishedAt ?? "").trim());
  return match ? Number(match[1]) : undefined;
}

function titleKey(title) {
  return String(title ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .slice(0, 240);
}

function compatibleYears(a, b) {
  const left = scholarYearOf(a);
  const right = scholarYearOf(b);
  return left === undefined || right === undefined || Math.abs(left - right) <= 1;
}

function firstAuthorSurname(row) {
  const list = Array.isArray(row?.authors) ? row.authors : [];
  if (list.length === 0) return "";
  const first = String(list[0] ?? "").trim().toLowerCase();
  if (!first) return "";
  const comma = first.indexOf(",");
  const token = comma > 0 ? first.slice(0, comma).trim() : first.split(/\s+/).pop() || "";
  return token.replace(/[^\p{L}\p{N}]/gu, "");
}

function compatibleAuthors(a, b) {
  const left = firstAuthorSurname(a);
  const right = firstAuthorSurname(b);
  return !left || !right || left === right;
}

function isArxivUrl(url) {
  return /(?:^https?:\/\/)?(?:www\.|export\.|m\.)?arxiv\.org\//i.test(String(url ?? ""));
}

function arxivIdOf(row) {
  if (typeof row?.arxivId === "string" && row.arxivId.trim()) {
    const direct = arxivIdentifier(row.arxivId);
    if (direct) return withoutArxivVersion(direct);
  }
  const candidates = [row?.arxivUrl, row?.url, row?.pdfUrl, row?.fullTextUrl, row?.doi];
  for (const raw of candidates) {
    const parsed = arxivIdentifier(String(raw ?? "").trim());
    if (parsed) return withoutArxivVersion(parsed);
  }
  const text = `${row?.doi ?? ""} ${row?.url ?? ""} ${row?.pdfUrl ?? ""} ${row?.fullTextUrl ?? ""}`;
  const match = /(?:arxiv\.org\/(?:abs|pdf|html)\/|10\.48550\/arxiv\.)((?:[a-z-]+(?:\.[a-z-]+)?\/)?\d{4}\.\d{4,5})/i.exec(text);
  return match ? withoutArxivVersion(match[1].toLowerCase()) : "";
}

function inferStatus(row, source, arxivId) {
  const explicit = String(row?.status ?? "").trim().toLowerCase();
  if (explicit === "retracted") return "retracted";
  if (explicit === "published") return "published";
  const venue = String(row?.venue ?? "").trim();
  if (venue && !isPreprintVenue(venue)) return "published";
  const doi = String(row?.doi ?? "").trim().toLowerCase();
  if (doi && !doi.startsWith("10.48550/") && (source === "dblp" || source === "acl" || source === "crossref" || source === "pubmed" || source === "europepmc")) {
    return explicit || "published";
  }
  if (explicit === "preprint" || arxivId || isPreprintVenue(venue) || source === "arxiv" || doi.startsWith("10.48550/")) {
    return "preprint";
  }
  return "";
}

function statusPriority(status) {
  if (status === "retracted") return 3;
  if (status === "published") return 2;
  if (status === "preprint") return 1;
  return 0;
}

function shouldReplaceVenue(targetVenue, targetAuthority, incomingVenue, incomingAuthority) {
  if (!incomingVenue) return false;
  if (!targetVenue) return true;
  const targetPre = isPreprintVenue(targetVenue);
  const incomingPre = isPreprintVenue(incomingVenue);
  if (targetPre && !incomingPre) return true;
  if (!targetPre && incomingPre) return false;
  // Prefer formal bibliography authorities (dblp / acl) over lower-tier sources.
  return incomingAuthority >= 4 && incomingAuthority > targetAuthority;
}

function titleTokens(title) {
  return new Set(titleKey(title).split(" ").filter((token) => token.length > 2));
}

/** Only used for DOI-less rows: >=4 shared content tokens and 90% Jaccard. */
function similarTitle(left, right) {
  const a = titleTokens(left);
  const b = titleTokens(right);
  if (a.size < 4 || b.size < 4) return false;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / (a.size + b.size - shared) >= 0.9;
}

function isPdf(url) {
  return /pdf/i.test(String(url ?? ""));
}

function mergeAuthors(left, right) {
  const a = Array.isArray(left) ? left : [];
  const b = Array.isArray(right) ? right : [];
  if (a.length === 0) return b.slice(0, 6);
  if (b.length === 0) return a.slice(0, 6);
  if (a.length !== b.length) return (a.length > b.length ? a : b).slice(0, 6);
  const out = [...a];
  const seen = new Set(a.map((name) => String(name).toLowerCase()));
  for (const name of b) {
    if (!seen.has(String(name).toLowerCase())) out.push(name);
  }
  return out.slice(0, 6);
}

function mergeInto(target, row, source, rank, weightOverride) {
  target._ranks.push({ source, rank, ...(weightOverride !== undefined ? { weight: weightOverride } : {}) });
  target.seenIn = [...new Set([...target.seenIn, source])];
  const incomingAuth = VENUE_AUTHORITY[source] ?? 1;
  const targetAuth = Number.isFinite(target._venueAuth) ? target._venueAuth : 0;
  const incomingArxiv = arxivIdOf(row);
  if (!target.arxivId && incomingArxiv) target.arxivId = incomingArxiv;
  if (!target.arxivUrl && (row.arxivUrl || incomingArxiv)) {
    target.arxivUrl = row.arxivUrl || `https://arxiv.org/abs/${incomingArxiv}`;
  }
  if (!target.publishedUrl) {
    if (row.publishedUrl) target.publishedUrl = row.publishedUrl;
    else if (row.url && !isArxivUrl(row.url)) target.publishedUrl = row.url;
  }
  target.authors = mergeAuthors(target.authors, row.authors);
  if (shouldReplaceVenue(target.venue, targetAuth, row.venue, incomingAuth)) {
    target.venue = row.venue;
    target._venueAuth = incomingAuth;
  }
  if (row.bibtex && (!target.bibtex || incomingAuth > (target._bibtexAuth ?? -1))) {
    target.bibtex = row.bibtex;
    target._bibtexAuth = incomingAuth;
  }
  const incomingStatus = inferStatus(row, source, incomingArxiv);
  if (statusPriority(incomingStatus) > statusPriority(target.status)) {
    target.status = incomingStatus;
  }
  if (!target.doi && row.doi) {
    target.doi = row.doi;
    target.url = `https://doi.org/${row.doi}`;
  }
  if (Number.isFinite(row.citations)) {
    target.citations = Number.isFinite(target.citations) ? Math.max(target.citations, row.citations) : row.citations;
  }
  if (row.oaUrl && (!target.oaUrl || (!isPdf(target.oaUrl) && isPdf(row.oaUrl)))) {
    target.oaUrl = row.oaUrl;
  }
  if (!target.pdfUrl && row.pdfUrl) target.pdfUrl = row.pdfUrl;
  if (!target.fullTextUrl && row.fullTextUrl) target.fullTextUrl = row.fullTextUrl;
  const bestOa = target.pdfUrl || target.fullTextUrl || target.oaUrl;
  if (bestOa) target.oaUrl = bestOa;
  if (!target.codeUrl) {
    const code = row.codeUrl || extractCodeUrl(row.snippet);
    if (code) target.codeUrl = code;
  }
  if (!target.publishedAt || (row.publishedAt && row.publishedAt.length > target.publishedAt.length)) {
    target.publishedAt = row.publishedAt;
  }
  if (row.snippet && (!target.snippet || row.snippet.length > target.snippet.length)) {
    target.snippet = row.snippet;
  }
  if (!target.title && row.title) target.title = row.title;
}

/**
 * Merge rows from several sources using 3-tier keys:
 *   1. DOI (exact lowercase bare DOI)
 *   2. arXiv ID (version suffix vN stripped)
 *   3. normalised title + first-author surname (when both present) + year ±1
 * Fields merge by source authority so a formal venue overrides a preprint label
 * while preserving both `publishedUrl` and `arxivUrl`.
 */
export function mergeScholarRows(groups) {
  const byDoi = new Map();
  const byArxiv = new Map();
  const byTitle = new Map();
  const merged = [];

  for (const group of groups) {
    const source = String(group?.source ?? "");
    const weightOverride = Number.isFinite(group?.weight) ? group.weight : undefined;
    const rows = Array.isArray(group?.rows) ? group.rows : [];
    rows.forEach((row, rank) => {
      if (!row || typeof row !== "object" || !row.url) return;
      const doi = String(row.doi ?? "").trim().toLowerCase();
      const arxiv = arxivIdOf(row);
      const title = titleKey(row.title);
      let target = doi ? byDoi.get(doi) : undefined;
      if (!target && arxiv) target = byArxiv.get(arxiv);
      if (!target && title) {
        const candidates = byTitle.get(title) || [];
        target = candidates.find((candidate) => compatibleYears(candidate, row) && compatibleAuthors(candidate, row));
      }
      if (!target && !doi && !arxiv && title) {
        target = merged.find((candidate) => compatibleYears(candidate, row) && compatibleAuthors(candidate, row) && similarTitle(candidate.title, row.title));
      }
      if (target) {
        mergeInto(target, row, source, rank, weightOverride);
      } else {
        const status = inferStatus(row, source, arxiv);
        const codeUrl = row.codeUrl || extractCodeUrl(row.snippet);
        const venueAuth = row.venue ? (VENUE_AUTHORITY[source] ?? 1) : 0;
        const bibtexAuth = row.bibtex ? (VENUE_AUTHORITY[source] ?? 1) : -1;
        target = {
          ...row,
          seenIn: [source],
          _ranks: [{ source, rank, ...(weightOverride !== undefined ? { weight: weightOverride } : {}) }],
          _venueAuth: venueAuth,
          _bibtexAuth: bibtexAuth,
          ...(arxiv ? { arxivId: arxiv, arxivUrl: row.arxivUrl || `https://arxiv.org/abs/${arxiv}` } : {}),
          ...(row.publishedUrl ? { publishedUrl: row.publishedUrl } : (!isArxivUrl(row.url) ? { publishedUrl: row.url } : {})),
          ...(status ? { status } : {}),
          ...(codeUrl ? { codeUrl } : {}),
        };
        merged.push(target);
      }
      if (doi) byDoi.set(doi, target);
      if (arxiv) byArxiv.set(arxiv, target);
      if (title) {
        const candidates = byTitle.get(title) || [];
        if (!candidates.includes(target)) candidates.push(target);
        byTitle.set(title, candidates);
      }
    });
  }
  return merged;
}

/** Inclusive year filter; rows without a year cannot satisfy it and are dropped. */
export function filterScholarYears(rows, yearFrom, yearTo) {
  let from = normalizeScholarYear(yearFrom);
  let to = normalizeScholarYear(yearTo);
  if (from === undefined && to === undefined) return rows;
  if (from !== undefined && to !== undefined && from > to) [from, to] = [to, from];
  return rows.filter((row) => {
    const year = scholarYearOf(row);
    if (year === undefined) return false;
    if (from !== undefined && year < from) return false;
    if (to !== undefined && year > to) return false;
    return true;
  });
}

/** Reciprocal rank fusion: a row found by several sources outranks a single hit. */
export function rankScholarRows(rows, sort = "relevance", now = Date.now()) {
  const mode = normalizeScholarSort(sort);
  const scored = rows.map((row) => {
    const score = (row._ranks || []).reduce((sum, entry) => {
      const weight = Number.isFinite(entry.weight) ? entry.weight : (SOURCE_WEIGHTS[entry.source] ?? 1);
      return sum + weight / (RRF_K + entry.rank + 1);
    }, 0);
    const { _ranks, _venueAuth, _bibtexAuth, ...rest } = row;
    return { ...rest, _score: score };
  });
  const citationsOf = (row) => (Number.isFinite(row.citations) ? row.citations : -1);
  const yearOf = (row) => scholarYearOf(row) ?? -1;
  const currentYear = new Date(now).getFullYear();
  const influenceOf = (row) => {
    const citations = citationsOf(row);
    if (citations < 0) return -1;
    const year = yearOf(row);
    return year < 0 ? citations : citations / Math.sqrt(Math.max(1, currentYear - year + 1));
  };
  scored.sort((a, b) => {
    if (mode === "citations") {
      return citationsOf(b) - citationsOf(a) || b._score - a._score || yearOf(b) - yearOf(a);
    }
    if (mode === "year") {
      return yearOf(b) - yearOf(a) || citationsOf(b) - citationsOf(a) || b._score - a._score;
    }
    if (mode === "influence") {
      return influenceOf(b) - influenceOf(a) || citationsOf(b) - citationsOf(a) || b._score - a._score;
    }
    return b._score - a._score || citationsOf(b) - citationsOf(a) || yearOf(b) - yearOf(a);
  });
  return scored.map(({ _score, ...row }) => row);
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Run the selected sources, merge, filter, rank and cap.
 * `runSource(id, query, options)` is injected so the orchestrator is testable.
 */
export async function runScholarSearchDetailed(query, options = {}) {
  const explicitSources = Array.isArray(options.sources) && options.sources.length > 0;
  const sources = explicitSources ? normalizeScholarSources(options.sources) : scholarDefaultSources(query);
  const sort = normalizeScholarSort(options.sort);
  const maxResults = normalizeScholarMaxResults(options.maxResults);
  let yearFrom = normalizeScholarYear(options.yearFrom);
  let yearTo = normalizeScholarYear(options.yearTo);
  if (yearFrom !== undefined && yearTo !== undefined && yearFrom > yearTo) [yearFrom, yearTo] = [yearTo, yearFrom];
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : SCHOLAR_SOURCE_TIMEOUT_MS;
  const runSource = options.runSource;
  if (typeof runSource !== "function") throw new Error("scholar search needs a runSource function");

  const key = cacheKey(query, sources, sort, yearFrom, yearTo, maxResults);
  const cached = scholarCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return {
      sources: clone(cached.sources),
      coverage: { ...clone(cached.coverage), cached: true },
    };
  }

  const now = Date.now();
  const skipped = [];
  const active = [];
  for (const source of sources) {
    const until = sourceCooldowns.get(source) ?? 0;
    if (until > now) {
      skipped.push({ source, reason: "cooling down", remainingMs: until - now });
    } else {
      active.push(source);
    }
  }

  const settled = await Promise.allSettled(
    active.map(async (source) => {
      let apiKey = "";
      if (typeof options.credential === "function") {
        try {
          apiKey = String((await options.credential(source)) ?? "");
        } catch {
          apiKey = "";
        }
      }
      const sourceTimeoutMs = source === "s2" && !apiKey
        ? Math.min(timeoutMs, S2_KEYLESS_TIMEOUT_MS)
        : timeoutMs;
      const rows = await withTimeout(
        Promise.resolve(runSource(source, query, apiKey ? { apiKey } : undefined)),
        sourceTimeoutMs,
      );
      const weight = source === "s2" && !apiKey ? S2_KEYLESS_WEIGHT : undefined;
      return { source, rows: Array.isArray(rows) ? rows : [], ...(weight !== undefined ? { weight } : {}) };
    }),
  );

  const groups = [];
  const failures = [];
  settled.forEach((result, index) => {
    const source = active[index];
    if (result.status === "fulfilled") {
      groups.push(result.value);
    } else {
      const message = result.reason?.message ?? String(result.reason);
      failures.push({ source, error: message });
      const cooldown = cooldownMsFor(result.reason);
      if (cooldown > 0) sourceCooldowns.set(source, Date.now() + cooldown);
    }
  });

  const coverage = { queried: active, failed: failures, skipped, cached: false };
  if (groups.length === 0) {
    const details = [
      ...failures.map((entry) => `${entry.source}: ${entry.error}`),
      ...skipped.map((entry) => `${entry.source}: cooling down ${Math.ceil(entry.remainingMs / 1000)}s`),
    ];
    throw new Error(`all scholar sources failed or unavailable (${details.join("; ")})`);
  }

  const merged = mergeScholarRows(groups);
  const filtered = filterScholarYears(merged, yearFrom, yearTo);
  const rows = rankScholarRows(filtered, sort).slice(0, maxResults);
  if (rows.length > 0) {
    scholarCache.set(key, { at: Date.now(), sources: clone(rows), coverage: clone(coverage) });
    if (scholarCache.size > CACHE_MAX) {
      const oldest = scholarCache.keys().next().value;
      scholarCache.delete(oldest);
    }
  }
  return { sources: rows, coverage };
}

/** Backward-compatible wrapper: callers that only need the rows. */
export async function runScholarSearch(query, options = {}) {
  return (await runScholarSearchDetailed(query, options)).sources;
}
