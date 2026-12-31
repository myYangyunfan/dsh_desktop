// DeepSeek Search API 图片搜索 + image_search 的引擎编排（以图搜图 / 局部框选 / 以文搜图）。
//
// 文档：https://api-docs.deepseek.com/zh-cn/guides/search/#image-search
// 端点与文本搜索同一个（POST /v1/tools/search），Bearer 鉴权，靠请求体的
// `type` 区分：`text_to_image`（只要 query）、`image_to_image`（image 必填，
// query 可选，可用 image.region 只搜图片中的一块区域）。
//
// 与文本搜索的差别都在返回上：每条结果带 `image`（原图/临时链接/缩略图/alt），
// `content` 是图文混排的数组而不是字符串；`need_content` 默认 false 时是空数组。
// 计费按成功请求次数（5 元 / 1000 次，文本图片同价），与 count 无关。
//
// 引擎（见 image_engines.js）：
//   deepseek-image  有 key 时 auto 首选，支持全部能力（含 region / need_content）
//   baidu-shitu     免 key 兜底：没有 DeepSeek key（或 DeepSeek 鉴权/额度失败）且是
//                   纯以图搜图时自动使用；只支持以图搜图
//   tracemoe        免 key 独立显式引擎：只认动漫截图，auto 不会选它，必须显式点名
import { proxyFetch } from "./proxy_fetch.js";
import { deepseekToolsEndpoint } from "./engines/deepseek-tools.js";
import {
  resolveImageInput,
} from "./image_input.js";
import {
  normalizeImageEngine,
} from "./image_engines.js";
import { searchBaiduShitu, BAIDU_SHITU_PROVIDER } from "./baidu_shitu.js";
import { searchTracemoe, tracemoeMaxSimilarity, TRACEMOE_PROVIDER } from "./tracemoe.js";
import { searchSaucenao, isSaucenaoCoolingDown, SAUCENAO_PROVIDER } from "./saucenao.js";
import { searchIqdb, IQDB_PROVIDER } from "./iqdb.js";
import { searchGoogleVision, GOOGLE_VISION_PROVIDER } from "./google_vision.js";
import { searchGoogleLens, GOOGLE_LENS_PROVIDER } from "./google_lens.js";

export {
  IMAGE_SEARCH_MAX_BYTES,
  IMAGE_SEARCH_URL_MAX_CHARS,
  IMAGE_SEARCH_MIN_SIDE,
  IMAGE_SEARCH_MAX_SIDE,
  sniffImage,
  assertImageSides,
  resolveImageUrl,
  resolveImageBase64,
  resolveImageFile,
  resolveImageInput,
} from "./image_input.js";
export {
  IMAGE_ENGINE_AUTO,
  IMAGE_ENGINES,
  IMAGE_ENGINE_IDS,
  imageEngineMeta,
  normalizeImageEngine,
} from "./image_engines.js";

export const IMAGE_SEARCH_DEFAULT_COUNT = 10;
export const IMAGE_SEARCH_MAX_COUNT = 50;
export const IMAGE_SEARCH_QUERY_MAX_CHARS = 10000;
export const IMAGE_SEARCH_TYPES = ["text_to_image", "image_to_image"];
export const IMAGE_SEARCH_PROVIDER = "deepseek-image";

function tagged(message, cls) {
  const error = new Error(message);
  error.class = cls;
  return error;
}

/** 局部搜索区域：相对坐标 [0,1]，缺省 0/0/1/1，要求 x_max > x_min、y_max > y_min。 */
export function normalizeImageRegion(region) {
  if (region === undefined || region === null) return undefined;
  if (typeof region !== "object" || Array.isArray(region)) {
    throw new Error("region must be an object like {x_min, y_min, x_max, y_max}");
  }
  const allowed = new Set(["x_min", "y_min", "x_max", "y_max"]);
  for (const key of Object.keys(region)) {
    if (!allowed.has(key)) throw new Error(`region has unknown field "${key}"`);
  }
  const read = (key, fallback) => {
    const value = region[key];
    if (value === undefined || value === null) return fallback;
    const num = Number(value);
    if (!Number.isFinite(num)) throw new Error(`region.${key} must be a number between 0 and 1`);
    if (num < 0 || num > 1) throw new Error(`region.${key} must be between 0 and 1 (got ${num})`);
    return num;
  };
  const x_min = read("x_min", 0);
  const y_min = read("y_min", 0);
  const x_max = read("x_max", 1);
  const y_max = read("y_max", 1);
  if (!(x_max > x_min)) throw new Error("region requires x_max > x_min");
  if (!(y_max > y_min)) throw new Error("region requires y_max > y_min");
  return { x_min, y_min, x_max, y_max };
}

