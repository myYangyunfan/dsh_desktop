/**
 * SSRF guard for web_fetch. The agent can ask the plugin to fetch any http(s) URL;
 * without this a page could point at loopback, private networks or cloud metadata
 * endpoints and have their content returned as "web" text.
 */
import dns from "node:dns";
import net from "node:net";

function ipv4Parts(address) {
  const parts = address.split(".").map((part) => Number(part));
  return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? parts : null;
}

function isPublicIPv4(address) {
  const parts = ipv4Parts(address);
  if (parts === null) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false;
  return true;
}

/** 把 IPv6 展开成 8 个 16 位组；解析失败返回 null。 */
function ipv6Groups(address) {
  const value = String(address ?? "").toLowerCase().split("%")[0];
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const parse = (part) =>
    part === ""
      ? []
      : part.split(":").map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN));
  let head = parse(halves[0]);
  const tail = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...tail].some((n) => Number.isNaN(n))) return null;
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 0) return null;
    head = [...head, ...new Array(fill).fill(0), ...tail];
  }
  return head.length === 8 ? head : null;
}

function isPublicIPv6(address) {
  const value = address.toLowerCase();
  if (value === "::" || value === "::1") return false;
  if (value.startsWith("::ffff:")) return isPublicIPv4(value.slice(7));
  if (value.startsWith("fc") || value.startsWith("fd")) return false;
  if (/^fe[89ab]/.test(value)) return false;
  if (value.startsWith("ff")) return false;
  if (value.startsWith("2001:db8")) return false;

  // IPv6 过渡/嵌入前缀：这些地址里包着一个 IPv4，转发时内层才是真正的目的地。
  // 不处理的话 `http://[64:ff9b::a9fe:a9fe]/` 会以「公网 IPv6」的身份通过检查，
  // 再由本机网络的 NAT64/6to4/Teredo 网关转成 169.254.169.254。
  //
  // 必须展开成组再比：`2001:0000::/32` 会压缩成 `2001::`，字符串前缀比不到。
  const g = ipv6Groups(value);
  if (g !== null) {
    // 64:ff9b::/96 与 64:ff9b:1::/48：头两组是 0x0064 / 0xff9b（NAT64）
    if (g[0] === 0x0064 && g[1] === 0xff9b) return false;
    if (g[0] === 0x2002) return false; // 2002::/16（6to4，第 2-3 组是内嵌 IPv4）
    if (g[0] === 0x2001 && g[1] === 0x0000) return false; // 2001::/32（Teredo）
    if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // 2001:db8::/32（文档示例）
  }
  return true;
}

function buildAllowedList(cidrs) {
  const list = new net.BlockList();
  for (const raw of Array.isArray(cidrs) ? cidrs : []) {
    const text = String(raw ?? "").trim();
    if (!text) continue;
    const slash = text.lastIndexOf("/");
    const address = slash >= 0 ? text.slice(0, slash) : text;
    const family = net.isIP(address);
    if (!family) continue;
    const max = family === 4 ? 32 : 128;
    const prefix = slash >= 0 ? Number(text.slice(slash + 1)) : max;
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) continue;
    try {
      list.addSubnet(address, prefix, family === 4 ? "ipv4" : "ipv6");
    } catch {
      // ignore malformed CIDRs; config is also editable by hand
    }
  }
  return list;
}

/** True when the address falls inside one of the user-configured CIDRs. */
export function isAddressAllowed(address, allowedCidrs = []) {
  const family = net.isIP(String(address));
  if (!family) return false;
  return buildAllowedList(allowedCidrs).check(String(address), family === 4 ? "ipv4" : "ipv6");
}

function isHardBlockedIPv4(address) {
  const parts = ipv4Parts(address);
  if (parts === null) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return a >= 224;
}

/** Ranges that stay blocked even if a user lists them in allowFakeIpCidrs. */
function isHardBlocked(address) {
  const family = net.isIP(address);
  if (family === 4) return isHardBlockedIPv4(address);
  if (family !== 6) return true;
  const value = address.toLowerCase();
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("::ffff:")) return isHardBlockedIPv4(value.slice(7));
  if (/^fe[89ab]/.test(value)) return true;
  return value.startsWith("ff");
}

/**
 * True only for globally routable addresses; unknown input is treated as unsafe.
 * `allowedCidrs` is an explicit opt-in for reserved ranges (e.g. Clash/mihomo
 * fake-ip 198.18.0.0/15 or an IPv6 ULA fake-ip range). Loopback, IPv4 private
 * ranges, link-local and multicast stay blocked even when listed; IPv6 ULAs
 * (fc00::/7) must be listed explicitly because Clash/mihomo may use them for
 * fake-ip.
 */
export function isPublicAddress(address, { allowedCidrs = [], allowedList } = {}) {
  const text = String(address);
  const family = net.isIP(text);
  if (!family) return false;
  if (isHardBlocked(text)) return false;
  const allowed = allowedList ?? buildAllowedList(allowedCidrs);
  if (allowed.check(text, family === 4 ? "ipv4" : "ipv6")) return true;
  if (family === 4) return isPublicIPv4(text);
  return isPublicIPv6(text);
}

