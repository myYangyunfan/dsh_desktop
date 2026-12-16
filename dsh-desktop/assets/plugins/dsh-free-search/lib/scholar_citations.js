// Citation graph for scholar_citations: OpenAlex first (keyless batch API),
// Semantic Scholar as a fallback when the OpenAlex work lookup fails.
import { httpsJson } from "./fetch_upstream.js";
import { cleanAuthors, cleanDoi, cleanOaUrl } from "./scholar_meta.js";
import { ENGINES } from "./domain_engines.js";

const UA = { "User-Agent": "dsh-free-search/1.0 (plugin)", Accept: "application/json" };
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;

async function getJson(url, headers = UA) {
  const response = await httpsJson("GET", url, { headers, timeoutMs: 20_000 });
  if (response.status !== 200) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return JSON.parse(response.text);
}

export function normalizeCitationDirection(value) {
  const id = String(value ?? "").trim().toLowerCase();
  return id === "references" || id === "citations" ? id : "both";
}

export function normalizeCitationLimit(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.floor(n), 1), MAX_LIMIT);
}

function openAlexId(value) {
  return String(value ?? "").replace(/^https?:\/\/openalex\.org\//i, "");
}

function mapOpenAlexWork(work) {
  const doi = cleanDoi(work?.doi);
  return {
    title: work?.display_name || doi || "Untitled",
    doi,
    year: work?.publication_year ? String(work.publication_year) : "",
    citations: Number.isFinite(work?.cited_by_count) ? work.cited_by_count : undefined,
    authors: cleanAuthors((work?.authorships || []).map((entry) => entry?.author?.display_name)),
    url: doi ? `https://doi.org/${doi}` : cleanOaUrl(work?.id) || "",
  };
}

async function openAlexReferences(work, limit, getJsonFn) {
  const ids = (Array.isArray(work?.referenced_works) ? work.referenced_works : [])
    .slice(0, limit)
    .map(openAlexId)
    .filter(Boolean);
  if (ids.length === 0) return [];
  const data = await getJsonFn(`https://api.openalex.org/works?filter=openalex_id:${ids.join("|")}&per-page=${Math.min(ids.length, 50)}&select=id,doi,display_name,publication_year,cited_by_count,authorships`);
  return (data?.results || []).map(mapOpenAlexWork);
}

async function openAlexCitations(work, limit, getJsonFn) {
  const id = openAlexId(work?.id);
  if (!id) return [];
  const data = await getJsonFn(`https://api.openalex.org/works?filter=cites:${id}&per-page=${limit}&sort=cited_by_count:desc&select=id,doi,display_name,publication_year,cited_by_count,authorships`);
  return (data?.results || []).map(mapOpenAlexWork);
}

function mapS2Work(entry) {
  const doi = cleanDoi(entry?.externalIds?.DOI);
  return {
    title: entry?.title || doi || "Untitled",
    doi,
    year: entry?.year ? String(entry.year) : "",
    citations: Number.isFinite(entry?.citationCount) ? entry.citationCount : undefined,
    authors: [],
    url: doi ? `https://doi.org/${doi}` : "",
  };
}

async function semanticScholarGraph(doi, direction, limit, getJsonFn, apiKey) {
  const headers = apiKey ? { ...UA, "x-api-key": apiKey } : UA;
  const fields = [
    "title",
    direction !== "citations" ? "references.title,references.year,references.externalIds,references.citationCount" : "",
    direction !== "references" ? "citations.title,citations.year,citations.externalIds,citations.citationCount" : "",
  ].filter(Boolean).join(",");
  const data = await getJsonFn(`https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=${fields}`, headers);
  return {
    title: data?.title || "",
    references: direction === "citations" ? [] : (data?.references || []).slice(0, limit).map(mapS2Work),
    citations: direction === "references" ? [] : (data?.citations || []).slice(0, limit).map(mapS2Work),
  };
}

async function resolveDoi(input, options) {
  const direct = cleanDoi(input?.doi);
  if (direct) return direct;
  if (!input?.query) throw new Error("one of doi or query is required");
  const searchScholar = options.searchScholar
    ?? ((value) => ENGINES.scholar.run(value, { maxResults: 5 }));
  const rows = await searchScholar(input.query);
  const row = (Array.isArray(rows) ? rows : []).find((entry) => entry?.doi);
  if (!row) throw new Error(`no result with a DOI for "${input.query}"`);
  return cleanDoi(row.doi);
}

export async function runScholarCitations(input = {}, options = {}) {
  const doi = await resolveDoi(input, options);
  const direction = normalizeCitationDirection(input.direction);
  const limit = normalizeCitationLimit(input.limit);
  const getJsonFn = options.getJsonFn ?? getJson;
  const base = {
    paper: { title: "", doi, url: `https://doi.org/${doi}`, citations: undefined },
    references: [],
    citations: [],
    source: "",
    note: "",
  };

  let work = null;
  try {
    work = await getJsonFn(`https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi).replace(/%2F/gi, "/")}`);
  } catch (error) {
    try {
      const s2 = await semanticScholarGraph(doi, direction, limit, getJsonFn, options.s2ApiKey);
      return {
        ...base,
        paper: { ...base.paper, title: s2.title },
        references: s2.references,
        citations: s2.citations,
        source: "semantic-scholar",
        note: `OpenAlex failed: ${error?.message ?? String(error)}`,
      };
    } catch (s2Error) {
      throw new Error(`no citation graph found for ${doi} (openalex: ${error?.message ?? error}; s2: ${s2Error?.message ?? s2Error})`);
    }
  }

  const paper = mapOpenAlexWork(work);
  const notes = [];
  if (direction !== "citations") {
    try {
      base.references = await openAlexReferences(work, limit, getJsonFn);
    } catch (error) {
      notes.push(`references failed: ${error?.message ?? String(error)}`);
    }
  }
  if (direction !== "references") {
    try {
      base.citations = await openAlexCitations(work, limit, getJsonFn);
    } catch (error) {
      notes.push(`citations failed: ${error?.message ?? String(error)}`);
    }
  }
  return {
    ...base,
    paper: { title: paper.title, doi, url: paper.url || base.paper.url, citations: paper.citations },
    source: "openalex",
    note: notes.join("; "),
  };
}
