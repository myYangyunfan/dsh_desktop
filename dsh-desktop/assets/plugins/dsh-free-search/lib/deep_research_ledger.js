// Zero-dependency evidence ledger and deterministic citation auditor for the
// visible `deep-research` preset (v2 prototype). Mirrors the tested data model
// in `packages/deepresearch/lib/{store,auditor}.js` while staying inside `lib/`
// so the published `dsh-free-search` package has no out-of-package imports.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const SOURCE_TIERS = ["primary", "academic", "secondary", "forum", "unknown"];
const RUN_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const ACADEMIC_HOSTS = [
  "arxiv.org",
  "pubmed.ncbi.nlm.nih.gov",
  "pmc.ncbi.nlm.nih.gov",
  "europepmc.org",
  "openalex.org",
  "crossref.org",
  "semanticscholar.org",
  "biorxiv.org",
  "medrxiv.org",
  "dl.acm.org",
  "ieeexplore.ieee.org",
  "nature.com",
  "science.org",
  "springer.com",
  "sciencedirect.com",
  "openreview.net",
  "aclanthology.org",
  "doaj.org",
  "zenodo.org",
];

const FORUM_HOSTS = [
  "reddit.com",
  "news.ycombinator.com",
  "stackoverflow.com",
  "stackexchange.com",
  "zhihu.com",
  "v2ex.com",
  "linux.do",
  "quora.com",
  "medium.com",
  "dev.to",
  "x.com",
  "twitter.com",
  "bilibili.com",
  "youtube.com",
  "csdn.net",
];

const PRIMARY_HOST_RE = /(?:^|\.)(?:gov|edu|mil)(?:\.[a-z]{2})?$|^(?:docs?|developer|developers|api|spec|specs|rfc-editor|github|gitlab|sec)\./i;

export function normalizeUrl(raw) {
  const s = String(raw ?? "").trim().replace(/[),.;]+$/, "");
  if (!/^https?:\/\//i.test(s)) return "";
  try {
    const u = new URL(s);
    u.hash = "";
    for (const key of Array.from(u.searchParams.keys())) {
      if (/^(?:utm_|fbclid$|gclid$|spm$)/i.test(key)) u.searchParams.delete(key);
    }
    return u.toString();
  } catch {
    return "";
  }
}

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

export function classifySourceTier(url, declaredTier = "") {
  const d = String(declaredTier ?? "").trim().toLowerCase();
  if (SOURCE_TIERS.includes(d) && d !== "unknown") return d;
  const host = domainOf(url);
  if (!host) return "unknown";
  if (ACADEMIC_HOSTS.some((item) => host === item || host.endsWith(`.${item}`))) return "academic";
  if (PRIMARY_HOST_RE.test(host)) return "primary";
  if (FORUM_HOSTS.some((item) => host === item || host.endsWith(`.${item}`))) return "forum";
  return "secondary";
}

function sha256Short(text) {
  return createHash("sha256").update(String(text ?? ""), "utf8").digest("hex").slice(0, 16);
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}

export function generateRunId(topic = "", now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  const digest = sha256Short(`${topic}|${now.getTime()}|${Math.random()}`).slice(0, 6);
  return `dr-${stamp}-${digest}`;
}

export function resolveRunDir(reportRoot, runId) {
  const id = String(runId ?? "").trim();
  if (!RUN_ID_RE.test(id)) {
    throw new Error(`invalid runId "${id}": use 1-64 characters of letters, digits, "-" or "_"`);
  }
  const base = path.resolve(String(reportRoot), ".runs");
  const target = path.resolve(base, id);
  const rel = path.relative(base, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`runId "${id}" escapes the runs directory`);
  }
  return target;
}

