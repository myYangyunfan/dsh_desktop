// Open-access full-text resolution and extraction for scholar_fulltext.
//
// Resolution is metadata-only: OpenAlex and Europe PMC supply the OA links.
// Fetching is injected (`fetchText`) so the plugin and the MCP server share the
// same logic without importing the host's fetch stack. PDFs are never parsed
// here: when the fetch layer cannot turn one into text, the PDF link is
// returned with a note instead.
import { httpsJson, htmlToText } from "./fetch_upstream.js";
import { extractMainHtml } from "./html_extract.js";
import { cleanDoi, cleanOaUrl, extractCodeUrl, isPreprintVenue, openAlexAbstract } from "./scholar_meta.js";
import { arxivIdentifier, withoutArxivVersion } from "./scholar_identifiers.js";
import { ENGINES } from "./domain_engines.js";
import { spawnSync } from "node:child_process";
import http from "node:http";
import https from "node:https";
import { createNetGuard } from "./net_guard.js";

const UA = { "User-Agent": "dsh-free-search/1.0 (plugin)", Accept: "application/json" };
const DEFAULT_MAX_CHARS = 12_000;
const MAX_MAX_CHARS = 30_000;
const MIN_MAX_CHARS = 1_000;

async function getJson(url, { openAlexApiKey = "" } = {}) {
  const headers = openAlexApiKey && /^https:\/\/api\.openalex\.org\//i.test(url)
    ? { ...UA, Authorization: `Bearer ${openAlexApiKey}` }
    : UA;
  const response = await httpsJson("GET", url, { headers, timeoutMs: 20_000 });
  if (response.status !== 200) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return JSON.parse(response.text);
}

/** Europe PMC fullTextXML is slower than the JSON API: one retry, 15 s each. */
async function fetchXmlDefault(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await httpsJson("GET", url, {
        headers: { ...UA, Accept: "application/xml" },
        timeoutMs: 15_000,
      });
      if (response.status === 200 && String(response.text).trim()) {
        return { text: response.text, statusCode: response.status, url };
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error("fetch failed");
}

const MAX_PDF_BYTES = 25 * 1024 * 1024;
let pdftotextChecked = false;
let pdftotextAvailable = false;

/** Optional local poppler binary. No dependency: users without it still get the PDF link. */
export function hasPdftotext() {
  if (pdftotextChecked) return pdftotextAvailable;
  pdftotextChecked = true;
  const probe = spawnSync("pdftotext", ["-v"], { encoding: "utf8", timeout: 5_000 });
  pdftotextAvailable = probe.error === undefined;
  return pdftotextAvailable;
}

const defaultGuard = createNetGuard({ allowedCidrs: [] });

export async function downloadBinary(rawUrl, redirects = 0, { allowedCidrs, guard: existingGuard } = {}) {
  if (redirects > 4) throw new Error("too many PDF redirects");
  const guard = existingGuard ?? (Array.isArray(allowedCidrs) && allowedCidrs.length > 0
    ? createNetGuard({ allowedCidrs })
    : defaultGuard);
  // #231：校验和建连统一交给 net_guard（同一套 safe lookup + 代理预检 + 每跳重定向校验），
  // 直连时 lookup 就是建连时解析的地址，代理时先过 checkHost 再开隧道。
  const routed = await guard.route(rawUrl);
  const { target: parsed, port, agent, lookup } = routed;
  const transport = parsed.protocol === "http:" ? http : https;
  return new Promise((resolve, reject) => {
    const request = transport.get({
      hostname: parsed.hostname,
      port,
      path: parsed.pathname + parsed.search,
      headers: { ...UA, Accept: "application/pdf" },
      ...(agent ? { agent } : { lookup }),
    }, (response) => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        downloadBinary(new URL(response.headers.location, rawUrl).href, redirects + 1, { guard }).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`HTTP ${response.statusCode}`));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_PDF_BYTES) {
          request.destroy(new Error("PDF is too large"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
    });
    request.on("error", reject);
    request.setTimeout(20_000, () => request.destroy(new Error("PDF download timed out")));
  });
}