/**
 * 组装 DeepSeek 请求体。
 *
 * 有 image → image_to_image（query 可选、region 可选）；没有 image → text_to_image
 * （query 必填，传 image 会 400）。type 可由调用方显式指定，默认按这个规则推断。
 */
export function buildImageSearchBody(options = {}) {
  const { image, query, region, count, needContent, oriQuestion, localization, type } = options;
  const text = typeof query === "string" ? query.trim() : "";
  const hasImage = image !== undefined && image !== null && String(image).trim() !== "";
  const resolved = hasImage ? resolveImageInput(image) : null;
  const searchType = type ?? (resolved ? "image_to_image" : "text_to_image");
  if (!IMAGE_SEARCH_TYPES.includes(searchType)) {
    throw new Error(`unsupported image search type "${searchType}" (use text_to_image or image_to_image)`);
  }
  if (searchType === "text_to_image") {
    if (resolved) throw new Error("text_to_image does not accept image; omit image or use image_to_image");
    if (text === "") throw new Error("query is required when image is omitted (text_to_image)");
  } else if (!resolved) {
    throw new Error("image is required for image_to_image");
  }
  if (text.length > IMAGE_SEARCH_QUERY_MAX_CHARS) {
    throw new Error(`query is too long (${text.length} chars, max ${IMAGE_SEARCH_QUERY_MAX_CHARS})`);
  }
  const body = { type: searchType, need_content: needContent === true };
  if (text !== "") body.query = text;
  if (resolved) {
    body.image = resolved.url ? { url: resolved.url } : { base64: resolved.base64 };
    const normalized = normalizeImageRegion(region);
    if (normalized) body.image.region = normalized;
  } else if (region !== undefined && region !== null) {
    throw new Error("region requires an image (it selects an area of the query image)");
  }
  const numeric = Number(count);
  body.count = Number.isFinite(numeric)
    ? Math.min(IMAGE_SEARCH_MAX_COUNT, Math.max(1, Math.trunc(numeric)))
    : IMAGE_SEARCH_DEFAULT_COUNT;
  const question = typeof oriQuestion === "string" ? oriQuestion.trim() : "";
  if (question !== "") body.ori_question = question.slice(0, IMAGE_SEARCH_QUERY_MAX_CHARS);
  const loc = typeof localization === "string" ? localization.trim() : "";
  if (loc !== "") body.localization = loc;
  return { body, resolved };
}

// ---------------------------------------------------------------------------
// 响应 → 来源
// ---------------------------------------------------------------------------

/** 把 `content` 图文分段归一成 {type, text?, imageUrl?, imageAlt?}。 */
function mapContentBlocks(content) {
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if (block.type === "text" && typeof block.text === "string" && block.text !== "") {
      out.push({ type: "text", text: block.text });
    } else if (block.type === "image") {
      const imgUrl = typeof block.img_url === "string" ? block.img_url : "";
      const imgAlt = typeof block.img_alt === "string" ? block.img_alt : "";
      if (imgUrl === "" && imgAlt === "") continue;
      out.push({ type: "image", ...(imgUrl ? { imageUrl: imgUrl } : {}), ...(imgAlt ? { imageAlt: imgAlt } : {}) });
    }
  }
  return out;
}

