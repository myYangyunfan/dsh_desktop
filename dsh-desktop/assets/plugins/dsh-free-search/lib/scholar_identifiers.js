// Whole-input identifier recognition for the scholarly engines.
//
// Design rule: only a complete identifier counts. A DOI buried in a sentence is
// not a lookup request - extracting it would answer a different question than
// the one asked, and the first matching string in a paragraph is not reliably
// the one the user meant.
//
// Every helper returns `null` for "not an identifier" and never throws. A
// malformed string in a search box is a non-match, not an error: a throw here
// would turn a keyword search into a failed request for the whole engine.

// arXiv ids: both the old archive-number form (hep-th/9901001) and the modern
// YYMM.NNNN form, each with an optional version suffix.
const ARXIV_ID = /^(?:[a-z-]+(?:\.[a-z]{2})?\/\d{7}|\d{4}\.\d{4,5})(?:v[1-9]\d*)?$/i;

// DOI: 10.<registrant>/<suffix>, suffix non-empty and without whitespace.
const DOI = /^10\.\d{4,9}\/\S+$/i;

const DOI_HOSTS = new Set(["doi.org", "dx.doi.org", "www.doi.org"]);
const ARXIV_HOSTS = new Set(["arxiv.org", "www.arxiv.org", "export.arxiv.org", "m.arxiv.org"]);

/**
 * The identifier part of a resolver URL, or null.
 *
 * Returns null - not an exception - when the path is not valid percent-encoding.
 * `decodeURIComponent` throws on input like "10.1000%ZZ", and letting that
 * escape would make a typo in a search box fail the entire engine call.
 */
function resolverPath(text, hosts) {
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!hosts.has(url.hostname.toLowerCase())) return null;
  if (url.username || url.password || url.port) return null;
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    return null;
  }
}

/** Is this string a DOI, possibly written as a doi.org URL or with a `doi:` prefix? */
export function doiIdentifier(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (text === "") return null;

  const path = resolverPath(text, DOI_HOSTS);
  const value = path === null ? text.replace(/^doi:\s*/i, "") : path;
  return DOI.test(value) ? value.toLowerCase() : null;
}

/** Is this string an arXiv id, possibly written as an arxiv.org URL or an arXiv DOI? */
export function arxivIdentifier(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (text === "") return null;

  const path = resolverPath(text, ARXIV_HOSTS);
  let value = path === null
    ? text.replace(/^arxiv:\s*/i, "")
    : path.replace(/^(?:abs|pdf|html|format)\//i, "").replace(/\.pdf$/i, "");

  // arXiv registers DOIs as 10.48550/arXiv.<id>; accept that spelling too.
  if (path === null) {
    const doi = doiIdentifier(text);
    if (doi !== null && doi.startsWith("10.48550/arxiv.")) value = doi.slice("10.48550/arxiv.".length);
  }

  return ARXIV_ID.test(value) ? value.toLowerCase() : null;
}

/** Strip a version suffix so `2401.12345v3` and `2401.12345` compare equal. */
export function withoutArxivVersion(id) {
  return String(id ?? "").replace(/v[0-9]+$/i, "");
}
