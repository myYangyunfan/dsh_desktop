// 图片搜索的引擎目录（image_search 专用，不进 web_search 的文本引擎池）。
//
// - deepseek-image：DeepSeek Search API，支持以文搜图 / 以图搜图 / 局部框选 /
//   need_content，需要 DEEPSEEK_API_KEY 或 DEEPSEEK_TOOLS_API_KEY，按成功请求计费。
// - saucenao：SauceNAO 官方 JSON API（必配免费 SAUCENAO_API_KEY，Key + IP 联合限流，
//   按 short_remaining / long_remaining 冷却）；偏二次元/插画/同人溯源。
// - iqdb：IQDB（免 key，优先文件字节上传，限 JPEG/PNG/GIF、≤8,192 KB、≤7500×7500）；
//   偏二次元/图站兜底。
// - baidu-shitu：百度识图（免 key），只支持以图搜图；通用图在没有 DeepSeek key
//   （或 DeepSeek 返回鉴权/额度错误）时用它兜底。
// - google-vision：Google Cloud Vision WEB_DETECTION（需 GOOGLE_VISION_API_KEY +
//   绑卡开 Billing，每月免费 1,000 次，超额 $3.50/1,000）；日常批量查重/初筛。
// - google-lens：Google Lens（via SerpApi，复用 SERPAPI_API_KEY，免绑卡每月 250 次 /
//   50 次每小时，超额直接 429 停手）；仅支持公网图片 URL，疑难杂图/商品最终兜底。
// - tracemoe：trace.moe（免 key），只支持以图搜图，且只认动漫截图；显式专用
//   （explicitOnly）——auto 永远不会选它，必须显式点名 engine=tracemoe。

export const IMAGE_ENGINE_AUTO = "auto";

export const IMAGE_ENGINES = Object.freeze([
  Object.freeze({
    id: "deepseek-image",
    label: { zh: "DeepSeek 图片搜索", en: "DeepSeek Image Search" },
    keyless: false,
    explicitOnly: false,
    textToImage: true,
    imageToImage: true,
    region: true,
    content: true,
  }),
  Object.freeze({
    id: "google-vision",
    label: { zh: "Google Cloud Vision", en: "Google Cloud Vision" },
    keyless: false,
    explicitOnly: false,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
  Object.freeze({
    id: "google-lens",
    label: { zh: "Google Lens (SerpApi)", en: "Google Lens (SerpApi)" },
    keyless: false,
    explicitOnly: false,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
  Object.freeze({
    id: "saucenao",
    label: { zh: "SauceNAO", en: "SauceNAO" },
    keyless: false,
    explicitOnly: false,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
  Object.freeze({
    id: "iqdb",
    label: { zh: "IQDB", en: "IQDB" },
    keyless: true,
    explicitOnly: false,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
  Object.freeze({
    id: "baidu-shitu",
    label: { zh: "百度识图", en: "Baidu Shitu" },
    keyless: true,
    explicitOnly: false,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
  Object.freeze({
    id: "tracemoe",
    label: { zh: "trace.moe", en: "trace.moe" },
    keyless: true,
    explicitOnly: true,
    textToImage: false,
    imageToImage: true,
    region: false,
    content: false,
  }),
]);

export const IMAGE_ENGINE_IDS = Object.freeze(IMAGE_ENGINES.map((engine) => engine.id));

const ALIASES = Object.freeze({
  "deepseek-image": "deepseek-image",
  deepseek: "deepseek-image",
  "google-vision": "google-vision",
  google_vision: "google-vision",
  "cloud-vision": "google-vision",
  vision: "google-vision",
  "google-lens": "google-lens",
  google_lens: "google-lens",
  lens: "google-lens",
  "serpapi-lens": "google-lens",
  saucenao: "saucenao",
  "sauce-nao": "saucenao",
  iqdb: "iqdb",
  "iqdb.org": "iqdb",
  "baidu-shitu": "baidu-shitu",
  baidu: "baidu-shitu",
  "baidu-image": "baidu-shitu",
  tracemoe: "tracemoe",
  "trace.moe": "tracemoe",
  "trace-moe": "tracemoe",
});

/** 查一个图片引擎的元数据；未知 id 返回 undefined。 */
export function imageEngineMeta(id) {
  return IMAGE_ENGINES.find((engine) => engine.id === id);
}

/** 归一 engine 参数：空 / auto → "auto"；支持常见别名；未知值抛错。 */
export function normalizeImageEngine(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "" || raw === IMAGE_ENGINE_AUTO) return IMAGE_ENGINE_AUTO;
  const id = ALIASES[raw];
  if (id === undefined) {
    throw new Error(`unknown image search engine "${value}" (use auto, ${IMAGE_ENGINE_IDS.join(", ")})`);
  }
  return id;
}
