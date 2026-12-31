// 插件版本号的唯一来源。
//
// 单独成模块是为了让 activity.js 也能引用：activity.js 被 index.js import，
// 反向 import index.js 会成环（index.js:6）。这里只依赖 node:fs，没有循环。
//
// 激活日志（index.js apply）与活动记录（activity.js begin/finish）都读这一个值，
// 这样「内存里到底跑哪个版本」可以直接从日志和记录里看出来，不用猜。
import fs from "node:fs";

export const PACKAGE_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version ?? "?";
  } catch {
    return "?";
  }
})();