export function createLedgerStore(runDir) {
  const dir = path.resolve(String(runDir));
  const pagesDir = path.join(dir, "pages");
  const evidencePath = path.join(dir, "evidence.jsonl");

  const entries = [];
  const byId = new Map();
  const byUrl = new Map();
  const domainCounts = new Map();
  let seq = 0;

  const ensureDirs = () => {
    fs.mkdirSync(dir, { recursive: true });
  };

  const track = (entry) => {
    entries.push(entry);
    byId.set(entry.id, entry);
    byUrl.set(entry.url, entry);
    const dk = `${entry.subQ || "*"}|${entry.domain || ""}`;
    domainCounts.set(dk, (domainCounts.get(dk) ?? 0) + 1);
  };

  if (fs.existsSync(evidencePath)) {
    const raw = fs.readFileSync(evidencePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed && parsed.id && parsed.url) {
          track(parsed);
          const n = Number(String(parsed.id).replace(/^E/i, ""));
          if (Number.isFinite(n) && n > seq) seq = n;
        }
      } catch {
        // Ignore a torn final line.
      }
    }
  }

  const writeJson = (name, data) => {
    ensureDirs();
    writeAtomic(path.join(dir, name), JSON.stringify(data, null, 2) + "\n");
  };

  const readJson = (name, fallback = null) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) return fallback;
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return fallback;
    }
  };

  const savePageText = (text) => {
    const cleanText = String(text ?? "").trim();
    if (!cleanText) return "";
    const hash = sha256Short(cleanText);
    fs.mkdirSync(pagesDir, { recursive: true });
    const file = path.join(pagesDir, `${hash}.txt`);
    if (!fs.existsSync(file)) writeAtomic(file, cleanText);
    return hash;
  };

  const readPageText = (hash) => {
    if (!hash || !/^[a-f0-9]{16}$/.test(hash)) return "";
    const file = path.join(pagesDir, `${hash}.txt`);
    if (!fs.existsSync(file)) return "";
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      return "";
    }
  };

  const addEvidence = (raw, { maxPerDomainPerSubQ = 3, pageText = "" } = {}) => {
    const url = normalizeUrl(raw?.url);
    if (!url) return { entry: null, status: "invalid-url" };
    const subQ = String(raw?.subQ ?? "").trim();
    const domain = domainOf(url);
    const title = String(raw?.title ?? "").trim();
    const publishedAt = String(raw?.publishedAt ?? "").trim();
    const verbatimExcerpt = String(raw?.verbatimExcerpt ?? raw?.excerpt ?? "").trim();
    const claims = Array.isArray(raw?.claims)
      ? raw.claims.map((c) => String(c ?? "").trim()).filter(Boolean).slice(0, 12)
      : [];
    const fetchedOk = raw?.fetchedOk !== false;
    const sourceTier = classifySourceTier(url, raw?.sourceTier);
    const pageHash = pageText ? savePageText(pageText) : String(raw?.pageHash ?? "");

    const existing = byUrl.get(url);
    if (existing) {
      if (title && !existing.title) existing.title = title;
      if (publishedAt && !existing.publishedAt) existing.publishedAt = publishedAt;
      if (verbatimExcerpt.length > (existing.verbatimExcerpt?.length ?? 0)) {
        existing.verbatimExcerpt = verbatimExcerpt;
      }
      if (pageHash && !existing.pageHash) existing.pageHash = pageHash;
      if (fetchedOk) existing.fetchedOk = true;
      for (const claim of claims) {
        if (!existing.claims.includes(claim)) existing.claims.push(claim);
      }
      return { entry: existing, status: "merged" };
    }

    const dk = `${subQ || "*"}|${domain}`;
    if (domain && maxPerDomainPerSubQ > 0 && (domainCounts.get(dk) ?? 0) >= maxPerDomainPerSubQ) {
      return { entry: null, status: "domain-capped" };
    }

    seq += 1;
    const entry = {
      id: `E${seq}`,
      subQ,
      url,
      domain,
      title,
      publishedAt,
      sourceTier,
      verbatimExcerpt,
      claims,
      fetchedOk,
      pageHash,
      addedAt: new Date().toISOString(),
    };
    ensureDirs();
    fs.appendFileSync(evidencePath, JSON.stringify(entry) + "\n", "utf8");
    track(entry);
    return { entry, status: "added" };
  };

  const flushEvidence = () => {
    ensureDirs();
    writeAtomic(evidencePath, entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : ""));
  };

  const stats = () => {
    const sourceTiers = { primary: 0, academic: 0, secondary: 0, forum: 0, unknown: 0 };
    const domains = new Set();
    const subQCovered = new Set();
    for (const e of entries) {
      sourceTiers[e.sourceTier] = (sourceTiers[e.sourceTier] ?? 0) + 1;
      if (e.domain) domains.add(e.domain);
      if (e.subQ) subQCovered.add(e.subQ);
    }
    const primaryCount = sourceTiers.primary + sourceTiers.academic;
    return {
      evidenceCount: entries.length,
      uniqueDomains: domains.size,
      sourceTiers,
      primaryRatio: entries.length > 0 ? Number((primaryCount / entries.length).toFixed(3)) : 0,
      subQCovered: [...subQCovered].sort(),
    };
  };

  return {
    dir,
    entries: () => entries,
    getById: (id) => byId.get(String(id ?? "").toUpperCase()) ?? null,
    getByUrl: (url) => byUrl.get(normalizeUrl(url)) ?? null,
    writePlan: (plan) => writeJson("plan.json", plan),
    readPlan: () => readJson("plan.json", null),
    writeGaps: (gaps) => writeJson("gaps.json", gaps),
    writeAudit: (audit) => writeJson("audit.json", audit),
    readPageText,
    addEvidence,
    flushEvidence,
    stats,
  };
}

