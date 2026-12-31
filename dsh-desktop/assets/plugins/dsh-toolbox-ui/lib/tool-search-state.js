// 发现集状态：LRU 记录（B7/B8/B9/B10）+ 会话投影 fold（C4）。
//
// 两套状态刻意分开：
//   - **运行期**状态 `{ tick, version, discovered: Map<name, {tick, identity}> }` 是按 agent 的
//     （`WeakMap<agent, state>`，在 runtime 里），带 LRU 时间戳；
//   - **投影**状态 `{ entries: {name, identity}[], activeSections: string[] }` 是按 session 的、纯 JSON、
//     有界，用来"下次恢复时播种"并保存受管动态段的显式撤回真值。它不带 lastUsed
//     （首版不持久化，恢复后按发现顺序播种会自愈）。
// 混成一份会带来两个错：投影会跟着 agent 的 LRU 抖动（宿主按引用变化触发下游工作），
// 而运行期状态会变成"一会话多 agent 共享"。

/**
 * 搜索结果的协议标记。
 *
 * v3 在 v2 的有序替换语义上为每项增加定义身份；v1/v2 仅保留解析兼容，名字不能单独
 * 授权当前同名定义。协议、解析器、fold 必须同时改，所以它们住在一起。
 */
export const META_PROTOCOL = 'dsh-tool-search/v1'
export const META_PROTOCOL_V2 = 'dsh-tool-search/v2'
export const META_PROTOCOL_V3 = 'dsh-tool-search/v3'

/** Whether a value carries one of this plugin's model-facing discovery protocols. */
export function isToolSearchProtocol(protocol) {
  return protocol === META_PROTOCOL || protocol === META_PROTOCOL_V2 || protocol === META_PROTOCOL_V3
}

/** 投影键。宿主按 key 注册/计数，命名跟宿主一等公民同风格（camelCase）。 */
export const PROJECTION_KEY = 'toolSearchDiscoveries'

/** First-party CUA guidance section and its Agent-facing entry tools. */
export const CUA_GUIDANCE_SECTION_NAME = 'computer-use:dsh-cua'
export const CUA_TOOL_NAMES = Object.freeze(['cua', 'cua_run_code'])
export const isComputerUseToolName = (name) => CUA_TOOL_NAMES.includes(name)

/**
 * 一台 MCP 服务器的说明段名：`mcp:<serverName>`，**精确匹配**。
 *
 * 不能用 `startsWith('mcp:')` 一代了之：官方 on-demand 加载器还会注册
 * `mcp:<serverName>:tools`（工具清单段），那是另一笔上下文，不能被当成服务器说明遮罩，
 * 也不能把它的准入算成说明已加载。
 * @param {unknown} name
 * @returns {boolean}
 */
export function isMcpInstructionSection(name) {
  return typeof name === 'string' && name.length > 'mcp:'.length
    && name.startsWith('mcp:') && name.indexOf(':', 'mcp:'.length) === -1
}

/**
 * 0.3 PTC 单工具增量段的段名前缀。
 *
 * 归零内部依赖的协议层所有：状态折叠只需要判断前缀，不能反向依赖 SDK 渲染层。
 */
export const SDK_DISCOVERED_PREFIX = 'tools:sdk:discovered:'

/**
 * 新的运行期发现集状态。
 * @returns {{
 *   tick: number,
 *   version: number,
 *   discovered: Map<string, object>,
 *   protected: Map<string, object>,
 *   promised: Map<string, object>,
 * }}
 */
export function createState() {
  // `promised`：已经**返回给模型**的工具名（含本批里早就发现过的）。它不进目录文本
  // （成员没变，version 不动），只决定谁不能被淘汰——"刚把 schema 交给模型、下一句就
  // 拒掉它的调用"是本机制最伤人的自相矛盾。守卫放行时兑现承诺。
  // `protected` 只装因基础容量被移出、但近期确实成功用过的工具；它不进入恢复快照。
  return { tick: 0, version: 0, discovered: new Map(), protected: new Map(), promised: new Map() }
}

const entryOf = (value) => {
  if (typeof value === 'string' && value !== '') return { name: value, identity: undefined }
  if (value !== null && typeof value === 'object' && typeof value.name === 'string' && value.name !== ''
    && (typeof value.identity === 'string' || value.identity === undefined)) {
    return { name: value.name, identity: value.identity }
  }
  return undefined
}

