// 可选的正文抽取层（#204）。
//
// T1 / T1.5 拿到的是整页 HTML：导航、侧栏、页脚、评论区、推荐位都是真实文本，
// 会一起交给宿主转 Markdown，既占 token 又把正文挤出截断预算。
//
// 这里只做一件事：在 slimHtml() 之后、返回宿主之前，尽量把正文区挑出来。
// 挑不出来就返回 null，调用方原样返回 —— 抽取永远不该让结果变差。
//
// 为什么是手写解析器而不是正则：正则匹配不了层叠结构。<div class="nav"> 套
// <div> 时，`<div[\s\S]*?</div>` 会在第一个闭合处收手，于是漏删一半、还留下
// 残缺标签。这里用栈建树，删节点，再序列化。
//
// 零依赖：不引入 readability / linkedom，插件保持 dependencies = null。

const NOISE_WORDS = [
  "nav", "navbar", "navigation", "menu", "sidebar", "side-bar", "footer",
  "comment", "comments", "related", "share", "social", "advert", "advertisement",
  "ads", "ad", "banner", "cookie", "popup", "modal", "breadcrumb", "pagination",
  "pager", "recommend", "recommended", "rank", "toolbar", "subscribe", "newsletter",
  "promo", "sponsor", "masthead", "topbar", "site-header", "site-footer",
  "post-nav", "entry-meta", "disqus", "outbrain", "taboola",
];

// 整块丢掉：内容不是正文，或者根本不是文本。
const DROP_TAGS = new Set([
  "script", "style", "noscript", "template", "svg", "iframe", "canvas",
  "object", "embed", "nav", "aside", "footer", "form", "button", "select",
  "textarea", "dialog", "video", "audio", "map", "picture", "source", "track",
]);

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);

// 这些标签里的一切都当作纯文本，不解析子标签。
const RAW_TAGS = new Set(["script", "style", "noscript", "textarea"]);

const MIN_CHARS = 300;

/**
 * class/id 是不是噪声容器。
 *
 * 按 token 匹配，不做子串搜索 —— 否则 "conversation" 会命中 "nav"、"adapter" 会命中 "ad"。
 * 但整词匹配又漏掉 "nav-wrapper" / "comments-area" 这类常见写法，所以长词允许
 * 「前面带词根 + 连字符」的形式，短词（nav / ad / ads / menu）也允许，因为它们是
 * 容器命名的高频前缀。误删由 prune() 里的体积阈值兜底。
 */
const SHORT_PREFIX_WORDS = new Set(["nav", "ad", "ads", "menu", "tag"]);

function matchesNoiseToken(token) {
  if (NOISE_WORDS.includes(token)) return true;
  for (const word of NOISE_WORDS) {
    if (word.length < 4 && !SHORT_PREFIX_WORDS.has(word)) continue;
    if (token.startsWith(word + "-") || token.endsWith("-" + word)) return true;
  }
  return false;
}

function isNoiseAttributes(attrs) {
  const classId = `${attrs.class ?? ""} ${attrs.id ?? ""}`.toLowerCase();
  if (classId.trim() === "") return false;
  return classId.split(/[^a-z0-9-]+/).filter(Boolean).some(matchesNoiseToken);
}

function parseAttributes(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    // 布尔属性（disabled 之类）记为 true，序列化时原样保留 rawOpen，不依赖这里。
    attrs[name] = m[2] ?? m[3] ?? m[4] ?? true;
  }
  return attrs;
}

/**
 * 把 HTML 解析成节点树。
 *
 * 节点：{ tag, attrs, rawOpen, children } 或 { text }。
 * 容错优先：多余的闭合标签忽略，未闭合的标签在遇到父级闭合或 EOF 时自动收尾。
 * 真实网页里这两件事都很常见，解析器不能让它们把整次抽取搞失败。
 */
