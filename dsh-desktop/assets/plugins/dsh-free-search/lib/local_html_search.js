// Local HTML search engine (zero dependencies).
//
// Unlike `local_file_search.js` (line-oriented grep), this module:
//   1. Strips huge inline `data:` URIs so saved SingleFile pages (up to 20 MB) stay searchable.
//   2. Decodes declared HTML charset (UTF-8 / GBK / GB2312 / GB18030).
//   3. Removes <script>/<style>/<noscript>/<template>/<svg>, extracts title, headings, meta description,
//      and main body via `extractMainHtml` (falling back to stripped <body> when shorter than MIN_CHARS).
//   4. Tokenizes ASCII words + CJK unigrams/bigrams and indexes into SQLite FTS5 (`node:sqlite`)
//      stored outside the searched directory (`~/.cache/dsh-free-search/local-html-index.db`).
//   5. Ranks results with weighted BM25 (title 8x, headings 4x, description 2x, body 1x),
//      updates incrementally via (mtime_ms, size), prunes deleted files, and falls back to
//      pure-JS weighted BM25 if `node:sqlite` FTS5 is unavailable.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { extractMainHtml } from "./html_extract.js";

export const HTML_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const HTML_MAX_FILES = 10_000;
export const HTML_MAX_RESULTS = 50;
export const HTML_DEFAULT_MAX_RESULTS = 10;
export const HTML_EXTENSIONS = new Set([".html", ".htm", ".xhtml"]);

const IGNORED_DIRS = new Set([
  ".git", ".hg", ".svn", "node_modules", "dist", "build", "out", "coverage",
  ".next", ".nuxt", ".cache", ".turbo", ".venv", "venv", "__pycache__", ".idea", ".vscode",
]);
const SENSITIVE_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"]);

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
};

const BLOCK_TAG_RE = /<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|noscript|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)(?:\s[^>]*)?>/gi;
const NOISE_BLOCK_RE = /<(script|style|noscript|template|svg|iframe|canvas|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

function defaultIndexPath() {
  const base = process.env.LOCAL_HTML_INDEX_DIR || path.join(os.homedir(), ".cache", "dsh-free-search");
  return path.join(base, "local-html-index.db");
}

function expandHome(value) {
  const raw = String(value ?? "").trim();
  if (raw === "~") return os.homedir();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return path.join(os.homedir(), raw.slice(2));
  return raw;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function decodeEntities(text) {
  return String(text ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (full, entity) => {
    const lower = entity.toLowerCase();
    if (NAMED_ENTITIES[lower] !== undefined) return NAMED_ENTITIES[lower];
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return full;
  });
}

function stripInlineDataUris(html) {
  return String(html ?? "").replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]{256,}/gi, "data:removed");
}

