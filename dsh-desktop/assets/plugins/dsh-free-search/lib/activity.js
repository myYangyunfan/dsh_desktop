// #144：搜索动态面板的数据面。
//
// 宿主的 tools/execute 是「分发前后」的 waterfall，可以把整个工具执行体包在
// 一个 AsyncLocalStorage 里，于是搜索链内部任何 await 之后都还知道「这次是哪个
// 会话调用的」。这比给 provider.search 传参更可靠：宿主自己的 web_search 也走
// ctx.web.search，同样会落进这个上下文。
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  remember as rememberPayload,
  recall as recallPayload,
  forget as forgetPayloads,
  reset as resetPayloads,
} from "./payload_store.js";
import { writesAllowedPath } from "./write_guard.js";
import { isPersistEnabled } from "./persist_flag.js";
import { PACKAGE_VERSION } from "./package_version.js";

// 每个会话保留 500 条，够回看一整段长对话里的每次搜索。
// 不设全局天花板：总量随会话数增长，由用户自己删会话时清理。
const HISTORY_PER_SESSION_MAX = 500;
// 全局上限：会话一多，光按会话算就没有上限了（#200）。2000 条 × 平均 1.7KB
// 大约 3.4MB，配合下面的字节上限实际会先触到 2MB。
const HISTORY_TOTAL_MAX = 2000;
// 落盘体积上限。超过就丢最旧的：文件越大，每次重写越慢。
const HISTORY_BYTES_MAX = 2 * 1024 * 1024;
// 超过这个天数的记录不再保留（0 表示不限）。
const HISTORY_RETENTION_DAYS = 30;
// 写盘合并窗口：每完成一条记录都会请求一次写，攒一拍再落。
const WRITE_COALESCE_MS = 250;
// 追加多少行之后压缩一次。压缩要整份重写，所以不能每次都做；
// 但删掉/覆盖掉的行只有重写才会真的消失。
const COMPACT_EVERY_APPENDS = 300;

const storage = new AsyncLocalStorage();

// ---------------------------------------------------------------------------
// 历史落盘
//
// 只在内存里的话，重启就没了——面板的价值是「刚才那次搜了什么」，重启后
// 还要能回看。写 JSON，放在 dsh home 下。
//
// 三条约束：
//   1) 失败一律吞掉。面板是只读的观测面，不能因为写盘失败影响搜索本身。
//   2) 写是原子的：先写 .tmp 再 rename，避免断电/崩溃留下半截 JSON。
//   3) 读回来要校验形状：文件被手改过、换过版本，宁可当空历史，也不要抛。
// ---------------------------------------------------------------------------
const HISTORY_VERSION = 1;
// 断言脚本会 import 本模块并调用 begin/finish，那些记录会写进这里。给它们一个
// 关掉落盘的开关，否则跑一次测试就把用户真实的历史覆盖掉（已经踩过一次）。
// 生产环境不设这个变量：默认就是落盘。
//
// 设置页里的「把搜索记录写到本地」。默认开；面板关掉时也停 —— 落盘唯一的读者
// 就是那个面板，面板关了还写纯属负担（#200）。开关放在 persist_flag.js，
// payload_store 也要看同一份（#202）。
export { setPersistEnabled, isPersistEnabled } from "./persist_flag.js";

// 路径也每次现算：断言要在临时 DSH_HOME 里验证落盘，读一次固化在模块加载时
// 的那种写法会让它一直写用户的真实目录。
const historyFile = () => path.join(process.env.DSH_HOME || path.join(os.homedir(), ".dsh"), "free-search-activity.json");



/**
 * 读盘。
 *
 * 存储格式是 NDJSON：一行一条，写入只追加，不重写整份（#200 的下一步）。
 * 三种行：
 *   {op:"put", …记录}      新增或替换一条
 *   {op:"patch", id, text} 回填「模型收到的」摘要（attachResult 之后才到）
 *   {op:"drop", id}        删除一条
 *
 * 旧格式（整份 {version,entries}）也认：读出来之后由调用方压缩成 NDJSON。
 * 坏行直接跳过 —— 半行只影响最后一行，不会像整份 JSON 那样全丢。
 */