/** 图片搜索响应 → 统一的 sources（保留图片字段与质量信号）。 */
export function mapImageSearchResults(data) {
  const rows = Array.isArray(data?.results) ? data.results : [];
  const sources = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const url = typeof row.url === "string" ? row.url.trim() : "";
    if (url === "") continue;
    const image = row.image && typeof row.image === "object" ? row.image : {};
    const summary = typeof row.summary === "string" ? row.summary.trim() : "";
    const snippet = typeof row.snippet === "string" ? row.snippet.trim() : "";
    const text = summary && snippet && summary !== snippet ? `${summary}\n${snippet}` : summary || snippet;
    const site = typeof row.site_name === "string" ? row.site_name.trim() : "";
    const date = typeof row.date === "string" ? row.date.trim() : "";
    const imageUrl = typeof image.url === "string" ? image.url.trim() : "";
    const thumbnailUrl = typeof image.thumbnail_url === "string" ? image.thumbnail_url.trim() : "";
    const imageOriginUrl = typeof image.originurl === "string" ? image.originurl.trim() : "";
    const imageAlt = typeof image.image_alt === "string" ? image.image_alt.trim() : "";
    const content = mapContentBlocks(row.content);
    const title = typeof row.title === "string" ? row.title.trim() : "";
    sources.push({
      url,
      ...(title !== "" ? { title } : {}),
      ...(text !== "" ? { snippet: text } : {}),
      ...(site !== "" ? { site } : {}),
      ...(date !== "" ? { publishedAt: date } : {}),
      ...(typeof row.rerank_score === "number" && Number.isFinite(row.rerank_score) ? { score: row.rerank_score } : {}),
      ...(typeof row.authority === "number" && Number.isFinite(row.authority) ? { authority: row.authority } : {}),
      ...(imageUrl !== "" ? { imageUrl } : {}),
      ...(thumbnailUrl !== "" ? { thumbnailUrl } : {}),
      ...(imageOriginUrl !== "" ? { imageOriginUrl } : {}),
      ...(imageAlt !== "" ? { imageAlt } : {}),
      ...(content.length > 0 ? { content } : {}),
    });
  }
  return sources;
}

/** 结果 → 模型可读的文本行（不含外壳首行）。 */
export function formatImageSearchBody(result) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const lines = [];
  for (const source of sources) {
    const meta = [];
    if (source.site) meta.push(source.site);
    if (source.publishedAt) meta.push(String(source.publishedAt).slice(0, 10));
    if (typeof source.score === "number") meta.push(`score ${Number(source.score).toFixed(2)}`);
    if (typeof source.authority === "number" && source.authority >= 0) meta.push(`authority ${source.authority}`);
    const suffix = meta.length > 0 ? ` (${meta.join(" · ")})` : "";
    lines.push(`- [${source.title || source.url}](${source.url})${suffix}${source.snippet ? ` — ${source.snippet}` : ""}`);
    const picture = source.imageUrl || source.imageOriginUrl;
    if (picture) lines.push(`  image: ${picture}${source.imageAlt ? ` (${source.imageAlt})` : ""}`);
    if (source.thumbnailUrl) lines.push(`  thumbnail: ${source.thumbnailUrl}`);
    if (Array.isArray(source.content) && source.content.length > 0) {
      const parts = source.content
        .map((block) => {
          if (block.type === "image") {
            const url = block.imageUrl ?? "";
            const alt = block.imageAlt ? ` (${block.imageAlt})` : "";
            return url || alt ? `[image: ${url}${alt}]` : "";
          }
          return String(block.text ?? "");
        })
        .filter((part) => part !== "");
      if (parts.length > 0) lines.push(`  content: ${parts.join(" ")}`);
    }
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// DeepSeek 请求
// ---------------------------------------------------------------------------

/**
 * 调 DeepSeek Search API 的图片搜索。
 * @param requestBody - buildImageSearchBody 的 `body`
 * @returns { provider, type, content, sources }
 */
export async function searchDeepSeekImage(requestBody, { apiKey, baseUrl = "", signal } = {}) {
  if (!apiKey) throw tagged("DeepSeek image search requires DEEPSEEK_API_KEY (or DEEPSEEK_TOOLS_API_KEY)", "auth");
  const response = await proxyFetch(deepseekToolsEndpoint(baseUrl), {
    method: "POST",
    redirect: "error",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      accept: "application/json",
      "user-agent": "deepseek-harness/free-search",
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.any([...(signal !== undefined ? [signal] : []), AbortSignal.timeout(30000)]),
  });
  if (!response.ok) {
    const raw = await response.text().catch(() => "");
    let detail = raw.slice(0, 200);
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.error?.message === "string") detail = parsed.error.message.slice(0, 200);
      else if (typeof parsed?.error === "string") detail = parsed.error.slice(0, 200);
    } catch {
      // 非 JSON 错误体：保留截断后的原文
    }
    const tail = detail ? `: ${detail}` : "";
    if (response.status === 401) {
      throw tagged("DeepSeek API key is invalid (HTTP 401) - update it in Settings > Plugins > Free Search", "auth");
    }
    if (response.status === 402) {
      throw tagged("DeepSeek account balance is insufficient (HTTP 402) - top up at https://platform.deepseek.com", "quota");
    }
    if (response.status === 429) {
      throw tagged("DeepSeek Search rate limit exceeded (HTTP 429) - retry later", "quota");
    }
    if (response.status === 503) {
      throw tagged(`DeepSeek image preprocessing is busy (HTTP 503) - retry later${tail}`, "transient");
    }
    if (response.status === 408 || response.status === 504) {
      throw tagged(`DeepSeek image search timed out (HTTP ${response.status})${tail}`, "transient");
    }
    if (response.status >= 500) {
      throw tagged(`DeepSeek image search failed (HTTP ${response.status})${tail}`, "transient");
    }
    if (response.status === 400 && /content exists risk/i.test(detail)) {
      throw tagged("DeepSeek image search rejected the query image: content moderation (Content Exists Risk)", "invalid-response");
    }
    throw tagged(`DeepSeek image search rejected the request (HTTP ${response.status})${tail}`, "invalid-response");
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw tagged("DeepSeek image search returned invalid JSON", "invalid-response");
  }
  const type = typeof data?.type === "string" && data.type !== "" ? data.type : requestBody.type;
  return { provider: IMAGE_SEARCH_PROVIDER, type, content: "", sources: mapImageSearchResults(data) };
}

