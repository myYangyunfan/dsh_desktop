/**
 * Unified outbound network policy for every user-URL fetch path.
 *
 * - URL validation: http(s) only, no embedded credentials, public addresses only
 *   (with the optional `allowFakeIpCidrs` allow-list for transparent proxies).
 * - Connection: `makeSafeLookup` binds DNS validation to the actual connect.
 * - Proxy: `agentForUrl` selects the configured tunnel; before opening it the
 *   target host is resolved through the same safe lookup (best effort; the
 *   upstream proxy still resolves the hostname itself).
 * - Redirects: callers pass this guard to `httpsGetFollow`, which routes every
 *   hop through `route()` so private/scheme-changing redirects are rejected.
 */
import net from "node:net";
import { assertPublicUrl, isPublicAddress, makeSafeLookup } from "./ssrf.js";
import { agentForUrl } from "./proxy.js";

export { isPublicAddress } from "./ssrf.js";

function bareHost(hostname) {
  return String(hostname ?? "").replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
}

export function createNetGuard({ allowedCidrs = [], resolve, proxyFor, cache = new Map(), dnsCacheTtlMs } = {}) {
  const allowed = Array.isArray(allowedCidrs) ? [...allowedCidrs] : [];
  const lookupOptions = dnsCacheTtlMs === undefined ? undefined : { cacheTtlMs: dnsCacheTtlMs };
  const safeLookup = makeSafeLookup(allowed, lookupOptions);
  const proxySelector = typeof proxyFor === "function" ? proxyFor : (url, options) => agentForUrl(url, options);

  const assertUrl = (rawUrl, options = {}) =>
    assertPublicUrl(rawUrl, {
      allowedCidrs: allowed,
      ...(typeof resolve === "function" ? { lookup: resolve } : {}),
      ...(dnsCacheTtlMs === undefined ? {} : { cacheTtlMs: dnsCacheTtlMs }),
      ...options,
    });

  const checkHost = (host) =>
    new Promise((resolveHost, rejectHost) => {
      const h = bareHost(host);
      const family = net.isIP(h);
      if (family) {
        if (!isPublicAddress(h, { allowedCidrs: allowed })) {
          rejectHost(new Error(`SSRF blocked: ${h} is a private address`));
          return;
        }
        resolveHost([{ address: h, family }]);
        return;
      }
      safeLookup(h, { all: true }, (error, addresses) => {
        if (error) {
          rejectHost(error);
          return;
        }
        if (!Array.isArray(addresses) || addresses.length === 0) {
          rejectHost(new Error(`cannot resolve host "${h}"`));
          return;
        }
        resolveHost(addresses);
      });
    });

  async function route(rawUrl, { cache: routeCache = cache, proxy = true } = {}) {
    const target = await assertUrl(rawUrl);
    const host = bareHost(target.hostname);
    const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
    const agent = proxy ? proxySelector(target.toString(), { cache: routeCache }) : null;
    // A tunnel proxy resolves the hostname itself, so the transport `lookup`
    // hook never runs. When `resolve` was customized, still validate against the
    // real DNS via `safeLookup`; otherwise `assertUrl` above already did.
    if (agent && typeof resolve === "function") await checkHost(host);
    return { target, host, port, agent, lookup: safeLookup };
  }

  return { allowedCidrs: allowed, lookup: safeLookup, assertUrl, checkHost, route };
}