function readStore() {
  let raw = "";
  try {
    raw = fs.readFileSync(historyFile(), "utf8");
  } catch {
    return { entries: [], legacy: false, lines: 0, bytes: 0 };
  }
  const bytes = Buffer.byteLength(raw, "utf8");
  const trimmed = raw.trim();
  if (trimmed === "") return { entries: [], legacy: false, lines: 0, bytes };

  // 旧格式：整份文件就是一个 JSON 对象。
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed !== null && Array.isArray(parsed.entries)) {
        if (parsed.version !== HISTORY_VERSION) return { entries: [], legacy: true, lines: 0, bytes };
        const entries = parsed.entries.filter(
          (entry) => entry && typeof entry.id === "string" && typeof entry.query === "string",
        );
        return { entries, legacy: true, lines: entries.length, bytes };
      }
    } catch {
      // 不是整份 JSON，按 NDJSON 继续。
    }
  }

  // 顺序契约（t-231）：一行一条 NDJSON，同 id 以 startedAt 更大者为准，
  // 最后按 startedAt 倒序排进内存。
  //
  // 不能像以前那样「后出现的行赢 + 按第一次出现的顺序 reverse」：
  //   - 压缩写出的文件曾经是「新→旧」，而读端假定「旧→新」，同 id 的旧行
  //     反而覆盖新行（带 version 的记录因此从内存里消失，latest 也跟着回退）；
  //   - order 记的是第一次出现的位置，被替换的记录不会挪到前面。
  // 现在读端不依赖文件里行的先后（文件可能来自任意旧版本），只信记录自带的
  // startedAt；同值或缺失时再按行号兜底。
  const byId = new Map();
  const lastLine = new Map();
  let lines = 0;
  let lineNo = 0;
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    lines += 1;
    lineNo += 1;
    if (rec?.op === "put" && typeof rec.id === "string" && typeof rec.query === "string") {
      const { op, ...entry } = rec;
      const previous = byId.get(rec.id);
      // startedAt 大的是后写的；相等（或都没有）时后出现的行赢，保持旧语义。
      if (previous === undefined || (Number(entry.startedAt) || 0) >= (Number(previous.startedAt) || 0)) {
        byId.set(rec.id, entry);
      }
      lastLine.set(rec.id, lineNo);
    } else if (rec?.op === "patch" && typeof rec.id === "string" && rec.text) {
      const target = byId.get(rec.id);
      if (target !== undefined) target.text = rec.text;
    } else if (rec?.op === "drop" && typeof rec.id === "string") {
      byId.delete(rec.id);
      lastLine.delete(rec.id);
    }
  }
  const entries = [...byId.keys()]
    .sort((a, b) => {
      const diff = (Number(byId.get(b)?.startedAt) || 0) - (Number(byId.get(a)?.startedAt) || 0);
      return diff !== 0 ? diff : (lastLine.get(b) ?? 0) - (lastLine.get(a) ?? 0);
    })
    .map((id) => byId.get(id));
  return { entries, legacy: false, lines, bytes };
}

/**
 * 裁剪历史。四条限制一起作用，谁先触发就按时间丢最旧的：
 *
 *   1. 每个会话 HISTORY_PER_SESSION_MAX 条 —— 面板按会话查，全局 FIFO 会把
 *      一次长对话的中段记录挤掉。
 *   2. 全局 HISTORY_TOTAL_MAX 条 —— 会话一多，光按会话算就没有上限了。
 *   3. 全局 HISTORY_BYTES_MAX 字节 —— 真正决定写盘耗时的是这个。
 *   4. HISTORY_RETENTION_DAYS 天 —— 老记录没人看，却一直在拖慢每次写。
 *
 * history 是按时间倒序的扁平数组，所以同一条会话的记录在数组里散落着——
 * 不能 slice，要按 sessionId 计数。
 */
function trimHistory(entries) {
  const cutoff = Date.now() - HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const perSession = new Map();
  const kept = [];
  for (const entry of entries) {
    const startedAt = Number(entry?.startedAt) || 0;
    // startedAt 缺失的旧记录不按时间淘汰，免得整份历史被清空。
    if (startedAt > 0 && startedAt < cutoff) continue;
    const key = String(entry?.sessionId ?? "");
    const used = perSession.get(key) ?? 0;
    if (used >= HISTORY_PER_SESSION_MAX) continue;
    perSession.set(key, used + 1);
    kept.push(entry);
    if (kept.length >= HISTORY_TOTAL_MAX) break;
  }
  return kept;
}

/** 按字节再裁一刀。只在写盘前跑：逐条 stringify 有成本，不适合每次 finish 都做。 */
function trimHistoryByBytes(entries) {
  let total = 0;
  let end = 0;
  for (const entry of entries) {
    let size = 0;
    try {
      // 按 UTF-8 字节算，不是字符串长度：中文一个字三字节，用 length 会低估三倍，
      // 2MB 的上限实际能写出 6MB 的文件。
      size = Buffer.byteLength(JSON.stringify(entry), "utf8");
    } catch {
      size = 0;
    }
    if (total + size > HISTORY_BYTES_MAX) break;
    total += size;
    end += 1;
  }
  return entries.slice(0, end);
}

// 写盘：追加 + 合并窗口 + 串行化。
//
// 以前每完成一条记录就把整份历史重新序列化、整份替换文件 —— JSON 没有追加
// 语义，成本跟历史总量成正比，8MB 时一次卡 30ms。现在一条记录就是一行，
// appendFile 的代价跟历史多大无关；攒 250ms 合批，同一个时刻只有一个写者。
let pendingLines = [];
let needsCompact = false;
// 队列入队时定下目标文件：写盘是延迟的，期间 DSH_HOME 若被改掉（只会发生在
// 断言里），按写入时刻去解析路径就会写到别的 home 去。真实历史被测试覆盖过
// 一次，就是这条路径。
let pendingFile = null;
let appendedSinceCompact = 0;
let fileBytes = 0;
let writeTimer = null;
let writing = false;
// 正在 await 的那一批（已从 pendingLines 取出）。退出钩子靠它补写。
let inflightChunk = null;

function kickWrite() {
  if (!isPersistEnabled()) return;
  if (writeTimer !== null || writing) return;
  writeTimer = setTimeout(() => {
    writeTimer = null;
    void drainWrites();
  }, WRITE_COALESCE_MS);
}

