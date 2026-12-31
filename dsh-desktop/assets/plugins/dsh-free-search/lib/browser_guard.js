// #232：浏览器层的 SSRF 守卫代理。
//
// T1 直连用 makeSafeLookup 把 DNS 校验和建连绑在一起，但 T1.5 的无头浏览器
// 自己解析域名、自己跟随重定向、自己加载子资源——只校验初始 URL 挡不住
// 302/meta refresh/JS 跳转到 127.0.0.1 或内网。这里为每次浏览器抓取起一个
// 只监听 127.0.0.1 的临时 HTTP 代理（支持普通 HTTP 转发和 HTTPS CONNECT 隧道），
// 浏览器所有流量都经它转发；每个目标主机在连接前都过 makeSafeLookup（解析结果
// 直接用于建连，避免二次解析/DNS rebinding），私有地址直接 403。
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { createNetGuard } from "./net_guard.js";
import { proxyForTarget, readFetchProxy, readProxyEnv } from "./proxy.js";

function bareHost(hostname) {
  return String(hostname ?? "").replace(/^\[/, "").replace(/\]$/, "").replace(/\.$/, "");
}

function proxyAuthHeaders(proxyUrl) {
  if (!proxyUrl.username && !proxyUrl.password) return {};
  const raw = decodeURIComponent(proxyUrl.username) + ":" + decodeURIComponent(proxyUrl.password);
  return { "proxy-authorization": "Basic " + Buffer.from(raw).toString("base64") };
}

function parseAuthority(authority, defaultPort) {
  const raw = String(authority ?? "").trim();
  if (raw === "") return null;
  let host = "";
  let portText = "";
  if (raw.startsWith("[")) {
    const close = raw.indexOf("]");
    if (close < 0) return null;
    host = raw.slice(1, close);
    const rest = raw.slice(close + 1);
    if (rest.startsWith(":")) portText = rest.slice(1);
    else if (rest !== "") return null;
  } else {
    const colon = raw.lastIndexOf(":");
    if (colon > 0 && raw.indexOf(":") === colon) {
      host = raw.slice(0, colon);
      portText = raw.slice(colon + 1);
    } else {
      host = raw;
    }
  }
  host = bareHost(host);
  if (!host) return null;
  const port = portText === "" ? defaultPort : Number(portText);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  return { host, port };
}

export function browserGuardProxyArgs(proxyUrl) {
  return [
    `--proxy-server=${proxyUrl}`,
    // Chromium 默认对 localhost/loopback 隐式绕过代理；去掉这条隐式规则，
    // 页面跳到 127.0.0.1 时也必须经过守卫代理并被拒绝。
    "--proxy-bypass-list=<-loopback>",
  ];
}