/**
 * 恢复播种：按名字列表的顺序给 tick（最旧的在前）。只在首次接触 agent 时调用一次。
 * @param {object} state - createState() 的产物。
 * @param {Iterable<string>} names - 从旧到新的发现顺序。
 * @returns {void}
 */
export function seed(state, entries) {
  for (const value of entries ?? []) {
    const entry = entryOf(value)
    if (entry === undefined || state.discovered.has(entry.name)) continue
    state.discovered.set(entry.name, { tick: ++state.tick, identity: entry.identity })
  }
  if (state.discovered.size > 0) state.version += 1
}

/**
 * 记一批新的发现（B8：**发现即播种 lastUsed**，所以刚发现的一批一定排在最新端）。
 * @param {object} state - 运行期状态。
 * @param {Iterable<string>} names - 本次结果里命中的名字。
 * @returns {string[]} 真正新增的名字（已发现的不算）。
 */
export function discover(state, entries) {
  const fresh = []
  let changed = false
  for (const value of entries ?? []) {
    const entry = entryOf(value)
    if (entry === undefined) continue
    const existing = state.discovered.get(entry.name)
    if (existing !== undefined && existing.identity === entry.identity) continue
    const retained = state.protected.get(entry.name)
    const reentered = retained !== undefined && retained.identity === entry.identity
    const preserveUse = reentered
      ? { lastUsed: retained.lastUsed }
      : {}
    state.protected.delete(entry.name)
    state.discovered.set(entry.name, { tick: ++state.tick, identity: entry.identity, ...preserveUse })
    state.promised?.delete(entry.name)
    if (!reentered) fresh.push(entry.name)
    changed = true
  }
  if (changed) state.version += 1
  return fresh
}

/**
 * 守卫已经接受一次调用：刷新基础 LRU、兑现当前身份对应的搜索承诺。
 * 它还不是成功使用证据——执行失败不能获得额外保护。
 * 不推进 version——成员没变，目录文本不该失效。
 * @param {object} state - 运行期状态。
 * @param {string} name - 刚被守卫放行的工具名。
 * @param {string} [identity] - 当前定义身份。
 * @returns {boolean}
 */
export function admitCall(state, name, identity) {
  const inBase = state.discovered.get(name)
  const inProtected = inBase === undefined ? state.protected.get(name) : undefined
  const existing = inBase ?? inProtected
  if (existing === undefined || (identity !== undefined && existing.identity !== identity)) return false
  if (inBase !== undefined) state.discovered.set(name, { ...existing, tick: ++state.tick })
  const promised = state.promised.get(name)
  if (promised !== undefined && (identity === undefined || promised.identity === identity)) {
    state.promised.delete(name)
  }
  return true
}

/**
 * 一次调用成功结束：只留下“近期成功使用”的证据，供容量淘汰时决定额外保护。
 * 不刷新基础 LRU，也不清除后来搜索建立的新承诺；旧调用的迟到结果不能改写它们。
 * @param {object} state - 运行期状态。
 * @param {string} name - 成功执行的工具名。
 * @param {string} [identity] - 本次调用已经证明的定义身份。
 * @returns {boolean}
 */
export function recordSuccessfulUse(state, name, identity) {
  const inBase = state.discovered.get(name)
  const inProtected = inBase === undefined ? state.protected.get(name) : undefined
  const existing = inBase ?? inProtected
  if (existing === undefined || (identity !== undefined && existing.identity !== identity)) return false
  const next = { ...existing, lastUsed: ++state.tick }
  if (inBase !== undefined) state.discovered.set(name, next)
  else state.protected.set(name, next)
  return true
}

/**
 * 记下"这些工具的 schema 刚交给模型"。
 *
 * 与 `discover` 的分工：discover 管**成员**（新发现才推进版本、才可能触发淘汰），
 * promise 管**承诺**（本次结果里的每一个 found 名字，含早就发现过的）。分开是因为
 * 同一次结果常是"旧 + 新"的混合，而旧项同样不能反口。
 *
 * 保护集自身有界（由调用方传入，通常与 maxDiscovered 同量级）：它只活到模型真的用掉为止；
 * 不设上限的话，模型连搜几十次只用几个，就会把所有工具的 schema 一起留回上下文。
 *
 * @param {object} state - 运行期状态。
 * @param {Iterable<string>} names - 本次结果里 found 的名字（含已发现的）。
 * @param {number} cap - 保护集上限（正整数，其余值按无上限处理）。
 * @param {unknown} [step] - 当前宿主步骤身份；同一步内的新交付不因承诺上限互相淘汰。
 * @returns {void}
 */