function queuePut(record) {
  let line;
  try {
    line = JSON.stringify({ op: "put", ...record });
  } catch {
    return;
  }
  enqueue(line);
}

function queuePatch(id, text) {
  if (text === undefined) return;
  let line;
  try {
    line = JSON.stringify({ op: "patch", id, text });
  } catch {
    return;
  }
  enqueue(line);
}

/** 入队：目标文件在这里定下来，不在写的时候再解析。 */
function enqueue(line) {
  if (!isPersistEnabled()) return;
  const target = historyFile();
  // 目标变了（只可能发生在断言里）：上一批已经不属于这个 home，丢掉；
  // 生产环境 DSH_HOME 不会变，走不到这里。
  if (pendingFile !== null && pendingFile !== target) pendingLines = [];
  pendingFile = target;
  pendingLines.push(line);
  // 有东西要写才装退出钩子：纯加载/只读进程不该在退出时动文件。
  armExitHook();
  kickWrite();
}

function markCompact() {
  if (!isPersistEnabled()) return;
  needsCompact = true;
  pendingFile = historyFile();
  armExitHook();
  kickWrite();
}

async function appendChunk(chunk, lines) {
  try {
    const file = pendingFile ?? historyFile();
    if (!writesAllowedPath(file)) return;
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.appendFile(file, chunk, "utf8");
    appendedSinceCompact += lines;
    fileBytes += Buffer.byteLength(chunk, "utf8");
    // 追加次数到一定量、或者文件长到 1.5 倍上限，就压缩一次：
    // 删掉的行（过期 / 被裁剪 / 被 patch 覆盖）只有重写才能真的消失。
    if (appendedSinceCompact >= COMPACT_EVERY_APPENDS || fileBytes > HISTORY_BYTES_MAX * 1.5) {
      needsCompact = true;
    }
  } catch {
    // 磁盘满 / 权限不足 / 路径被占：面板少一段历史，不影响搜索。
  }
}

async function compactNow() {
  try {
    const file = pendingFile ?? historyFile();
    if (!writesAllowedPath(file)) return;
    const tmp = `${file}.tmp`;
    // 顺序契约（t-231）：文件永远按「旧→新」追加，压缩也照这个方向写
    // （history 是新→旧，所以这里反转）。读端现在不依赖它，但保持追加语义
    // 一致，旧版本的读端也不会再被反转的顺序骗到。
    const lines = [...history].reverse().map((entry) => JSON.stringify({ op: "put", ...entry }));
    const payload = lines.length > 0 ? lines.join("\n") + "\n" : "";
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(tmp, payload, "utf8");
    await fs.promises.rename(tmp, file);
    appendedSinceCompact = 0;
    fileBytes = Buffer.byteLength(payload, "utf8");
    pendingFile = null;
  } catch {
    // 同上：观测面，失败不外抛。
  }
}

async function drainWrites() {
  if (writing) return;
  writing = true;
  try {
    while (isPersistEnabled() && (needsCompact || pendingLines.length > 0)) {
      if (needsCompact) {
        // 全量重写会带上所有记录，攒着的行就没必要再追加了。
        needsCompact = false;
        pendingLines = [];
        await compactNow();
        continue;
      }
      const lines = pendingLines.length;
      const chunk = pendingLines.join("\n") + "\n";
      pendingLines = [];
      // 正在写的那一批单独记着：进程若在 await 期间退出，flushSync 还能把它补上。
      inflightChunk = chunk;
      await appendChunk(chunk, lines);
      if (inflightChunk === chunk) inflightChunk = null;
      if (pendingLines.length === 0 && !needsCompact) pendingFile = null;
    }
  } finally {
    writing = false;
    // 写的过程中又攒了新的：再排一拍。
    if (needsCompact || pendingLines.length > 0) kickWrite();
  }
}

/** 断言用：把还在攒的那次写立刻落地，并等它完成。 */
export async function flush() {
  if (writeTimer !== null) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  while (writing) await new Promise((resolve) => setTimeout(resolve, 5));
  if (pendingLines.length > 0 || needsCompact) await drainWrites();
  while (writing) await new Promise((resolve) => setTimeout(resolve, 5));
}

/**
 * 同步落地：退出钩子和 dispose 用。
 *
 * `flush()` 是异步的，而 `process.on("exit")` 里不能再 await。这里用同步文件
 * API 把 pendingLines（以及正在 await 的那一批）写掉。
 *
 * 重复写的可能：如果异步 append 已经落盘但回调还没跑，inflightChunk 仍在，
 * 这里会再写一遍。同 id 的 put 行重复不影响读端（按 id 合并），宁可多一行
 * 也不要在退出时丢一段记录。
 */
