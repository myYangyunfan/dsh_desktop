// 保守的结果质量门控：空结果 / 低相关 / 高度重复 / 明显垃圾域名。
//
// 只做启发式判断，不改变引擎自身解析结果。门槛刻意保守：
//   - 查询词覆盖率 < 0.2 才算低相关（排除停用词、短词和 CJK 双字切分）；
//   - 至少 3 条结果且唯一 URL 占比不到一半才算高度重复；
//   - 只有全部结果都落在明显的垃圾域名上才算 spam。
// 目的是让搜索链在还有候选时跳过明显无用的结果，而不是误杀正常结果。
import { normalizeUrlForDedupe } from "./url_norm.js";

const STOPWORDS = new Set([
  "a", "an", "the", "of", "to", "in", "on", "for", "and", "or", "is", "are", "was", "were",
  "be", "been", "being", "with", "from", "this", "that", "these", "those", "it", "its",
  "as", "at", "by", "about", "how", "what", "when", "where", "which", "who", "why", "can",
  "could", "should", "would", "do", "does", "did", "not", "no", "yes", "vs", "via",
]);

export const QUALITY_LIMITS = {
  LOW_COVERAGE: 0.2,
  MEDIUM_COVERAGE: 0.5,
  DUPLICATE_MIN_SOURCES: 3,
  DUPLICATE_MIN_UNIQUE_RATIO: 0.5,
  MAX_TERMS: 16,
};

// 只收明显 spam 的域名；宁可漏判也不误杀正常站点。
export const SPAM_DOMAIN_RE = /(^|\.)(?:casino\d*|bet\d+|payday-?loans?|replica(?:s)?|fake|spam|porn|xxx|adult|sex)\.(?:com|net|org|top|xyz|club|site|online|info|biz)$/i;

/** 提取用于覆盖率判断的查询词；拉丁词按整词，CJK 按双字切分。 */
export function queryTerms(query) {
  const text = String(query ?? "").normalize("NFKC").toLowerCase();
  const terms = [];
  const seen = new Set();
  const add = (term) => {
    if (!term || seen.has(term)) return;
    if (terms.length >= QUALITY_LIMITS.MAX_TERMS) return;
    seen.add(term);
    terms.push(term);
  };
  for (const match of text.matchAll(/[a-z0-9]{2,}/g)) {
    const token = match[0];
    if (STOPWORDS.has(token)) continue;
    add(token);
  }
  for (const match of text.matchAll(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g)) {
    const segment = match[0];
    if (segment.length === 1) {
      add(segment);
      continue;
    }
    for (let i = 0; i < segment.length - 1; i += 1) add(segment.slice(i, i + 2));
  }
  return terms;
}

function sourceText(source) {
  let decodedUrl = "";
  try {
    decodedUrl = decodeURIComponent(String(source?.url ?? ""));
  } catch {
    decodedUrl = String(source?.url ?? "");
  }
  return `${String(source?.title ?? "")} ${String(source?.snippet ?? "")} ${String(source?.url ?? "")} ${decodedUrl}`.normalize("NFKC").toLowerCase();
}

export function assessResultQuality({ query = "", sources = [] } = {}) {
  const list = Array.isArray(sources) ? sources.filter((source) => source && typeof source === "object") : [];
  const terms = queryTerms(query);
  if (list.length === 0) {
    return {
      level: "low",
      score: 0,
      reasons: ["empty"],
      lowConfidence: true,
      coverage: 0,
      matchedTerms: 0,
      totalTerms: terms.length,
      uniqueUrls: 0,
      sourceCount: 0,
    };
  }

  const reasons = [];
  const texts = list.map(sourceText);
  let matchedTerms = 0;
  if (terms.length > 0) {
    for (const term of terms) {
      if (texts.some((text) => text.includes(term))) matchedTerms += 1;
    }
  }
  const coverage = terms.length > 0 ? matchedTerms / terms.length : 1;

  let uniqueUrls = 0;
  const uniqueKeys = new Set();
  let spamCount = 0;
  for (const source of list) {
    const rawUrl = String(source?.url ?? "");
    const norm = normalizeUrlForDedupe(rawUrl) || rawUrl;
    if (norm && !uniqueKeys.has(norm)) {
      uniqueKeys.add(norm);
      uniqueUrls += 1;
    }
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      if (SPAM_DOMAIN_RE.test(host)) spamCount += 1;
    } catch {}
  }

  if (terms.length > 0 && coverage < QUALITY_LIMITS.LOW_COVERAGE) reasons.push("low-relevance");
  if (list.length >= QUALITY_LIMITS.DUPLICATE_MIN_SOURCES && uniqueUrls / list.length < QUALITY_LIMITS.DUPLICATE_MIN_UNIQUE_RATIO) {
    reasons.push("duplicate");
  }
  if (spamCount === list.length) reasons.push("spam");

  const lowConfidence = reasons.length > 0;
  let level = "high";
  if (lowConfidence) level = "low";
  else if (terms.length > 0 && coverage < QUALITY_LIMITS.MEDIUM_COVERAGE) level = "medium";
  else if (list.length === 1) level = "medium";

  if (level === "medium") {
    if (terms.length > 0 && coverage < QUALITY_LIMITS.MEDIUM_COVERAGE) reasons.push("moderate-relevance");
    else reasons.push("single-source");
  }

  const score = Math.round(Math.max(0, Math.min(1, coverage)) * 100) / 100;
  return {
    level,
    score,
    reasons,
    lowConfidence,
    coverage: score,
    matchedTerms,
    totalTerms: terms.length,
    uniqueUrls,
    sourceCount: list.length,
  };
}