export function promise(state, entries, cap, step) {
  const limit = Number.isSafeInteger(cap) && cap > 0 ? cap : Number.POSITIVE_INFINITY
  for (const value of entries ?? []) {
    const entry = entryOf(value)
    if (entry === undefined) continue
    const name = entry.name
    // 未发现的名字不进保护集：它连 schema 都没拿到，守卫本来就该拒。
    const existing = state.discovered.get(name)
    if (existing === undefined || (entry.identity !== undefined && existing.identity !== entry.identity)) continue
    const tick = ++state.tick
    // 刷新 LRU：刚展示过 schema 的工具是热的，淘汰时不该排在最前面。
    state.discovered.set(name, { ...existing, tick })
    state.promised.set(name, {
      tick,
      identity: existing.identity,
      ...(step === undefined ? {} : { step }),
    })
  }
  const overflow = state.promised.size - limit
  if (overflow > 0) {
    const oldest = [...state.promised.entries()]
      .filter(([, record]) => step === undefined || record.step !== step)
      .sort((left, right) => left[1].tick - right[1].tick)
      .slice(0, overflow)
    for (const [name] of oldest) state.promised.delete(name)
  }
}

/**
 * 淘汰到上限（B9）：`remove = min(size − cap, max(1, floor(size / 2)))`，
 * 按 tick 从小到大取（最冷的先走）。
 *
 * 为什么不是"踢到 cap 为止"就够：cap 从 100 调到 20 时那会一次踢掉 80 个，其中包含
 * 模型还在用的。为什么不是"每次踢一半"：30 个、cap 20 时只该踢 10——「不超过一半」
 * 是上限，不是步长（DECISIONS §2.1 的修正）。
 * @param {object} state - 运行期状态。
 * @param {number} cap - 基础集合上限。
 * @param {number} extraProtection - 额外保护名额。
 * @param {Map<string, string>} [admitted] - 当前仍受管工具的精确名称→身份；
 *   保护候选必须先通过这份资格校验，再按最近成功使用排序。
 * @returns {string[]} 被淘汰的名字（调用点不记账：淘汰是正常的上限维护，不是失败）。
 */
export function evict(state, cap, extraProtection = 0, admitted) {
  const limit = Number.isSafeInteger(extraProtection) && extraProtection > 0 ? extraProtection : 0
  const protectedBefore = new Map(state.protected)
  const size = state.discovered.size
  const removed = []
  const evictedRecords = []
  if (size > cap) {
    const half = Math.max(1, Math.floor(size / 2))
    const remove = Math.min(size - cap, half)
    const oldest = [...state.discovered.entries()]
      // 已承诺未使用的名字不进候选：宁可暂时超过上限，也不收回刚交给模型的 schema
      //（超出的部分由 `promise` 的自身上限兜底，不会无限长）。
      .filter(([name]) => !state.promised?.has(name))
      .sort((left, right) => left[1].tick - right[1].tick)
      .slice(0, remove)
    for (const [name, record] of oldest) {
      state.discovered.delete(name)
      removed.push(name)
      evictedRecords.push([name, record])
    }
  }
  const candidates = new Map(state.protected)
  for (const [name, record] of evictedRecords) {
    if (Number.isFinite(record.lastUsed) && record.lastUsed > 0) candidates.set(name, record)
  }
  const eligible = [...candidates.entries()]
    .filter(([name, record]) => admitted === undefined || admitted.get(name) === record.identity)
    .filter(([, record]) => Number.isFinite(record.lastUsed) && record.lastUsed > 0)
    .sort((left, right) => (right[1].lastUsed ?? 0) - (left[1].lastUsed ?? 0))
    .slice(0, limit)
  state.protected.clear()
  for (const [name, record] of eligible) state.protected.set(name, record)
  const protectedChanged = state.protected.size !== protectedBefore.size
    || [...state.protected].some(([name, record]) => protectedBefore.get(name) !== record)
  if (removed.length > 0 || protectedChanged) state.version += 1
  return removed
}

/**
 * 将运行期证据与当前目录对齐。
 *
 * 基础项暂时不在当前准入时保留历史发现证据；同名定义身份变化才删除。
 * 额外保护是当前权限，必须同时满足：仍受管、仍存在、定义身份仍匹配。
 */