export function flushSync() {
  if (writeTimer !== null) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (!isPersistEnabled()) return;
  const file = pendingFile ?? historyFile();
  try {
    if (!writesAllowedPath(file)) return;
    // 目录不在（断言里的临时 home 已被删掉）就别再造一个出来。
    if (!fs.existsSync(path.dirname(file))) return;
    if (needsCompact) {
      const lines = [...history].reverse().map((entry) => JSON.stringify({ op: "put", ...entry }));
      const payload = lines.length > 0 ? lines.join("\n") + "\n" : "";
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, payload, "utf8");
      fs.renameSync(tmp, file);
      needsCompact = false;
      appendedSinceCompact = 0;
      fileBytes = Buffer.byteLength(payload, "utf8");
      pendingLines = [];
      inflightChunk = null;
      pendingFile = null;
      return;
    }
    const count = pendingLines.length;
    const chunks = [];
    if (inflightChunk !== null) chunks.push(inflightChunk);
    if (count > 0) chunks.push(pendingLines.join("\n") + "\n");
    if (chunks.length === 0) return;
    const chunk = chunks.join("");
    fs.appendFileSync(file, chunk, "utf8");
    appendedSinceCompact += count;
    fileBytes += Buffer.byteLength(chunk, "utf8");
    pendingLines = [];
    inflightChunk = null;
    pendingFile = null;
  } catch {
    // 退出路径上失败不能改变退出码，也不能外抛。
  }
}

// 进程退出钩子：模块可能在同一进程里被加载多次（断言脚本用 ?t= 导入新实例），
// 所以把「要 flush 的实例」放进一个全局注册表，只装一个 exit 监听。
const EXIT_FLUSH = (globalThis[Symbol.for("dsh-free-search.activity.exit-flush")] ??= {
  armed: false,
  runners: new Set(),
});

function armExitHook() {
  EXIT_FLUSH.runners.add(flushSync);
  if (EXIT_FLUSH.armed) return;
  EXIT_FLUSH.armed = true;
  process.once("exit", () => {
    for (const run of EXIT_FLUSH.runners) {
      try {
        run();
      } catch {
        // 退出路径：单个实例失败不影响其它实例，也不影响退出码。
      }
    }
    EXIT_FLUSH.runners.clear();
  });
}

const runStorage = new AsyncLocalStorage();

// id 不复用（t-231）：同一个 DSH_HOME 上可能同时跑着两个进程（桌面 + 验证脚本），
// 只靠自增 seq 两边都会从 a1 开始，后写的同名记录会和先写的撞在一起。
// 这里给每进程一个 pid 前缀，并把 seq 续到磁盘上已有的最大编号之后：
// 前缀防并发，续号防 pid 被复用后覆盖历史。
const PROCESS_TAG = process.pid.toString(36);
/** 从 id 里取序号：兼容旧格式 `a75` 和新格式 `a1x2-76`。 */
function idSequence(id) {
  const match = /^a(?:[0-9a-z]+-)?(\d+)$/u.exec(String(id ?? ""));
  return match === null ? 0 : Number(match[1]);
}

const loaded = readStore();
const loadedSeq = loaded.entries.reduce((max, entry) => Math.max(max, idSequence(entry.id)), 0);
let seq = loadedSeq;
let history = trimHistoryByBytes(trimHistory(loaded.entries));
// 旧格式、或者加载时就超了上限：下次真的要写的时候压缩成 NDJSON。
//
// 只置标志、不排定时器 —— 加载是只读动作。之前这里调了 markCompact()，
// 结果纯读取的断言进程也排了一次写；测试把 DSH_HOME 还原之后定时器才触发，
// 那一写落到了真实目录里，把用户的历史整份覆盖了。
if (loaded.legacy || history.length !== loaded.entries.length || loaded.lines > loaded.entries.length * 2) {
  needsCompact = true;
}
let inflight = [];
// 临时诊断：面板空着时需要能分清「钩子没触发」和「钩子触发但记录丢了」。
let sawHook = 0;
let began = 0;
let finished = 0;
let engineCalls = 0;
let engineDropped = 0;

/**
 * 标在真正的 run 对象上。
 *
 * runStorage 里装过两种东西：`begin()` 建的 run，和 `withToolScope()` 塞进去的
 * `{ sessionId, turn }` 作用域。两者都非空，所以 `currentRun() != null` 分不清
 * 「已经有搜索在跑」和「只是在一个工具调用里」。调用方因此会误判成「已有 run」，
 * 跳过 begin —— multi_search 曾经就是这样一条记录都不产生。
 */
const RUN_MARK = Symbol("free-search.activity-run");

/** 只认 begin() 建的对象。作用域对象、null、随便一个对象都不算 run。 */
function isRunValue(value) {
  return value !== null && typeof value === "object" && value[RUN_MARK] === true;
}

/** 在给定的会话上下文里执行 fn；sessionId 为空时也照样执行，只是不带归属。 */
export function withSession(sessionId, fn) {
  return storage.run({ sessionId: String(sessionId ?? "") }, fn);
}

/** 当前异步上下文里的会话 id（没有则为空串）。 */
export function ctxSession() {
  return runStorage.getStore()?.sessionId ?? "";
}

/** 当前异步上下文里的对话轮次（0 = 未知）。 */
export function ctxTurn() {
  return Number(runStorage.getStore()?.turn) || 0;
}

/** 当前异步上下文里的工具调用 id（空 = 不知道）。 */
export function ctxCallId() {
  return String(runStorage.getStore()?.callId ?? "");
}

/** 当前异步上下文里正在进行的搜索（没有则为 undefined）。 */
export function currentRun() {
  const store = runStorage.getStore();
  // 只有带标记的才算 run；withToolScope 塞进来的作用域对象不算。
  return isRunValue(store) ? store : undefined;
}

