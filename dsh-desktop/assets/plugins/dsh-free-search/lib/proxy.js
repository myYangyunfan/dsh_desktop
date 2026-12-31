/**
 * Proxy support for the local fetch layers.
 *
 * `fetch_provider.js` (T1 direct) and `fetch_upstream.js` (T2-T4) talk to the
 * network with plain `node:https`, deliberately: the crawl4ai gateway rejects
 * undici's fingerprint with an empty 401. That also means they never see the
 * undici global dispatcher, so a proxy installed by a DSH plugin that owns that
 * dispatcher (e.g. @tr1v3r/dsh-proxy) cannot reach them.
 *
 * This module reads the conventional proxy environment variables and hands the
 * transports a standard CONNECT tunnel agent, so those layers follow the same
 * proxy configuration as everything else. No dependencies: node:http/https/tls
 * only, and it degrades to "no proxy" when nothing is configured.
 *
 * Security note: when a request goes through a tunnel the proxy resolves the
 * hostname, so the SSRF `lookup` hook is bypassed. `httpsGetFollow` therefore
 * keeps validating every hop itself before the tunnel is opened.
 */
import { spawnSync } from "node:child_process";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";

const HTTPS_KEYS = ["https_proxy", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"];
const HTTP_KEYS = ["http_proxy", "HTTP_PROXY", "all_proxy", "ALL_PROXY"];
const NO_PROXY_KEYS = ["no_proxy", "NO_PROXY"];

function firstEnv(env, keys) {
  for (const key of keys) {
    const value = env?.[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

function bareHost(hostname) {
  return String(hostname ?? "")
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
}

/**
 * Read proxy settings from the environment (lowercase wins, uppercase falls
 * back, empty string counts as unset).
 */
export function readProxyEnv(env = process.env) {
  return {
    http: firstEnv(env, HTTP_KEYS),
    https: firstEnv(env, HTTPS_KEYS),
    noProxy: firstEnv(env, NO_PROXY_KEYS),
  };
}

/**
 * 设置页里显式配置的抓取代理。
 *
 * 空串＝没配，继续看环境变量。抓取层走的是 node:http(s) 的 CONNECT 隧道，
 * 没有 SOCKS 客户端，所以只收 http/https。配成 socks5 时不悄悄直连，而是把
 * 原因记下来，由 fetchProxyProblem() 带进报错 —— 静默降级正是 #197 的坑。
 */
let configuredFetchProxy = "";
let configuredFetchProxyError = "";

/** 报错和日志里都不该出现代理的用户名密码。 */
function redactProxy(value) {
  return String(value ?? "").replace(/\/\/[^/@]*@/, "//***@");
}

export function setConfiguredFetchProxy(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  configuredFetchProxy = "";
  configuredFetchProxyError = "";
  if (raw === "") return;
  let parsed;
  try {
    parsed = new URL(raw.includes("://") ? raw : "http://" + raw);
  } catch {
    configuredFetchProxyError = "the configured fetch proxy is not a valid URL";
    return;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    const name = parsed.protocol.replace(/:$/, "");
    configuredFetchProxyError =
      `the fetch layer only implements http/https proxy tunnels, not ${name}; it fell back to a direct connection`;
    return;
  }
  configuredFetchProxy = parsed.toString().replace(/\/$/, "");
}

export function getConfiguredFetchProxy() {
  return configuredFetchProxy;
}

/** 显式配置有问题时的原因（空串＝没问题）。 */
export function fetchProxyProblem() {
  return configuredFetchProxyError;
}

const WIN_INET_SETTINGS_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
const WIN_SYSTEM_PROXY_TTL_MS = 10_000;
const EMPTY_SYSTEM_PROXY = Object.freeze({ http: "", https: "", noProxy: "", problem: "" });
let cachedWindowsProxy = null;
let cachedWindowsProxyAt = 0;

function normalizeHttpProxyUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  let parsed;
  try {
    parsed = new URL(value.includes("://") ? value : "http://" + value);
  } catch {
    return "";
  }
  return parsed.protocol === "http:" || parsed.protocol === "https:"
    ? parsed.toString().replace(/\/$/, "")
    : "";
}

/**
 * Parse `reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings"`
 * output into `{ http, https, noProxy, problem }`. Pure so it can be unit-tested
 * on any OS.
 */
export function parseWindowsProxySettings(regOutput) {
  const text = String(regOutput ?? "");
  if (!text) return { ...EMPTY_SYSTEM_PROXY };
  const enableMatch = /^\s*ProxyEnable\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)/im.exec(text);
  if (!enableMatch || Number(enableMatch[1]) === 0) {
    return { ...EMPTY_SYSTEM_PROXY };
  }
  const serverMatch = /^\s*ProxyServer\s+REG_SZ\s+(.+)$/im.exec(text);
  const rawServer = serverMatch ? serverMatch[1].trim() : "";
  if (!rawServer) return { ...EMPTY_SYSTEM_PROXY };

  let httpProxy = "";
  let httpsProxy = "";
  let hasSocks = false;
  if (rawServer.includes("=")) {
    for (const part of rawServer.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const scheme = part.slice(0, idx).trim().toLowerCase();
      const addr = part.slice(idx + 1).trim();
      if (!addr) continue;
      if (scheme === "http") httpProxy = normalizeHttpProxyUrl(addr);
      else if (scheme === "https") httpsProxy = normalizeHttpProxyUrl(addr);
      else if (scheme === "socks" || scheme === "socks4" || scheme === "socks5") hasSocks = true;
    }
  } else {
    const lower = rawServer.toLowerCase();
    if (/^socks\d*:\/\//.test(lower)) {
      hasSocks = true;
    } else {
      const normalized = normalizeHttpProxyUrl(rawServer);
      httpProxy = normalized;
      httpsProxy = normalized;
    }
  }

  const overrideMatch = /^\s*ProxyOverride\s+REG_SZ\s+(.+)$/im.exec(text);
  const noProxy = overrideMatch
    ? overrideMatch[1]
        .split(";")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(",")
    : "";

  const problem = !httpProxy && !httpsProxy && hasSocks
    ? "the Windows system proxy is SOCKS-only; set fetchProxy to an http/https proxy"
    : "";
  return { http: httpProxy, https: httpsProxy, noProxy, problem };
}

function readWindowsSystemProxy() {
  if (process.platform !== "win32") return EMPTY_SYSTEM_PROXY;
  const now = Date.now();
  if (cachedWindowsProxy && now - cachedWindowsProxyAt < WIN_SYSTEM_PROXY_TTL_MS) {
    return cachedWindowsProxy;
  }
  let result = EMPTY_SYSTEM_PROXY;
  try {
    const probe = spawnSync("reg", ["query", WIN_INET_SETTINGS_KEY], {
      encoding: "utf8",
      timeout: 1500,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout) {
      result = parseWindowsProxySettings(probe.stdout);
    }
  } catch {
    result = EMPTY_SYSTEM_PROXY;
  }
  cachedWindowsProxy = result;
  cachedWindowsProxyAt = now;
  return result;
}

/** Combine env proxy settings with a system proxy fallback when env is empty. */
export function mergeSystemProxyFallback(envSettings, systemSettings) {
  if (envSettings.http || envSettings.https) return envSettings;
  if (!systemSettings || (!systemSettings.http && !systemSettings.https)) return envSettings;
  return {
    http: systemSettings.http,
    https: systemSettings.https,
    noProxy: envSettings.noProxy || systemSettings.noProxy || "",
  };
}

function resolveFetchProxyState(env = process.env) {
  const envSettings = readProxyEnv(env);
  if (configuredFetchProxy !== "") {
    return {
      settings: { ...envSettings, http: configuredFetchProxy, https: configuredFetchProxy },
      source: "configured",
      problem: "",
    };
  }
  if (configuredFetchProxyError) {
    return { settings: envSettings, source: "env", problem: configuredFetchProxyError };
  }
  if (envSettings.http || envSettings.https) {
    return { settings: envSettings, source: "env", problem: "" };
  }
  if (env === process.env && process.platform === "win32") {
    const system = readWindowsSystemProxy();
    if (system.http || system.https) {
      return {
        settings: mergeSystemProxyFallback(envSettings, system),
        source: "system",
        problem: "",
      };
    }
    return { settings: envSettings, source: "none", problem: system.problem || "" };
  }
  return { settings: envSettings, source: "none", problem: "" };
}

/** 抓取层实际使用的代理：显式配置 > 环境变量 > Windows 系统代理。 */
export function readFetchProxy(env = process.env) {
  return resolveFetchProxyState(env).settings;
}

/**
 * `no_proxy` matcher: comma separated rules, optional leading dot, optional
 * port, `*` wildcard (including Windows `ProxyOverride` rules like `192.168.*`
 * and `*.local`), and `<local>` for unqualified hostnames. A rule matches the
 * host itself and any subdomain.
 */
export function matchesNoProxy(hostname, noProxy, port = "") {
  const host = bareHost(hostname);
  if (!host) return false;
  for (const raw of String(noProxy ?? "").split(",")) {
    let rule = raw.trim().toLowerCase();
    if (!rule) continue;
    if (rule === "*") return true;
    if (rule === "<local>") {
      if (!host.includes(".") && !host.includes(":")) return true;
      continue;
    }
    const withPort = rule.match(/^(.*):(\d+)$/);
    if (withPort && !withPort[1].endsWith("]")) {
      rule = withPort[1];
      if (port && String(port) !== withPort[2]) continue;
    }
    rule = rule.replace(/^\[/, "").replace(/\]$/, "");
    if (!rule) continue;
    if (rule.includes("*")) {
      const pattern = "^" + rule.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$";
      if (new RegExp(pattern).test(host)) return true;
      continue;
    }
    rule = rule.replace(/^\./, "");
    if (!rule) continue;
    if (host === rule || host.endsWith("." + rule)) return true;
  }
  return false;
}

function isLoopback(hostname) {
  const host = bareHost(hostname);
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host === "0.0.0.0") return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

/**
 * Pick the proxy URL that applies to one target, or "" when the request must go
 * direct (loopback always bypasses; SOCKS URLs are not supported here).
 */
export function proxyForTarget(rawUrl, settings = readFetchProxy()) {
  const target = new URL(String(rawUrl));
  const hostname = bareHost(target.hostname);
  const port = target.port || (target.protocol === "https:" ? "443" : "80");
  if (isLoopback(hostname) || matchesNoProxy(hostname, settings.noProxy, port)) return "";
  const candidate = target.protocol === "https:" ? settings.https : settings.http;
  if (!candidate) return "";
  let proxy;
  try {
    proxy = new URL(candidate.includes("://") ? candidate : "http://" + candidate);
  } catch {
    return "";
  }
  return proxy.protocol === "http:" || proxy.protocol === "https:" ? proxy.toString() : "";
}

/**
 * Open one CONNECT tunnel to `host:port` through `proxy` and hand the socket
 * back. `secure` decides whether TLS is layered on top of the tunnel; the raw
 * socket itself is never kept alive (a tunnel is bound to one target).
 */
function openTunnel(proxy, options, timeoutMs, secure, callback) {
  const host = options.host;
  const port = options.port || (secure ? 443 : 80);
  const headers = { host: host + ":" + port };
  if (proxy.username || proxy.password) {
    const raw = decodeURIComponent(proxy.username) + ":" + decodeURIComponent(proxy.password);
    headers["proxy-authorization"] = "Basic " + Buffer.from(raw).toString("base64");
  }
  const transport = proxy.protocol === "https:" ? https : http;
  const connect = transport.request({
    host: proxy.hostname,
    port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
    method: "CONNECT",
    path: host + ":" + port,
    headers,
    agent: false,
    setHost: false,
  });
  let settled = false;
  // 失败时连同底层 socket 一起销毁：半开的隧道 socket 会一直占着代理连接。
  let tunnelSocket = null;
  const fail = (error) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    try { tunnelSocket?.destroy(); } catch { /* 忽略 */ }
    try { connect.destroy(); } catch { /* 忽略 */ }
    callback(error);
  };
  // 代理收下 CONNECT 却既不隧道也不关闭时，https.Agent 不会自己超时：必须显式兜底，
  // 否则请求永远停在建连阶段（web_fetch 的工具级超时才把它收走）。
  const timer = setTimeout(
    () => fail(new Error("proxy " + proxy.host + " did not complete CONNECT " + host + ":" + port + " in " + timeoutMs + "ms")),
    timeoutMs
  );
  timer.unref?.();
  connect.once("error", (error) => fail(new Error("proxy " + proxy.host + ": " + error.message)));
  connect.once("response", (res) => {
    res.resume();
    fail(new Error("proxy " + proxy.host + " refused CONNECT " + host + ":" + port + ": HTTP " + res.statusCode));
  });
  connect.once("connect", (res, socket) => {
    tunnelSocket = socket;
    if (res.statusCode !== 200) {
      fail(new Error("proxy " + proxy.host + " refused CONNECT " + host + ":" + port + ": HTTP " + res.statusCode));
      return;
    }
    // 明文 http 目标：CONNECT 之后直接把这个 socket 交给 http.Agent，不叠 TLS。
    if (!secure) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.once("error", (error) => socket.destroy(error));
      callback(null, socket);
      return;
    }
    // 隧道在 TLS 之前被对端关掉：tls.connect 可能只给出 close，这里直接兜住。
    socket.once("close", () => fail(new Error("proxy " + proxy.host + " closed the tunnel to " + host + ":" + port + " before TLS completed")));
    socket.once("error", (error) => fail(error));
    const secureSocket = tls.connect({
      socket,
      servername: options.servername || options.host,
      ALPNProtocols: options.ALPNProtocols,
      rejectUnauthorized: options.rejectUnauthorized !== false,
    });
    secureSocket.once("secureConnect", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(null, secureSocket);
    });
    secureSocket.once("error", (error) => fail(error));
    // 隧道在握手完成前被对端关掉时只有 close，没有 error。
    secureSocket.once("close", () => fail(new Error("proxy " + proxy.host + " closed the tunnel to " + host + ":" + port + " before TLS completed")));
  });
  connect.end();
}