function normText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/,/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function extractCitations(markdown) {
  const text = String(markdown ?? "");
  const urls = [];
  const evidenceIds = [];
  const seenUrls = new Set();
  const seenIds = new Set();

  for (const m of text.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)) {
    const clean = normalizeUrl(m[2]);
    if (clean && !seenUrls.has(clean)) {
      seenUrls.add(clean);
      urls.push({ url: clean, label: m[1].trim() });
    }
  }
  for (const m of text.matchAll(/(?<![(<\[])(https?:\/\/[^\s<>)"'\]]+)/g)) {
    const clean = normalizeUrl(m[1]);
    if (clean && !seenUrls.has(clean)) {
      seenUrls.add(clean);
      urls.push({ url: clean, label: "" });
    }
  }
  for (const m of text.matchAll(/\[(E\d+)\]/gi)) {
    const id = m[1].toUpperCase();
    if (!seenIds.has(id)) {
      seenIds.add(id);
      evidenceIds.push(id);
    }
  }
  return { urls, evidenceIds };
}

function extractQuotes(line) {
  const quotes = [];
  for (const m of line.matchAll(/"([^"\n]{10,180})"|\u201c([^\u201d\n]{10,180})\u201d|\u300c([^\u300d\n]{8,180})\u300d/g)) {
    const q = (m[1] || m[2] || m[3] || "").trim();
    if (q) quotes.push(q);
  }
  return quotes;
}

function extractNumbers(line) {
  const cleaned = line
    .replace(/\[[^\]]*\]\(https?:\/\/[^)\s]+\)/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\[E\d+\]/gi, " ")
    .replace(/^\s*#+\s*\d+[\.\)]\s*/, " ")
    .replace(/^\s*\d+[\.\)]\s+/, " ");
  const out = [];
  const seen = new Set();
  for (const m of cleaned.matchAll(/(?:[$€£¥]\s?\d+(?:[.,]\d+)?(?:\s?(?:k|m|b|t|million|billion|trillion|万|亿))?|\d+(?:[.,]\d+)?\s?%|\d+(?:\.\d+)?x\b|\b\d{1,3}(?:,\d{3})+\b|\b(?:19|20)\d{2}\b|\b\d+\.\d+\b)/gi)) {
    const tok = m[0].trim();
    const core = tok.replace(/[,\s]/g, "").toLowerCase();
    if (!seen.has(core)) {
      seen.add(core);
      out.push({ raw: tok, core });
    }
  }
  return out;
}

function numberPresentInCorpus(numObj, corpus) {
  if (!corpus) return false;
  if (corpus.includes(numObj.core)) return true;
  const digits = numObj.core.replace(/[^0-9.]/g, "");
  if (digits.length >= 2 && corpus.includes(digits)) return true;
  return false;
}

export function auditReport(markdown, store) {
  const text = String(markdown ?? "");
  const citations = extractCitations(text);
  const unknownUrls = [];
  const unfetchedUrls = [];
  const unknownEvidenceIds = [];

  for (const item of citations.urls) {
    const entry = store.getByUrl(item.url);
    if (!entry) unknownUrls.push(item.url);
    else if (!entry.fetchedOk) unfetchedUrls.push(item.url);
  }
  for (const id of citations.evidenceIds) {
    if (!store.getById(id)) unknownEvidenceIds.push(id);
  }

  const corpusCache = new Map();
  const getCorpus = (entry) => {
    if (!corpusCache.has(entry.id)) {
      const pageText = entry.pageHash ? store.readPageText(entry.pageHash) : "";
      const parts = [pageText, entry.verbatimExcerpt, ...(entry.claims ?? []), entry.title];
      corpusCache.set(entry.id, normText(parts.filter(Boolean).join("\n")));
    }
    return corpusCache.get(entry.id);
  };

  let totalClaims = 0;
  let verifiedClaims = 0;
  const flaggedClaims = [];

  const lines = text.split(/\r?\n/);
  let inSourcesSection = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (/^##\s+(?:sources|references|参考资料|来源|verification summary|引用核验摘要)\b/i.test(line)) {
      inSourcesSection = true;
      continue;
    }
    if (/^##\s+/.test(line) && inSourcesSection) inSourcesSection = false;
    if (inSourcesSection || !line || line.startsWith("#") || line.startsWith("```") || line.startsWith("|---")) continue;

    const lineUrls = [...line.matchAll(/\(?(https?:\/\/[^)\s]+)\)?/g)].map((m) => normalizeUrl(m[1])).filter(Boolean);
    const lineIds = [...line.matchAll(/\[(E\d+)\]/gi)].map((m) => m[1].toUpperCase());

    const citedEntries = [];
    for (const u of lineUrls) {
      const e = store.getByUrl(u);
      if (e) citedEntries.push(e);
    }
    for (const id of lineIds) {
      const e = store.getById(id);
      if (e && !citedEntries.includes(e)) citedEntries.push(e);
    }
    if (citedEntries.length === 0) continue;

    const quotes = extractQuotes(line);
    const numbers = extractNumbers(line);
    if (quotes.length === 0 && numbers.length === 0) continue;

    const combinedCorpus = citedEntries.map(getCorpus).join("\n");
    for (const q of quotes) {
      totalClaims += 1;
      const nq = normText(q);
      if (nq && combinedCorpus.includes(nq)) verifiedClaims += 1;
      else {
        flaggedClaims.push({
          line: i + 1,
          kind: "quote-not-found",
          value: q.slice(0, 120),
          evidenceIds: citedEntries.map((e) => e.id),
        });
      }
    }
    for (const num of numbers) {
      totalClaims += 1;
      if (numberPresentInCorpus(num, combinedCorpus)) verifiedClaims += 1;
      else {
        flaggedClaims.push({
          line: i + 1,
          kind: "number-not-found",
          value: num.raw,
          evidenceIds: citedEntries.map((e) => e.id),
        });
      }
    }
  }

  const hasLedger = store.entries().length > 0;
  const passRate = totalClaims > 0 ? Number((verifiedClaims / totalClaims).toFixed(3)) : hasLedger && unknownUrls.length === 0 ? 1 : null;

  return {
    checkedAt: new Date().toISOString(),
    ledgerSize: store.entries().length,
    citedUrlCount: citations.urls.length,
    citedEvidenceIdCount: citations.evidenceIds.length,
    unknownUrls,
    unfetchedUrls,
    unknownEvidenceIds,
    totalClaims,
    verifiedClaims,
    flaggedClaims: flaggedClaims.slice(0, 40),
    passRate,
  };
}