export function reconcile(state, currentEntries, managed) {
  const removed = []
  for (const [name, record] of state.discovered) {
    const current = currentEntries?.get?.(name)
    if (current === undefined || current.identity === record.identity) continue
    state.discovered.delete(name)
    state.promised.delete(name)
    removed.push(name)
  }
  for (const [name, record] of state.protected) {
    const current = currentEntries?.get?.(name)
    const stillManaged = managed === undefined || managed?.has?.(name) === true
    if (current !== undefined && current.identity === record.identity && stillManaged) continue
    state.protected.delete(name)
    removed.push(name)
  }
  for (const [name, record] of state.promised) {
    const current = state.discovered.get(name)
    if (current !== undefined && current.identity === record.identity) continue
    state.promised.delete(name)
  }
  if (removed.length > 0) state.version += 1
  return removed
}

/** 目录文本缓存键的一部分：成员变化才变。 */
export function versionOf(state) {
  return state.version
}

/** 发现集大小。 */
export function sizeOf(state) {
  return state.discovered.size + state.protected.size
}

/**
 * 投影状态的有界上限：`max(maxDiscovered * 4, 100)`。
 * 乘 4 是给"上限被调小"留缓冲（运行集会自己收敛，投影只做恢复种子，宁可多留一点）；
 * 下限 100 是因为太小的上限会让恢复集比运行集还小——恢复完立刻被淘汰，等于没恢复。
 * @param {number} maxDiscovered - 运行期发现集上限。
 * @returns {number}
 */
export function projectionBound(maxDiscovered) {
  return Math.max(maxDiscovered * 4, 100)
}

export function orderedEntries(state) {
  return [...state.discovered.entries()]
    .sort((left, right) => left[1].tick - right[1].tick)
    .map(([name, record]) => ({ name, identity: record.identity }))
}

/** 当前可调用的已发现集合（基础集合 + 运行期额外保护），只用于本进程呈现与守卫。 */
export function activeEntries(state) {
  return [...state.discovered.entries(), ...state.protected.entries()]
    .sort((left, right) => left[1].tick - right[1].tick)
    .map(([name, record]) => ({ name, identity: record.identity }))
}

/** 当前活跃集合的精确名称→身份视图。 */
export function activeIdentities(state) {
  const active = new Map()
  for (const [name, record] of state.discovered) active.set(name, record.identity)
  for (const [name, record] of state.protected) active.set(name, record.identity)
  return active
}

/** 单项判断不构造、排序或映射整张活跃表。 */
export function hasActiveIdentity(state, name, identity) {
  const record = state.discovered.get(name) ?? state.protected.get(name)
  return record !== undefined && (identity === undefined || record.identity === identity)
}

/**
 * 解析一条结果里的发现快照。v3 携带可验证的定义身份；v1/v2 名字仍可解析，
 * 但仅保留诊断兼容，不能授予当前定义的发现权限。
 */
export function parseDiscoverySnapshot(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (value.protocol === META_PROTOCOL_V3) {
    const snapshot = value.discoverySnapshot
    if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return { kind: 'invalid', reason: 'discoverySnapshot is missing or not an object' }
    }
    const ordered = snapshot.orderedEntries
    if (!Array.isArray(ordered)
      || !ordered.every((entry) => entry !== null && typeof entry === 'object'
        && typeof entry.name === 'string' && entry.name !== ''
        && typeof entry.identity === 'string' && entry.identity !== '')) {
      return { kind: 'invalid', reason: 'discoverySnapshot.orderedEntries must carry name and identity' }
    }
    if (new Set(ordered.map((entry) => entry.name)).size !== ordered.length) {
      return { kind: 'invalid', reason: 'discoverySnapshot.orderedEntries must contain unique names' }
    }
    return { kind: 'v3', entries: ordered.map(({ name, identity }) => ({ name, identity })) }
  }
  if (value.protocol === META_PROTOCOL_V2) {
    const snapshot = value.discoverySnapshot
    if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return { kind: 'invalid', reason: 'discoverySnapshot is missing or not an object' }
    }
    const ordered = snapshot.orderedNames
    if (!Array.isArray(ordered) || !ordered.every((name) => typeof name === 'string' && name !== '')) {
      return { kind: 'invalid', reason: 'discoverySnapshot.orderedNames must be an array of non-empty strings' }
    }
    return { kind: 'v2', names: [...ordered] }
  }
  if (value.protocol === META_PROTOCOL) {
    for (const key of ['allDiscoveredTools', 'discoveredTools']) {
      const list = value[key]
      if (Array.isArray(list) && list.every((item) => typeof item === 'string')) return { kind: 'v1', names: [...list] }
    }
    if (Array.isArray(value.matches)) {
      return {
        kind: 'v1',
        names: value.matches
          .filter((match) => match !== null && typeof match === 'object' && typeof match.name === 'string' && match.found !== false)
          .map((match) => match.name),
      }
    }
    return { kind: 'invalid', reason: 'v1 payload carries no discovery list' }
  }
  return undefined
}