// ---------------------------------------------------------------------------
// 引擎编排（auto / 显式 engine）
// ---------------------------------------------------------------------------

const DEEPSEEK_KEY_HINT =
  "needs a DeepSeek API key: set DEEPSEEK_API_KEY or DEEPSEEK_TOOLS_API_KEY (or save it in Settings > Plugins > Free Search). DeepSeek bills 5 yuan per 1,000 successful image-search requests.";

function withNote(result, note) {
  if (!note) return result;
  const existing = typeof result?.content === "string" ? result.content.trim() : "";
  return { ...result, content: existing ? `${existing}\n${note}` : note };
}

export const TRACEMOE_MIN_SIMILARITY = 0.85;

const ANIME_SCREENSHOT_RE =
  /(?:\b(?:anime\s+(?:screenshot|frame|scene|cap|still|ep(?:isode)?)|screenshot\s+of\s+(?:an?\s+)?anime|which\s+anime|what\s+anime|anime\s+source|op\s*\/?\s*ed)\b|哪部番|什么番|啥番|什么动画|哪部动画|哪一集|第几集|番剧截图|动画截图|动漫截图|番剧出处|动画画面|番剧画面|アニメの?(?:シーン|スクショ|何話)|何のアニメ)/i;

const ANIME_QUERY_RE =
  /(?:\b(?:anime|manga|pixiv|danbooru|gelbooru|konachan|yande\.?re|fanart|illustration|illustrator|artist|vtuber|vocaloid|doujin|chibi|waifu|booru|seiga|sakuga)\b|二次元|插画|同人|动漫|动画|漫画|画师|立绘|原图出处|求出处|找画师|P站|p站|イラスト|アニメ|同人誌|絵師)/i;

/** Detect whether the caller's query hint asks to identify an anime video frame/screenshot. */
export function isAnimeScreenshotQuery(query) {
  const text = String(query ?? "").trim();
  return text !== "" && ANIME_SCREENSHOT_RE.test(text);
}

/** Detect whether the caller's optional query hint describes anime/illustration sourcing. */
export function isAnimeImageQuery(query) {
  const text = String(query ?? "").trim();
  return text !== "" && ANIME_QUERY_RE.test(text);
}

