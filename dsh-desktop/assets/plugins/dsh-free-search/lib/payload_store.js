// #197 后续：把「模型实际收到的工具文本」留下来。
//
// 面板现在只存 query / 引擎 / 来源，没有正文 —— 于是「这条来源到底提供了什么」
// 在数据层面就不存在。宿主的 tools/result 事件带的是 post-execute 之后的最终
// content，也就是真正进上下文的那一份，这里把它按 callId 存一份。
//
// 单独一个文件，不塞进 free-search-activity.json：面板每 2 秒拉一次快照，
// 把几 MB 的正文塞进那份 JSON 会让每次轮询都解析一遍。
//
// 三条预算，防止无限膨胀：
//   1) 单条正文最多 8000 字符，超出截断并记录原始长度
//   2) 最多 300 条，按写入时间淘汰最旧的
//   3) 总量不超过 2.5MB
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writesAllowedPath } from "./write_guard.js";
import { isPersistEnabled } from "./persist_flag.js";

const VERSION = 1;
export const PAYLOAD_MAX_CHARS = 8000;
export const PAYLOAD_MAX_ENTRIES = 300;
export const PAYLOAD_MAX_BYTES = 2.5 * 1024 * 1024;

const dshHome = () => process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
const storeFile = () => path.join(dshHome(), "free-search-payloads.json");
// 与 free-search-activity.json 共用同一份开关：activityPersist: false 之后，
// 正文也不许再落盘（#202）。

let entries = read();

function read() {
  try {
    const parsed = JSON.parse(fs.readFileSync(storeFile(), "utf8"));
    if (parsed?.version !== VERSION || parsed.entries === null || typeof parsed.entries !== "object") return {};
    const out = {};
    for (const [callId, entry] of Object.entries(parsed.entries)) {
      if (!callId || typeof entry?.text !== "string") continue;
      out[callId] = {
        text: entry.text,
        chars: Number(entry.chars) || entry.text.length,
        bytes: Number(entry.bytes) || Buffer.byteLength(entry.text),
        truncated: entry.truncated === true,
        at: Number(entry.at) || 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

let writeScheduled = false;
function scheduleWrite() {
  if (!isPersistEnabled() || writeScheduled) return;
  writeScheduled = true;
  queueMicrotask(() => {
    writeScheduled = false;
    try {
      if (!isPersistEnabled()) return;
      // 同一道栅栏：断言进程不许写真实目录（见 write_guard.js）。
      if (!writesAllowedPath(storeFile())) return;
      const payload = JSON.stringify({ version: VERSION, entries });
      const tmp = `${storeFile()}.tmp`;
      fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
      fs.writeFileSync(tmp, payload, "utf8");
      fs.renameSync(tmp, storeFile());
    } catch {
      // 写不进去就少一份正文，不影响搜索。
    }
  });
}

function trim() {
  const ids = Object.keys(entries);
  // 先按条数：超出就丢最旧的
  if (ids.length > PAYLOAD_MAX_ENTRIES) {
    const oldest = ids
      .sort((a, b) => (entries[a].at ?? 0) - (entries[b].at ?? 0))
      .slice(0, ids.length - PAYLOAD_MAX_ENTRIES);
    for (const id of oldest) delete entries[id];
  }
  // 再按总量
  let total = 0;
  for (const entry of Object.values(entries)) total += entry.text.length;
  if (total <= PAYLOAD_MAX_BYTES) return;
  const byAge = Object.keys(entries).sort((a, b) => (entries[a].at ?? 0) - (entries[b].at ?? 0));
  for (const id of byAge) {
    if (total <= PAYLOAD_MAX_BYTES) break;
    total -= entries[id].text.length;
    delete entries[id];
  }
}

/**
 * 记下一次调用最终交给模型的文本。
 *
 * 返回存下来的那份（可能被截断），面板据此显示字节数；未知 callId 返回 null。
 */
export function remember(callId, text) {
  const id = String(callId ?? "").trim();
  if (id === "" || typeof text !== "string" || text.trim() === "") return null;
  const chars = text.length;
  const bytes = Buffer.byteLength(text);
  const truncated = chars > PAYLOAD_MAX_CHARS;
  const entry = {
    text: truncated ? text.slice(0, PAYLOAD_MAX_CHARS) : text,
    chars,
    bytes,
    truncated,
    at: Date.now(),
  };
  entries[id] = entry;
  trim();
  scheduleWrite();
  return { ...entry };
}

/** 取回某次调用的正文；没有则 null。 */
export function recall(callId) {
  const id = String(callId ?? "").trim();
  if (id === "") return null;
  const entry = entries[id];
  return entry === undefined ? null : { ...entry };
}

/** 删掉这些 callId 的正文（清空会话记录时一起清）。 */
export function forget(callIds) {
  let removed = 0;
  for (const raw of callIds ?? []) {
    const id = String(raw ?? "").trim();
    if (id !== "" && entries[id] !== undefined) {
      delete entries[id];
      removed += 1;
    }
  }
  if (removed > 0) scheduleWrite();
  return removed;
}

export function reset() {
  entries = {};
}

export function stats() {
  const values = Object.values(entries);
  return {
    entries: values.length,
    chars: values.reduce((n, e) => n + e.text.length, 0),
    truncated: values.filter((e) => e.truncated).length,
  };
}