/**
 * 把 fn 包成一次活动记录。
 *
 * 已经被别的 run 包着（例如 platform_search 的 vimeo 回退会调 provider.search）
 * 时直接复用外层，不开第二条 —— 否则一次工具调用会在面板里出现两条记录。
 *
 * `engine` 可以是字符串，也可以是「拿结果换引擎名」的函数（video_search 的
 * 实际引擎要跑完才知道）。没有引擎名时面板那一栏会显示「暂无」。
 */
export async function scoped(fields, fn) {
  if (currentRun() !== undefined) return fn();

  const { engine, ...rest } = fields ?? {};
  const run = begin(rest);
  const known = typeof engine === "function" ? "" : String(engine ?? "").trim();
  if (known !== "") engineStart(run, known);

  const sourcesOf = (value) => (Array.isArray(value?.sources) ? value.sources.length : 0);

  try {
    const result = await runWith(run, fn);
    if (known !== "") {
      engineEnd(run, known, { count: sourcesOf(result) });
    } else if (typeof engine === "function") {
      // 引擎名来自结果，所以只能事后补记；把起点拉回整次搜索的开头，
      // 否则面板会显示一个假的 0ms。
      const late = String(engine(result) ?? "").trim();
      if (late !== "") {
        engineStart(run, late);
        const entry = run.engines[run.engines.length - 1];
        if (entry !== undefined) entry.startedAt = run.startedAt;
        engineEnd(run, late, { count: sourcesOf(result) });
      }
    }
    finish(run, { result });
    return result;
  } catch (error) {
    if (known !== "") engineEnd(run, known, { error });
    finish(run, { error });
    throw error;
  }
}

const now = () => Date.now();

function hostOf(url) {
  try {
    return new URL(String(url ?? "")).host || "";
  } catch {
    return "";
  }
}

function trimSources(sources) {
  if (!Array.isArray(sources)) return [];
  const out = [];
  for (const source of sources) {
    const url = String(source?.url ?? "");
    if (url === "" && String(source?.title ?? "").trim() === "") continue;
    const title = String(source?.title ?? "").trim() || url;
    // 哪个引擎找到的。multi 路径在来源上带 seenIn，provider.search 的 multi
    // 分支会把它改名成 engines 再往下传；两条路都要认。
    const raw = Array.isArray(source?.engines) ? source.engines : Array.isArray(source?.seenIn) ? source.seenIn : [];
    const engines = raw.map((id) => String(id)).filter((id) => id !== "");
    out.push({
      title,
      url,
      host: hostOf(url),
      ...(engines.length > 0 ? { engines } : {}),
    });
  }
  return out;
}

/** 开始一次搜索。返回的句柄在结束时要交给 finish()。 */
export function begin({ query, engine, mode, timeRange, sessionId, turn, callId } = {}) {
  const run = {
    [RUN_MARK]: true,
    id: `a${PROCESS_TAG}-${(seq += 1)}`,
    // 版本可观测性：记录跟着产生它的插件版本走，落盘后也能判断是哪版写的。
    version: PACKAGE_VERSION,
    // 归属：显式传入 > 工具分发上下文里的会话 > 空（全局视图）。
    sessionId: String(sessionId ?? ctxSession() ?? ""),
    // 轮次：同一次对话里第几轮。拿不到就是 0，面板据此决定要不要显示。
    turn: Number.isFinite(Number(turn)) && Number(turn) > 0 ? Number(turn) : ctxTurn(),
    // 工具调用 id：把「这一条记录」和「那次调用交给模型的文本」对上。
    callId: String(callId ?? ctxCallId() ?? ""),
    query: String(query ?? "").slice(0, 400),
    mode: String(mode ?? ""),
    timeRange: String(timeRange ?? ""),
    startedAt: now(),
    currentEngine: "",
    engines: [],
    sources: [],
    totalResults: 0,
  };
  inflight.push(run);
  began += 1;
  activeRun = run;
  return run;
}

/** 把一次搜索放进异步上下文里跑，让内部各层都能拿到它。 */
export function runWith(run, fn) {
  return runStorage.run(run, fn);
}

/** 把工具分发上下文（会话 + 轮次 + 调用 id）套在工具体上。 */
export function withToolScope(scope, fn) {
  const sessionId = String(scope?.sessionId ?? "");
  const turn = Number(scope?.turn) || 0;
  const callId = String(scope?.callId ?? "");
  return runStorage.run({ sessionId, turn, callId }, fn);
}

/** 工具分发钩子被调用的次数（诊断用）。 */
export function noteHook() {
  sawHook += 1;
}

/** 诊断：记录一次「钩子拿到了 agent 但取不出会话 id」的形状，只留首个样本。 */
let missShape = null;
export function noteMiss(exec) {
  if (missShape !== null) return;
  const agent = exec?.agent;
  const shape = agent === undefined
    ? "agent: undefined"
    : [
        "keys=" + Object.keys(agent).join(","),
        "typeof id=" + typeof agent.id,
        "idValue=" + JSON.stringify(agent.id ?? null).slice(0, 40),
        "has session=" + (agent.session !== undefined),
        "session keys=" + (agent.session === undefined ? "-" : Object.keys(agent.session).join(",")),
      ].join(" ");
  missShape = shape;
}

