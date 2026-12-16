// Shared metadata normalisation for scholarly results.
//
// domain_search used to return only url/title/snippet/publishedAt, which made
// every academic source look the same and threw away authors, venue, DOI and
// citation counts that the APIs already return. These helpers keep one shape
// across the nine academic adapters and are deliberately pure, so the mapping
// tests do not need the network.
const MAX_AUTHORS = 6;
const MAX_AUTHOR = 80;
const MAX_VENUE = 120;
const MAX_DOI = 200;
const MAX_OA_URL = 500;
const MAX_TAG = 260;

/** Trim, collapse whitespace and cap a display name. Empty values are dropped. */
export function cleanAuthors(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const entry of value) {
    const raw = typeof entry === "string" ? entry : entry?.name ?? entry?.text ?? "";
    const name = String(raw).replace(/\s+/g, " ").trim().replace(/[;,]+$/, "");
    if (!name) continue;
    const capped = name.slice(0, MAX_AUTHOR);
    const key = capped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(capped);
    if (out.length >= MAX_AUTHORS) break;
  }
  return out;
}

/** Venue names are display text, not identifiers: one line and a hard cap. */
export function cleanVenue(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_VENUE) : "";
}

/**
 * DOIs arrive as `10.x/y`, `doi:10.x/y` or `https://doi.org/10.x/y`.
 * Store the bare form; anything that is not a DOI-looking string is dropped
 * rather than copied into a field the model will trust.
 */
export function cleanDoi(value) {
  let text = String(value ?? "").trim();
  if (!text) return "";
  text = text
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
    .replace(/^doi:\s*/i, "")
    .replace(/^urn:doi:/i, "")
    .trim();
  try {
    text = decodeURIComponent(text);
  } catch {}
  if (!/^10\.\d{4,9}\/\S+$/.test(text)) return "";
  return text.slice(0, MAX_DOI);
}

/** Counts are non-negative integers; `null`, `"n/a"` and negatives are absent. */
export function cleanCitations(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
}

/** Only real http(s) links may become the open-access target. */
export function cleanOaUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.href.slice(0, MAX_OA_URL);
  } catch {
    return "";
  }
}

/** Assemble the optional block that `src()` spreads into a result. */
export function scholarMeta(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  const authors = cleanAuthors(input.authors);
  if (authors.length > 0) out.authors = authors;
  const venue = cleanVenue(input.venue);
  if (venue) out.venue = venue;
  const doi = cleanDoi(input.doi);
  if (doi) out.doi = doi;
  const citations = cleanCitations(input.citations);
  if (citations !== undefined) out.citations = citations;
  const oaUrl = cleanOaUrl(input.oaUrl);
  if (oaUrl) out.oaUrl = oaUrl;
  const pdfUrl = cleanOaUrl(input.pdfUrl);
  if (pdfUrl) out.pdfUrl = pdfUrl;
  const fullTextUrl = cleanOaUrl(input.fullTextUrl);
  if (fullTextUrl) out.fullTextUrl = fullTextUrl;
  if (Array.isArray(input.seenIn) && input.seenIn.length > 0) {
    const seen = [...new Set(input.seenIn.map((id) => String(id ?? "").trim()).filter(Boolean))].slice(0, 10);
    if (seen.length > 0) out.seenIn = seen;
  }
  return out;
}

/** One compact bracket for renderers: `[Authors · Venue · cited 12 · doi:… · OA: …]`. */
export function scholarTag(source) {
  if (!source || typeof source !== "object") return "";
  const parts = [];
  if (Array.isArray(source.authors) && source.authors.length > 0) {
    const shown = source.authors.slice(0, 3).join(", ");
    parts.push(source.authors.length > 3 ? `${shown} +${source.authors.length - 3}` : shown);
  }
  if (source.venue) parts.push(String(source.venue));
  if (typeof source.citations === "number" && Number.isFinite(source.citations)) {
    parts.push(`cited ${source.citations}`);
  }
  if (source.doi) parts.push(`doi:${source.doi}`);
  const bestOa = source.pdfUrl || source.fullTextUrl || source.oaUrl;
  if (bestOa) parts.push(`${source.pdfUrl ? "PDF" : "OA"}: ${bestOa}`);
  if (Array.isArray(source.seenIn) && source.seenIn.length > 1) {
    parts.push(`via ${source.seenIn.join(" + ")}`);
  }
  if (parts.length === 0) return "";
  const text = parts.join(" · ");
  // The cap covers the brackets too, so the rendered line cannot outgrow MAX_TAG.
  const budget = MAX_TAG - 3; // " [" + "]"
  return ` [${text.length > budget ? `${text.slice(0, budget - 1)}…` : text}]`;
}

/**
 * OpenAlex stores abstracts as `{ word: [positions] }`. Rebuild the text so the
 * snippet carries an actual excerpt instead of the old literal "abstract available".
 */
export function openAlexAbstract(index) {
  if (!index || typeof index !== "object" || Array.isArray(index)) return "";
  const words = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) {
      const i = Number(position);
      if (Number.isInteger(i) && i >= 0 && i < 2000) words[i] = word;
    }
  }
  return words.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}
