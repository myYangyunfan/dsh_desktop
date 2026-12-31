// Pure toolbox metadata shared by the server runtime and the prompt builder.
// The executable toolbox (schema validation, register/lookup) stays in toolbox.js,
// which imports these constants so the browser bundle never pulls in dsh-tools.
export const EXTRA_SEARCH = "extra_search";

// mode -> mapped tool, plus the one line the model sees. Order is the wire order.
export const TOOLBOX_MODES = Object.freeze([
  ["weather", "weather", "{location,days?} forecast"],
  ["video", "video_search", "{query} videos"],
  ["domain", "domain_search", "{engine,query} scholar|arxiv|pubmed|pypi|nvd|osv|yahoofinance|sec_edgar"],
  ["multi", "multi_search", "{query} merge"],
  ["image", "image_search", "{engine?:auto|deepseek-image|google-vision|google-lens|saucenao|iqdb|baidu-shitu|tracemoe,image?|query,region?,count?}"],
  ["research", "research", "{question} pack"],
  ["cache", "cache_search", "{query} cache"],
  ["file", "file_search", "{query,path?,glob?} local"],
  ["platform", "platform_search", "{platform,query,lang?} github|hn|reddit|stackoverflow|npm|wikipedia|bilibili|v2ex|juejin|douban|qiita|youtube|vimeo|x"],
  ["diagnose", "free_search_test", "test providers"],
  ["paper", "scholar_fulltext", "{doi|url|query} text"],
  ["citations", "scholar_citations", "{doi|query} refs"],
].map((row) => Object.freeze(row)));

export const TOOLBOX_TOOLS = Object.freeze(TOOLBOX_MODES.map(([, tool]) => tool));
const TOOL_OF_MODE = new Map(TOOLBOX_MODES.map(([mode, tool]) => [mode, tool]));

/** Modes whose mapped tool is not switched off by `disabledTools`, in wire order. */
export function toolboxModes(disabledTools = []) {
  const off = new Set(disabledTools);
  return TOOLBOX_MODES.filter(([, tool]) => !off.has(tool)).map(([mode]) => mode);
}

export function toolOfMode(mode) {
  return TOOL_OF_MODE.get(mode);
}