/**
 * 诊断快照。
 *
 * 关键的一对是 sessionHistory / history：只给全局总数看不出隔离是否生效，
 * 面板到底读到的是「本会话的记录」还是「全库的记录」必须并排显示。
 */
export function stats(sessionId = "") {
  const key = String(sessionId ?? "");
  const owns = (entry) => key === "" || entry.sessionId === key;
  return {
    sawHook,
    began,
    finished,
    history: history.length,
    inflight: inflight.length,
    sessionHistory: history.filter(owns).length,
    sessionInflight: inflight.filter(owns).length,
    attributed: history.some((entry) => entry.sessionId !== ""),
    engineCalls,
    engineDropped,
    missShape,
  };
}

function findEngine(run, engine) {
  return run.engines.find((entry) => entry.id === engine && entry.status === "running");
}

/**
 * 模块级「当前 run」。
 *
 * 引擎事件不能只靠 AsyncLocalStorage：engineRuntime.run() 是一个并发限流器，
 * 它把回调排进队列后，执行时的异步上下文已经换掉了，ALS 里取不到 run，
 * 于是 engineStart/engineEnd 被静默丢弃（面板只剩「引擎 暂无」）。
 * 这里留一个模块级引用兜底：begin 时记下，finish 时清掉。
 */
let activeRun = null;

/** 标记某个引擎开始尝试。 */
export function engineStart(run, engine) {
  engineCalls += 1;
  // 传进来的不是 run（比如只有 { sessionId, turn } 的工具作用域）就退回 activeRun，
  // 再不是就丢弃。以前这里直接 target.engines.push，会抛 TypeError。
  const target = isRunValue(run) ? run : activeRun;
  if (!isRunValue(target) || !engine) { engineDropped += 1; return; }
  target.currentEngine = engine;
  target.engines.push({ id: String(engine), status: "running", count: 0, startedAt: now() });
}

/** 结束某个引擎的尝试：count>0 为成功，error 表示失败，skipped 表示跳过。 */
export function engineEnd(run, engine, { count = 0, error, skipped, accessMode, lowConfidence } = {}) {
  const target = isRunValue(run) ? run : activeRun;
  if (!isRunValue(target) || !engine) { engineDropped += 1; return; }
  const entry = findEngine(target, engine);
  if (!entry) return;
  entry.count = Number(count) || 0;
  entry.ms = Math.max(0, now() - (entry.startedAt ?? now()));
  // 0 条结果不等于失败：引擎正常应答但没搜到，跟超时/限流是两回事（#200 UI）。
  entry.status = skipped ? "skipped" : entry.count > 0 ? "ok" : error === undefined ? "empty" : "failed";
  if (entry.status === "failed") entry.failureClass = failureClassOf(error);
  if (entry.status === "skipped") entry.skipReason = skipReasonOf(error);
  // #210: which tier served this attempt. The runner tags its result/error;
  // engines without a keyless/keyed choice leave both unset and stay untagged.
  const mode = accessMode ?? error?.accessMode;
  if (mode === "anonymous" || mode === "authenticated") entry.accessMode = mode;
  if (lowConfidence === true) entry.lowConfidence = true;
  target.currentEngine = "";
}