function parse(html) {
  const root = { tag: "#root", attrs: {}, rawOpen: "", children: [] };
  const stack = [root];
  const len = html.length;
  let i = 0;

  const top = () => stack[stack.length - 1];
  const pushText = (text) => {
    if (text === "") return;
    top().children.push({ text });
  };

  while (i < len) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      pushText(html.slice(i));
      break;
    }
    if (lt > i) pushText(html.slice(i, lt));

    // 注释 / CDATA / doctype：整段丢弃。
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? len : end + 3;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      const end = html.indexOf(">", lt);
      i = end < 0 ? len : end + 1;
      continue;
    }

    const gt = html.indexOf(">", lt);
    if (gt < 0) {
      pushText(html.slice(lt));
      break;
    }
    const raw = html.slice(lt, gt + 1);
    const inner = html.slice(lt + 1, gt);

    // 闭合标签
    if (inner.startsWith("/")) {
      const name = inner.slice(1).trim().toLowerCase();
      i = gt + 1;
      // 从栈顶往下找同名节点；找不到就当它是多余的闭合标签，丢掉。
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].tag === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }

    // 开标签
    const selfClosing = inner.endsWith("/");
    const nameMatch = inner.match(/^([a-zA-Z][-a-zA-Z0-9:_]*)/);
    if (!nameMatch) {
      pushText(raw);
      i = gt + 1;
      continue;
    }
    const tag = nameMatch[1].toLowerCase();
    const attrText = inner.slice(nameMatch[0].length).replace(/\/\s*$/, "");
    const node = { tag, attrs: parseAttributes(attrText), rawOpen: raw, children: [] };
    top().children.push(node);
    i = gt + 1;

    if (VOID_TAGS.has(tag) || selfClosing) continue;

    if (RAW_TAGS.has(tag)) {
      // script/style 内部可能含 "<"，不能按标签解析：直接找对应的闭合标签。
      const close = html.toLowerCase().indexOf(`</${tag}`, i);
      const end = close < 0 ? len : close;
      const rawText = html.slice(i, end);
      if (rawText !== "") node.children.push({ text: rawText });
      i = end;
      if (close >= 0) {
        const closeGt = html.indexOf(">", close);
        i = closeGt < 0 ? len : closeGt + 1;
      }
      continue;
    }

    stack.push(node);
  }

  return root;
}

/**
 * 在树上删掉噪声节点。删的是节点，不是字符串，所以不会留下残标签。
 *
 * bodyText 是清理前的正文长度：一个 class 命中噪声词、但装着页面一半以上正文的
 * 容器（典型是 <div class="nav-wrapper"> 包着全文），删掉它等于把正文一起扔了。
 * 这种保留，只在它内部继续清理。
 */
function prune(node, { bodyText }) {
  const kept = [];
  for (const child of node.children) {
    if (child.text !== undefined) {
      kept.push(child);
      continue;
    }
    if (DROP_TAGS.has(child.tag)) continue;
    if (isNoiseAttributes(child.attrs)) {
      const own = normalizeText(textOf(child)).length;
      if (own < bodyText * 0.5) continue;
    }
    child.children = prune(child, { bodyText });
    kept.push(child);
  }
  node.children = kept;
  return kept;
}

function textOf(node) {
  if (node.text !== undefined) return node.text;
  let out = "";
  for (const child of node.children) out += textOf(child);
  return out;
}

function normalizeText(value) {
  return String(value).replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
}

function serialize(node) {
  if (node.text !== undefined) return node.text;
  const children = node.children.map(serialize).join("");
  if (node.tag === "#root") return children;
  if (VOID_TAGS.has(node.tag)) return node.rawOpen;
  return `${node.rawOpen}${children}</${node.tag}>`;
}

function findBody(root) {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node.tag === "body") return node;
    for (const child of node.children) if (child.text === undefined) stack.push(child);
  }
  return null;
}

function largestOf(root, tag) {
  let best = null;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    for (const child of node.children) {
      if (child.text !== undefined) continue;
      stack.push(child);
      if (child.tag !== tag) continue;
      const size = normalizeText(textOf(child)).length;
      if (best === null || size > best.size) best = { node: child, size };
    }
  }
  return best;
}

/**
 * 抽正文。返回干净的 HTML 片段；抽不出来（太短、结构不对、抛错）返回 null，
 * 调用方应该回退到原来的 slimHtml 结果。
 */
export function extractMainHtml(html) {
  try {
    const source = String(html ?? "");
    if (source.trim() === "") return null;
    const root = parse(source);
    const body = findBody(root) ?? root;
    // 先量体积，再动树：prune 需要它来判断「这个噪声容器是不是其实装着正文」。
    const bodySize = normalizeText(textOf(body)).length;
    if (bodySize < MIN_CHARS) return null;
    prune(root, { bodyText: bodySize });

    const article = largestOf(body, "article");
    const main = largestOf(body, "main");
    const best = [article, main].filter(Boolean).sort((a, b) => b.size - a.size)[0];
    // 候选至少要有 300 字符，且不少于 body 的一半 —— 否则说明这页没有明显正文区，
    // 硬取一块反而会漏内容。
    const chosen = best !== undefined && best.size >= MIN_CHARS && best.size >= bodySize * 0.5 ? best.node : body;

    const output = serialize(chosen);
    return normalizeText(output).length >= MIN_CHARS ? output : null;
  } catch {
    return null;
  }
}

export const EXTRACT_LIMITS = { MIN_CHARS, NOISE_WORDS: NOISE_WORDS.length };