/** `https.Agent` that opens every connection through a CONNECT tunnel on the given proxy. */
export class TunnelAgent extends https.Agent {
  #proxy;

  constructor(proxyUrl, options = {}) {
    super({ keepAlive: false, maxSockets: 16, ...options });
    this.#proxy = new URL(String(proxyUrl));
    this.proxyUrl = this.#proxy.toString();
    this.tunnelTimeoutMs = options.tunnelTimeoutMs ?? 15000;
  }

  createConnection(options, callback) {
    openTunnel(this.#proxy, options, this.tunnelTimeoutMs, true, callback);
  }
}

/**
 * The same CONNECT tunnel for plain `http:` targets: the tunnel socket is used
 * as it is, so a proxy-only egress can fetch http pages too instead of failing
 * with a TLS handshake against an origin that does not speak TLS.
 */
export class HttpTunnelAgent extends http.Agent {
  #proxy;

  constructor(proxyUrl, options = {}) {
    super({ keepAlive: false, maxSockets: 16, ...options });
    this.#proxy = new URL(String(proxyUrl));
    this.proxyUrl = this.#proxy.toString();
    this.tunnelTimeoutMs = options.tunnelTimeoutMs ?? 15000;
  }

  createConnection(options, callback) {
    openTunnel(this.#proxy, options, this.tunnelTimeoutMs, false, callback);
  }
}

/**
 * Build the agent a layer should use for one request, or `null` to go direct.
 * `cache` keys agents by proxy URL (and scheme) so repeated fetches reuse the same instance.
 */
export function agentForUrl(rawUrl, { settings = readFetchProxy(), cache = new Map() } = {}) {
  const proxyUrl = proxyForTarget(rawUrl, settings);
  if (!proxyUrl) return null;
  const secure = new URL(String(rawUrl)).protocol !== "http:";
  const key = secure ? proxyUrl : "http+" + proxyUrl;
  const existing = cache.get(key);
  if (existing) return existing;
  const agent = secure ? new TunnelAgent(proxyUrl) : new HttpTunnelAgent(proxyUrl);
  cache.set(key, agent);
  return agent;
}

/** Human readable one-liner for logs/tests. */
export function describeProxyEnv(env = process.env) {
  const settings = readProxyEnv(env);
  const parts = [];
  if (settings.https) parts.push("https=" + settings.https);
  if (settings.http && settings.http !== settings.https) parts.push("http=" + settings.http);
  if (settings.noProxy) parts.push("no_proxy=" + settings.noProxy);
  return parts.length ? parts.join(" ") : "direct";
}

/**
 * 这个目标实际会走哪个代理，给报错和日志用。
 *
 * #197：抓取失败时只写「browser: no output (timeout or launch failure)」，
 * 用户会以为是浏览器没装。把本次真正用的代理写出来，一眼能看出是不是没配。
 */
export function describeFetchProxy(rawUrl, env = process.env) {
  let target = "";
  let host = "";
  const state = resolveFetchProxyState(env);
  try {
    host = bareHost(new URL(String(rawUrl)).hostname);
    target = proxyForTarget(rawUrl, state.settings);
  } catch {
    return "none (unparsable target)";
  }
  if (target) {
    const label = redactProxy(target.replace(/\/$/, ""));
    return state.source === "system" ? `${label} (system)` : label;
  }
  if (state.problem) return "none (" + state.problem + ")";
  if (isLoopback(host)) return "none (loopback)";
  if (matchesNoProxy(host, state.settings.noProxy)) return "none (no_proxy)";
  return "none";
}