const MANAGED_DYNAMIC_SECTIONS = new Set([
  'tool-search:catalog',
  'tool-search:capabilities',
  CUA_GUIDANCE_SECTION_NAME,
])

/**
 * ToolSearch 自有动态段及 CUA 的同名 scoped section：需要记录其是否已进入模型上下文，
 * 以便跨步骤恢复 CUA 指引前阻止 PTC 同程序调用。
 *
 * `tool-search:guidance` 是注册段而非追加段（不在 sections 元数据里），SDK 基础段由宿主
 * 自有生命周期管理；目录、能力线索、单工具增量段和 CUA 指引段需要显式追踪。
 * @param {unknown} name
 * @returns {boolean}
 */
export function isManagedDynamicSection(name) {
  return typeof name === 'string'
    && (MANAGED_DYNAMIC_SECTIONS.has(name) || name.startsWith(SDK_DISCOVERED_PREFIX) || isMcpInstructionSection(name))
}

const compareSectionNames = (left, right) => (left < right ? -1 : left > right ? 1 : 0)

/**
 * 在投影状态上折叠 `system/message` 的受管动态段集合。
 *
 * 无变化（包括非受管段、旧消息无 sections 元数据、过期 seq）返回**原 state 引用**，
 * 满足宿主按 `Object.is` 判变化的不变量；变化时只更新 `activeSections` 与 seq，
 * 绝不覆盖 `discovered` / `protocol` 或其它字段。
 * Note: Active dynamic sections folded from system/message — .agents/notes/implemented/2026-12-15-toolsearch-append-only-sections.md
 * @param {object} state
 * @param {object} event
 * @returns {object}
 */
export function foldActiveSections(state, event) {
  const seq = typeof event?.seq === 'number' ? event.seq : undefined
  if (seq !== undefined && typeof state?.seq === 'number' && seq <= state.seq) return state
  const message = event?.data?.message
  const source = message?.source
  if (!Array.isArray(source?.sections)) return state
  const prev = Array.isArray(state?.activeSections) ? state.activeSections : []
  const working = new Set(source.reset === true ? [] : prev)
  for (const entry of source.sections) {
    const name = entry?.name
    if (!isManagedDynamicSection(name)) continue
    if (entry.state === 'retired') {
      working.delete(name)
      continue
    }
    const content = Array.isArray(message?.content) ? message.content[entry.contentIndex] : undefined
    if (content?.type === 'text' && typeof content.text === 'string' && content.text.trim() !== '') working.add(name)
    else working.delete(name)
  }
  const next = [...working].sort(compareSectionNames)
  if (sameNames(prev, next)) return state
  return {
    ...state,
    activeSections: next,
    ...(seq === undefined ? {} : { seq }),
  }
}

/**
 * 投影 apply：上一条投影状态 + 一条会话事件 → 下一条。
 *
 * 四条不变量（C4 + v3）：
 * - **恒返回状态对象**（写成 `=> undefined` 会把宿主状态设成 undefined，探针里踩过）；
 * - 没有变化时返回**同一引用**（宿主按 `Object.is` 判变化，否则每个事件都产生下游工作）；
 * - **v3 是带身份的替换快照**：空数组也清空；v1/v2 名字不能授权发现；
 * - 单调 seq 决定覆盖顺序；重复/过期事件幂等；协议损坏**不覆盖**现有状态，只报诊断。
 *
 * @param {{entries: Array<{name: string, identity: string}>, activeSections?: string[], protocol?: string, seq?: number}} state - 上一条投影状态。
 * @param {object} event - 会话事件（`tool/result`、`tool/ptc-dispatch` 或 `system/message`）。
 * @param {{toolName: string, max: number, onDiagnostic?: (event: object) => void}} opts
 * @returns {{entries: Array<{name: string, identity: string}>, activeSections?: string[], protocol?: string, seq?: number}} 新状态或同一个引用。
 */