/**
 * image_search 的统一入口：按 engine（auto / deepseek-image / saucenao / iqdb / baidu-shitu / tracemoe）
 * 选择后端。规则：
 *   - auto + 有图 + 无 region/need_content：
 *       * 若 query 偏向二次元/插画/同人/找画师：优先 SauceNAO（配了 SAUCENAO_API_KEY 且未冷却）
 *         → IQDB（免 key，字节上传）→ DeepSeek（有 key）→ 百度识图（免 key）。
 *       * 否则（通用图片）：有 DeepSeek key 先用 DeepSeek，鉴权/额度失败自动改走百度识图；
 *         没 key 直接走百度识图（免 key 兜底）。
 *   - auto + 只有文字 query / region / need_content：必须 DeepSeek，没 key 明确报错。
 *   - 显式 engine：按该引擎能力校验参数，不做跨引擎回退。
 * @returns { provider, type, content, sources }
 */
export async function runImageSearch(options = {}) {
  const {
    engine: requested,
    image,
    query,
    region,
    count,
    needContent,
    apiKey = "",
    baseUrl = "",
    saucenaoApiKey = "",
    googleVisionApiKey = "",
    serpapiApiKey = "",
    allowedCidrs = [],
    signal,
  } = options;
  const engine = normalizeImageEngine(requested);
  const hasImage = image !== undefined && image !== null && String(image).trim() !== "";
  const isImageUrl = hasImage && /^https?:\/\//i.test(String(image).trim());
  const text = typeof query === "string" ? query.trim() : "";
  const wantsRegion = region !== undefined && region !== null;
  const wantsContent = needContent === true;
  const hasKey = typeof apiKey === "string" && apiKey.trim() !== "";
  const hasSaucenaoKey = typeof saucenaoApiKey === "string" && saucenaoApiKey.trim() !== "";
  const hasVisionKey = typeof googleVisionApiKey === "string" && googleVisionApiKey.trim() !== "";
  const hasSerpapiKey = typeof serpapiApiKey === "string" && serpapiApiKey.trim() !== "";

  const assertImageOnly = (name) => {
    if (!hasImage) throw new Error(`${name} only supports search by image: pass \`image\``);
    if (wantsRegion) throw new Error("region (crop search) is only supported by engine deepseek-image");
    if (wantsContent) throw new Error("need_content is only supported by engine deepseek-image");
  };

  const runDeepSeek = () => {
    const { body } = buildImageSearchBody({
      image,
      query,
      region,
      count,
      needContent,
      type: hasImage ? "image_to_image" : "text_to_image",
    });
    return searchDeepSeekImage(body, { apiKey, baseUrl, signal });
  };
  const runSaucenao = async (note = "", suppressHint = false) => {
    assertImageOnly("saucenao");
    const result = await searchSaucenao(image, { apiKey: saucenaoApiKey, count, signal });
    const hint = !suppressHint && text !== "" && note === ""
      ? "Note: SauceNAO searched by image only; the text query hint was ignored."
      : "";
    return withNote(result, note || hint);
  };
  const runIqdb = async (note = "", suppressHint = false) => {
    assertImageOnly("iqdb");
    const result = await searchIqdb(image, { count, signal, allowedCidrs });
    const hint = !suppressHint && text !== "" && note === ""
      ? "Note: IQDB searched by image only; the text query hint was ignored."
      : "";
    return withNote(result, note || hint);
  };
  const runGoogleVision = async (note = "", suppressHint = false) => {
    assertImageOnly("google-vision");
    const result = await searchGoogleVision(image, { apiKey: googleVisionApiKey, count, signal });
    const hint = !suppressHint && text !== "" && note === ""
      ? "Note: Google Cloud Vision searched by image only; the text query hint was ignored."
      : "";
    return withNote(result, note || hint);
  };
  const runGoogleLens = async (note = "", suppressHint = false) => {
    assertImageOnly("google-lens");
    const result = await searchGoogleLens(image, { apiKey: serpapiApiKey, query: text, count, signal });
    void suppressHint;
    return withNote(result, note);
  };
  const runBaidu = async (note = "") => {
    if (!hasImage) throw new Error("baidu-shitu (Baidu Shitu) only supports search by image: pass `image`");
    if (wantsRegion) throw new Error("region (crop search) is only supported by engine deepseek-image");
    if (wantsContent) throw new Error("need_content is only supported by engine deepseek-image");
    const result = await searchBaiduShitu(image, { count, signal });
    const hint = text !== "" && note === "" ? "Note: Baidu Shitu searched by image only; the text query hint was ignored." : "";
    return withNote(result, note || hint);
  };
  const runTracemoe = async () => {
    if (!hasImage) throw new Error("tracemoe only supports search by image: pass an anime screenshot as `image`");
    if (wantsRegion) throw new Error("region (crop search) is only supported by engine deepseek-image");
    if (wantsContent) throw new Error("need_content is only supported by engine deepseek-image");
    const result = await searchTracemoe(image, { count, signal });
    const hint = text !== "" ? "Note: trace.moe searched by image only; the text query hint was ignored." : "";
    return withNote(result, hint);
  };

  if (engine === "deepseek-image") {
    if (!hasKey) throw new Error(`image_search engine deepseek-image ${DEEPSEEK_KEY_HINT}`);
    return runDeepSeek();
  }
  if (engine === "google-vision") return runGoogleVision();
  if (engine === "google-lens") return runGoogleLens();
  if (engine === "saucenao") return runSaucenao();
  if (engine === "iqdb") return runIqdb();
  if (engine === "baidu-shitu") return runBaidu();
  if (engine === "tracemoe") return runTracemoe();

  // Optional final escalation for hard cases (saves SerpApi's 250/month free quota):
  // only calls Google Lens when earlier engines failed or returned zero sources AND
  // the caller supplied a public http(s) image URL.
  const maybeEscalateToLens = async (fallbackResult, notes) => {
    if (!hasSerpapiKey || !isImageUrl) return fallbackResult;
    if (fallbackResult && Array.isArray(fallbackResult.sources) && fallbackResult.sources.length > 0) {
      return fallbackResult;
    }
    const reason = fallbackResult
      ? `${fallbackResult.provider} returned no matches`
      : notes.join("; ");
    try {
      return await runGoogleLens(`Note: ${reason}; escalated to Google Lens (SerpApi).`, true);
    } catch (error) {
      if (fallbackResult) {
        const msg = String(error?.message ?? error).slice(0, 160);
        return withNote(fallbackResult, `Note: Google Lens escalation failed (${msg}).`);
      }
      throw error;
    }
  };

  // auto
  if (!hasImage) {
    if (!hasKey) {
      throw new Error(
        `text_to_image (search images by text) ${DEEPSEEK_KEY_HINT} Without a key, image_search can only do reverse image search (by image) via IQDB or Baidu Shitu.`,
      );
    }
    return runDeepSeek();
  }
  if (wantsRegion || wantsContent) {
    if (!hasKey) {
      throw new Error(
        `image_search with ${wantsRegion ? "region (crop search)" : "need_content"} ${DEEPSEEK_KEY_HINT} The keyless fallbacks do not support it.`,
      );
    }
    return runDeepSeek();
  }

  // Anime screenshot sub-intent: try trace.moe first and require high similarity (>=85%);
  // otherwise (or for general anime/illustration queries) run SauceNAO -> IQDB -> Cloud Vision -> DeepSeek -> Baidu Shitu -> (0 hits) Google Lens.
  const wantsAnimeScreenshot = isAnimeScreenshotQuery(text);
  if (wantsAnimeScreenshot || isAnimeImageQuery(text)) {
    const notes = [];
    if (wantsAnimeScreenshot) {
      try {
        const res = await runTracemoe();
        const bestSim = tracemoeMaxSimilarity(res);
        if (res.sources.length > 0 && bestSim !== null && bestSim >= TRACEMOE_MIN_SIMILARITY) {
          return res;
        }
        if (res.sources.length > 0 && bestSim !== null) {
          notes.push(`trace.moe top similarity ${(bestSim * 100).toFixed(1)}% < ${Math.round(TRACEMOE_MIN_SIMILARITY * 100)}%`);
        } else {
          notes.push("trace.moe returned no matches");
        }
      } catch (error) {
        notes.push(`trace.moe unavailable (${String(error?.message ?? error).slice(0, 160)})`);
      }
    }
    if (hasSaucenaoKey && !isSaucenaoCoolingDown()) {
      try {
        const prefix = notes.length > 0 ? `Note: ${notes.join("; ")}; fell back to SauceNAO.` : "";
        const res = await runSaucenao(prefix, true);
        if (res.sources.length > 0) return res;
        notes.push("SauceNAO returned no matches");
      } catch (error) {
        notes.push(`SauceNAO unavailable (${String(error?.message ?? error).slice(0, 160)})`);
      }
    }
    try {
      const prefix = notes.length > 0 ? `Note: ${notes.join("; ")}; fell back to IQDB.` : "";
      const res = await runIqdb(prefix, true);
      if (res.sources.length > 0) return res;
      notes.push("IQDB returned no matches");
    } catch (error) {
      notes.push(`IQDB unavailable (${String(error?.message ?? error).slice(0, 160)})`);
    }
    if (hasVisionKey) {
      try {
        const res = await runGoogleVision(`Note: ${notes.join("; ")}; fell back to Google Cloud Vision.`, true);
        if (res.sources.length > 0) return res;
        notes.push("Google Cloud Vision returned no matches");
      } catch (error) {
        notes.push(`Google Cloud Vision unavailable (${String(error?.message ?? error).slice(0, 160)})`);
      }
    }
    if (hasKey) {
      try {
        const res = withNote(await runDeepSeek(), `Note: ${notes.join("; ")}; fell back to DeepSeek image search.`);
        if (res.sources.length > 0) return res;
        notes.push("DeepSeek returned no matches");
      } catch (error) {
        const cls = error?.class;
        if (cls !== "auth" && cls !== "quota") throw error;
        notes.push(`DeepSeek unavailable (${String(error?.message ?? error).slice(0, 160)})`);
      }
    }
    try {
      const baiduRes = await runBaidu(`Note: ${notes.join("; ")}; used Baidu Shitu (keyless) instead.`);
      return await maybeEscalateToLens(baiduRes, notes);
    } catch (error) {
      notes.push(`Baidu Shitu unavailable (${String(error?.message ?? error).slice(0, 160)})`);
      if (hasSerpapiKey && isImageUrl) return maybeEscalateToLens(null, notes);
      throw error;
    }
  }

  // General reverse image search (cheaper first): DeepSeek -> Google Cloud Vision -> Baidu Shitu -> (0 hits/error) Google Lens.
  const generalNotes = [];
  if (hasKey) {
    try {
      const res = await runDeepSeek();
      if (res.sources.length > 0 || (!hasVisionKey && !hasSerpapiKey)) return res;
      generalNotes.push("DeepSeek image search returned no matches");
    } catch (error) {
      const cls = error?.class;
      if (cls !== "auth" && cls !== "quota") throw error;
      generalNotes.push(`DeepSeek image search unavailable (${String(error?.message ?? error).slice(0, 200)})`);
    }
  }
  if (hasVisionKey) {
    try {
      const note = generalNotes.length > 0 ? `Note: ${generalNotes.join("; ")}; used Google Cloud Vision instead.` : "";
      const res = await runGoogleVision(note, generalNotes.length > 0);
      if (res.sources.length > 0 || !hasSerpapiKey) return res;
      generalNotes.push("Google Cloud Vision returned no matches");
    } catch (error) {
      const cls = error?.class;
      if (cls !== "auth" && cls !== "quota") throw error;
      generalNotes.push(`Google Cloud Vision unavailable (${String(error?.message ?? error).slice(0, 200)})`);
    }
  }
  try {
    const baiduNote = generalNotes.length > 0 ? `Note: ${generalNotes.join("; ")}; used Baidu Shitu (keyless) instead.` : "";
    const baiduRes = await runBaidu(baiduNote);
    return await maybeEscalateToLens(baiduRes, generalNotes);
  } catch (error) {
    generalNotes.push(`Baidu Shitu unavailable (${String(error?.message ?? error).slice(0, 160)})`);
    if (hasSerpapiKey && isImageUrl) return maybeEscalateToLens(null, generalNotes);
    throw error;
  }
}

export { BAIDU_SHITU_PROVIDER, TRACEMOE_PROVIDER, SAUCENAO_PROVIDER, IQDB_PROVIDER, GOOGLE_VISION_PROVIDER, GOOGLE_LENS_PROVIDER };