async function fetchPdfDefault(url, { allowedCidrs } = {}) {
  if (!hasPdftotext()) throw new Error("pdftotext is not installed");
  const buffer = await downloadBinary(url, 0, { allowedCidrs });
  const result = spawnSync("pdftotext", ["-", "-"], {
    input: buffer,
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 50 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pdftotext exited with ${result.status}`);
  return { text: result.stdout, statusCode: 200, url };
}

function isPdfUrl(value) {
  try {
    const url = new URL(String(value));
    return /\.pdf$/i.test(url.pathname) || /\/pdf\//i.test(url.pathname) || /(?:^|[?&])pdf=/i.test(url.search);
  } catch {
    return /\.pdf(?:[?#]|$)/i.test(String(value));
  }
}

function europePmcLinks(result) {
  const list = Array.isArray(result?.fullTextUrlList?.fullTextUrl)
    ? result.fullTextUrlList.fullTextUrl
    : result?.fullTextUrlList?.fullTextUrl
      ? [result.fullTextUrlList.fullTextUrl]
      : [];
  const open = /^Y$/i.test(String(result?.isOpenAccess || ""))
    || list.some((entry) => /open|free/i.test(String(entry?.availability || "")));
  if (!open) return {};
  const pdf = list.find((entry) => /pdf/i.test(`${entry?.documentStyle || ""} ${entry?.url || ""}`));
  const html = list.find((entry) => /html|xml/i.test(String(entry?.documentStyle || "")));
  return {
    pdfUrl: cleanOaUrl(pdf?.url),
    fullTextUrl: cleanOaUrl(html?.url) || (result?.pmcid ? `https://europepmc.org/articles/${result.pmcid}` : ""),
    xmlUrl: result?.pmcid ? `https://www.ebi.ac.uk/europepmc/webservices/rest/${result.pmcid}/fullTextXML` : "",
  };
}

const bibtexCache = new Map();
const BIBTEX_CACHE_MAX = 100;

/** Best-effort native BibTeX lookup from Crossref (`Accept: application/x-bibtex`). */
export async function fetchCrossrefBibtex(doi, { fetchFn = fetch, timeoutMs = 4000 } = {}) {
  const clean = cleanDoi(doi);
  if (!clean) return "";
  if (bibtexCache.has(clean)) return bibtexCache.get(clean);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const response = await fetchFn(`https://api.crossref.org/works/${encodeURIComponent(clean)}/transform/application/x-bibtex`, {
      headers: { ...UA, Accept: "application/x-bibtex" },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!response?.ok) return "";
    const text = String(await response.text()).trim();
    if (!text.startsWith("@")) return "";
    const capped = text.slice(0, 2000);
    bibtexCache.set(clean, capped);
    if (bibtexCache.size > BIBTEX_CACHE_MAX) {
      bibtexCache.delete(bibtexCache.keys().next().value);
    }
    return capped;
  } catch {
    return "";
  }
}

function arxivIdFromResolution(resolution) {
  const candidates = [
    resolution?.arxivId,
    resolution?.arxivUrl,
    resolution?.pdfUrl,
    resolution?.fullTextUrl,
    resolution?.landingUrl,
    resolution?.url,
    resolution?.doi,
  ];
  for (const raw of candidates) {
    const parsed = arxivIdentifier(String(raw ?? "").trim());
    if (parsed) return withoutArxivVersion(parsed);
  }
  return "";
}

/**
 * Resolve a DOI through OpenAlex and Europe PMC. Both are best-effort: one may
 * fail or have no OA copy, the other can still answer.
 */
export async function resolveDoiFullText(doi, { getJsonFn = getJson, openAlexApiKey = "", includeBibtex = false, fetchBibtexFn = fetchCrossrefBibtex } = {}) {
  const clean = cleanDoi(doi);
  if (!clean) throw new Error(`not a DOI: ${doi}`);
  const encoded = encodeURIComponent(clean).replace(/%2F/gi, "/");
  let work = null;
  let epmc = null;
  const failures = [];
  try {
    work = await getJsonFn(`https://api.openalex.org/works/https://doi.org/${encoded}`, { openAlexApiKey });
  } catch (error) {
    failures.push(`openalex: ${error?.message ?? String(error)}`);
  }
  try {
    const search = await getJsonFn(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%22${encodeURIComponent(clean)}%22&format=json&resultType=core&pageSize=1`);
    epmc = search?.resultList?.result?.[0] ?? null;
  } catch (error) {
    failures.push(`europepmc: ${error?.message ?? String(error)}`);
  }
  if (!work && !epmc) {
    throw new Error(`no metadata found for DOI ${clean}${failures.length ? ` (${failures.join("; ")})` : ""}`);
  }

  const best = work?.best_oa_location;
  const primary = work?.primary_location;
  const openAlexPdf = cleanOaUrl(best?.pdf_url);
  const openAlexFull = cleanOaUrl(best?.landing_page_url || primary?.landing_page_url);
  const epmcLinks = europePmcLinks(epmc);
  const pdfUrl = openAlexPdf || epmcLinks.pdfUrl || "";
  const fullTextUrl = epmcLinks.fullTextUrl || openAlexFull || "";
  const venue = String(primary?.source?.display_name ?? "").trim();
  const abstract = openAlexAbstract(work?.abstract_inverted_index) || String(epmc?.abstractText ?? "");
  const codeUrl = extractCodeUrl(abstract);
  const isPreprint =
    String(work?.type ?? "").toLowerCase() === "preprint"
    || String(primary?.source?.type ?? "").toLowerCase() === "repository"
    || isPreprintVenue(venue);
  const status = work?.is_retracted === true ? "retracted" : (!isPreprint && venue ? "published" : isPreprint ? "preprint" : "");
  const arxivRaw = arxivIdentifier(String(work?.ids?.arxiv || openAlexPdf || openAlexFull || clean));
  const arxivId = arxivRaw ? withoutArxivVersion(arxivRaw) : "";
  const bibtex = includeBibtex ? await fetchBibtexFn(clean) : "";
  return {
    title: epmc?.title || work?.display_name || "",
    doi: clean,
    url: `https://doi.org/${clean}`,
    pdfUrl,
    fullTextUrl,
    landingUrl: openAlexFull || "",
    xmlUrl: epmcLinks.xmlUrl || "",
    oaUrl: pdfUrl || fullTextUrl,
    source: [work ? "openalex" : "", epmc ? "europepmc" : ""].filter(Boolean).join("+"),
    ...(status ? { status } : {}),
    ...(codeUrl ? { codeUrl } : {}),
    ...(arxivId ? { arxivId, arxivUrl: `https://arxiv.org/abs/${arxivId}` } : {}),
    ...(bibtex ? { bibtex } : {}),
  };
}

/** A direct URL is already the target; only classify it as PDF or HTML. */
export function resolveUrlFullText(value) {
  const url = cleanOaUrl(value);
  if (!url) throw new Error(`url must be an http(s) link: ${value}`);
  const kind = isPdfUrl(url) ? "pdf" : "html";
  return {
    title: "",
    doi: "",
    url,
    pdfUrl: kind === "pdf" ? url : "",
    fullTextUrl: kind === "html" ? url : "",
    oaUrl: url,
    source: "direct",
  };
}

/** Search scholar and resolve the first hit that has a DOI or an OA link. */
export async function resolveQueryFullText(query, options = {}) {
  const searchScholar = options.searchScholar
    ?? ((value) => ENGINES.scholar.run(value, { maxResults: 5 }));
  const rows = await searchScholar(query);
  const row = (Array.isArray(rows) ? rows : []).find((entry) => entry?.doi || entry?.fullTextUrl || entry?.pdfUrl);
  if (!row) throw new Error(`no scholarly result with an open-access link for "${query}"`);
  if (row.doi) {
    const resolved = await resolveDoiFullText(row.doi, options);
    return {
      ...resolved,
      title: resolved.title || row.title || "",
      source: `scholar+${resolved.source}`,
    };
  }
  return {
    title: row.title || "",
    doi: "",
    url: row.url || "",
    pdfUrl: cleanOaUrl(row.pdfUrl),
    fullTextUrl: cleanOaUrl(row.fullTextUrl),
    landingUrl: cleanOaUrl(row.url),
    oaUrl: cleanOaUrl(row.oaUrl),
    source: "scholar",
  };
}

/**
 * Pick the best text target: JATS XML → arXiv official HTML → ar5iv HTML → other HTML → PDF.
 * Keeping HTML ahead of dual-column PDFs preserves math/tables and saves tokens.
 */
export function pickFullTextTargets(resolution) {
  const targets = [];
  const push = (value, kindHint) => {
    const url = cleanOaUrl(value);
    if (!url || targets.some((target) => target.url === url)) return;
    targets.push({ kind: kindHint || (isPdfUrl(url) ? "pdf" : "html"), url });
  };
  push(resolution?.xmlUrl, "xml");
  const arxivId = arxivIdFromResolution(resolution);
  if (arxivId) {
    push(`https://arxiv.org/html/${arxivId}`, "html");
    push(`https://ar5iv.labs.arxiv.org/html/${arxivId}`, "html");
  }
  push(resolution?.fullTextUrl);
  push(resolution?.landingUrl);
  push(resolution?.pdfUrl);
  push(resolution?.oaUrl);
  return targets;
}

export function pickFullTextTarget(resolution) {
  return pickFullTextTargets(resolution)[0] ?? null;
}

/** JATS XML: drop front matter and the reference list, then flatten the body. */
export function jatsToText(xml) {
  const source = String(xml ?? "");
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(source)?.[1] ?? source;
  return htmlToText(
    body
      .replace(/<ref-list\b[\s\S]*?<\/ref-list>/gi, " ")
      .replace(/<back\b[\s\S]*?<\/back>/gi, " "),
  );
}

function stripPublisherChrome(text) {
  return text
    .replace(/^(?:\s*(?:Loading metrics|Open Access|Peer-reviewed|Research Article|Check for updates|Article)\s*)+/i, "")
    .trim();
}

export function extractScholarText(raw, kind) {
  const text = String(raw ?? "");
  if (!text) return "";
  if (kind === "xml" || /<article-meta\b|<article\b[^>]*\barticle-type=|<front\b[^>]*>|<ref-list\b/i.test(text)) return jatsToText(text);
  if (kind === "html") {
    const extracted = extractMainHtml(text);
    return stripPublisherChrome(htmlToText(extracted || text));
  }
  return text;
}

function clampMaxChars(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_CHARS;
  return Math.min(Math.max(Math.floor(n), MIN_MAX_CHARS), MAX_MAX_CHARS);
}

async function resolveInput(input, options) {
  if (input?.url) return resolveUrlFullText(input.url);
  if (input?.doi) return resolveDoiFullText(input.doi, options);
  if (input?.query) return resolveQueryFullText(input.query, options);
  throw new Error("one of doi, url or query is required");
}

/**
 * Main entry: resolve, fetch, extract, cap.
 * `fetchText(url)` must return `{ text, statusCode?, url? }`.
 */
export async function runScholarFulltext(input = {}, options = {}) {
  const resolution = await resolveInput(input, options);
  const maxChars = clampMaxChars(input.maxChars ?? options.maxChars);
  const targets = pickFullTextTargets(resolution).slice(0, 5);
  const first = targets[0] ?? null;
  const base = {
    title: resolution.title || "",
    doi: resolution.doi || "",
    url: resolution.url || "",
    pdfUrl: resolution.pdfUrl || "",
    fullTextUrl: resolution.fullTextUrl || "",
    oaUrl: resolution.oaUrl || "",
    source: resolution.source || "",
    kind: first?.kind ?? "none",
    fulltextKind: "abstract-only",
    statusCode: 0,
    text: "",
    truncated: false,
    note: "",
    ...(resolution.status ? { status: resolution.status } : {}),
    ...(resolution.bibtex ? { bibtex: resolution.bibtex } : {}),
    ...(resolution.codeUrl ? { codeUrl: resolution.codeUrl } : {}),
    ...(resolution.arxivId ? { arxivId: resolution.arxivId } : {}),
  };
  if (!first) {
    return {
      ...base,
      note: "No open-access full text found; try web_fetch on the DOI or the publisher page.",
    };
  }
  if (typeof options.fetchText !== "function" && typeof options.fetchXml !== "function" && typeof options.fetchPdfText !== "function" && !hasPdftotext()) {
    return { ...base, note: "No fetch layer available; open the link directly." };
  }

  const finish = (candidate, note) => {
    const text = candidate.text;
    const truncated = text.length > maxChars;
    const fulltextKind = candidate.target.kind === "pdf" ? "pdf" : "html";
    return {
      ...base,
      kind: candidate.target.kind,
      fulltextKind,
      statusCode: candidate.fetched?.statusCode ?? 0,
      text: truncated ? text.slice(0, maxChars) : text,
      truncated,
      note: truncated ? `truncated to ${maxChars} chars` : note,
    };
  };

  const fetchPdf = options.fetchPdfText ?? ((url) => fetchPdfDefault(url, { allowedCidrs: options.allowedCidrs }));
  let best = null;
  let lastError = "";
  for (const target of targets) {
    const fetchers = target.kind === "xml"
      ? [options.fetchXml ?? fetchXmlDefault]
      : target.kind === "pdf"
        ? [fetchPdf, options.fetchText]
        : [options.fetchText];
    for (const fetcher of fetchers) {
      if (typeof fetcher !== "function") {
        lastError = "no fetch layer for this target";
        continue;
      }
      let fetched;
      try {
        fetched = await fetcher(target.url);
      } catch (error) {
        lastError = error?.message ?? String(error);
        continue;
      }
      const text = extractScholarText(String(fetched?.text ?? ""), target.kind);
      const candidate = { target, text, fetched };
      if (text.trim().length >= 200) return finish(candidate, "");
      if (!best || text.length > best.text.length) best = candidate;
    }
  }
  if (best && best.text.trim()) {
    return finish(best, `Only ${best.text.trim().length} chars extracted; the page may be a redirect or paywall.`);
  }
  return {
    ...base,
    kind: first.kind,
    statusCode: best?.fetched?.statusCode ?? 0,
    note: lastError
      ? `Fetch failed: ${lastError}; open the link directly.`
      : first.kind === "pdf"
        ? "PDF text was not extractable; open the PDF link directly."
        : "The page returned no readable text; open the link directly.",
  };
}
