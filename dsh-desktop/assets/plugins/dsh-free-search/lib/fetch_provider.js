// 质量链 fetch provider：接管宿主 web_fetch（替代基础 http provider）。
// T1 直连（http/https 均支持，按目标协议选 transport；跟随重定向，仅文本类内容）→ T2 exa contents（$1/1000 页，清洗正文 markdown，文本质量好且便宜）
// → T3 firecrawl（Markdown，反爬/JS/PDF）→ T4 crawl4ai → Parallel MCP（默认免 key）。
// firecrawl 额度保护：仅在前层（直连/exa）失败时才走；exa 失败静默降级不抛。
// 契约：WebFetchResult { url, statusCode, body: {kind:'html'|'text', content}, truncated }（CLOSED 联合类型）。
// ponytail: 无服务级令牌桶——web_fetch 为单发用户/agent 驱动调用，非扇出；若未来批量调用再引入共享调度。

import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { callDeepSeekFetch, callExa, callFirecrawl, callCrawl4ai, callParallel, callYuanbaoPro, htmlToText } from "./fetch_upstream.js";
import { isDomainBlocked } from "./domain_filter.js";
import { stripLoneSurrogates } from "./safe_text.js";
import { createNetGuard } from "./net_guard.js";
import { proxyForTarget, describeFetchProxy } from "./proxy.js";
import { extractMainHtml } from "./html_extract.js";
import { githubRequestUrl, restoreGithubUrl } from "./github_prefix.js";
import { createBrowserGuardProxy, browserGuardProxyArgs } from "./browser_guard.js";

const T1_MIN_CHARS = 300;
export const FETCH_CACHE_READ_MAX_AGE_MS = 5 * 60 * 1000;
const TEXTUAL = /text\/|json|xml|javascript|application\/json/i;

/**
 * PDF 是二进制，不是文本。这一条要在浏览器层之前判掉（#170）。
 *
 * 直连不会把 PDF 当文本收下（`TEXTUAL` 不匹配 `application/pdf`），但无头浏览器的
 * `--dump-dom` 会把 PDF 阅读器外壳（工具栏、页码、canvas）当 HTML 交回来，长度远超
 * `T1_MIN_CHARS`，于是被当成正文返回。宿主再拿那份外壳转 Markdown，正文就是空的。
 * 结果是：浏览器层「成功」了，能真正解析 PDF 的 firecrawl 永远轮不到。
 *
 * 判据有两条，任一成立即视为 PDF：
 *   1. URL 的 pathname 以 `.pdf` 结尾（query / hash 不影响）；
 *   2. 直连响应头的 content-type 含 pdf。
 * 第 2 条在直连抛异常（代理不通等）时拿不到，所以第 1 条是主判据。
 */