export function formatAuditSummary(audit, lang = "en") {
  const isZh = String(lang).toLowerCase().startsWith("zh");
  const lines = [isZh ? "## 引用核验摘要" : "## Verification Summary"];
  const pct = audit.passRate === null ? (isZh ? "N/A（无证据账本）" : "N/A (no evidence ledger)") : `${Math.round(audit.passRate * 100)}%`;
  if (isZh) {
    lines.push(`- 证据账本条目：${audit.ledgerSize}，文内引用 URL：${audit.citedUrlCount}`);
    lines.push(`- 断言/数字核验：${audit.verifiedClaims} / ${audit.totalClaims}（通过率 ${pct}）`);
    if (audit.unknownUrls.length > 0) lines.push(`- 未在账本中出现的链接（${audit.unknownUrls.length}）：${audit.unknownUrls.slice(0, 5).join(", ")}`);
    if (audit.unfetchedUrls.length > 0) lines.push(`- 未成功抓取全文的链接（${audit.unfetchedUrls.length}）：${audit.unfetchedUrls.slice(0, 5).join(", ")}`);
    if (audit.unknownEvidenceIds.length > 0) lines.push(`- 无效证据 ID：${audit.unknownEvidenceIds.join(", ")}`);
    if (audit.flaggedClaims.length > 0) {
      lines.push(`- 需人工复核项（前 ${Math.min(5, audit.flaggedClaims.length)} / ${audit.flaggedClaims.length} 条）：`);
      for (const f of audit.flaggedClaims.slice(0, 5)) {
        lines.push(`  - L${f.line} [${f.kind}] \`${f.value}\` (${f.evidenceIds.join(", ")})`);
      }
    }
  } else {
    lines.push(`- Evidence ledger entries: ${audit.ledgerSize}; cited URLs: ${audit.citedUrlCount}`);
    lines.push(`- Claim/number verification: ${audit.verifiedClaims} / ${audit.totalClaims} (${pct})`);
    if (audit.unknownUrls.length > 0) lines.push(`- Unrecorded URLs (${audit.unknownUrls.length}): ${audit.unknownUrls.slice(0, 5).join(", ")}`);
    if (audit.unfetchedUrls.length > 0) lines.push(`- Unfetched URLs (${audit.unfetchedUrls.length}): ${audit.unfetchedUrls.slice(0, 5).join(", ")}`);
    if (audit.unknownEvidenceIds.length > 0) lines.push(`- Unknown evidence IDs: ${audit.unknownEvidenceIds.join(", ")}`);
    if (audit.flaggedClaims.length > 0) {
      lines.push(`- Flagged for manual review (top ${Math.min(5, audit.flaggedClaims.length)} / ${audit.flaggedClaims.length}):`);
      for (const f of audit.flaggedClaims.slice(0, 5)) {
        lines.push(`  - L${f.line} [${f.kind}] \`${f.value}\` (${f.evidenceIds.join(", ")})`);
      }
    }
  }
  return lines.join("\n");
}