export function createBrowserGuardProxy({ allowedCidrs = [], proxyMode = "system" } = {}) {
  const allowed = Array.isArray(allowedCidrs) ? allowedCidrs : [];
  const netGuard = createNetGuard({ allowedCidrs: allowed });
  const safeLookup = netGuard.lookup;
  const checkHost = netGuard.checkHost;
  const sockets = new Set();

  const upstreamFor = (targetUrl) => {
    if (proxyMode === "direct") return "";
    const settings = proxyMode === "follow" ? readFetchProxy() : readProxyEnv();
    try {
      return proxyForTarget(targetUrl, settings) || "";
    } catch {
      return "";
    }
  };

  const forwardHttp = (req, res, target, host, port) => {
    const headers = { ...req.headers, host: target.host };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];
    const fail = (status = 502) => {
      if (!res.headersSent) res.writeHead(status, { "content-type": "text/plain", connection: "close" });
      try { res.end(); } catch { /* ignore */ }
    };
    const upstreamProxy = upstreamFor(target.href);
    let upstream;
    if (upstreamProxy) {
      const proxy = new URL(upstreamProxy);
      const transport = proxy.protocol === "https:" ? https : http;
      const auth = proxyAuthHeaders(proxy);
      if (auth["proxy-authorization"]) headers["proxy-authorization"] = auth["proxy-authorization"];
      upstream = transport.request(
        {
          host: bareHost(proxy.hostname),
          port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
          method: req.method,
          path: target.href,
          headers,
          agent: false,
        },
        (pres) => {
          res.writeHead(pres.statusCode ?? 502, pres.headers);
          pres.pipe(res);
        }
      );
    } else {
      const transport = target.protocol === "https:" ? https : http;
      upstream = transport.request(
        {
          host,
          port,
          method: req.method,
          path: target.pathname + target.search,
          headers,
          lookup: safeLookup,
          agent: false,
          // 明文 HTTP 直接连目标；不跟随浏览器侧重定向，浏览器会再发新请求经过守卫。
        },
        (pres) => {
          res.writeHead(pres.statusCode ?? 502, pres.headers);
          pres.pipe(res);
        }
      );
    }
    upstream.on("error", () => fail(502));
    req.on("error", () => { try { upstream.destroy(); } catch { /* ignore */ } fail(400); });
    res.on("close", () => { if (!res.writableEnded) { try { upstream.destroy(); } catch { /* ignore */ } } });
    req.pipe(upstream);
  };

  const handleConnect = (req, clientSocket, head) => {
    const target = parseAuthority(req.url, 443);
    const reject = (status = "403 Forbidden") => {
      try { clientSocket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`); } catch { /* ignore */ }
    };
    if (!target) {
      reject("400 Bad Request");
      return;
    }
    // 让 Node 的 socket 在出错时自动销毁，避免悬空连接。
    clientSocket.on("error", () => clientSocket.destroy());
    checkHost(target.host)
      .then(() => {
        const targetUrl = `https://${target.host.includes(":") ? `[${target.host}]` : target.host}:${target.port}/`;
        const upstreamProxy = upstreamFor(targetUrl);
        if (upstreamProxy) {
          const proxy = new URL(upstreamProxy);
          const transport = proxy.protocol === "https:" ? https : http;
          const authority = req.url;
          const pReq = transport.request({
            host: bareHost(proxy.hostname),
            port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
            method: "CONNECT",
            path: authority,
            headers: {
              host: authority,
              ...proxyAuthHeaders(proxy),
            },
            agent: false,
          });
          pReq.once("connect", (pRes, pSocket, pHead) => {
            if (pRes.statusCode !== 200) {
              try { pSocket.destroy(); } catch { /* ignore */ }
              reject("502 Bad Gateway");
              return;
            }
            clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
            if (pHead?.length) clientSocket.write(pHead);
            if (head?.length) pSocket.write(head);
            pSocket.on("error", () => clientSocket.destroy());
            clientSocket.on("error", () => pSocket.destroy());
            pSocket.pipe(clientSocket);
            clientSocket.pipe(pSocket);
          });
          pReq.once("error", () => reject("502 Bad Gateway"));
          pReq.end();
          return;
        }
        const upstream = net.connect({
          host: target.host,
          port: target.port,
          lookup: safeLookup,
        });
        upstream.once("connect", () => {
          clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
          if (head?.length) upstream.write(head);
          upstream.on("error", () => clientSocket.destroy());
          upstream.pipe(clientSocket);
          clientSocket.pipe(upstream);
        });
        upstream.once("error", () => {
          try { upstream.destroy(); } catch { /* ignore */ }
          reject("502 Bad Gateway");
        });
      })
      .catch(() => reject("403 Forbidden"));
  };

  const server = http.createServer((req, res) => {
    let target;
    try {
      if (!/^https?:\/\//i.test(String(req.url ?? ""))) {
        res.writeHead(400, { "content-type": "text/plain" });
        res.end("proxy request must use an absolute http(s) URL");
        return;
      }
      target = new URL(req.url);
      if (target.username || target.password) throw new Error("credentials in URL");
    } catch {
      res.writeHead(400, { "content-type": "text/plain" });
      res.end("bad proxy request");
      return;
    }
    const host = bareHost(target.hostname);
    const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
    checkHost(host)
      .then(() => forwardHttp(req, res, target, host, port))
      .catch((error) => {
        if (!res.headersSent) {
          res.writeHead(403, { "content-type": "text/plain", connection: "close" });
        }
        res.end(`SSRF blocked: ${error?.message ?? String(error)}`);
      });
  });
  server.on("connect", handleConnect);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  return new Promise((resolve, reject) => {
    const onError = (error) => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        port,
        url: `http://127.0.0.1:${port}`,
        close() {
          for (const socket of sockets) {
            try { socket.destroy(); } catch { /* ignore */ }
          }
          try { server.close(); } catch { /* ignore */ }
          server.closeAllConnections?.();
        },
      });
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(0, "127.0.0.1");
  });
}
