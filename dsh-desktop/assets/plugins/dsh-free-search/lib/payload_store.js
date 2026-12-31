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
//   1) 单条正文最多 200000 字符，超出截断并记录原始长度。上限只是防失控：
//      搜索工具结果通常只有几 KB，正常调用永远碰不到，面板看到的也就是模型
//      看到的那一份（曾经是 8000，长一点的 multi_search 会被悄悄截掉尾巴）。
//   2) 最多 300 条，按写入时间淘汰最旧的
//   3) 总量不超过 4MB（按 UTF-8 字节算），超出时淘汰最旧的，但保留最新一条
//
// 除了 content 文本块，tools/result 还带 additionalContexts（随结果一并注入
// 上下文的 user 消息，模型同样能看到）。它们跟正文存在同一条记录里，面板
// 一起展示 —— 否则「模型收到的」又少了一块。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writesAllowedPath } from "./write_guard.js";
import { isPersistEnabled } from "./persist_flag.js";

const VERSION = 1;
export const PAYLOAD_MAX_CHARS = 200000;
export const PAYLOAD_MAX_ENTRIES = 300;
export const PAYLOAD_MAX_BYTES = 4 * 1024 * 1024;

/** 把调用方传来的 contexts 归一成 [{ text, source }]：接受字符串或对象，丢掉空白项。 */
function normalizeContexts(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    const text = typeof item === "string" ? item : typeof item?.text === "string" ? item.text : "";
    if (text.trim() === "") continue;
    const source = typeof item === "string" ? "" : String(item?.source ?? "").trim();
    out.push({ text, ...(source === "" ? {} : { source }) });
  }
  return out;
}

/** 一条正文（主文本或一段上下文）按单条上限裁剪后的结果。 */
function boundText(text) {
  const chars = text.length;
  const truncated = chars > PAYLOAD_MAX_CHARS;
  return {
    text: truncated ? text.slice(0, PAYLOAD_MAX_CHARS) : text,
    chars,
    bytes: Buffer.byteLength(text),
    truncated,
  };
}

function entryBytes(entry) {
  let total = Buffer.byteLength(entry.text, "utf8");
  for (const ctx of entry.contexts ?? []) total += Buffer.byteLength(ctx.text, "utf8");
  return total;
}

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
      const contexts = [];
      for (const ctx of Array.isArray(entry.contexts) ? entry.contexts : []) {
        if (typeof ctx?.text !== "string" || ctx.text.trim() === "") continue;
        contexts.push({
          text: ctx.text,
          ...(typeof ctx.source === "string" && ctx.source !== "" ? { source: ctx.source } : {}),
          chars: Number(ctx.chars) || ctx.text.length,
          truncated: ctx.truncated === true,
        });
      }
      out[callId] = {
        text: entry.text,
        chars: Number(entry.chars) || entry.text.length,
        bytes: Number(entry.bytes) || Buffer.byteLength(entry.text),
        truncated: entry.truncated === true,
        contexts,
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

function trim(keepId) {
  const ids = Object.keys(entries);
  // 先按条数：超出就丢最旧的（刚写入的那条不算）
  if (ids.length > PAYLOAD_MAX_ENTRIES) {
    const oldest = ids
      .filter((id) => id !== keepId)
      .sort((a, b) => (entries[a].at ?? 0) - (entries[b].at ?? 0))
      .slice(0, ids.length - PAYLOAD_MAX_ENTRIES);
    for (const id of oldest) delete entries[id];
  }
  // 再按总量（UTF-8 字节，不是字符数：中文一字三字节）
  let total = 0;
  for (const entry of Object.values(entries)) total += entryBytes(entry);
  if (total <= PAYLOAD_MAX_BYTES) return;
  const byAge = Object.keys(entries)
    .filter((id) => id !== keepId)
    .sort((a, b) => (entries[a].at ?? 0) - (entries[b].at ?? 0));
  for (const id of byAge) {
    if (total <= PAYLOAD_MAX_BYTES) break;
    total -= entryBytes(entries[id]);
    delete entries[id];
  }
}

/**
 * 记下一次调用最终交给模型的内容。
 *
 * text 是结果 content 里的文本块；extra.contexts 是 additionalContexts
 * （随结果一并注入上下文的 user 消息）。两者都为空白时返回 null。
 * 返回存下来的那份（可能被截断），面板据此显示字节数；未知 callId 返回 null。
 */
export function remember(callId, text, extra) {
  const id = String(callId ?? "").trim();
  if (id === "") return null;
  const body = typeof text === "string" ? text : "";
  const contexts = normalizeContexts(extra?.contexts);
  if (body.trim() === "" && contexts.length === 0) return null;
  const bounded = boundText(body);
  const storedContexts = contexts.map((ctx) => {
    const bound = boundText(ctx.text);
    return {
      text: bound.text,
      ...(ctx.source === undefined ? {} : { source: ctx.source }),
      chars: bound.chars,
      truncated: bound.truncated,
    };
  });
  const entry = {
    text: bounded.text,
    chars: bounded.chars,
    bytes: bounded.bytes,
    truncated: bounded.truncated,
    contexts: storedContexts,
    at: Date.now(),
  };
  entries[id] = entry;
  trim(id);
  scheduleWrite();
  return { ...entry, contexts: storedContexts.map((ctx) => ({ ...ctx })) };
}

/** 取回某次调用的内容；没有则 null。 */
export function recall(callId) {
  const id = String(callId ?? "").trim();
  if (id === "") return null;
  const entry = entries[id];
  if (entry === undefined) return null;
  return { ...entry, contexts: (entry.contexts ?? []).map((ctx) => ({ ...ctx })) };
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
    bytes: values.reduce((n, e) => n + entryBytes(e), 0),
    contexts: values.reduce((n, e) => n + (e.contexts?.length ?? 0), 0),
    truncated: values.filter((e) => e.truncated).length,
  };
}