function failureClassOf(error) {
  const message = String(error?.message ?? error ?? "").toLowerCase();
  if (error?.class) return String(error.class);
  // HTTP 432 is Tavily's "plan's set usage limit" refusal, not a generic failure.
  if (/\b429\b|rate limit|too many requests|\b432\b|plan'?s?\s+(?:set\s+)?usage limit|plan usage limit|quota exceeded|insufficient (credits|balance|quota)|\b402\b|payment required/.test(message)) return "quota";
  if (/\b40[13]\b|unauthorized|invalid api key/.test(message)) return "auth";
  if (/403|captcha|bot|blocked/.test(message)) return "bot-wall";
  if (/timeout|econnreset|enotfound|network|fetch failed/.test(message)) return "transient";
  if (/0 results|parse|invalid/.test(message)) return "invalid-response";
  return "unknown";
}

function skipReasonOf(error) {
  const message = String(error?.message ?? error ?? "").toLowerCase();
  if (/time/.test(message)) return "time-filter";
  if (/key|credential/.test(message)) return "no-key";
  if (/disabled/.test(message)) return "disabled";
  return "skipped";
}

/** 结束一次搜索。result 为成功结果，error 为失败。 */
export function finish(run, { result, error } = {}) {
  // 不是 run 就什么都不做：作用域对象没有 engines / startedAt，收尾会把它当记录写出去。
  if (!isRunValue(run)) return;
  inflight = inflight.filter((entry) => entry !== run);
  if (activeRun === run) activeRun = null;
  finished += 1;

  // 缓存命中的引擎记录由 noteCacheHit 在命中点写入（那里能拿到缓存里的
  // provider）。这里只兜底：如果命中路径没记上，至少别让引擎栏空着。
  if (result?._cache === "hit" && run.engines.length === 0) {
    noteCacheHit(run, result?.provider ?? result?.engine, Array.isArray(result?.sources) ? result.sources.length : 0);
  }
  const endedAt = now();
  const record = {
    id: run.id,
    version: run.version ?? PACKAGE_VERSION,
    sessionId: run.sessionId,
    callId: run.callId ?? "",
    query: run.query,
    mode: run.mode,
    timeRange: run.timeRange,
    turn: run.turn ?? 0,
    startedAt: run.startedAt,
    endedAt,
    ms: endedAt - run.startedAt,
    ok: !error,
    engines: run.engines.map(({ id, status, count, ms, failureClass, skipReason, cached, accessMode, lowConfidence }) => ({
      id,
      status,
      count,
      ms: Math.max(0, ms ?? 0),
      ...(failureClass === undefined ? {} : { failureClass }),
      ...(skipReason === undefined ? {} : { skipReason }),
      ...(cached === true ? { cached: true } : {}),
      ...(accessMode === "anonymous" || accessMode === "authenticated" ? { accessMode } : {}),
      ...(lowConfidence === true ? { lowConfidence: true } : {}),
    })),
    sources: trimSources(result?.sources),
    totalResults: Array.isArray(result?.sources) ? result.sources.length : 0,
    cache: result?._cache === "hit" ? "hit" : "miss",
    ...(error === undefined ? {} : { error: String(error?.message ?? error).slice(0, 300) }),
  };
  // 同 id 只留最新一条：旧进程复用的 id 不该和新记录在内存里并列
  // （读盘路径也按 startedAt 合并，两处契约一致）。
  history = history.filter((entry) => entry.id !== record.id);
  history.unshift(record);
  history = trimHistory(history);
  // 只追加这一条：不再重写整份历史。
  queuePut(record);
}

// ---------------------------------------------------------------------------
// 模型实际收到的文本（tools/result 的回填）
// ---------------------------------------------------------------------------

/** URL 归一：去 www、去结尾斜杠、忽略大小写。追踪参数不影响主机与路径。 */
function urlKey(value) {
  try {
    const u = new URL(String(value ?? ""));
    return (u.hostname.replace(/^www\./, "") + u.pathname.replace(/\/$/, "")).toLowerCase();
  } catch {
    return String(value ?? "").toLowerCase();
  }
}

/** 这段文本里作为 markdown 链接出现的所有地址。 */
function linkKeys(text) {
  const keys = new Set();
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/^\s*[-*]\s+\[[^\]]+\]\((https?:[^)\s]+)\)/);
    if (m) keys.add(urlKey(m[1]));
  }
  return keys;
}

/**
 * 记下这次调用最终交给模型的文本，并把摘要补进对应记录。
 *
 * 为什么补摘要：面板每 2 秒拉一次快照，正文有几 KB，不能跟着快照走。
 * 摘要里只留「多少字节 / 多少条来源真的进了文本」，面板据此显示 10 / 37。
 *
 * text 是结果 content 里的文本块；extra.contexts 是 additionalContexts
 * （随结果一并注入上下文的 user 消息）——模型同样能看到，所以一起存下来。
 */
export function attachResult(callId, text, extra) {
  const id = String(callId ?? "").trim();
  if (id === "") return null;

  // 只存「插件自己建过记录」的调用。tools/result 是全局事件，read / write /
  // pwsh 的结果也会走到这里 —— 把文件内容和命令输出存进面板既没用又危险。
  // 没有对应记录就直接丢弃，顺带把存储范围钉死在搜索上。
  //
  // 用 filter 而不是 find：research 会在一次工具调用里跑多次内部搜索，产生好几条
  // 记录、共用一个 callId。只认第一条的话，其余记录永远拿不到摘要。
  const records = history.filter((entry) => entry.callId === id);
  if (records.length === 0) return null;

  const body = typeof text === "string" ? text : "";
  const rawContexts = Array.isArray(extra?.contexts) ? extra.contexts : [];
  const contexts = rawContexts
    .map((item) => (typeof item === "string"
      ? { text: item }
      : { text: typeof item?.text === "string" ? item.text : "", source: String(item?.source ?? "") }))
    .filter((item) => item.text.trim() !== "");
  if (body.trim() === "" && contexts.length === 0) return null;

  const stored = rememberPayload(id, body, contexts.length > 0 ? { contexts } : undefined);
  if (stored === null) return null;

  // 「几条进了文本」必须按**整次调用**算：一次 web_search 可能带多个查询，
  // 文本是合并渲染的一段，拿单条查询的来源去比只会得到一个没意义的比例
  // （实测 10/29 被算成 4/10）。
  const keys = linkKeys(body);
  const union = new Map();
  for (const record of records) {
    for (const source of record.sources ?? []) union.set(urlKey(source?.url), true);
  }
  let matched = 0;
  for (const key of union.keys()) if (keys.has(key)) matched += 1;
  const storedContexts = Array.isArray(stored.contexts) ? stored.contexts : [];
  const summary = {
    chars: stored.chars,
    bytes: stored.bytes,
    truncated: stored.truncated,
    matched,
    total: union.size,
    // 随结果注入模型的上下文：条数与原始总字数（面板据此显示「另有 N 段」）。
    contexts: storedContexts.length,
    contextChars: storedContexts.reduce((n, ctx) => n + (Number(ctx?.chars) || 0), 0),
  };

  for (const record of records) {
    record.text = { ...summary };
    // 记录已经 append 过了，摘要后到：追加一条补丁行，加载时按 id 合并。
    queuePatch(record.id, record.text);
  }
  return stored;
}