function sniffCharset(buffer) {
  const head = buffer.subarray(0, 4096).toString("latin1");
  const m1 = head.match(/<meta\s+[^>]*charset\s*=\s*["']?\s*([a-z0-9_-]+)/i);
  const label = (m1?.[1] ?? "").toLowerCase();
  if (label === "gb2312" || label === "gbk" || label === "gb18030") return "gbk";
  if (label === "utf-16" || label === "utf-16le") return "utf-16le";
  if (label === "utf-16be") return "utf-16be";
  if (label === "iso-8859-1" || label === "latin1") return "windows-1252";
  return "utf-8";
}

export function decodeHtmlBuffer(buffer) {
  const charset = sniffCharset(buffer);
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return buffer.toString("utf8");
  }
}

function stripTagsToText(fragment) {
  return decodeEntities(
    String(fragment ?? "")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(NOISE_BLOCK_RE, " ")
      .replace(BLOCK_TAG_RE, "\n")
      // Drop inline tags without inserting spaces so cross-tag phrases stay searchable.
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t\f\r]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractMeta(html, pattern) {
  const m = html.match(pattern);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").trim() : "";
}

/**
 * Parse a raw HTML string into searchable structured fields.
 * Never throws; returns `{ title, headings, description, body }`.
 */
export function extractHtmlDocument(rawHtml) {
  const cleaned = stripInlineDataUris(String(rawHtml ?? ""));
  const titleMatch = cleaned.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  const title = titleMatch ? stripTagsToText(titleMatch[1]).replace(/\s+/g, " ").trim() : "";

  const description =
    extractMeta(cleaned, /<meta\s+[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["']([^"']+)["']/i) ||
    extractMeta(cleaned, /<meta\s+[^>]*content\s*=\s*["']([^"']+)["'][^>]*name\s*=\s*["']description["']/i) ||
    extractMeta(cleaned, /<meta\s+[^>]*property\s*=\s*["']og:description["'][^>]*content\s*=\s*["']([^"']+)["']/i);

  const headings = [];
  for (const m of cleaned.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi)) {
    const h = stripTagsToText(m[1]).replace(/\s+/g, " ").trim();
    if (h) headings.push(h);
    if (headings.length >= 40) break;
  }

  const noNoise = cleaned.replace(NOISE_BLOCK_RE, " ");
  const mainHtml = extractMainHtml(noNoise);
  const bodyMatch = !mainHtml ? noNoise.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i) : null;
  const body = stripTagsToText(mainHtml ?? bodyMatch?.[1] ?? noNoise);

  return {
    title,
    headings: headings.join(" · "),
    description,
    body,
  };
}

const CJK_RUN_RE = /[\u3400-\u9fff\uf900-\ufaff]+/g;
const WORD_OR_CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]+|[a-z0-9]+/gi;

/**
 * Hybrid tokenizer for FTS5 and JS BM25.
 * - For indexing (`mode = "index"`): ASCII words + CJK unigrams + overlapping CJK bigrams.
 * - For queries (`mode = "query"`): ASCII words + CJK bigrams (or unigram if length === 1).
 */
export function tokenizeText(text, mode = "index") {
  const tokens = [];
  const raw = String(text ?? "").normalize("NFKC").toLowerCase();
  for (const match of raw.matchAll(WORD_OR_CJK_RE)) {
    const seg = match[0];
    if (CJK_RUN_RE.test(seg)) {
      CJK_RUN_RE.lastIndex = 0;
      const chars = [...seg];
      if (mode === "query") {
        if (chars.length === 1) {
          tokens.push(chars[0]);
        } else {
          for (let i = 0; i < chars.length - 1; i += 1) tokens.push(chars[i] + chars[i + 1]);
        }
      } else {
        for (const ch of chars) tokens.push(ch);
        for (let i = 0; i < chars.length - 1; i += 1) tokens.push(chars[i] + chars[i + 1]);
      }
    } else {
      tokens.push(seg);
    }
  }
  return tokens;
}

function buildFtsQuery(query) {
  const unique = [...new Set(tokenizeText(query, "query"))].filter(Boolean);
  if (unique.length === 0) return "";
  return unique.map((t) => `"${t.replace(/"/g, "")}"`).join(" AND ");
}

function buildSnippet(body, query, maxLen = 200) {
  const clean = String(body ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  const terms = [...new Set(
    String(query ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\u3400-\u9fff\uf900-\ufaff]+|[a-z0-9]+/gi) ?? [],
  )];

  // Pick the first occurrence of the longest matching term as window center.
  let bestPos = -1;
  const sorted = terms.sort((a, b) => b.length - a.length);
  for (const term of sorted) {
    const idx = lower.indexOf(term);
    if (idx >= 0) {
      bestPos = idx;
      break;
    }
  }
  if (bestPos < 0) return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
  const start = Math.max(0, bestPos - Math.floor(maxLen * 0.35));
  const end = Math.min(clean.length, start + maxLen);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function isSensitive(name) {
  const lower = name.toLowerCase();
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  return SENSITIVE_EXTENSIONS.has(path.extname(lower));
}

async function listHtmlFiles(root, maxFiles = HTML_MAX_FILES, signal) {
  const stat = await fs.stat(root);
  if (stat.isFile()) {
    const ext = path.extname(root).toLowerCase();
    return HTML_EXTENSIONS.has(ext) && stat.size <= HTML_MAX_FILE_BYTES
      ? [{ absPath: root, relPath: path.basename(root), rootDir: path.dirname(root), mtimeMs: stat.mtimeMs, size: stat.size }]
      : [];
  }
  const files = [];
  const walk = async (dir) => {
    if (files.length >= maxFiles) return;
    if (signal?.aborted) throw new Error("search aborted");
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (signal?.aborted) throw new Error("search aborted");
      const name = entry.name;
      if (name.startsWith(".") || entry.isSymbolicLink()) continue;
      const absPath = path.join(dir, name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name.toLowerCase())) continue;
        await walk(absPath);
      } else if (entry.isFile()) {
        if (isSensitive(name)) continue;
        if (!HTML_EXTENSIONS.has(path.extname(name).toLowerCase())) continue;
        let fst;
        try {
          fst = await fs.stat(absPath);
        } catch {
          continue;
        }
        if (!fst.isFile() || fst.size > HTML_MAX_FILE_BYTES) continue;
        files.push({
          absPath,
          relPath: path.relative(root, absPath).split(path.sep).join("/"),
          rootDir: root,
          mtimeMs: fst.mtimeMs,
          size: fst.size,
        });
      }
    }
  };
  await walk(root);
  return files;
}

let sqliteCtor;
function getDatabaseSync() {
  if (sqliteCtor !== undefined) return sqliteCtor;
  try {
    const req = createRequire(import.meta.url);
    const mod = req("node:sqlite");
    const probe = new mod.DatabaseSync(":memory:");
    probe.exec("CREATE VIRTUAL TABLE _probe USING fts5(a)");
    probe.close();
    sqliteCtor = mod.DatabaseSync;
  } catch {
    sqliteCtor = null;
  }
  return sqliteCtor;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS docs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      root TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      mtime_ms REAL NOT NULL,
      size INTEGER NOT NULL,
      title TEXT NOT NULL,
      headings TEXT NOT NULL,
      description TEXT NOT NULL,
      body TEXT NOT NULL,
      UNIQUE(root, rel_path)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
      title_tok,
      headings_tok,
      desc_tok,
      body_tok
    );
  `);
}

function fallbackBm25Search(docs, query, maxResults) {
  const qTokens = [...new Set(tokenizeText(query, "query"))];
  if (qTokens.length === 0 || docs.length === 0) return [];
  const k1 = 1.5;
  const b = 0.75;
  const weights = [
    ["title", 8],
    ["headings", 4],
    ["description", 2],
    ["body", 1],
  ];

  const tokenized = docs.map((d) => {
    const fieldTokens = {};
    let totalLen = 0;
    for (const [field, w] of weights) {
      const toks = tokenizeText(d[field], "index");
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      fieldTokens[field] = { tf, w };
      totalLen += toks.length * w;
    }
    return { doc: d, fieldTokens, len: Math.max(1, totalLen) };
  });
  const avgLen = tokenized.reduce((s, x) => s + x.len, 0) / tokenized.length;

  const scored = [];
  for (const item of tokenized) {
    let matchedAll = true;
    let score = 0;
    for (const qt of qTokens) {
      let tfWeighted = 0;
      let df = 0;
      for (const cand of tokenized) {
        if (weights.some(([f]) => (cand.fieldTokens[f].tf.get(qt) ?? 0) > 0)) df += 1;
      }
      for (const [f, w] of weights) {
        tfWeighted += (item.fieldTokens[f].tf.get(qt) ?? 0) * w;
      }
      if (tfWeighted === 0) {
        matchedAll = false;
        break;
      }
      const idf = Math.log((tokenized.length - df + 0.5) / (df + 0.5) + 1);
      score += idf * ((tfWeighted * (k1 + 1)) / (tfWeighted + k1 * (1 - b + (b * item.len) / avgLen)));
    }
    if (matchedAll) scored.push({ doc: item.doc, score: Number(score.toFixed(4)) });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxResults);
}

/**
 * Search local HTML files like a search engine (incremental SQLite FTS5 + weighted BM25).
 * @param {{ query: string, path?: string, maxResults?: number, indexPath?: string, forceFallback?: boolean, signal?: AbortSignal }} args
 */
export async function searchLocalHtml(args = {}) {
  const query = String(args.query ?? "").trim();
  if (!query) throw new Error("query is required");
  if (args.signal?.aborted) throw new Error("search aborted");

  const rawPath = typeof args.path === "string" && args.path.trim() !== "" ? expandHome(args.path) : process.cwd();
  let root;
  try {
    root = await fs.realpath(path.resolve(rawPath));
  } catch {
    throw new Error(`path not found: ${rawPath}`);
  }
  const rootStat = await fs.stat(root);
  const rootDir = rootStat.isFile() ? path.dirname(root) : root;
  const maxResults = clampInt(args.maxResults, 1, HTML_MAX_RESULTS, HTML_DEFAULT_MAX_RESULTS);

  const files = await listHtmlFiles(root, HTML_MAX_FILES, args.signal);
  const DatabaseSync = args.forceFallback ? null : getDatabaseSync();

  if (!DatabaseSync) {
    const docs = [];
    for (const f of files) {
      if (args.signal?.aborted) throw new Error("search aborted");
      let buf;
      try {
        buf = await fs.readFile(f.absPath);
      } catch {
        continue;
      }
      const parsed = extractHtmlDocument(decodeHtmlBuffer(buf));
      docs.push({ relPath: f.relPath, ...parsed });
    }
    const hits = fallbackBm25Search(docs, query, maxResults);
    return {
      backend: "js-bm25",
      root: rootDir,
      query,
      filesTotal: files.length,
      filesIndexed: docs.length,
      filesReused: 0,
      filesRemoved: 0,
      results: hits.map(({ doc, score }) => ({
        path: doc.relPath,
        title: doc.title || doc.relPath,
        score,
        snippet: buildSnippet(doc.body || doc.description || doc.headings, query),
      })),
    };
  }

  const indexPath = args.indexPath === ":memory:" ? ":memory:" : args.indexPath ? path.resolve(args.indexPath) : defaultIndexPath();
  if (indexPath !== ":memory:") {
    await fs.mkdir(path.dirname(indexPath), { recursive: true });
  }

  const db = new DatabaseSync(indexPath);
  try {
    initSchema(db);
    const existingRows = db.prepare("SELECT id, rel_path, mtime_ms, size FROM docs WHERE root = ?").all(rootDir);
    const existingMap = new Map(existingRows.map((r) => [r.rel_path, r]));
    const livePaths = new Set(files.map((f) => f.relPath));

    let filesRemoved = 0;
    const delDoc = db.prepare("DELETE FROM docs WHERE id = ?");
    const delFts = db.prepare("DELETE FROM docs_fts WHERE rowid = ?");
    for (const row of existingRows) {
      if (!livePaths.has(row.rel_path)) {
        delDoc.run(row.id);
        delFts.run(row.id);
        filesRemoved += 1;
      }
    }

    const insDoc = db.prepare(
      "INSERT INTO docs(root, rel_path, mtime_ms, size, title, headings, description, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const updDoc = db.prepare(
      "UPDATE docs SET mtime_ms = ?, size = ?, title = ?, headings = ?, description = ?, body = ? WHERE id = ?",
    );
    const insFts = db.prepare(
      "INSERT INTO docs_fts(rowid, title_tok, headings_tok, desc_tok, body_tok) VALUES (?, ?, ?, ?, ?)",
    );

    let filesIndexed = 0;
    let filesReused = 0;
    for (const f of files) {
      if (args.signal?.aborted) throw new Error("search aborted");
      const prev = existingMap.get(f.relPath);
      if (prev && prev.mtime_ms === f.mtimeMs && prev.size === f.size) {
        filesReused += 1;
        continue;
      }
      let buf;
      try {
        buf = await fs.readFile(f.absPath);
      } catch {
        continue;
      }
      const parsed = extractHtmlDocument(decodeHtmlBuffer(buf));
      const titleTok = tokenizeText(parsed.title, "index").join(" ");
      const headTok = tokenizeText(parsed.headings, "index").join(" ");
      const descTok = tokenizeText(parsed.description, "index").join(" ");
      const bodyTok = tokenizeText(parsed.body, "index").join(" ");

      let rowId;
      if (prev) {
        rowId = prev.id;
        updDoc.run(f.mtimeMs, f.size, parsed.title, parsed.headings, parsed.description, parsed.body, rowId);
        delFts.run(rowId);
      } else {
        const info = insDoc.run(rootDir, f.relPath, f.mtimeMs, f.size, parsed.title, parsed.headings, parsed.description, parsed.body);
        rowId = info.lastInsertRowid;
      }
      insFts.run(rowId, titleTok, headTok, descTok, bodyTok);
      filesIndexed += 1;
    }

    const ftsQuery = buildFtsQuery(query);
    if (!ftsQuery) {
      return {
        backend: "sqlite-fts5",
        root: rootDir,
        query,
        filesTotal: files.length,
        filesIndexed,
        filesReused,
        filesRemoved,
        results: [],
      };
    }

    const rows = db
      .prepare(
        `SELECT d.rel_path, d.title, d.headings, d.description, d.body,
                bm25(docs_fts, 8.0, 4.0, 2.0, 1.0) AS rank
         FROM docs_fts
         JOIN docs d ON d.id = docs_fts.rowid
         WHERE docs_fts MATCH ? AND d.root = ?
         ORDER BY rank ASC
         LIMIT ?`,
      )
      .all(ftsQuery, rootDir, maxResults);

    return {
      backend: "sqlite-fts5",
      root: rootDir,
      query,
      filesTotal: files.length,
      filesIndexed,
      filesReused,
      filesRemoved,
      results: rows.map((r) => ({
        path: r.rel_path,
        title: r.title || r.rel_path,
        score: Number((-r.rank).toFixed(6)),
        snippet: buildSnippet(r.body || r.description || r.headings, query),
      })),
    };
  } finally {
    db.close();
  }
}

export function formatLocalHtmlResults(result) {
  const hits = Array.isArray(result?.results) ? result.results : [];
  if (hits.length === 0) {
    return `No local HTML matches for "${result?.query ?? ""}" under ${result?.root ?? ""}.`;
  }
  const lines = [
    `Local HTML search (${result.backend}) for "${result.query}" under ${result.root} (${result.filesTotal} files: ${result.filesIndexed} indexed, ${result.filesReused} cached):`,
  ];
  for (const hit of hits) {
    lines.push(`- ${hit.title} (${hit.path}) [score ${hit.score}]`);
    if (hit.snippet) lines.push(`  ${hit.snippet}`);
  }
  return lines.join("\n");
}
