// Pure scholarly-source metadata shared by the server, the client preview and tests.
// (lib/scholar_meta.js is the metadata normalizer for papers; this module only
// holds the source/sort lists used by tool descriptions and the preview.)
export const SCHOLAR_SOURCES = Object.freeze(["openalex", "crossref", "arxiv", "s2", "pubmed", "europepmc"]);
export const SCHOLAR_CORE_SOURCES = Object.freeze(["openalex", "crossref", "arxiv", "s2"]);
export const SCHOLAR_BIOMEDICAL_SOURCES = Object.freeze(["pubmed", "europepmc"]);
export const SCHOLAR_EXTRA_SOURCES = Object.freeze(["doaj", "chinaxiv", "openaire"]);
export const SCHOLAR_ALL_SOURCES = Object.freeze([...SCHOLAR_SOURCES, ...SCHOLAR_EXTRA_SOURCES]);
export const DEFAULT_SCHOLAR_SOURCES = Object.freeze([...SCHOLAR_SOURCES]);
export const SCHOLAR_SORTS = Object.freeze(["relevance", "citations", "year", "influence"]);
export const SCHOLAR_DEFAULT_MAX_RESULTS = 10;
export const SCHOLAR_MAX_RESULTS = 20;
export const SCHOLAR_SOURCE_TIMEOUT_MS = 12_000;