export function foldEvent(state, event, opts) {
  const prev = Array.isArray(state?.entries)
    ? state.entries
    : Array.isArray(state?.discovered)
      ? state.discovered.map((name) => ({ name, identity: undefined }))
      : []
  const activeSections = Array.isArray(state?.activeSections) ? state.activeSections : []
  const seq = typeof event?.seq === 'number' ? event.seq : undefined
  if (seq !== undefined && typeof state?.seq === 'number' && seq <= state.seq) return state
  if (event?.type === 'system/message') return foldActiveSections(state, event)
  const value = eventValue(event, opts?.toolName)
  if (value === undefined) return state
  const parsed = parseDiscoverySnapshot(value)
  if (parsed === undefined) return state
  if (parsed.kind === 'invalid') {
    opts?.onDiagnostic?.({ code: 'DISCOVERY_SNAPSHOT_INVALID', reason: parsed.reason, seq })
    return state
  }
  const max = Number.isSafeInteger(opts?.max) && opts.max > 0 ? opts.max : Number.POSITIVE_INFINITY
  if (parsed.kind !== 'v3') return state
  const next = parsed.entries.length > max ? parsed.entries.slice(-max) : parsed.entries
  const same = prev.length === next.length
    && prev.every((entry, index) => entry?.name === next[index].name && entry?.identity === next[index].identity)
  if (state?.protocol === META_PROTOCOL_V3 && same) return state
  return {
    protocol: META_PROTOCOL_V3,
    entries: next,
    activeSections,
    ...(seq === undefined ? {} : { seq }),
  }
}

function sameNames(left, right) {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false
  return true
}

/**
 * 从一条会话事件里取本插件的结果值：**优先结构化 meta**，再退回正文 JSON。
 *
 * meta 是宿主一等公民（`output.presentationMeta` → `tool/result.meta`），正文只是模型能读的
 * 投影（可能被截断/被别的渲染改写）。恢复种子必须读 meta 才可靠。
 * @param {object} event
 * @param {string} toolName
 * @returns {object|undefined}
 */
function eventValue(event, toolName) {
  if (event === null || typeof event !== 'object') return undefined
  const data = event.data
  if (data === null || typeof data !== 'object') return undefined
  if (event.type !== 'tool/result' && event.type !== 'tool/ptc-dispatch') return undefined
  if (event.type === 'tool/result' && data.message?.isError === true) return undefined
  if (event.type === 'tool/ptc-dispatch' && (data.name !== toolName || data.isError === true)) return undefined
  const meta = data.meta
  if (meta !== null && typeof meta === 'object' && !Array.isArray(meta)) {
    const parsed = parseDiscoverySnapshot(meta)
    if (parsed !== undefined && parsed.kind !== 'invalid') return meta
  }
  const blocks = event.type === 'tool/result' ? data.message?.content : data.content
  const block = Array.isArray(blocks) ? blocks[0] : undefined
  if (block?.type !== 'text' || typeof block.text !== 'string') return undefined
  try {
    const value = JSON.parse(block.text)
    if (value !== null && typeof value === 'object' && typeof value.protocol === 'string') return value
  } catch {
    return undefined
  }
  return undefined
}

/**
 * 发现集的宿主内部投影定义（`ctx.sessionProjections.register`，无 `wire` 重载）。
 *
 * @param {{z: object, toolName: string, max: number}} options - zod 命名空间、搜索工具名、有界上限。
 * @returns {object} 宿主 `ProjectionDefinition` 形状。
 */
export function discoveryProjection({ z, toolName, max, onDiagnostic }) {
  return {
    key: PROJECTION_KEY,
    // 纯 JSON：宿主按 (sessionId, key, ver, seq, val) 持久化，并在恢复时 parse 一次。
    stateSchema: z.object({
      protocol: z.string().optional(),
      entries: z.array(z.object({
        name: z.string(),
        identity: z.string(),
      })),
      activeSections: z.array(z.string()),
      seq: z.number().optional(),
    }),
    init: () => ({ protocol: META_PROTOCOL_V3, entries: [], activeSections: [] }),
    apply: (state, event) => foldEvent(state, event, { toolName, max, ...(onDiagnostic === undefined ? {} : { onDiagnostic }) }),
    // 折叠语义或状态形状变了就递增（宿主按 ver 匹配持久化行，不匹配就从头折叠）。
    // v5 移除了 cuaGuidanceLoaded：CUA 准入的唯一事实源是当前有效 activeSections。
    // v6 把 `mcp:<server>` 说明段也纳入同一份准入事实：遮罩过又已准入的段落不能被
    // LRU 淘汰重新遮回去（那会反复写撤回/恢复，且让原文重复追加）。
    stateVersion: 7,
  }
}
