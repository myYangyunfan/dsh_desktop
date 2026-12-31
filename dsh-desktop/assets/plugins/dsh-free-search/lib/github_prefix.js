// #249: optional URL-prefix proxy for GitHub requests only.
// Example: a prefix of "https://gh-proxy.org/" turns
// "https://api.github.com/search/repositories?q=x" into
// "https://gh-proxy.org/https://api.github.com/search/repositories?q=x".
// The user explicitly opts in; an empty or invalid prefix means direct requests.
export const GITHUB_PREFIX_HOSTS = Object.freeze([
  "api.github.com",
  "raw.githubusercontent.com",
  "github.com",
]);

/**
 * Normalize a configured GitHub URL-prefix proxy.
 * Accepts only an https:// origin(+path) with no credentials, query or hash.
 * Returns "" when disabled or invalid; a valid prefix always ends with "/".
 */
export function normalizeGithubPrefix(value) {
  const raw = String(value ?? "").trim();
  if (raw === "") return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    return "";
  }
  if (url.protocol !== "https:") return "";
  if (url.username !== "" || url.password !== "") return "";
  if (url.search !== "" || url.hash !== "") return "";
  if (!url.hostname) return "";
  let pathname = url.pathname || "/";
  if (!pathname.endsWith("/")) pathname += "/";
  return `${url.origin}${pathname}`;
}

function isGithubTarget(url) {
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    GITHUB_PREFIX_HOSTS.includes(url.hostname.toLowerCase())
  );
}

/**
 * Rewrite an eligible GitHub URL through the prefix proxy.
 * Non-GitHub hosts, non-https URLs and an empty/invalid prefix are returned unchanged.
 */
export function githubRequestUrl(url, prefix = "") {
  const clean = normalizeGithubPrefix(prefix);
  if (!clean) return url;
  let target;
  try {
    target = new URL(url);
  } catch {
    return url;
  }
  if (!isGithubTarget(target)) return url;
  return `${clean}${target.toString()}`;
}

/**
 * Strip the prefix from a proxied GitHub URL so results keep the original URL.
 * Returns the input unchanged when it is not a recognizable wrapped GitHub URL.
 */
export function restoreGithubUrl(url, prefix = "") {
  const raw = String(url ?? "");
  const clean = normalizeGithubPrefix(prefix);
  if (!clean || !raw.startsWith(clean)) return raw;
  const rest = raw.slice(clean.length);
  try {
    const target = new URL(rest);
    if (isGithubTarget(target)) return rest;
  } catch {
    // not a wrapped URL
  }
  return raw;
}
