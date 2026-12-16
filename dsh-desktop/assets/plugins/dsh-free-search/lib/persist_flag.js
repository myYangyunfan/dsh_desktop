// 落盘开关的唯一来源。
//
// 两个文件都要看它：free-search-activity.json（记录）和 free-search-payloads.json
// （模型收到的正文）。以前 payload_store 只认环境变量，于是 activityPersist: false
// 之后记录停了、正文还在写（#202）。
//
// 单独一个模块是因为 activity.js 依赖 payload_store.js，反过来 import 会成环。

let enabled = true;

/** 设置页 / 面板决定的开关；环境变量永远有最终否决权。 */
export function setPersistEnabled(value) {
  enabled = value !== false;
}

export function isPersistEnabled() {
  return enabled && process.env.DSH_FREE_SEARCH_ACTIVITY_NO_PERSIST !== "1";
}
