// Read-only local text file search. Never touches the network.
// Walks a directory (or one file), skips hidden/ignored/sensitive/binary/large files,
// and returns line matches with optional surrounding context.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const LOCAL_SEARCH_MAX_RESULTS = 50;
export const LOCAL_SEARCH_DEFAULT_MAX_RESULTS = 10;
export const LOCAL_SEARCH_MAX_CONTEXT_LINES = 5;
export const LOCAL_SEARCH_DEFAULT_CONTEXT_LINES = 1;
export const LOCAL_SEARCH_MAX_FILE_BYTES = 1024 * 1024;
export const LOCAL_SEARCH_MAX_FILES = 10_000;

export const LOCAL_FILE_SEARCH_OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    root: { type: "string" },
    query: { type: "string" },
    matches: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          path: { type: "string" },
          line: { type: "number" },
          text: { type: "string" },
          context: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                line: { type: "number" },
                text: { type: "string" },
              },
            },
          },
        },
      },
    },
    truncated: { type: "boolean" },
    filesScanned: { type: "number" },
  },
};
const QUERY_MAX_CHARS = 200;
const LINE_MAX_CHARS = 300;

const IGNORED_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  ".turbo",
  ".venv",
  "venv",
  "__pycache__",
  ".idea",
  ".vscode",
]);

const SENSITIVE_NAMES = new Set([
  ".env",
  ".npmrc",
  ".netrc",
  ".git-credentials",
  ".pgpass",
  ".credentials",
  ".credentials.json",
  ".credentials.yaml",
  ".credentials.yml",
  "credentials.json",
  "credentials.yaml",
  "credentials.yml",
  "credentials.txt",
  "secrets.json",
  "secrets.yaml",
  "secrets.yml",
  "secrets.txt",
  "auth.json",
  "token.json",
]);
const SENSITIVE_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"]);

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

function isSensitiveFile(name) {
  const lower = name.toLowerCase();
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  if (SENSITIVE_NAMES.has(lower)) return true;
  if (/^id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/.test(lower)) return true;
  return SENSITIVE_EXTENSIONS.has(path.extname(lower));
}

function cleanLine(line) {
  const trimmed = String(line ?? "").trim();
  return trimmed.length > LINE_MAX_CHARS ? `${trimmed.slice(0, LINE_MAX_CHARS - 1)}…` : trimmed;
}

function createGlobMatcher(glob) {
  const normalized = String(glob).trim().replace(/\\/g, "/");
  const matchBasename = !normalized.includes("/");
  let pattern = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch === "*") {
      if (normalized[i + 1] === "*") {
        i += 1;
        if (normalized[i + 1] === "/") {
          i += 1;
          pattern += "(?:.*/)?";
        } else {
          pattern += ".*";
        }
      } else {
        pattern += "[^/]*";
      }
    } else if (ch === "?") {
      pattern += "[^/]";
    } else if ("^$+.()|{}[]\\".includes(ch)) {
      pattern += `\\${ch}`;
    } else {
      pattern += ch;
    }
  }
  const regex = new RegExp(`^${pattern}$`);
  return (relPath) => (matchBasename ? relPath.slice(relPath.lastIndexOf("/") + 1) : relPath) && regex.test(matchBasename ? relPath.slice(relPath.lastIndexOf("/") + 1) : relPath);
}

/**
 * Search local UTF-8 text files (read-only).
 * @param {{query?: string, path?: string, glob?: string, regex?: boolean, caseSensitive?: boolean, maxResults?: number, contextLines?: number, signal?: AbortSignal}} args
 */
