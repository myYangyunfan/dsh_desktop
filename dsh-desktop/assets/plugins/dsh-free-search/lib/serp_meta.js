// Pure SERP metadata shared by engine_meta and the browser bundle.
// Keep in sync with SERP_ENGINES in serp_engines.js (assert-serp-engines checks it).
export const SERP_ENGINE_ENTRIES = [
  { id: "baidu-html", label: "Baidu · 百度网页", labelEn: "Baidu · Web", badge: "HTML", link: "https://www.baidu.com", keyless: true, time: false, tier: "serp" },
  { id: "so360", label: "360 搜索", labelEn: "360 Search", badge: "HTML", link: "https://www.so.com", keyless: true, time: true, tier: "serp" },
  { id: "so360-baike", label: "360 百科", labelEn: "360 Baike", badge: "HTML", link: "https://baike.so.com", keyless: true, time: false, tier: "serp" },
  { id: "so360-image", label: "360 图片", labelEn: "360 Images", badge: "HTML", link: "https://image.so.com", keyless: true, time: false, tier: "serp" },
  { id: "so360-news", label: "360 新闻", labelEn: "360 News", badge: "HTML", link: "https://news.so.com", keyless: true, time: false, tier: "serp" },
  { id: "sogou", label: "搜狗", labelEn: "Sogou", badge: "HTML", link: "https://www.sogou.com", keyless: true, time: true, tier: "serp" },
  { id: "wechat", label: "微信文章 · 搜狗", labelEn: "WeChat articles · Sogou", badge: "HTML", link: "https://weixin.sogou.com", keyless: true, time: false, tier: "serp" },
  { id: "toutiao", label: "今日头条", labelEn: "Toutiao", badge: "HTML", link: "https://so.toutiao.com", keyless: true, time: false, tier: "serp" },
];

export const SERP_ENGINE_IDS = SERP_ENGINE_ENTRIES.map((entry) => entry.id);
export const SERP_TIME_ENGINES = SERP_ENGINE_ENTRIES.filter((entry) => entry.time).map((entry) => entry.id);
export const SERP_FAMILY = new Set(SERP_ENGINE_IDS);