const PDF_PATH = /\.pdf$/i;
/** 浏览器 dump 出来的 DOM 是不是 PDF 阅读器外壳（浏览器内置 viewer 的特征串）。 */
const PDF_VIEWER_SHELL = /mhjfbmdgcfjbbpaeojofohoefgiehjai|chrome-extension:\/\/[^"']+\/index\.html|pdfjs|PDFViewer|application\/pdf/i;

export function isPdfTarget(url) {
  try {
    return PDF_PATH.test(new URL(String(url)).pathname);
  } catch {
    return PDF_PATH.test(String(url ?? "").split(/[?#]/)[0]);
  }
}

export function isPdfContentType(contentType) {
  return /pdf/i.test(String(contentType ?? ""));
}

export function looksLikePdfViewerShell(html) {
  return PDF_VIEWER_SHELL.test(String(html ?? "").slice(0, 4000));
}

/**
 * 去掉宿主 turndown 一定会删除、却仍占字符预算的不可见内容（style / script /
 * noscript / 注释，以及超长的 base64 data: 资源）。
 *
 * 宿主的 web_fetch 会先把 HTML 截到 fetchMaxOutputChars（默认 2e5）再转 Markdown，
 * 而不少站点（The Guardian、BBC 等）把上百 KB 的内联 CSS 放在 <head> 里，正文
 * 因此在转换前就被截没，只剩 <title>。先剥掉这些必然被丢弃的内容，等于把字符
 * 预算让给正文，对宿主零侵入。
 *
 * 取舍：`<noscript>` 里放正文的站点会抓空——这类站点极少，且启用 JS 的浏览器
 * 本来也看不到 noscript 内容；data: 只删长度 ≥ 512 的，避免误伤短的内联图标。
 */
export function slimHtml(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "")
    // template 的内容同样不渲染，但会占字符预算（宿主 turndown 也丢弃它）。
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, "")
    .replace(/(src|href)\s*=\s*(["'])data:[^"']{512,}\2/gi, '$1=""');
}

/**
 * #225：微信公众号文章把正文容器 `#js_content` 先写成
 * `style="visibility: hidden; opacity: 0"`，等页面脚本加载后再显示。
 * T1 直连拿到的是脚本执行前的 HTML；宿主把 HTML 转 Markdown 时会按内联样式
 * 丢掉不可见元素，于是正文整块消失，只剩标题和作者。
 *
 * 只对 mp.weixin.qq.com 的 `#js_content` 开标签做定向清理，去掉隐藏声明；
 * 其他站点和其他元素的隐藏样式保持原样（可能是防爬用的隐藏文本）。
 */
export function isWeChatArticleUrl(url) {
  try {
    const host = new URL(String(url)).hostname.toLowerCase();
    return host === "mp.weixin.qq.com" || host.endsWith(".mp.weixin.qq.com");
  } catch {
    return false;
  }
}

/** #232：守卫代理拒绝私有目标后，浏览器 dump 出来的错误页不能当成正文返回。 */
export function looksLikeBrowserErrorPage(html) {
  const head = String(html ?? "").slice(0, 12000);
  if (/\bERR_(?:PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED)\b/.test(head)) return true;
  if ((/id=["']main-frame-error["']/i.test(head) || /class=["'][^"']*\bneterror\b/i.test(head)) && /\bERR_[A-Z_]+\b/.test(head)) {
    return true;
  }
  return false;
}

// #259：Cloudflare / WAF 挑战页（含中文等本地化页面）不能当成 200 正文返回。
// 强特征放宽到可见正文 <= 2500 字；会出现在正常 Cloudflare 站点上的脚本特征
// （如 challenge-platform/scripts/jsd/main.js）和文本特征仅在短正文时生效，避免误杀长文章。
const CHALLENGE_STRONG_HTML =
  /\bwindow\._cf_chl_opt\b|\bid\s*=\s*["'](?:challenge-running|challenge-stage|challenge-form|cf-challenge-running|cf-error-details)["']|\bclass\s*=\s*["'][^"']*\bcf-browser-verification\b/i;
const CHALLENGE_TITLE =
  /<title[^>]*>\s*(?:just a moment[.…\s]*|attention required!\s*\|\s*cloudflare|checking your browser[^<]*|verify you are human[^<]*|请稍候[.…\s]*|安全验证|正在进行安全验证[^<]*)\s*<\/title>/i;
const CHALLENGE_SOFT_HTML =
  /\/cdn-cgi\/challenge-platform\/|<script[^>]+src\s*=\s*["']https?:\/\/challenges\.cloudflare\.com\//i;
const CHALLENGE_TEXT =
  /正在进行安全验证|由\s*cloudflare\s*提供的性能和安全服务|enable javascript and cookies to continue|checking if the site connection is secure|verify you are human|performing security verification|attention required!\s*\|\s*cloudflare|cloudflare ray id/i;
const CHALLENGE_STRONG_MAX_VISIBLE = 2500;
const CHALLENGE_SOFT_MAX_VISIBLE = 1500;

export function looksLikeChallengePage(html) {
  const source = String(html ?? "");
  if (source === "") return false;
  const head = source.slice(0, 20000);
  const visible = htmlToText(slimHtml(source));
  if (visible.length <= CHALLENGE_STRONG_MAX_VISIBLE) {
    if (CHALLENGE_STRONG_HTML.test(head) || CHALLENGE_TITLE.test(head)) return true;
  }
  if (visible.length <= CHALLENGE_SOFT_MAX_VISIBLE) {
    if (CHALLENGE_SOFT_HTML.test(head)) return true;
    if (visible.length > 0) {
      if (CHALLENGE_TEXT.test(visible)) return true;
      if (/请稍候/.test(visible) && /cloudflare|ray\s*id|验证|安全/i.test(visible)) return true;
    }
  }
  return false;
}

// #259：区分「正常短页面/小型 SPA 外壳」（#226，如 300B–706B）与「体积庞大但几乎无正文」的假 200 空壳
// （如 Reddit 未渲染出的 JS 外壳）。只有后者（且满足无查询串、未拉黑等公开 URL 约束）才继续交给云端层，
// 云端全失败时仍把 shortHtml 作为最终保底返回。
const HOLLOW_SHELL_MIN_RAW_BYTES = 8192;
const HOLLOW_SHELL_MAX_VISIBLE_CHARS = 100;

export function looksLikeHollowShell(rawHtml, visibleText) {
  return String(rawHtml ?? "").length >= HOLLOW_SHELL_MIN_RAW_BYTES &&
    String(visibleText ?? "").trim().length <= HOLLOW_SHELL_MAX_VISIBLE_CHARS;
}

export function revealWeChatContent(html, url) {
  const source = String(html ?? "");
  if (source === "" || !isWeChatArticleUrl(url)) return source;
  return source.replace(
    /<([a-zA-Z][-\w:]*)\b[^>]*\bid\s*=\s*(["'])js_content\2[^>]*>/i,
    (tag) => tag
      .replace(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i, (match, doubleQuoted, singleQuoted) => {
        const quote = doubleQuoted !== undefined ? '"' : "'";
        const css = doubleQuoted !== undefined ? doubleQuoted : singleQuoted;
        const cleaned = css
          .split(";")
          .map((decl) => decl.trim())
          .filter((decl) => {
            if (decl === "") return false;
            const colon = decl.indexOf(":");
            if (colon < 0) return true;
            const name = decl.slice(0, colon).trim().toLowerCase();
            const value = decl
              .slice(colon + 1)
              .trim()
              .toLowerCase()
              .replace(/\s*!important\s*$/, "");
            if (name === "visibility" && /^(hidden|collapse)\b/.test(value)) return false;
            if (name === "opacity" && /^(?:0+(?:\.0+)?|\.0+)$/.test(value)) return false;
            if (name === "display" && value === "none") return false;
            return true;
          })
          .join("; ");
        return cleaned === "" ? "" : ` style=${quote}${cleaned}${quote}`;
      })
      .replace(/\shidden(?=[\s/>=])/i, "")
  );
}

// ---------- T1.5：系统浏览器无头渲染（执行 JS 过挑战；无浏览器/失败/超时则静默跳过） ----------
const BROWSER_CANDIDATES = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/opt/google/chrome/chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/usr/bin/microsoft-edge",
  "/usr/bin/microsoft-edge-stable",
];
// #160：自定义浏览器路径。空 = 自动探测候选表；填了就只认这一个，
// 找不到时**不回落**候选表 —— 用户以为自己指定了 A 却悄悄跑成 B，
// 比直接跳过这一层更难排查。
let cachedBrowserKey;
let cachedBrowserPath; // undefined = 未检测；null = 无浏览器
function findSystemBrowser(customPath = "") {
  const custom = String(customPath ?? "").trim();
  const cacheKey = custom;
  if (cachedBrowserKey === cacheKey && cachedBrowserPath !== undefined) return cachedBrowserPath;
  cachedBrowserKey = cacheKey;
  cachedBrowserPath = null;
  if (custom) {
    try {
      if (existsSync(custom)) cachedBrowserPath = custom;
    } catch {
      // 路径不可读：当作没有
    }
    return cachedBrowserPath;
  }
  for (const p of BROWSER_CANDIDATES) {
    try {
      if (existsSync(p)) {
        cachedBrowserPath = p;
        break;
      }
    } catch {
      // 忽略检测错误
    }
  }
  return cachedBrowserPath;
}

/** 测试用：清掉探测缓存。 */
export function resetBrowserCache() {
  cachedBrowserKey = undefined;
  cachedBrowserPath = undefined;
}

/** 测试用/诊断用：当前会选中的浏览器路径（未命中为 null）。 */
export function detectBrowser(customPath = "") {
  return findSystemBrowser(customPath);
}

/**
 * 无头浏览器的代理参数（#201）。
 *
 * Chromium 在没有任何代理参数时会去读平台代理：Linux KDE 的 kioslaverc、GNOME 的
 * GSettings、Windows 的 WinINET、macOS 的网络设置。以前这里只在插件解析出代理时
 * 才传参数，于是「插件没配代理」和「浏览器走了桌面代理」会同时成立，而报错只写
 * `proxy: none` —— 分不清是站点挂了还是代理没配好。
 *
 *   system  不传参数，交给 Chromium 读系统 / 桌面代理（默认，保持原行为）
 *   direct  强制直连
 *   follow  跟随抓取层：有显式代理就用，没有就直连
 *
 * --no-proxy-server 的优先级高于 --proxy-server，两参数同时给会强制直连，
 * 所以三条分支互斥。
 */
export const BROWSER_PROXY_MODES = ["system", "direct", "follow"];

export function browserProxyArgs(mode, proxy = "") {
  const picked = BROWSER_PROXY_MODES.includes(String(mode ?? "")) ? String(mode) : "system";
  const value = String(proxy ?? "").trim();
  if (picked === "direct") return ["--no-proxy-server"];
  if (picked === "follow") return value !== "" ? [`--proxy-server=${value}`] : ["--no-proxy-server"];
  return [];
}

// T1.5 浏览器内核/后端（Discussion #226）："" = 自动（默认）、chromium 系或 moli。
// 空字符串与 browserPath / uiLang 等设置的「留空＝自动」一致，也避开引擎 id "auto"。
// auto 只在显式 browserPath 的文件名为 moli / moli.exe 时选 Moli，其余维持 Chromium。
export const BROWSER_BACKENDS = ["", "chromium", "moli"];

export function normalizeBrowserBackend(backend) {
  const raw = String(backend ?? "").trim().toLowerCase();
  if (raw === "auto") return "";
  return BROWSER_BACKENDS.includes(raw) ? raw : "";
}

export function resolveBrowserBackend(browserPath = "", backend = "") {
  const requested = normalizeBrowserBackend(backend);
  if (requested !== "") return requested;
  const base = String(browserPath ?? "").split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, "");
  return base === "moli" ? "moli" : "chromium";
}

export function moliBrowserArgs({ guardUrl, tmpDir, url, timeoutMs = 25000 }) {
  // Moli 自身超时略小于外层超时（默认外层 25s -> Moli 20s），避免总是走到强杀。
  const innerTimeout = Math.max(1000, Math.floor(Number(timeoutMs) || 25000) - 5000);
  return [
    "fetch",
    "--dump", "html",
    "--wait", "idle",
    "--timeout-ms", String(innerTimeout),
    // #232：与 Chromium 一样固定经过本地守卫代理；三档出口由守卫按 proxyMode 决定。
    "--http-proxy", String(guardUrl),
    // Moli 默认读环境 NO_PROXY，127.0.0.1 会绕过代理直连（实测金丝雀可达）：
    // 显式置空 bypass 列表，并在子进程 env 里清空 NO_PROXY，保证回环请求也进守卫代理。
    "--http-no-proxy", "",
    // Moli 1.1.33+ 把 profile 放进本次临时目录，强杀也不留 moli-storage-*；
    // 配合子进程 TMPDIR/TMP/TEMP 兼容 1.1.32 等旧版。
    "--profile-dir", join(tmpDir, "profile"),
    url,
  ];
}

export async function browserDumpDom(browserPath, url, { timeoutMs = 25000, signal, proxyMode = "system", allowedCidrs = [], backend = "", spawnChild = spawn } = {}) {
  const useMoli = resolveBrowserBackend(browserPath, backend) === "moli";
  // #232：浏览器自己解析域名和跟随重定向，必须全部经过本地守卫代理（makeSafeLookup 固定解析）。
  let guard = null;
  try {
    guard = await createBrowserGuardProxy({ allowedCidrs, proxyMode });
  } catch {
    return null;
  }
  if (signal?.aborted) {
    try { guard.close(); } catch { /* ignore */ }
    return null;
  }
  return new Promise((resolve) => {
    // 独立 user-data-dir：避免与用户正在运行的浏览器实例抢同一 profile（共享 profile 时无输出/立即退出）
    let tmpDir;
    let child;
    const closeGuard = () => {
      try { guard?.close(); } catch { /* 忽略 */ }
      guard = null;
    };
    try {
      tmpDir = mkdtempSync(join(tmpdir(), "dshfs-browser-"));
      const args = useMoli
        ? moliBrowserArgs({ guardUrl: guard.url, tmpDir, url, timeoutMs })
        : [
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-sandbox",
            // 抑制崩溃上报/组件更新/账号同步：Windows 实测这些会在 tmp profile 下反复报错
            // （Crashpad settings.dat 写入失败、get_updates failed）并偶发导致退出码异常/无输出
            "--disable-breakpad",
            "--disable-crashpad",
            "--disable-component-update",
            "--disable-sync",
            `--user-data-dir=${tmpDir}`,
            // #232：无论 system / direct / follow，浏览器都必须走本地守卫代理；
            // 上游出口（直连 / 环境代理 / 抓取代理）由守卫代理按目标选择。
            ...browserGuardProxyArgs(guard.url),
            "--dump-dom",
            "--virtual-time-budget=10000",
            url,
          ];
      // Moli 子进程临时目录一并指进 tmpDir，由插件统一清理（兼容 1.1.32 旧版）；
      // 同时清空 NO_PROXY/no_proxy，防止环境变量让回环目标绕过本地守卫代理。
      const env = useMoli
        ? { ...process.env, TMPDIR: tmpDir, TMP: tmpDir, TEMP: tmpDir, NO_PROXY: "", no_proxy: "" }
        : process.env;
      // POSIX 下让浏览器自立进程组：killTree 才能整组杀（渲染子进程随组一起走），
      // 也不会被宿主的 Ctrl+C 误伤（浏览器生命周期由本函数自己管）。
      child = spawnChild(browserPath, args, { stdio: ["ignore", "pipe", "pipe"], env, windowsHide: true, detached: process.platform !== "win32" });
    } catch {
      closeGuard();
      if (tmpDir) try { rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 忽略 */ }
      resolve(null);
      return;
    }
    let out = "";
    let done = false;
    // 杀整棵进程树：Edge/Chrome 是多进程架构，child.kill() 只杀主进程会残留渲染子进程
    // (#74) taskkill 只存在于 Windows；POSIX 走独立进程组整组 SIGKILL。
    //      另：spawn 的失败是异步 'error' 事件，同步 try/catch 抓不到——不挂监听器会升级成
    //      uncaughtException 把 dsh 宿主整个带走，所以 taskkill 必须挂 on("error") 并 unref。
    const killTree = () => {
      const fallback = () => { try { child.kill("SIGKILL"); } catch { /* 忽略 */ } };
      if (process.platform !== "win32") {
        try { process.kill(-child.pid, "SIGKILL"); } // 组已退出时 ESRCH，交给 fallback
        catch { fallback(); }
        return;
      }
      try {
        const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
        killer.on("error", fallback);
        killer.unref();
      } catch {
        fallback();
      }
    };
    let cleanupTimer = null;
    const onAbort = () => finish(false);
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(cleanupTimer);
      signal?.removeEventListener?.("abort", onAbort);
      killTree();
      closeGuard();
      if (tmpDir) {
        // 浏览器进程退出后才能删 profile 目录；延迟清理并在 Windows 文件锁未释放时重试
        setTimeout(() => { try { rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 忽略 */ } }, 500);
      }
      resolve(ok && out.length > 0 ? out : null);
    };
    child.stdout.on("data", (c) => {
      if (out.length < 5 * 1024 * 1024) out += c.toString("utf8");
    });
    // stderr 必须 pipe 且读取丢弃：Windows 上 Edge 无头模式 stderr 指向 NUL 会卡死（实测 exit=1/0 输出）
    child.stderr.on("data", () => {});
    child.on("error", () => finish(false));
    // 以 exit 为准：Edge/Chrome 的渲染子进程会继承 stdout pipe，"close" 可能迟迟不触发；
    // 稍等 200ms 让残余数据 flush 到齐（exit 与 stdout 到达之间有窗口）。
    child.on("exit", (code) => {
      setTimeout(() => finish(code === 0 || out.length > 0), 200);
    });
    cleanupTimer = setTimeout(() => finish(false), timeoutMs);
    if (signal) {
      if (signal.aborted) finish(false);
      else signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

// #88：按声明的 charset 解码。GBK/GB2312/Big5/Shift_JIS 老站很常见，
// 一律当 UTF-8 会得到整页 \uFFFD，而且不会报错、不会降级，模型直接吃一页乱码。
function parseCharset(contentType) {
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(String(contentType || ""));
  return match ? match[1].trim().toLowerCase() : "";
}

function sniffHtmlCharset(buffer) {
  const head = buffer.subarray(0, 2048).toString("latin1");
  let match = /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head);
  if (match) return match[1].toLowerCase();
  match = /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([\w.:-]+)/i.exec(head);
  return match ? match[1].toLowerCase() : "";
}

function decodeBody(buffer, contentType) {
  let label = parseCharset(contentType);
  if (!label && /html|xml/i.test(String(contentType || ""))) label = sniffHtmlCharset(buffer);
  if (!label) label = "utf-8";
  try {
    return new TextDecoder(label, { fatal: false }).decode(buffer);
  } catch {
    // 无法识别的 label（或该 Node 没编进对应编码表）：退回 UTF-8，不抛错。
    return buffer.toString("utf8");
  }
}

/** GET 跟随重定向（≤5 跳），返回最终 URL / 状态 / 正文 / 内容类型；支持 gzip/br/deflate 解压。 */
export function httpsGetFollow(url, { headers = {}, timeoutMs = 20000, signal, lookup, agent = null, guard = null } = {}, transport = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let activeReq = null;
    let activeRes = null;
    let activeStream = null;

    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };
    const settle = (ok, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (ok) resolve(value);
      else reject(value);
    };
    const destroyActive = () => {
      for (const target of [activeStream, activeRes, activeReq]) {
        try {
          target?.destroy?.(new Error("aborted"));
        } catch {
          // 忽略清理失败
        }
      }
    };
    const onAbort = () => {
      destroyActive();
      settle(false, signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
    };

    if (signal) {
      if (signal.aborted) {
        settle(false, new Error("aborted"));
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    const hop = async (current, left) => {
      if (settled) return;
      let target;
      let hopAgent = null;
      let hopLookup = lookup;
      if (guard) {
        // 统一守卫：校验协议/凭据/私网地址、选代理，并在走代理前做 safe lookup 预检。
        try {
          const routed = await guard.route(current);
          target = routed.target;
          hopAgent = routed.agent;
          hopLookup = routed.lookup;
        } catch (error) {
          settle(false, error);
          return;
        }
        if (settled) return;
      } else {
        try {
          target = new URL(current);
        } catch (error) {
          settle(false, error);
          return;
        }
        if (target.protocol !== "http:" && target.protocol !== "https:") {
          settle(false, new Error(`only http(s) URLs are supported (got "${target.protocol}")`));
          return;
        }
        hopAgent = typeof agent === "function" ? agent(target.toString()) : agent;
        // 走代理时主机名由代理解析，transport 的 lookup 钩子不再生效；重定向的每一跳
        // 因此在这里显式过一遍 SSRF 校验，避免代理成为绕过守卫的通道。
        if (hopAgent && hopLookup) {
          try {
            await new Promise((resolve, reject) => hopLookup(target.hostname, { all: true }, (error) => (error ? reject(error) : resolve(undefined))));
          } catch (error) {
            settle(false, error);
            return;
          }
          if (settled) return;
        }
      }
      // 按每一跳的协议选 transport：http 目标走明文，https 目标走 TLS；
      // 跨协议的跳转（http → https、https → http）因此不会拿错模块。
      const hopTransport = transport ?? (target.protocol === "http:" ? http : https);
      const req = hopTransport.request(
        {
          hostname: target.hostname,
          port: target.port || (target.protocol === "http:" ? 80 : 443),
          path: target.pathname + target.search,
          method: "GET",
          headers,
          timeout: timeoutMs,
          // #162：一部分站点的 WAF 会把握手不带 ALPN 的连接直接 RST（浏览器自带
          // ALPN，所以浏览器正常）。node:https 未设置该选项时 ClientHello 里没有
          // ALPN 扩展，于是直连稳定失败成 socket hang up。
          //
          // 只声明 http/1.1，不带 h2：httpsGetFollow 按 HTTP/1.1 解析响应，
          // 协商成 h2 会读错。隧道代理（TunnelAgent）也读这个选项，逐跳都生效。
          ...(target.protocol === "https:" ? { ALPNProtocols: ["http/1.1"] } : {}),
          ...(hopLookup && !hopAgent ? { lookup: hopLookup } : {}),
          ...(hopAgent ? { agent: hopAgent } : {}),
        },
        (res) => {
          activeRes = res;
          if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && left > 0) {
            res.resume();
            return void hop(new URL(res.headers.location, current).toString(), left - 1).catch((error) => settle(false, error));
          }

          const enc = String(res.headers["content-encoding"] || "").toLowerCase();
          let stream = res;
          try {
            if (enc.includes("br")) stream = res.pipe(zlib.createBrotliDecompress());
            else if (enc.includes("gzip")) stream = res.pipe(zlib.createGunzip());
            else if (enc.includes("deflate")) stream = res.pipe(zlib.createInflate());
          } catch {
            stream = res;
          }
          activeStream = stream;

          const chunks = [];
          // 压缩响应的解压流感知不到上游 res 的销毁：pipe 不转发 error/close，
          // 对端中途断连时解压流既不 end 也不 error，Promise 会永久挂起（#87）。
          // 因此 body 的失败必须从 res 侧判定，并主动销毁解压流。
          const bodyGone = (reason) => {
            if (settled) return;
            try {
              stream.destroy?.();
            } catch {
              // 忽略
            }
            settle(false, reason instanceof Error ? reason : new Error(String(reason)));
          };
          res.on("aborted", () => bodyGone(new Error("connection aborted while reading the response body")));
          res.on("error", (error) => bodyGone(error));
          res.on("close", () => {
            if (!res.complete) bodyGone(new Error("connection closed before the response body completed"));
          });

          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("end", () =>
            settle(true, {
              url: current,
              status: res.statusCode,
              text: decodeBody(Buffer.concat(chunks), res.headers["content-type"] || ""),
              contentType: res.headers["content-type"] || "",
              cfMitigated: String(res.headers["cf-mitigated"] ?? ""),
            })
          );
          stream.on("error", (error) => settle(false, error));
        }
      );
      activeReq = req;
      req.on("timeout", () => {
        req.destroy(new Error(`timeout after ${timeoutMs}ms`));
        settle(false, new Error(`timeout after ${timeoutMs}ms`));
      });
      req.on("error", (error) => settle(false, error));
      req.end();
    };

    try {
      void hop(url, 5).catch((error) => settle(false, error));
    } catch (error) {
      settle(false, error);
    }
  });
}

// 完整浏览器请求头（Chrome 128 形态）：部分反爬站（如百度系）对精简头直接 403，完整头可通过。
// Accept-Language 不在这里：它跟随 lang（#92），由调用方逐次传入，否则日语环境抓到的仍是中文版页面。
// 注意：声明了 Accept-Encoding 就必须解压（httpsGetFollow 已支持 gzip/br/deflate）。
const BROWSERISH = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Encoding": "gzip, deflate, br",
  "sec-ch-ua": '"Chromium";v="128", "Not;A=Brand";v="24", "Google Chrome";v="128"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
};

/** 请求头：Accept-Language 跟随调用方（#92），其余固定为浏览器形态。 */
export function browserishHeaders(acceptLanguage = "en-US,en;q=0.9") {
  return { ...BROWSERISH, "Accept-Language": String(acceptLanguage ?? "").trim() || "en-US,en;q=0.9" };
}
export async function withKeyRotation({
  engine,
  env,
  resolveKey,
  call,
  onKeyFailure = async () => false,
  errors = [],
  label = engine,
  maxAttempts = 10,
}) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const key = await resolveKey();
    if (!key) return null;
    try {
      return await call(key);
    } catch (error) {
      errors.push(`${label}: ${error?.message ?? String(error)}`);
      const retry = await onKeyFailure({ engine, env, key, error });
      if (!retry) return null;
    }
  }
  return null;
}

export const EXTRACT_CLI_TIMEOUT_MS = 15000;
export const EXTRACT_CLI_MAX_BUFFER = 8 * 1024 * 1024;
// Only what a child process needs to start. Host credentials, proxy settings
// and other environment variables stay in the parent.
const EXTRACT_CLI_ENV_NAMES = new Set([
  "PATH",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
]);

export function minimalExtractEnv(source = process.env) {
  const env = {};
  for (const [name, value] of Object.entries(source ?? {})) {
    if (value === undefined) continue;
    if (EXTRACT_CLI_ENV_NAMES.has(name.toUpperCase())) env[name] = String(value);
  }
  return env;
}

function classifyExtractCliError(error, signal, timedOut = false) {
  if (signal?.aborted || error?.name === "AbortError" || error?.code === "ABORT_ERR") {
    return { reason: "cancelled" };
  }
  if (timedOut) return { reason: "timeout" };
  if (error?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return { reason: "output-too-large" };
  if (typeof error?.code === "string") {
    if (error.code === "ENOENT") return { reason: "not-found" };
    return { reason: "cannot-start", detail: error.code };
  }
  if (error?.signal) return { reason: "signal", detail: String(error.signal) };
  if (typeof error?.code === "number") return { reason: "nonzero", exitCode: error.code };
  if (error?.killed) return { reason: "timeout" };
  return { reason: "failed", detail: String(error?.message ?? error ?? "unknown") };
}

/**
 * Run an external extractor (stdin HTML -> stdout text/markdown) without a shell.
 * Returns { ok: true, text } or { ok: false, reason, ... } for the caller to
 * log and fall back to the built-in extractor.
 */
export function runExtractCli({
  command,
  args = [],
  html = "",
  signal,
  timeoutMs = EXTRACT_CLI_TIMEOUT_MS,
  maxBuffer = EXTRACT_CLI_MAX_BUFFER,
  env = process.env,
} = {}) {
  return new Promise((resolve) => {
    const cmd = typeof command === "string" ? command.trim() : "";
    if (!cmd) {
      resolve({ ok: false, reason: "empty-command" });
      return;
    }
    if (signal?.aborted) {
      resolve({ ok: false, reason: "cancelled" });
      return;
    }
    let settled = false;
    let timedOut = false;
    let timer = null;
    const done = (value) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      resolve(value);
    };
    const commandArgs = Array.isArray(args) ? args.map((arg) => String(arg)) : [];
    let child;
    try {
      child = execFile(
        cmd,
        commandArgs,
        {
          env: minimalExtractEnv(env),
          killSignal: "SIGKILL",
          maxBuffer,
          signal,
          windowsHide: true,
          encoding: "utf8",
        },
        (error, stdout) => {
          if (error) {
            done({ ok: false, ...classifyExtractCliError(error, signal, timedOut) });
            return;
          }
          const text = String(stdout ?? "").trim();
          if (text.length < T1_MIN_CHARS) {
            done({ ok: false, reason: "too-short", length: text.length });
            return;
          }
          done({ ok: true, text: stripLoneSurrogates(text) });
        },
      );
    } catch (error) {
      done({ ok: false, ...classifyExtractCliError(error, signal, timedOut) });
      return;
    }
    timer = setTimeout(() => {
      timedOut = true;
      try { child.kill("SIGKILL"); } catch {}
    }, timeoutMs);
    if (child?.stdin) {
      // The child may exit or be killed before reading stdin; EPIPE is not an
      // extraction failure.
      child.stdin.on("error", () => {});
      child.stdin.end(String(html ?? ""), "utf8");
    }
  });
}

async function extractHtmlStage({
  mode,
  slim,
  allowCli = true,
  command,
  args,
  signal,
  timeoutMs = EXTRACT_CLI_TIMEOUT_MS,
  maxBuffer = EXTRACT_CLI_MAX_BUFFER,
}) {
  const fallbackToSimple = (failure) => {
    const simple = extractMainHtml(slim);
    const hasSimple = simple !== null && simple !== undefined;
    return { source: hasSimple ? "simple" : "slim", kind: "html", content: hasSimple ? simple : slim, failure };
  };
  if (mode === "simple") return fallbackToSimple(undefined);
  if (mode === "cli") {
    if (!allowCli) return fallbackToSimple({ reason: "not-html" });
    const outcome = await runExtractCli({ command, args, html: slim, signal, timeoutMs, maxBuffer });
    if (outcome.ok) return { source: "cli", kind: "text", content: outcome.text };
    if (outcome.reason === "cancelled" && signal?.aborted) signal.throwIfAborted();
    return fallbackToSimple(outcome);
  }
  return { source: "slim", kind: "html", content: slim };
}

function describeExtractFailure(failure) {
  if (!failure) return "";
  const parts = [failure.reason];
  if (failure.exitCode !== undefined) parts.push(`exit=${failure.exitCode}`);
  if (failure.length !== undefined) parts.push(`len=${failure.length}`);
  if (failure.detail) parts.push(String(failure.detail));
  return `cli=${parts.join(" ")}`;
}

function logExtraction(logger, { url, mode, source, content, failure }) {
  const normalizedMode = mode === "simple" || mode === "cli" ? mode : "off";
  if (normalizedMode === "off") return;
  const details = [`source=${source}`, `mode=${normalizedMode}`, `chars=${String(content ?? "").length}`];
  const failureText = describeExtractFailure(failure);
  if (failureText) details.push(failureText);
  logger?.info?.(`free-search: extract ${details.join(" · ")} · ${url}`);
}

async function recallCachedPage(cacheGet, maxAgeMs, requestedUrl) {
  if (typeof cacheGet !== "function") return null;
  const ttl = Number(maxAgeMs);
  if (!Number.isFinite(ttl) || ttl <= 0) return null;
  const raw = String(requestedUrl ?? "").trim();
  if (!raw) return null;
  let target;
  try {
    target = new URL(raw);
  } catch {
    return null;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return null;
  // Only ordinary page URLs: no query string and no embedded credentials.
  if (target.search !== "" || target.username !== "" || target.password !== "") return null;
  if (isDomainBlocked(raw)) return null;
  let hit;
  try {
    hit = await cacheGet(raw, Math.min(ttl, FETCH_CACHE_READ_MAX_AGE_MS));
  } catch {
    return null;
  }
  const content = String(hit?.content ?? "");
  if (content.trim().length === 0) return null;
  const kind = /<(?:!doctype\s+html|html|head|body|article|main|section|div|p|ul|ol|table|h[1-6])\b/i.test(content) ? "html" : "text";
  return { url: raw, statusCode: 200, body: { kind, content }, truncated: false, cached: true };
}

function rememberFetchedPage(cachePut, result, requestedUrl) {
  if (typeof cachePut !== "function") return;
  const content = String(result?.body?.content ?? "");
  // Keep short/hollow shells out of the shared cache; research uses the same T1 threshold.
  if (content.trim().length < T1_MIN_CHARS) return;
  const status = Number(result?.statusCode);
  if (Number.isFinite(status) && (status < 200 || status >= 400)) return;
  const title = String(result?.body?.title ?? "").trim();
  const urls = new Set();
  for (const raw of [result?.url, requestedUrl]) {
    const value = String(raw ?? "").trim();
    if (/^https?:\/\//i.test(value)) urls.add(value);
  }
  for (const url of urls) {
    try {
      const saved = cachePut(url, title, content);
      if (saved && typeof saved.catch === "function") saved.catch(() => {});
    } catch {
      // cache is best effort; a missing local sqlite cache must not fail a fetch
    }
  }
}

export function createFetchProvider({
  resolveApiKey,
  onKeyFailure = async () => false,
  logger,
  acceptLanguage = () => "en-US,en;q=0.9",
  browserEnabled = () => true,
  browserPath: browserPathSetting = () => "",
  browserBackend = () => "",
  // #201：无头浏览器的代理档位（system / direct / follow）。
  browserProxy = () => "system",
  // #204 / #250：抓取后的正文抽取。off = 原样返回 slimHtml；simple = 零依赖启发式；
  // cli = 外部命令（stdin HTML -> stdout 文本），失败回退 simple。
  extract = () => "off",
  extractCommand = () => "",
  extractArgs = () => [],
  // Test seams: never wired from settings.
  extractCliTimeoutMs = EXTRACT_CLI_TIMEOUT_MS,
  extractCliMaxBuffer = EXTRACT_CLI_MAX_BUFFER,
  directFetch = httpsGetFollow,
  browserDump = browserDumpDom,
  // #249: optional GitHub-only URL-prefix proxy; T1 direct tier only.
  githubPrefix = () => "",
  prefer = () => "exa",
  fetchProTier = () => "off",
  parallelFetch = () => "off",
  allowedCidrs = () => [],
  validateUrl = null,
  deepseekFetch = () => ({ baseUrl: "", apiKey: "" }),
  // web_fetch 正文缓存写入钩子（best effort）：DSH / MCP 传 lib/cache.js 的 put，
  // 独立测试不传 = 不落盘；缓存失败绝不影响抓取结果。
  cachePut = null,
  // web_fetch 短 TTL 读缓存钩子：默认关闭（0）；只对无查询串的 http(s) 页面生效。
  cacheGet = null,
  cacheReadMaxAgeMs = () => 0,
}) {
  // 免 key 限流时不动用搜索的 key。冷却只影响本实例的免 key 抓取。
  let keylessRetryAt = 0;
  async function parallelTier(mode, url, target, signal, errors) {
    signal?.throwIfAborted();
    target.hash = "";
    const call = async (key) => {
      signal?.throwIfAborted();
      const text = await callParallel(target.href, key, signal);
      if (text.trim().length < T1_MIN_CHARS) throw new Error("short content");
      return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(text) }, truncated: false };
    };
    if (mode === "keyed") {
      const hit = await withKeyRotation({
        engine: "parallel",
        env: "PARALLEL_API_KEY",
        resolveKey: async () => {
          const key = await resolveApiKey("PARALLEL_API_KEY", "parallelApiKey").catch(() => undefined);
          if (!key) errors.push("parallel: no available API key");
          return key;
        },
        call, onKeyFailure, errors,
      });
      signal?.throwIfAborted();
      return hit;
    }
    if (Date.now() < keylessRetryAt) {
      errors.push("parallel: keyless rate limit");
      return null;
    }
    try { return await call(); }
    catch (e) {
      signal?.throwIfAborted();
      if (e.retryAt) keylessRetryAt = e.retryAt;
      errors.push(`parallel: ${e.message}`);
      return null;
    }
  }

  // 每个 provider 实例按 proxy URL 复用同一条隧道 agent。
  const proxyAgents = new Map();
  const inner = {
    id: "fs-quality-fetch",
    /** 廉价本地可用性检查（seam 契约要求，禁止网络调用）。 */
    available() { return true; },
    async fetch(request, signal) {
      const url = String(request?.url || "");
      // 协议校验交给下面的 SSRF guard（只放行 http/https）。早期版本在这里直接
      // 拒绝非 https 目标，等于把 T1 直连的限制提升成了 provider 级断言，连带把
      // T1.5 浏览器和 T2/T3 第三方 tier 一起封杀（#143）。
      // SSRF guard: never fetch loopback / private / metadata addresses, and use a
      // lookup that re-checks every redirect hop. Explicitly allowed CIDRs cover
      // transparent-proxy fake-ip ranges (Clash/mihomo 198.18.0.0/15).
      const allowed = allowedCidrs();
      const netGuard = createNetGuard({ allowedCidrs: allowed, cache: proxyAgents });
      const target = typeof validateUrl === "function"
        ? await validateUrl(url, { allowedCidrs: allowed })
        : await netGuard.assertUrl(url);
      const errors = [];
      // 有些 JS 页面只有标题，HTML 源码却很长。允许浏览器再试一次，但已有
      // HTML 时不能仅因可见文字短就把网址交给云端服务；仅当命中明显的「大体积假 200 空壳」
      // （且为无查询串、未拉黑的公开 URL）时允许继续尝试云端层，云端全挂时仍回落 shortHtml。
      let shortHtml = null;
      let allowCloudForHollow = false;
      const isPublicNoQueryUrl = target instanceof URL && !target.search && !isDomainBlocked(url);
      const mode = parallelFetch(url);
      // 查询串可能含有签名。只把最初通过校验的 URL 交给 Parallel，绝不转发重定向地址。
      let canUseParallel = (mode === "keyless" || mode === "keyed") &&
        target instanceof URL && !target.search && !isDomainBlocked(url);
      // #197：本次抓取实际走的代理。写进报错里，用户才分得清「没配代理」和
      // 「浏览器没起来」—— 这两件事以前都被报成后一句。
      const proxyNote = describeFetchProxy(url);

      // T0：#124 自定义 DeepSeek 兼容抓取端点（自建网关的干净正文）。
      // 只在用户显式配置 base 时出现；失败会记进 errors 并继续原有链。
      let customFetch = {};
      try {
        customFetch = (await deepseekFetch()) ?? {};
      } catch (e) {
        errors.push(`deepseek fetch: ${e?.message ?? String(e)}`);
      }
      const customBase = String(customFetch.baseUrl ?? "").trim();
      if (customBase) {
        try {
          const text = await callDeepSeekFetch(url, String(customFetch.apiKey ?? "").trim(), signal, customBase);
          if (text.trim().length >= T1_MIN_CHARS) {
            return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(text) }, truncated: false };
          }
          errors.push(`deepseek fetch: short content`);
        } catch (e) {
          errors.push(`deepseek fetch: ${e.message}`);
        }
      }

      // T1：直连（文本类内容；二进制交给后层——exa 取正文，PDF 等仍由 firecrawl 处理）
      //
      // #170：PDF 在直连这里就把「目标是不是 PDF」判出来，供浏览器层跳过。
      // 直连抛异常时拿不到响应头，所以还要靠 URL 后缀兜底。
      let directContentType = "";
      let targetIsPdf = isPdfTarget(url);
      try {
        // 代理来自设置页的「抓取代理」（留空则看代理环境变量），
        // 不是搜索链那套 undici dispatcher —— T1 用 node:http(s)，看不到它。
        // 每一跳按目标协议选 agent（http 走明文 CONNECT 隧道），重定向跨协议也成立。
        const githubPrefixValue = String(githubPrefix() ?? "").trim();
        const directUrl = githubRequestUrl(url, githubPrefixValue);
        const usedGithubPrefix = directUrl !== url;
        const r = await directFetch(directUrl, {
          headers: browserishHeaders(acceptLanguage()),
          signal,
          guard: netGuard,
        });
        let finalUrl = r.url;
        if (usedGithubPrefix) {
          const restored = restoreGithubUrl(r.url, githubPrefixValue);
          // Never expose the proxy URL in results: a wrapped URL restores to the
          // original GitHub URL; an unrecognized proxy-internal redirect falls back.
          finalUrl = restored.startsWith(githubPrefixValue) ? url : restored;
        }
        directContentType = r.contentType || "";
        if (r.status === 401 || r.status === 407) canUseParallel = false;
        if (isPdfContentType(directContentType)) targetIsPdf = true;
        // #161：宿主的截断发生在 HTML→Markdown 之前，先把必然被丢弃的
        // style/script 等剥掉，正文才留得下来。
        const directChallenged = /\bchallenge\b/i.test(String(r.cfMitigated ?? ""));
        let directRecorded = false;
        if (directChallenged) {
          errors.push(`direct: challenge header (HTTP ${r.status}, cf-mitigated: ${String(r.cfMitigated).slice(0, 32)})`);
          directRecorded = true;
        } else if (r.status < 400 && TEXTUAL.test(r.contentType) && r.text.length >= T1_MIN_CHARS) {
          const directIsHtml = /html/i.test(String(r.contentType ?? ""));
          // #259：先在未瘦身的原始 HTML 上识别挑战页（避免剥掉 challenge-platform / _cf_chl_opt）；
          // 命中挑战页时既不提前返回也不存进 shortHtml，继续交给 T1.5 与云端层。
          if (directIsHtml && looksLikeChallengePage(r.text)) {
            errors.push(`direct: challenge page (${r.text.length}B)`);
            directRecorded = true;
          } else {
            // 门槛仍按原始长度判断（#161）：这是「这一层有没有拿到页面」的判据，
            // 与正文被抽掉多少无关。抽取失败返回 null，原样用 slim 结果（#204）。
            // #225：微信正文容器的隐藏样式先清掉，宿主转 Markdown 时才不会丢正文。
            const slim = revealWeChatContent(slimHtml(r.text), finalUrl || url);
            const extractMode = extract();
            const extracted = await extractHtmlStage({
              mode: extractMode,
              slim,
              // #250：外部 CLI 只吃 HTML；纯文本 / JSON 不调用外部程序。
              allowCli: /html/i.test(String(r.contentType ?? "")),
              command: extractCommand(),
              args: extractArgs(),
              signal,
              timeoutMs: extractCliTimeoutMs,
              maxBuffer: extractCliMaxBuffer,
            });
            logExtraction(logger, {
              url: finalUrl || url,
              mode: extractMode,
              source: extracted.source,
              content: extracted.content,
              failure: extracted.failure,
            });
            const result = { url: finalUrl, statusCode: r.status, body: { kind: extracted.kind, content: stripLoneSurrogates(extracted.content) }, truncated: false };
            const visibleText = directIsHtml ? htmlToText(extracted.content) : "";
            // #226 后续：可见正文不足 T1_MIN_CHARS 时无论 Parallel 是否开启都先试本地 T1.5，
            // 失败或仍过短时：普通短页返回 shortHtml，不把网址交给云端层；大体积假 200 空壳允许穿透云端。
            if (extracted.source === "cli" || !directIsHtml || visibleText.length >= T1_MIN_CHARS) return result;
            shortHtml = result;
            if (isPublicNoQueryUrl && looksLikeHollowShell(r.text, visibleText)) {
              allowCloudForHollow = true;
            }
          }
        }
        if (!directRecorded) {
          if (r.status >= 400) errors.push(`direct HTTP ${r.status}`);
          else errors.push(`direct: ${r.contentType || "unknown type"} ${r.text.length}B`);
        }
      } catch (e) { errors.push(`direct: ${e.message}`); }

      // T1.5：系统浏览器无头渲染（执行 JS 过挑战，抓直连拿不到的页面；无浏览器或设置里关掉时跳过）
      const browserBackendSetting = normalizeBrowserBackend(browserBackend());
      const moliMissingPath = browserBackendSetting === "moli" && !browserPathSetting().trim();
      const browserPath = findSystemBrowser(browserPathSetting());
      const resolvedBackend = browserPath && !moliMissingPath ? resolveBrowserBackend(browserPath, browserBackendSetting) : "chromium";
      // #162：跳过也要留下原因，否则 errors 里只有 direct 的失败，用户以为这层不存在。
      if (targetIsPdf) {
        // #170：无头浏览器抓 PDF 拿到的是阅读器外壳（工具栏 + canvas），长度过门槛，
        // 会被当成正文交出去，宿主转 Markdown 后为空 —— 而能解析 PDF 的 firecrawl
        // 永远轮不到。直接跳过这一层，把 PDF 交给后层。
        errors.push("browser: skipped (target is a PDF; the viewer shell is not the document)");
      } else if (!browserEnabled()) errors.push("browser: disabled in settings");
      else if (moliMissingPath) errors.push("browser: Moli backend requires an explicit browser path (not system Edge/Chrome)");
      else if (!browserPath) errors.push(browserPathSetting().trim() ? "browser: configured path not found" : "browser: no system browser found");
      if (!targetIsPdf && browserEnabled() && browserPath && !moliMissingPath) {
        try {
          const html = await browserDump(browserPath, url, {
            signal,
            proxyMode: browserProxy(),
            allowedCidrs: allowed,
            backend: resolvedBackend,
          });
          const isChallenge = Boolean(html) && looksLikeChallengePage(html);
          if (html && html.length >= T1_MIN_CHARS && !/403 Forbidden|\bcaptcha\b/i.test(html.slice(0, 3000)) && !looksLikeBrowserErrorPage(html) && !isChallenge) {
            // #170 第二道闸：即使 URL 没有 .pdf 后缀、直连也没拿到 content-type，
            // 也要认出「dump 出来的是阅读器外壳」这种情况，不能把它当正文。
            if (looksLikePdfViewerShell(html)) {
              errors.push(`browser: skipped (dump looks like a PDF viewer shell, ${html.length}B)`);
            } else {
              // #161：浏览器 dump 出来的 DOM 同样是 HTML，一样要瘦身再交给宿主。
              // #204：开启抽取时再挑一次正文；挑不出来就用 slim 的结果。
              // #225：渲染后的 DOM 通常已经显示正文，但统一清一次隐藏样式，防止拿到脚本执行前的 dump。
              const slim = revealWeChatContent(slimHtml(html), url);
              const extractMode = extract();
              const extracted = await extractHtmlStage({
                mode: extractMode,
                slim,
                allowCli: true,
                command: extractCommand(),
                args: extractArgs(),
                signal,
                timeoutMs: extractCliTimeoutMs,
                maxBuffer: extractCliMaxBuffer,
              });
              logExtraction(logger, {
                url,
                mode: extractMode,
                source: extracted.source,
                content: extracted.content,
                failure: extracted.failure,
              });
              const browserResult = { url, statusCode: 200, body: { kind: extracted.kind, content: stripLoneSurrogates(extracted.content) }, truncated: false };
              const browserVisible = htmlToText(extracted.content);
              if (extracted.source !== "cli" && browserVisible.length < T1_MIN_CHARS) {
                const browserHollow = isPublicNoQueryUrl && looksLikeHollowShell(html, browserVisible);
                if (allowCloudForHollow || browserHollow) {
                  allowCloudForHollow = true;
                  if (!shortHtml) shortHtml = browserResult;
                  errors.push(`browser: hollow shell (${html.length}B, ${browserVisible.length} chars visible)`);
                } else if (shortHtml) {
                  return shortHtml;
                } else {
                  return browserResult;
                }
              } else {
                return browserResult;
              }
            }
          } else {
            // #201：proxyNote 只描述抓取层。浏览器的出口由 browserProxy 决定 ——
            // system 档会去读桌面代理，跟 proxyNote 无关，必须分开写。
            const egress = browserProxy() === "direct"
              ? "direct (forced)"
              : browserProxy() === "follow"
                ? (proxyForTarget(url) ? "fetch proxy" : "direct (no fetch proxy)")
                : "system";
            errors.push(isChallenge
              ? `browser: challenge page (${html.length}B, egress: ${egress})`
              : html
                ? `browser: short or challenge page (${html.length}B, egress: ${egress})`
                : `browser: no output (fetch proxy: ${proxyNote}; browser egress: ${egress}, timeout or launch failure)`);
          }
        } catch (e) {
          errors.push(`browser: ${e.message}`);
        }
      }

      const proModeRaw = String(fetchProTier() ?? "off").trim();
      const proMode = proModeRaw === "afterBrowser" || proModeRaw === "beforeExa" ? proModeRaw : "off";
      // Charge guard: attempt Yuanbao FetchPro at most once per fetch() call.
      let yuanbaoProTried = false;
      const yuanbaoProTier = () => {
        if (yuanbaoProTried || proMode === "off" || isDomainBlocked(url)) return Promise.resolve(null);
        yuanbaoProTried = true;
        return withKeyRotation({
          engine: "yuanbao-pro",
          env: "TENCENTCLOUD_WSA_APIKEY",
          label: "yuanbao-pro",
          resolveKey: () => resolveApiKey("TENCENTCLOUD_WSA_APIKEY", "yuanbaoApiKey").catch(() => undefined),
          call: async (apiKey) => {
            const md = await callYuanbaoPro(url, apiKey, signal);
            if (md.trim().length >= T1_MIN_CHARS) {
              logger?.info?.(`free-search: yuanbao-pro fetched ${url} (¥5/1k, billed only on success)`);
              return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(md) }, truncated: false };
            }
            errors.push("yuanbao-pro: short content");
            return null;
          },
          onKeyFailure,
          errors,
        });
      };

      if (proMode === "afterBrowser" || (targetIsPdf && proMode === "beforeExa")) {
        const proHit = await yuanbaoProTier();
        if (proHit) return proHit;
      }

      if (shortHtml && !allowCloudForHollow) return shortHtml;

      if (proMode === "beforeExa") {
        const proHit = await yuanbaoProTier();
        if (proHit) return proHit;
      }

      // T2/T3：exa 与 firecrawl 的先后顺序可在设置页切换；之后再试 crawl4ai。
      const exaTier = () =>
        withKeyRotation({
          engine: "exa",
          env: "EXA_API_KEY",
          label: "exa",
          resolveKey: () => resolveApiKey("EXA_API_KEY", "exaApiKey").catch(() => undefined),
          call: async (exaKey) => {
            const text = await callExa(url, exaKey, signal);
            if (text.trim().length >= T1_MIN_CHARS) {
              return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(text) }, truncated: false };
            }
            errors.push("exa: short content");
            return null;
          },
          onKeyFailure,
          errors,
        });
      const firecrawlTier = () =>
        withKeyRotation({
          engine: "firecrawl",
          env: "FIRECRAWL_API_KEY",
          label: "firecrawl",
          resolveKey: () => resolveApiKey("FIRECRAWL_API_KEY", "firecrawlApiKey").catch(() => undefined),
          call: async (firecrawlKey) => {
            const md = await callFirecrawl(url, firecrawlKey, signal);
            if (md.trim().length >= T1_MIN_CHARS) {
              return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(md) }, truncated: false };
            }
            errors.push("firecrawl: short content");
            return null;
          },
          onKeyFailure,
          errors,
        });
      const order = prefer() === "firecrawl" ? [firecrawlTier, exaTier] : [exaTier, firecrawlTier];
      for (const tier of order) {
        const hit = await tier();
        if (hit) return hit;
      }

      const crawl4aiTier = () =>
        withKeyRotation({
          engine: "crawl4ai",
          env: "CRAWL4AI_API_KEY",
          label: "crawl4ai",
          resolveKey: () => resolveApiKey("CRAWL4AI_API_KEY", undefined).catch(() => undefined),
          call: async (crawl4aiKey) => {
            const text = await callCrawl4ai(url, crawl4aiKey, signal);
            if (text.trim().length >= T1_MIN_CHARS) {
              return { url, statusCode: 200, body: { kind: "text", content: stripLoneSurrogates(text) }, truncated: false };
            }
            errors.push("crawl4ai: short content");
            return null;
          },
          onKeyFailure,
          errors,
        });
      const crawl4aiHit = await crawl4aiTier();
      if (crawl4aiHit) return crawl4aiHit;

      if (canUseParallel && parallelFetch(url) === mode && !isDomainBlocked(url)) {
        const hit = await parallelTier(mode, url, target, signal, errors);
        if (hit) return hit;
      }

      if (shortHtml) return shortHtml;

      logger?.warn?.(`fs-quality-fetch: all tiers failed for ${url} (proxy: ${proxyNote}): ${errors.join("; ")}`);
      // #197：proxyNote 里已经带上「显式配置不可用」的原因（例如 socks5），
      // 用户不会只看到一句「全挂」然后去查网络和浏览器。
      throw new Error(`fs-quality-fetch: could not fetch ${url} (proxy: ${proxyNote}; ${errors.join("; ")})`);
    },
  };
  return {
    id: inner.id,
    available: () => inner.available(),
    async fetch(request, signal) {
      const requestedUrl = request?.url;
      let cached = null;
      try {
        cached = await recallCachedPage(
          cacheGet,
          typeof cacheReadMaxAgeMs === "function" ? cacheReadMaxAgeMs() : cacheReadMaxAgeMs,
          requestedUrl,
        );
      } catch {
        cached = null;
      }
      if (cached) {
        signal?.throwIfAborted?.();
        return cached;
      }
      const result = await inner.fetch(request, signal);
      rememberFetchedPage(cachePut, result, requestedUrl);
      return result;
    },
  };
}