export async function searchLocalFiles(args = {}) {
  const query = String(args.query ?? "").trim();
  if (!query) throw new Error("query is required");
  if ([...query].length > QUERY_MAX_CHARS) throw new Error(`query is too long (max ${QUERY_MAX_CHARS} characters)`);
  if (args.signal?.aborted) throw new Error("search aborted");

  const rawPath = typeof args.path === "string" && args.path.trim() !== "" ? expandHome(args.path) : process.cwd();
  let root;
  try {
    root = await fs.realpath(path.resolve(rawPath));
  } catch {
    throw new Error(`path not found: ${rawPath}`);
  }
  const rootStat = await fs.stat(root);
  if (!rootStat.isDirectory() && !rootStat.isFile()) {
    throw new Error(`path must be a file or directory: ${rawPath}`);
  }

  const maxResults = clampInt(args.maxResults, 1, LOCAL_SEARCH_MAX_RESULTS, LOCAL_SEARCH_DEFAULT_MAX_RESULTS);
  const contextLines = clampInt(args.contextLines, 0, LOCAL_SEARCH_MAX_CONTEXT_LINES, LOCAL_SEARCH_DEFAULT_CONTEXT_LINES);
  const caseSensitive = args.caseSensitive === true;
  const useRegex = args.regex === true;

  let matcher;
  if (useRegex) {
    let regex;
    try {
      regex = new RegExp(query, caseSensitive ? "u" : "iu");
    } catch (error) {
      throw new Error(`invalid regular expression: ${error instanceof Error ? error.message : String(error)}`);
    }
    matcher = (line) => regex.test(line);
  } else {
    const needle = caseSensitive ? query : query.toLowerCase();
    matcher = (line) => (caseSensitive ? line : line.toLowerCase()).includes(needle);
  }

  const matches = [];
  let filesScanned = 0;
  let truncated = false;
  const pathFilter = typeof args.glob === "string" && args.glob.trim() !== "" ? createGlobMatcher(args.glob.trim()) : null;

  const checkAbort = () => {
    if (args.signal?.aborted) throw new Error("search aborted");
  };

  const visitFile = async (absPath, relPath) => {
    if (truncated) return;
    checkAbort();
    if (pathFilter && !pathFilter(relPath)) return;
    if (filesScanned >= LOCAL_SEARCH_MAX_FILES) {
      truncated = true;
      return;
    }
    let stat;
    try {
      stat = await fs.stat(absPath);
    } catch {
      return;
    }
    if (!stat.isFile() || stat.size > LOCAL_SEARCH_MAX_FILE_BYTES) return;
    filesScanned += 1;
    let buffer;
    try {
      buffer = await fs.readFile(absPath);
    } catch {
      return;
    }
    if (buffer.includes(0)) return;
    const text = buffer.toString("utf8");
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      checkAbort();
      if (!matcher(lines[index])) continue;
      if (matches.length >= maxResults) {
        truncated = true;
        return;
      }
      const context = [];
      if (contextLines > 0) {
        const from = Math.max(0, index - contextLines);
        const to = Math.min(lines.length - 1, index + contextLines);
        for (let lineIndex = from; lineIndex <= to; lineIndex += 1) {
          if (lineIndex === index) continue;
          context.push({ line: lineIndex + 1, text: cleanLine(lines[lineIndex]) });
        }
      }
      matches.push({
        path: relPath,
        line: index + 1,
        text: cleanLine(lines[index]),
        context,
      });
    }
  };

  const rootDir = rootStat.isFile() ? path.dirname(root) : root;
  const walk = async (dir) => {
    if (truncated) return;
    checkAbort();
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (truncated) return;
      checkAbort();
      const name = entry.name;
      if (name.startsWith(".")) continue;
      if (entry.isSymbolicLink()) continue;
      const absPath = path.join(dir, name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name.toLowerCase())) continue;
        await walk(absPath);
      } else if (entry.isFile()) {
        if (isSensitiveFile(name)) continue;
        const relPath = path.relative(rootDir, absPath).split(path.sep).join("/");
        await visitFile(absPath, relPath);
      }
    }
  };

  if (rootStat.isFile()) {
    if (!isSensitiveFile(path.basename(root))) {
      await visitFile(root, path.basename(root));
    }
  } else {
    await walk(root);
  }

  return {
    root: rootDir,
    query,
    matches,
    truncated,
    filesScanned,
  };
}

export function formatLocalFileResults(result) {
  const matches = Array.isArray(result?.matches) ? result.matches : [];
  if (matches.length === 0) {
    return `No local file matches for "${result?.query ?? ""}" under ${result?.root ?? ""}.`;
  }
  const lines = [`Local file matches for "${result.query}" under ${result.root}:`];
  for (const match of matches) {
    lines.push(`- ${match.path}:${match.line}: ${match.text}`);
    for (const context of match.context ?? []) {
      lines.push(`    ${context.line}: ${context.text}`);
    }
  }
  if (result.truncated) {
    lines.push(`(truncated after ${matches.length} matches; scanned ${result.filesScanned ?? 0} files)`);
  }
  return lines.join("\n");
}