function bareHost(hostname) {
  return String(hostname).replace(/^\[/, "").replace(/\]$/, "");
}

/** Default short TTL for in-process DNS resolution caching (addresses only, never policy verdicts). */
export const DEFAULT_DNS_CACHE_TTL_MS = 30_000;
const DEFAULT_DNS_CACHE_MAX = 256;
const dnsCache = new Map();
const inflightDns = new Map();

/** Clears the shared in-process DNS cache (useful for tests and diagnostics). */
export function clearDnsCache() {
  dnsCache.clear();
  inflightDns.clear();
}

function cacheKeyFor(host, family) {
  const f = family === 4 || family === 6 ? family : 0;
  return `${host.toLowerCase()}|${f}`;
}

function readCachedDns(key, ttlMs) {
  if (!(ttlMs > 0)) return null;
  const hit = dnsCache.get(key);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    dnsCache.delete(key);
    return null;
  }
  return hit.addresses;
}

function writeCachedDns(key, addresses, ttlMs) {
  if (!(ttlMs > 0) || !Array.isArray(addresses) || addresses.length === 0) return;
  if (dnsCache.size >= DEFAULT_DNS_CACHE_MAX && !dnsCache.has(key)) {
    const oldest = dnsCache.keys().next().value;
    if (oldest !== undefined) dnsCache.delete(oldest);
  }
  dnsCache.set(key, { addresses, expiresAt: Date.now() + ttlMs });
}

/**
 * Resolves `host` with short-TTL caching and in-flight singleflight deduplication.
 * Caches raw `{ address, family }[]` only — never policy decisions, so every caller
 * still checks `isPublicAddress` with its own `allowedCidrs`.
 */
function lookupAddressesCached(host, options, ttlMs) {
  const family = options?.family === 4 || options?.family === 6 ? options.family : 0;
  const key = cacheKeyFor(host, family);
  const cached = readCachedDns(key, ttlMs);
  if (cached !== null) return Promise.resolve(cached);
  const pending = inflightDns.get(key);
  if (pending) return pending;
  const lookupOptions = family ? { ...options, family, all: true } : { ...options, all: true };
  const promise = dns.promises
    .lookup(host, lookupOptions)
    .then((result) => {
      const list = Array.isArray(result) ? result : [result];
      writeCachedDns(key, list, ttlMs);
      return list;
    })
    .finally(() => {
      inflightDns.delete(key);
    });
  inflightDns.set(key, promise);
  return promise;
}

/** dns.lookup replacement that refuses to connect to private addresses (redirects included). */
export function makeSafeLookup(allowedCidrs = [], { cacheTtlMs = DEFAULT_DNS_CACHE_TTL_MS } = {}) {
  const allowedList = buildAllowedList(allowedCidrs);
  return function lookup(hostname, options, callback) {
    const host = bareHost(hostname);
    lookupAddressesCached(host, options, cacheTtlMs).then(
      (list) => {
        const blocked = list.find((entry) => !isPublicAddress(entry.address, { allowedList }));
        if (blocked) {
          callback(new Error(`SSRF blocked: ${host} resolves to private address ${blocked.address}`));
          return;
        }
        if (options?.all) {
          callback(null, list);
          return;
        }
        callback(null, list[0]?.address, list[0]?.family);
      },
      (error) => {
        callback(error);
      },
    );
  };
}

export const safeLookup = makeSafeLookup();

/**
 * Reject URLs that are not http(s) and hosts that resolve (or literally point)
 * to a private address. A custom lookup is allowed for tests.
 */
export async function assertPublicUrl(
  rawUrl,
  { lookup = dns.promises.lookup, allowedCidrs = [], cacheTtlMs = DEFAULT_DNS_CACHE_TTL_MS } = {},
) {
  let target;
  try {
    target = new URL(String(rawUrl ?? ""));
  } catch {
    throw new Error("invalid URL");
  }
  if (target.protocol !== "https:" && target.protocol !== "http:") {
    throw new Error(`only http(s) URLs are supported (got "${target.protocol}")`);
  }
  if (target.username || target.password) throw new Error("URLs with embedded credentials are not allowed");
  const host = bareHost(target.hostname);
  if (host === "") throw new Error("URL has no host");
  if (net.isIP(host)) {
    if (!isPublicAddress(host, { allowedCidrs })) throw new Error(`SSRF blocked: ${host} is a private address`);
    return target;
  }
  let addresses;
  try {
    addresses =
      lookup === dns.promises.lookup && cacheTtlMs > 0
        ? await lookupAddressesCached(host, { all: true }, cacheTtlMs)
        : await lookup(host, { all: true });
  } catch {
    throw new Error(`cannot resolve host "${host}"`);
  }
  const list = Array.isArray(addresses) ? addresses : [addresses];
  const blocked = list.find((entry) => !isPublicAddress(entry?.address ?? entry, { allowedCidrs }));
  if (blocked) {
    throw new Error(`SSRF blocked: ${host} resolves to private address ${blocked.address ?? blocked}`);
  }
  if (list.length === 0) throw new Error(`cannot resolve host "${host}"`);
  return target;
}