/** 取回某次调用的正文（面板点开「模型收到的」时才调）。 */
export function payload(callId) {
  return recallPayload(callId);
}

/** 断言用：按真实读取逻辑解析一次磁盘上的文件（NDJSON 或旧格式）。 */
export function peekStore() {
  return readStore();
}

/**
 * 记一次缓存命中。
 *
 * 缓存命中会从 provider.search 的早退分支直接返回，根本不进引擎循环，
 * 于是 run.engines 是空的，面板只能显示「引擎 暂无」。
 * 缓存条目里保存着当时的 provider（= 真正跑出这批结果的引擎），用它补一条。
 */
export function noteCacheHit(run, engine, count) {
  const id = String(engine ?? "").trim() || "cache";
  const target = isRunValue(run) ? run : activeRun;
  if (!isRunValue(target)) return;
  // 已经有同样一条就不再重复（同一引擎命中两次缓存的情况）。
  const existing = target.engines.find((entry) => entry.id === id && entry.cached === true);
  if (existing !== undefined) {
    existing.count = Number(count) || existing.count;
    return;
  }
  target.engines.push({
    id,
    status: "ok",
    count: Number(count) || 0,
    startedAt: target.startedAt,
    ms: 0,
    cached: true,
  });
}

/** 某个会话的快照：进行中的条目 + 最近一次完成 + 历史。 */
export function snapshot(sessionId = "") {
  const key = String(sessionId ?? "");
  const owns = (entry) => key === "" || entry.sessionId === key;
  const current = inflight.filter(owns).map((run) => ({
    id: run.id,
    query: run.query,
    turn: run.turn ?? 0,
    currentEngine: run.currentEngine,
    enginesDone: run.engines.filter((entry) => entry.status !== "running").length,
    enginesTotal: Math.max(run.engines.length, run.enginesDone),
    engines: run.engines.map(({ id, status, count, accessMode }) => ({
      id,
      status,
      count,
      ...(accessMode === "anonymous" || accessMode === "authenticated" ? { accessMode } : {}),
    })),
    startedAt: run.startedAt,
    ms: now() - run.startedAt,
  }));
  const forSession = history.filter(owns);
  // 归因兜底：如果这条会话名下一条都没有，而全库记录也全都没带会话 id
  // （宿主没给 agent 身份的情形），就让面板显示这些记录，否则面板永远是空的。
  // 只要有任何记录带了别的会话 id，就不越权显示。
  const unattributed = history.every((entry) => entry.sessionId === "");
  const visible = forSession.length > 0 || key === "" || !unattributed ? forSession : history;
  // 同一份兜底也要用在 in-flight 上，否则「进行中」那一块永远是空的。
  const currentVisible = !unattributed || key === "" || current.length > 0
    ? current
    : inflight.map((run) => ({
        id: run.id,
        query: run.query,
        currentEngine: run.currentEngine,
        enginesDone: run.engines.filter((entry) => entry.status !== "running").length,
        enginesTotal: Math.max(run.engines.length, run.enginesDone),
        engines: run.engines.map(({ id, status, count, accessMode }) => ({
      id,
      status,
      count,
      ...(accessMode === "anonymous" || accessMode === "authenticated" ? { accessMode } : {}),
    })),
        startedAt: run.startedAt,
        ms: now() - run.startedAt,
      }));
  return {
    current: currentVisible,
    latest: visible[0] ?? null,
    // 面板一次只需要这个会话最近的记录；per-session 上限已由 trimHistory 保证。
    history: visible.slice(0, HISTORY_PER_SESSION_MAX),
  };
}

/** 清空记录（内存 + 落盘的文件）。 */
export function clear(sessionId = "") {
  const key = String(sessionId ?? "");
  if (key === "") {
    forgetPayloads(history.map((entry) => entry.callId).filter(Boolean));
    history = [];
    inflight = [];
    // 删除是整份重写的最小实现：追加 drop 行只会让文件更长。
    markCompact();
    return;
  }
  const dropped = history.filter((entry) => entry.sessionId === key);
  forgetPayloads(dropped.map((entry) => entry.callId).filter(Boolean));
  history = history.filter((entry) => entry.sessionId !== key);
  inflight = inflight.filter((entry) => entry.sessionId !== key);
  markCompact();
}

/** 测试用：把模块状态恢复干净。 */
export function resetForTests() {
  // 测试不落盘：否则跑断言会把真实历史清掉。
  // seq 不倒退：重置只该清状态，不该把已经发出去的号回收。
  // 只回到加载时的基线是不够的——重置前若已 begin 过（可能已 flush 到磁盘），
  // 基线会让同一个 id 再发一次，读端就会把两条不同的记录按 id 合并成一条。
  seq = Math.max(seq, loadedSeq);
  activeRun = null;
  engineCalls = 0;
  engineDropped = 0;
  history = [];
  inflight = [];
  sawHook = 0;
  began = 0;
  finished = 0;
  resetPayloads();
}

export const ACTIVITY_LIMITS = {
  HISTORY_PER_SESSION_MAX,
  HISTORY_TOTAL_MAX,
  HISTORY_BYTES_MAX,
  HISTORY_RETENTION_DAYS,
  WRITE_COALESCE_MS,
};
