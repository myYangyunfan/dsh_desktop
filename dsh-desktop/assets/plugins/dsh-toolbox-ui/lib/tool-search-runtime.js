// MCP ToolSearch 运行时：遮罩、守卫、搜索工具、状态恢复。
//
// 机制采用参考实现（lordqyxz/dsh-tool-search）验证过的架构，按本插件定位与两代宿主事实改造：
//   - 隐藏分代：
//     · 0.2.2 由 `system-prompt/assemble` 返回值装饰桥做声明遮罩（过滤 provider-owned tools），
//       项目工具全量注册进会话作用域，PTC 只裁 `tools:sdk` 单段文本；
//     · 0.3 Native 的项目工具走注册可见性（`isVisibleFor` 决定是否注册），全局/继承层工具走
//       per-agent `tools.restrict({ deny })`（由 workspace-runtime 维护，与 workspace exclude
//       独立并取交集）；PTC 保持全部绑定，按已发现工具拆/裁 `tools:sdk` 文本。
//   - 自愈走 `tools.guard`：0.2.2 与 PTC 不 restrict；0.3 Native 被 restrict 的继承层工具仍走完整
//     管线到 guard（dsh-tools 的 pipeline 对 `get()` 不到但 `registered()` 存在的工具继续
//     pre-execute + checkGuards），盲调返回带指引的拒绝而不是 UNKNOWN_TOOL，且不触发审批。
//   - 延迟粒度由统一策略/服务器组决定（deferServers + toolLoading），未延迟的工具天然常驻。
//   - 完整恢复走会话投影：v3 身份快照仅进 presentation meta，不进入提示词。名字无法证明
//     过去加载的 schema 与来源，因此没有投影时失败关闭，不从派生消息授权同名定义。
//
// 本文件分两层：导出的是**纯决策函数**（不碰 DSH 服务，可单测）；installToolSearchRuntime 是
// 一层薄装配（register/guard/on），用夹具按宿主契约测。
//
// 结构：所有派生状态（managed 划分、目录、目录正文、阈值判定）都挂在**一个按
// revision 缓存的视图对象**上。三个调用点（assemble / guard / execute）只做"取视图 + 做自己
// 那一件事"，取视图包在同一个 fail-open 边界里。目录预热/事件订阅归 tool-catalog（装配期
// 由网关/installAgentRuntime/installToolSearchRuntime 提前创建）；模式只缓存权威步骤观测；
// 发现集投影就绪后通过 `onProjectionReady` 触发一次网关对齐。

import { buildCatalog, findNearToolNames, parseQuery, resolveExactQuery, searchCatalog } from './tool-search-index.js'
import { revisionOf } from './mcp-registry.js'
import { capabilityCues, descriptionPurpose, instructionsSummary } from './tool-discovery-cues.js'
import { browseCatalog, BROWSE_PROTOCOL } from './tool-search-browse.js'
import { createHash, randomUUID } from 'node:crypto'
import { chooseToolName, definitionIsDerivedFrom, modeOfStep, RUN_CODE_TOOL, warnOnce } from './tool-search-host.js'
import { requireHostGeneration, nativeHidingOf } from './host-generation.js'
import { stepHandleOf, stepShapeOf } from './host-step.js'
import { installPresentationPort } from './tool-search-adapter.js'
import { deferredInstructionServers, deferredOf, maskSection, presentAssembly, shouldDeferComputerUseGuidance, visibleTools } from './tool-search-presentation.js'
import {
  createSdkRenderer,
  parseSectionedSdk,
  renderDiscoveredSdkSection,
  splitSdkSections,
  trimSdkText,
} from './tool-search-sdk.js'
import { createDiscoveryStore, RESTORE_PENDING } from './tool-search-discovery.js'
import { installProjectionPort } from './tool-search-projections.js'
import { CUA_GUIDANCE_SECTION_NAME, discoveryProjection, isComputerUseToolName, isManagedDynamicSection, isMcpInstructionSection, META_PROTOCOL_V3, PROJECTION_KEY, projectionBound } from './tool-search-state.js'
import { z } from 'zod'
import { toolCatalogFor } from './tool-catalog.js'
import { agentSystemPrompt, createPromptShadowManager, PROMPT_SHADOW_SAMPLE } from './prompt-shadow.js'
import { DEFAULT_TOOL_SEARCH_NAME } from './toolbox-tool-identity.js'
import { TOOL_SEARCH_LIMITS } from './tool-search-limits.js'

// 发现集的解析与 fold 住在 tool-search-state.js：协议 + 解析器 + 投影必须同时改，分开放
// 就是静默失败。这里再导出一次，是因为它们长期是本模块的导出面（既有用例与文档按这里引用）。

/**
 * `tool_search` 的备选名（确定性顺序）：只在首选名已被别人占用时才用到（G4）。
 * 顺序是固定的而不是随机的——换名会出现在守卫指引与目录文案里，模型要能稳定记住它。
 */
const TOOL_NAME_CANDIDATES = ['deferred_tool_search', 'mcp_tool_search']
const CUA_GUIDANCE_WAIT_PTC = 'The CUA tool is discovered, but its full Computer Use instructions are added to the next top-level model request. Finish this program and wait for that request before calling the CUA tool.'
const CUA_GUIDANCE_WAIT_NATIVE = 'The CUA tool is discovered, but its full Computer Use instructions are added to the next top-level model request. Wait for that next request before calling the CUA tool.'
const cuaGuidanceWaitMessage = (mode) => (mode === 'ptc' ? CUA_GUIDANCE_WAIT_PTC : CUA_GUIDANCE_WAIT_NATIVE)
const CUA_GUIDANCE_UNAVAILABLE = 'The CUA tool cannot run in this request because its full Computer Use instructions are unavailable here and this step cannot load them. Do not claim they will arrive on the next request.'
const CUA_GUIDANCE_PERSONA_BLOCKED = 'The CUA tool cannot run in this request because the active complete persona excludes its full Computer Use instructions. This persona cannot load them on a later request.'

/**
 * 关键词搜索在 `maxResults` 之外多取几条**只列名字与用途**的尾部候选（`alsoMatching`）。
 *
 * 为什么值得（实测取舍）：BM25 只做词面匹配，bridging 不了 declared→declaration、
 * function→symbol 这类派生与同义关系，所以相关工具常散落在第 4–15 名。把 `maxResults`
 * 抬高会让每一条都返回完整 schema 并**全部进入发现集**（它们随后每轮都在 `assembly.tools`
 * 里，还加速 `maxDiscovered` 淘汰），而模型通常只调用其中一两个。
 *
 * 所以分成两档：默认前 `maxResults` 条给完整 schema，其余命中给名字 + 用途线索；整名精确命中时
 * 只有对应定义完整加载，原本占用的完整加载名额改作轻量候选，模型仍看到同样大小的排名窗口，
 * 需要时用 `select:` 按名字取——省完整 schema 的同时不丢候选覆盖。8 是原有名字行尾部预算，
 * 精确分流时再回收未使用的完整加载名额；它不写进配置。
 */
const MORE_MATCH_LIMIT = 8

/**
 * 宿主 PTC 手册的段名。裁剪就是替换 `assembly.sections` 里这一段——它和 `mcp:<server>`
 * 指令段在同一个数组里，而本插件本来就在改那个数组（F38）。
 * 段**存在但文本为空**是常见情形（PTC 部署下的 native agent：`sdkSection` 对 native
 * 返回 ''），所以"按段名找 + 空文本短路"是两件事。
 */
const SDK_SECTION_NAME = 'tools:sdk'
const sdkBinding = (name) => `tools[${JSON.stringify(name)}]`

/**
 * 配置缺省。
 *
 * **没有门槛**（B1/C3）：`threshold`（会话级聚合）与 `minServerTools`（per-server 下限）
 * 整个删掉了。官方没有这两道（F8：官方原话「Claude Code 不会对每个服务器施加固定的工具
 * 上限」，唯一的阈值模式是按**体积**百分比），它们只制造"勾了却没生效"的断层——
 * 代码替用户猜他的处境。用户勾了就生效，逃逸通道是面板上的开关本身。
 * 这两个键若被写进配置，`resolveRuntimeConfig` **显式报错**（不静默忽略）。
 */
export const DEFAULTS = Object.freeze({
  toolName: DEFAULT_TOOL_SEARCH_NAME,
  /**
   * 一次搜索返回的最大工具数。**10 而不是 5**：关键词排序对"抽象概念 → 具体工具名"的
   * 映射有天花板（BM25 只做词面匹配，bridging 不了 declared→declaration、
   * function→symbol 这类派生与同义关系），所以相关工具常散落在 4–10 名。实测两个真实
   * MCP 工具集（serena 28 工具 / chrome-devtools 32 工具）：top5 漏掉 serena 33% 的
   * 核心工具，top10 把它拉到 100%，而 chrome-devtools 两种限额都本就 100%——
   * 即抬高限额只在不漏的场合多花约 570 token，换来难查的服务器不再漏。
   * 别照抄"一次返回上百个 schema 没有意义"那条顾虑放到 10 上：那是针对全量枚举，
   * 而枚举该走目录 section 或 `select:`（那里本来就返回请求的全部名字）。
   */
  maxResults: 10,
  /**
   * 已发现集的上限。别把它当"内部状态大小"来读：已发现的工具是**掀罩**的，会和常驻工具一起
   * 出现在模型面前，所以它真正约束的是"当前会话里模型面对多少个可选工具"。
   * 官方给的退化带是"超过 30–50 个可用工具后，选择准确率显著下降"（Anthropic 2025-11-24 博客 +
   * API 文档同一条）；常驻工具（内置工具 + 未延迟服务器）通常 10–15 个，20 + 12 ≈ 32 正落在下沿。
   * 20 因此不是随手写的数，只是当初没把这条推导写下来。
   */
  maxDiscovered: 20,
  /** 只保护因基础容量被挤出的近期成功使用项；0 关闭，不用于扩大普通搜索结果。 */
  extraProtection: 4,
  /**
   * 目录名字预算：**默认不设 = 不截断**（2026-10-26 起；原默认 12,500）。
   *
   * 显式写 `undefined` 而不是把键删掉：`normalizeToolSearchSettings`（`tool-search-settings.js`）
   * 按 `DEFAULTS[key]` 判断"这个值是不是默认"，缺键会让那条比较变成两处各写一个事实——
   * 将来把默认值改回数字时，稀疏落盘与"恢复默认"会各说各话。缺省的推导见
   * `resolveRuntimeConfig` 里的注释（与"没有本功能"的基线比：常驻 schema 是目录的 17.2×）。
   */
  maxCatalogChars: undefined,
  /**
   * 单复数归一（s-stemmer）。默认开：两个真实 MCP 工具集实测零误伤，且在最难的
   * 工具集（serena）上把核心工具进 top5 从 67% 提到 78%、top10 从 94% 到 100%；
   * chrome-devtools 上无变化（工具名即查询词，本来就能命中）。
   * 留成开关是因为 Harman 1991 证明 stemming 在某些语料上无提升——那种场景可以关掉。
   * 注意查询侧与文档侧必须同一个值（searchCatalog/buildCatalog 都从 config 取）。
   */
  stem: true,
  requireDiscovery: true,
})

/** 已删除的配置键：写进来就报错（C3：不静默忽略，否则后人会以为它还在生效）。 */
const REMOVED_KEYS = Object.freeze({
  threshold: '会话级聚合阈值已删除：用户勾了就生效（官方没有这道门槛，B1/C3）',
  minServerTools: 'per-server 工具数下限已删除：用户勾了就生效（官方没有这道门槛，B1/C3）',
  descriptionChars: '目录已改为只列工具名、不列用途（对齐 Claude Code：延迟工具在 prompt 里只有标识符），'
    + '截断因此不存在；用途由搜索负责（索引吃全文描述）',
  maxCatalogLines: '目录预算已从「行数」改为「字符数」（新键 maxCatalogChars）：行不是成本，字符才是'
    + '（一行可能是 7 字符也可能是 38 字符），且 token 只跟字符走。换算：原 300 行 ≈ 12,500 字符'
    + '（即新的默认值）。面板「延迟参数」里可直接改新键',
})

export function resolveRuntimeConfig(config = {}) {
  for (const [key, reason] of Object.entries(REMOVED_KEYS)) {
    if (config[key] !== undefined) throw new Error(`${key} 已废弃：${reason}；请从配置里删掉它`)
  }
  const toolName = typeof config.toolName === 'string' && config.toolName.trim() !== ''
    ? config.toolName.trim()
    : DEFAULTS.toolName
  const maxResults = positiveInt(
    config.maxResults,
    DEFAULTS.maxResults,
    'maxResults',
    TOOL_SEARCH_LIMITS.maxResults.min,
  )
  // deferServers/serverNames 接受**函数**（活配置：每次视图重建重新读，配置改了不用重装）
  // 或可迭代对象（测试与静态配置）。函数形态不在这里校验——来源是本插件自己的配置桥。
  const deferServersOf = typeof config.deferServers === 'function' ? config.deferServers : () => [...(config.deferServers ?? [])]
  const serverNamesOf = typeof config.serverNames === 'function' ? config.serverNames : () => [...(config.serverNames ?? [])]
  // 统一策略：网关合成的决策函数（`(agent, schemas) => {mode, entries}`）。
  // 没有它就是静态夹具/旧部署，走服务器级口径。
  const policyFor = typeof config.policyFor === 'function' ? config.policyFor : undefined
  // 工具代次（活值）：只在**有人听 tools/change** 时可信，拿不到就退回全量比较。
  // 见 viewRevision 的 contentFingerprintFor。
  const toolsGeneration = typeof config.toolsGeneration === 'function' ? config.toolsGeneration : undefined
  // 候选集（活值）：全局 + 本会话所在项目的连接工具。没有它时退回工具目录的 Agent 视图
  // （PTC 下两者相同；native 下必须有它，否则未注册的工具不会进入策略/目录）。
  const candidatesFor = typeof config.candidatesFor === 'function' ? config.candidatesFor : undefined
  return {
    toolName,
    deferServersOf,
    serverNamesOf,
    ...(candidatesFor === undefined ? {} : { candidatesFor }),
    ...(policyFor === undefined ? {} : { policyFor }),
    ...(toolsGeneration === undefined ? {} : { toolsGeneration }),
    maxResults,
    // 累积发现集的上限：它决定"有多少份 schema 长期常驻请求"，不设会随长会话长回全量基线。
    // 注意它**不是**一次搜索能返回多少名字的上限——关键词形态受 maxResults 管，而 `select:`
    // 形态按目录 section 的指引按名字取，一次能返回请求的全部名字，可以超过这个数。
    // 所以淘汰必须避开**本次刚返回的**那批（execute 里把下限抬到本批长度），否则模型刚拿到
    // "按名字直接调"的指令与完整 schema，下一次调用就被守卫拒——本期修掉的正是这个自相矛盾。
    maxDiscovered: Math.max(
      maxResults,
      positiveInt(
        config.maxDiscovered,
        DEFAULTS.maxDiscovered,
        'maxDiscovered',
        TOOL_SEARCH_LIMITS.maxDiscovered.min,
      ),
    ),
    extraProtection: boundedInt(
      config.extraProtection,
      DEFAULTS.extraProtection,
      TOOL_SEARCH_LIMITS.extraProtection.min,
      TOOL_SEARCH_LIMITS.extraProtection.max,
      'extraProtection',
    ),
    // 目录名字预算：**缺省 = 不截断**（2026-10-26 改，原默认 12,500）。
    // 理由是一笔不对称的账：不截断的代价是**可见的**——目录只列名字，成本本来就低
    // （456 工具实测 11,690 字符，而全量 schema 约 19 万，省 ~94–96%），prompt 变长每个请求
    // 都看得见、也付得起（有缓存时几乎免费）；截断的代价是**静默的**——模型拿到半张地图，
    // 可能据此对用户说"没有这个能力"。按 R6 分级，可见的贵优于静默的错。
    // 要给自己一个上限的人显式写正整数：那是**用户自己给的资源预算**（R5），机制保留、
    // 默认关闭。分配粒度仍是整行（I6），任何服务器都不会整台消失（C 档）。
    maxCatalogChars: positiveInt(
      config.maxCatalogChars,
      undefined,
      'maxCatalogChars',
      TOOL_SEARCH_LIMITS.maxCatalogChars.min,
    ),
    // 布尔不走 positiveInt：显式 false 必须能关掉词干化（上面 DEFAULTS.stem 的取舍）。
    stem: typeof config.stem === 'boolean' ? config.stem : DEFAULTS.stem,
    requireDiscovery: config.requireDiscovery ?? DEFAULTS.requireDiscovery,
  }
}

function positiveInt(value, fallback, path, min) {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value < min) throw new Error(`${path} must be a safe integer >= ${min}`)
  return value
}

function boundedInt(value, fallback, min, max, path) {
  if (value === undefined) return fallback
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${path} must be a safe integer between ${min} and ${max}`)
  }
  return value
}

/**
 * `tool_search` 在"受管集为空"时该说什么。三种情况**必须分开**（真机首轮踩过）：
 *
 * 1. 目录读不出来（`degraded`）：本功能无法判断或执行隐藏，但宿主权限仍决定实际可调用项；
 * 2. 配置上有按需服务器，但**这一步的准入快照里还没有它们**：0.2.2 的 `ResolvedToolSet.view()`
 *    是步骤开始时的快照，项目 MCP 若在快照之后才注册（新建会话第一步、远端服务器仍在连接），
 *    受管集就会被收窄成空；
 * 3. 真的没有任何按需服务器。
 *
 * 把未知状态说成"所有工具都已可用"是一句**假话**——模型会据此直接调用一个本步并不准入的工具
 * （真机实测：面板显示 exa 已连接 5 工具，运行期却回"every tool is already available"，
 * 而紧接着的下一步就能正常搜到）。
 *
 * @param {{toolName: string, degraded?: boolean, configuredDeferred?: number}} facts
 * @returns {string}
 */
export function deferredUnavailableMessage({ toolName, degraded = false, configuredDeferred = 0 }) {
  if (degraded) return `${toolName}: deferred tool loading is unavailable in this session because the current host tool view could not be read. This plugin cannot determine or enforce deferred loading in this step; host permissions still decide which tools can be called`
  if (configuredDeferred > 0) return `${toolName}: the configured deferred tools are not available in this step yet (their server is probably still connecting, or its tools registered after this step's snapshot was taken); retry on the next step — the next message re-resolves the tool set`
  return `${toolName}: no MCP tool is set to deferred loading in this session, so deferred loading is not active; use the tools currently admitted by the host`
}

/**
 * 工具名归属判定：前缀命中且**唯一**。serverName 含 `__` 时裸前缀匹配会误伤
 * （mcp__a__b__x 同时像 a 和 a__b 的工具），所以必须要求唯一 owner——与
 * mcp-registry.toolInventory / workspace-runtime.applyWorkspaceRestrict 同一条规则。
 */
export function uniqueOwner(schemaName, serverNames) {
  let owner = null
  for (const server of serverNames) {
    if (!schemaName.startsWith(`mcp__${server}__`)) continue
    if (owner !== null) return null
    owner = server
  }
  return owner
}

/**
 * 把会话可见的 schema 分成"被本机制管理（可延迟）"与"稳定（永可见）"两部分。
 * 搜索工具自身永远稳定——它不能被自己延迟掉。
 * 入参 serverNames / deferServers 是 Set（由调用方从活配置物化）。
 */
export function partitionSchemas(schemas, { toolName, serverNames, deferServers, deferredNames, residentNames }) {
  const managed = new Map()
  const stable = new Set()
  const ownerOf = new Map()
  for (const schema of schemas ?? []) {
    if (!schema || typeof schema.name !== 'string') continue
    if (schema.name === toolName) {
      stable.add(schema.name)
      continue
    }
    const owner = uniqueOwner(schema.name, serverNames)
    if (owner !== null) ownerOf.set(schema.name, owner)
    // 统一策略（按工具名）优先：它能表达"整台服务器延迟、但这两个常驻"与
    // "非 MCP 工具逐个延迟"，服务器级集合表达不了这两种。
    const defer = deferredNames !== undefined
      ? (deferredNames.has(schema.name) && !(residentNames?.has(schema.name) ?? false))
      : (owner !== null && deferServers.has(owner))
    if (defer) managed.set(schema.name, schema)
    else stable.add(schema.name)
  }
  return { managed, stable, ownerOf }
}

/**
 * 统一策略的两种集合（延迟 / 常驻）从哪来。
 *
 * `policyFor(agent)` 由网关提供（全局 + 项目 + 老 defer + 保护名单已在纯层合好）；
 * 静态夹具没有策略，返回 null 走服务器级旧口径——那条路仍被既有用例与
 * "只按服务器延迟"的部署用着，不能悄悄删掉。
 */
function policySetsOf(config, agent, schemas) {
  if (typeof config.policyFor !== 'function') return null
  // schemas 一并传下去：网关据此合成策略，不必再向宿主深拷贝一次工具表
  // （701 工具下 `schemas(agent)` 是 O(n) 深拷贝，一次组装读两遍没有道理）。
  const resolution = config.policyFor(agent, schemas)
  if (resolution === null || resolution === undefined) return null
  const deferred = new Set()
  const resident = new Set()
  for (const [name, entry] of resolution.entries ?? []) {
    if (entry?.policy === 'deferred') deferred.add(name)
    else resident.add(name)
  }
  return { deferred, resident }
}

/**
 * 过滤 assembly 的工具列表：**只摘本机制管理的**（被延迟且未发现），其余一概不动。
 * 实现住在呈现端口（`tool-search-presentation.js`）里——两代宿主共用同一份规则，
 * 这里保留导出名是因为它长期是本模块的公开面（既有用例与文档按这里引用）。
 */
export const filterManagedTools = visibleTools

/**
 * 守卫决策：返回拒绝原因（字符串）或放行（undefined）。
 * 只管"本机制管理的、未发现的"工具；其他策略（如 workspace exclude）拒掉的工具不在
 * managed 里，守卫不置词——取交集，绝不放宽（设计文档决策 8 附带属性）。
 */
export function guardDecision(name, { managed, discovered, mode }, config) {
  if (name === config.toolName) return undefined
  if (!config.requireDiscovery) return undefined
  if (!managed.has(name)) return undefined
  if (discovered?.has(name)) return undefined
  const exact = JSON.stringify(name)
  const query = JSON.stringify(`select:${name}`)
  if (mode === 'ptc') {
    return `tool ${exact} is deferred; inside a ${RUN_CODE_TOOL} program, call ${sdkBinding(config.toolName)} with ${query} as the query, then call ${sdkBinding(name)} with the loaded arguments`
  }
  return `tool ${exact} is deferred; call ${config.toolName} with ${query} as the query to load its schema, then call it directly`
}

/** 工具内容指纹：名字 + 描述 + parameters + output。735 工具实测 ~10ms（stringify + sha256）。 */
function contentFingerprint(schemas) {
  return revisionOf((schemas ?? []).map((schema) => [schema?.name, schema?.description, schema?.parameters ?? null, schema?.output ?? null]))
}

// 内容指纹的**复用**：宿主每次 register/dispose 都同步派发 tools/change（本插件已订阅，
// 代次因此可信），同一代次内工具内容不可能变。名字集合另行指纹一次——准入 `toolSet` 逐回合
// 变、且它不派发事件，代次盖不住这一半。
// 代次不可信（没有订阅，返回 undefined）或没有 agent（静态夹具直接调）时退回全量算：
// 宁可慢，不可拿一个不动的数字当"没变化"。
const contentFingerprintCache = new WeakMap() // agent -> { generation, names, content }
// 步骤句柄 → 本次呈现留下的事实。宿主在 assemble 后捕获 ToolStep，直到工具执行都不变；
// 运行时热重装会创建新的 runtime/guard，但同一步骤的责任不能随旧实例消失。键是步骤对象本身，
// 生命周期由宿主持有，随步骤被回收而释放；按 (step, agent) 归属，避免跨 Agent 串证。
const hostPresentedSteps = new WeakMap()
function contentFingerprintFor(schemas, config, agent) {
  const generation = typeof config.toolsGeneration === 'function' ? config.toolsGeneration() : undefined
  if (agent === undefined || generation === undefined) return contentFingerprint(schemas)
  const names = revisionOf((schemas ?? []).map((schema) => schema?.name))
  const hit = contentFingerprintCache.get(agent)
  if (hit !== undefined && hit.generation === generation && hit.names === names) return hit.content
  const content = contentFingerprint(schemas)
  contentFingerprintCache.set(agent, { generation, names, content })
  return content
}

/**
 * 视图 revision：工具可见面内容 + 全部影响划分的配置。变了才重建，否则复用缓存。
 *
 * 内容那一半决定它是否昂贵：735 工具的全量内容指纹 ~10ms，而它保护的目录文本才 ~11ms
 * （本文件组装期每请求都跑一次）。所以内容指纹按代次复用（见 contentFingerprintFor），
 * revision 本身仍然是**内容派生**的——不是 `代次号`：同一内容在不同代次必须得到同一个
 * revision，否则一次无关的 tools/change（比如项目工具注册）会把所有会话的视图与目录文本
 * 一起打成失效，那是另一种浪费。
 */
export function viewRevision(schemas, config, agent, admission) {
  const policy = policySetsOf(config, agent, schemas)
  return revisionOf({
    toolName: config.toolName,
    // 内容指纹已含名字，不再单列名字项。
    content: contentFingerprintFor(schemas, config, agent),
    // 步骤准入也进 revision：`when: () => false` 的工具逐回合进出，而它**不派发 tools/change**，
    // 代次盖不住这一半。少了这一项，`browse` 游标会在"准入集合已经变了"之后继续复用
    // （同一个 cursor 于是能翻到本步并不准入的工具），而目录/线索仍按旧集合渲染。
    admission: admission === undefined ? null : [...admission].sort(),
    // 有统一策略时，延迟/常驻按**工具名**算（逐工具覆盖与保护都在里面）；
    // 没有策略的静态夹具仍走服务器级旧口径。
    defer: policy === null ? [...config.deferServersOf(agent)].sort() : [...policy.deferred].sort(),
    resident: policy === null ? [] : [...policy.resident].sort(),
    servers: [...config.serverNamesOf(agent)].sort(),
    maxCatalogChars: config.maxCatalogChars,
    // stem 进 revision：开关翻转要能让缓存失效、视图重建，否则改了不生效。
    stem: config.stem,
  })
}

/**
 * One tool definition's discovery identity: proven source plus the exact definition
 * content admitted to this step. Inventory revision and object identity are deliberately
 * excluded so unrelated changes and same-contract reconnects do not invalidate it.
 */
export function definitionIdentity(schema, owner) {
  return canonicalRevisionOf({
    name: schema?.name ?? null,
    source: typeof owner === 'string' && owner !== '' ? owner : null,
    description: typeof schema?.description === 'string' ? schema.description : '',
    parameters: schema?.parameters ?? null,
    output: schema?.output ?? null,
  })
}

/**
 * 规范化 JSON 序列化：对象键按字典序排列，数组保持原序，原始 schema 不被改写。
 * 同一份定义只调整对象键序不应改变发现身份；数组顺序（如 enum、required）仍有语义。
 */
function canonicalJson(value, ancestors = new Set()) {
  if (value === null) return 'null'
  const type = typeof value
  if (type === 'string') return JSON.stringify(value)
  if (type === 'boolean') return value ? 'true' : 'false'
  if (type === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null'
  if (type !== 'object') return 'null'
  if (typeof value.toJSON === 'function') return canonicalJson(value.toJSON(), ancestors)
  if (ancestors.has(value)) throw new TypeError('definition identity input must not be cyclic')
  ancestors.add(value)
  try {
    if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item, ancestors)).join(',')}]`
    const keys = Object.keys(value).filter((key) => {
      const child = value[key]
      return child !== undefined && typeof child !== 'function' && typeof child !== 'symbol'
    }).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key], ancestors)}`).join(',')}}`
  } finally {
    ancestors.delete(value)
  }
}
function canonicalRevisionOf(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

/**
 * 构建一次视图。纯函数：同样输入同样输出，所以可以按 revision 放心缓存。
 *
 * `managed` = 本次可见面里所有列入 defer 的服务器的工具，**没有门槛**：用户勾了就生效。
 * （两道门槛在第十轮删掉：它们制造"勾了却没生效"的断层，而官方并没有这两道，B1/C3。）
 *
 * 视图**不含** `discovered`：发现集按 agent 变，而视图按 revision 缓存。
 * 由此派生的 `D = managed − discovered` 与两个布尔都在调用点算（B14）：
 * - `hasDeferredServers = managed.size > 0` —— 守卫与搜索用；
 * - `hasManaged` —— 引导段 / 目录段 / 能力线索 / SDK 基础段的激活判据；
 * - `D` —— 声明遮罩、守卫、native 可见性与 SDK 单段回退用。
 */
function partitionWithPolicy(schemas, config, agent) {
  const policy = policySetsOf(config, agent, schemas)
  const sets = {
    toolName: config.toolName,
    serverNames: new Set(config.serverNamesOf(agent)),
    deferServers: new Set(config.deferServersOf(agent)),
    ...(policy === null ? {} : { deferredNames: policy.deferred, residentNames: policy.resident }),
  }
  return partitionSchemas(schemas, sets)
}

export function buildToolSearchView(schemas, config, agent) {
  const { managed, ownerOf } = partitionWithPolicy(schemas, config, agent)
  const catalog = buildCatalog([...managed.values()], config.stem)
  for (const [name, entry] of catalog) {
    entry.identity = definitionIdentity(managed.get(name), ownerOf.get(name))
  }
  const managedByServer = new Map()
  for (const name of managed.keys()) {
    const owner = ownerOf.get(name)
    if (owner === undefined) continue
    if (!managedByServer.has(owner)) managedByServer.set(owner, new Set())
    managedByServer.get(owner).add(name)
  }
  return {
    managed,
    ownerOf,
    catalog,
    managedByServer,
  }
}

/**
 * `D = managed − discovered`：**还没被发现**的受管工具。
 *
 * 它是声明遮罩、native 可见性守卫与 SDK 单段回退共用的集合；呈现基线（引导/目录/线索）
 * 已改用全量受管集，不再随发现集变化。
 *
 * @param {Map<string, object>} managed - 生效的受管工具。
 * @param {Set<string>|Map<string, number>} discovered - 已发现集（Set 或 LRU Map 都吃）。
 * @returns {Set<string>}
 */
export const deferredTools = deferredOf

/**
 * 兼容纯函数：按传入集合过滤目录。呈现路径已改为全量 `view.managed` 的稳定目录，
 * 不再调用它；保留导出以兼容既有调用方。
 * @param {Map<string, object>} catalog - 全量目录（按 revision 缓存）。
 * @param {Set<string>} deferred - 过滤集合。
 * @returns {Map<string, object>}
 */
export function filterCatalog(catalog, deferred) {
  const shown = new Map()
  for (const [name, tool] of catalog) {
    if (deferred.has(name)) shown.set(name, tool)
  }
  return shown
}

/**
 * 没有东西被延迟时清空静态引导段。**返回新对象**：assembly 的段对象可能被别处共享，
 * mutate 会把改动泄漏到其他消费者；段里没有它时原样返回——"没事情可做就不碰
 * assembly"是本文件既有惯例，调用方因此能保持零干预。
 *
 * 与 `mcp:<server>` 使用说明的区别（这条曾经写错过）：**省的是工具定义，不是操作约束**。
 * 使用说明是"这台服务器怎么用"，工具还没加载时模型更需要它，所以永远不遮。
 */
export function maskGuidanceSection(sections) {
  return maskSection(sections, GUIDANCE_SECTION_NAME)
}

/** Code-unit 名字比较——与区域无关，同一输入在任何机器上给出同一顺序（同宿主 compareToolNames）。 */
function compareNames(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 未归属组的内部键（生产里不该出现：受管工具必有唯一 owner）。 */
const UNATTRIBUTED_KEY = '\u0000unattributed'

/**
 * 按 owner 把目录切成「服务器 → 工具」，并把名字切成**裸名**。
 *
 * 归属与切分**不做任何字符串解析**（红线 R1/R2，不变量 I1–I3）：
 *   - `owner` 来自 `view.ownerOf`，它是 `uniqueOwner` 前缀**唯一命中**的结果；
 *   - 切分点是 `'mcp__' + owner + '__'` 的**长度**，且先 `startsWith` 验证
 *     ⇒ `prefix + bare === name` 恒成立（I2）；
 *   - 归不上的工具进 `unattributed`、**保留全名**，绝不猜归属（I1 只允许"正确 owner 或 null"）。
 *
 * @param {Map<string, object>} catalog - 目录（`name → {name, description, parameters}`）。
 * @param {Map<string, string>} [ownerOf] - 工具名 → 服务器名。
 * @returns {{groups: {key: string, server: string, names: {name: string, bare: string}[]}[], unattributed: object[]}}
 */
export function groupCatalogByOwner(catalog, ownerOf) {
  const byServer = new Map()
  const unattributed = []
  for (const tool of catalog.values()) {
    const owner = typeof ownerOf?.get === 'function' ? ownerOf.get(tool.name) : undefined
    const prefix = owner === undefined ? undefined : `mcp__${owner}__`
    // 这道校验不是防御性冗余：ownerOf 来自上游，而 I2 必须在本函数内结构性成立。
    if (prefix === undefined || !tool.name.startsWith(prefix) || tool.name.length === prefix.length) {
      unattributed.push(tool)
      continue
    }
    if (!byServer.has(owner)) byServer.set(owner, [])
    byServer.get(owner).push({ name: tool.name, bare: tool.name.slice(prefix.length) })
  }
  const groups = [...byServer].map(([server, names]) => ({
    key: server,
    server,
    names: names.sort((left, right) => compareNames(left.bare, right.bare)),
  })).sort((left, right) => compareNames(left.server, right.server))
  unattributed.sort((left, right) => compareNames(left.name, right.name))
  return { groups, unattributed }
}

/**
 * 一行的字符成本：`- name` 加换行。
 *
 * **行是分配的最小原子单位**——绝不为了凑满预算把一个工具名切一半（不变量 I6）：半个名字
 * 就是给模型一个错的调用名，比少列几个更糟。所以预算永远只会"少装一行"。
 * @param {string} line
 * @returns {number}
 */
function lineCost(line) {
  return String(line ?? '').length + 1
}

/**
 * 字符预算的**注水分配**（整行为单位）：短的组先满足，剩下的额度在还饿着的组之间继续平分。
 *
 * 两条不变量：
 *   · `used ≤ budget` —— 装不下就少一行，绝不切名字（I6）；
 *   · **任何服务器都不会整台消失**（C 档：截断必须可见）——组头照出，只是名字列得少。
 * @param {{key: string, lines: string[]}[]} groups
 * @param {number} budget - 名字行可用的字符数（固定部分已被调用方扣掉）
 * @returns {Map<string, number>} 组键 → 取了几行
 */
export function allocateCatalogNames(groups, budget) {
  const taken = new Map()
  let remaining = Math.max(0, Math.floor(Number(budget)) || 0)
  let pending = groups.filter((group) => group.lines.length > 0)
  while (pending.length > 0 && remaining > 0) {
    const share = Math.floor(remaining / pending.length)
    // 连最短的一行都放不下就停：宁可全部隐藏，也不切名字。
    if (share < lineCost('- x')) break
    let progressed = false
    const hungry = []
    for (const group of pending) {
      const already = taken.get(group.key) ?? 0
      let used = 0
      let extra = 0
      for (let index = already; index < group.lines.length; index++) {
        const cost = lineCost(group.lines[index])
        if (used + cost > share) break
        used += cost
        extra += 1
      }
      if (extra > 0) {
        taken.set(group.key, already + extra)
        remaining -= used
        progressed = true
      }
      if (already + extra < group.lines.length) hungry.push(group)
    }
    if (!progressed) break
    pending = hungry
  }
  return taken
}

/** 一组的小标题：`### <server> · N tools · <摘要> · M not listed`（缺项整段省略，不留空段）。 */
function catalogGroupHeader(group, hidden, instructionsOf) {
  const total = group.names.length
  if (group.server === undefined) {
    return `### (unattributed) · ${total} tools${hidden > 0 ? ` · ${hidden} not listed` : ''}`
  }
  const parts = [`### ${group.server} · ${total} tools`]
  const summary = typeof instructionsOf === 'function' ? instructionsSummary(instructionsOf(group.server), group.server) : ''
  if (summary !== '') parts.push(summary)
  if (hidden > 0) parts.push(`${hidden} not listed`)
  return parts.join(' · ')
}

/**
 * 无归属信息时的退化形态：平铺全名。既有调用点与用例的语义不变，但预算同样是**字符**。
 * @param {object[]} tools - 目录条目（带 `name`）
 * @param {object} config - 运行时配置
 * @param {number} budget - 整段目录的字符预算
 * @returns {{text: string, truncated: number}}
 */
function flatCatalogText(tools, config, budget) {
  const total = tools.length
  const body = [
    '## Deferred tool catalog',
    '',
    `This names-only directory lists deferred identifiers, not complete descriptions or parameter schemas. Optional purpose hints are not the calling contract. Tools already loaded in this session can be called directly without searching again. When one fits the task, call ${config.toolName} with a capability query; it matches tool names, descriptions and parameter names and returns the most relevant tools with complete schemas and their exact callable names.`,
  ]
  // 预算只算**名字行**：标题与 intro 是不可避免的骨架，算进来会让"预算小于骨架"时无解。
  // 截断提示也占字节，但它是截断的后果，按最坏情况预留（否则"有提示"那版会多出预算外开销）。
  const notice = (count) => `(${count} more deferred tools are not listed here. Search with capability keywords; if you already know an exact name from elsewhere, "select:<exact name>" also works.)`
  const reserved = lineCost(notice(total)) + 1
  const taken = allocateCatalogNames([{ key: 'flat', lines: tools.map((tool) => `- ${tool.name}`) }], Math.max(0, budget - reserved))
  const shown = Math.min(total, taken.get('flat') ?? 0)
  if (shown > 0) body.push('', ...tools.slice(0, shown).map((tool) => `- ${tool.name}`))
  const truncated = total - shown
  if (truncated > 0) body.push('', notice(truncated))
  // listed/total 是 R13a 的体检口径：面板要能说出"池子里几个、目录列了几个"。
  // 与 truncated 一起返回，因为它们本来就是同一次分配算出来的三个数。
  return { text: body.join('\n'), truncated, listed: shown, total }
}

/**
 * 目录 section 正文：**按 MCP 服务器分组 + 只写裸名**。
 *
 * 为什么改（2026-10-26）：全名每行都重复 `mcp__<server>__`（8–21 字符）。实测 456 个延迟工具，
 * 全名需要 15.4K 字符（超预算必须砍 156 个），裸名只要 8–9.4K —— 同一预算一个名字都不用砍。
 * 去掉前缀后分组头不再是冗余，而是**服务器身份的载体**（早前 F15「分组头只是把排序重复一遍」
 * 的前提是名字带前缀，该前提随本次改动消失）。
 *
 * 预算是**字符**（`maxCatalogChars`），分配粒度是**整行**：装不下就少一行，绝不切名字（I6）。
 * 固定部分（标题 + intro + 全部组头）按**最坏情况**预留（假设每组都被截断、组头带
 * ` · N not listed`），所以实际渲染长度只会 ≤ 预算。
 *
 * @param {Map<string, object>} catalog - 当前全量受管目录（与 `deferred` 解耦，发现/淘汰不改字节）。
 * @param {object} config - 运行时配置（用 `toolName` 与 `maxCatalogChars`）。
 * @param {{ownerOf?: Map<string,string>, instructionsOf?: (server: string) => string}} [grouping]
 *   `ownerOf` 缺失/为空 ⇒ 退化形态（平铺全名）；`instructionsOf` 缺失 ⇒ 组头不带摘要。
 * @returns {{text: string, truncated: number}} `truncated` 是未列出的名字总数。
 */
export function catalogSectionText(catalog, config, grouping) {
  // 未配置 ⇒ 不截断（Infinity 在注水分配里是良定义：每组的 share 都是 Infinity，全部装下）。
  const budget = config.maxCatalogChars === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(Number(config.maxCatalogChars)) || 0)
  const { groups, unattributed } = groupCatalogByOwner(catalog, grouping?.ownerOf)
  if (groups.length === 0) return flatCatalogText(unattributed, config, budget)

  const all = unattributed.length === 0
    ? groups
    : [...groups, {
      key: UNATTRIBUTED_KEY,
      server: undefined,
      names: unattributed.map((tool) => ({ name: tool.name, bare: tool.name })),
    }]
  // 行是分配到界面上的原子单位：先物化成字符串，之后只做"取前 N 行"，不再按字符切。
  for (const group of all) group.lines = group.names.map((entry) => `- ${entry.bare}`)

  const title = '## Deferred tool catalog'
  const intro = `This names-only directory lists deferred identifiers, not complete descriptions or parameter schemas. Optional purpose hints are not the calling contract. Each group is one MCP server, and its tools are listed without the \`mcp__<server>__\` prefix their full callable names carry. Tools already loaded in this session can be called directly without searching again. When a tool fits the task, call ${config.toolName} with a capability query — it searches the full catalog (including any names not listed here) by tool name, description and parameter names, returns complete schemas, and the names it returns are the exact ones to call.`
  // 预算只算**名字行**（`maxCatalogChars` 缺省不截断，见 resolveRuntimeConfig）：标题、intro、组头是"地图"，
  // 属于固定骨架（≈500–900 字符，随服务器数线性），把它算进预算会让小预算无解——
  // 要么砍掉组头（地图缺块，违反 C 档），要么超支。所以两者分开记。
  const taken = allocateCatalogNames(all, budget)
  const body = [title, '', intro]
  let truncated = 0
  let listed = 0
  for (const group of all) {
    const shown = Math.min(group.names.length, taken.get(group.key) ?? 0)
    const hidden = group.names.length - shown
    truncated += hidden
    listed += shown
    body.push('', catalogGroupHeader(group, hidden, grouping?.instructionsOf))
    for (const line of group.lines.slice(0, shown)) body.push(line)
  }
  // 三个数同源：`total` 是**全量受管**目录的工具数（不再按 deferred 过滤），
  // 而它是 Map —— `Map.length` 恒为 undefined，会让面板显示「待发现 undefined 个」。
  return { text: body.join('\n'), truncated, listed, total: catalog.size }
}

/**
 * 从装配结果里读某台服务器的 `instructions` 正文（`mcp:<server>` 段）。
 * @param {{name?: string, text?: string}[]|undefined} sections
 * @returns {(server: string) => string}
 */
export function instructionReader(sections) {
  const byName = new Map()
  for (const section of sections ?? []) {
    if (typeof section?.name !== 'string' || !section.name.startsWith('mcp:')) continue
    if (section.retire === true) continue
    byName.set(section.name, typeof section.text === 'string' ? section.text : '')
  }
  return (server) => byName.get(`mcp:${server}`) ?? ''
}

/**
 * 目录用途来源的内容指纹：等长重写和跨段长度交换也必须失效。
 * @param {{name?: string, text?: unknown}[]|undefined} sections
 * @returns {string}
 */
export function instructionFingerprint(sections) {
  const sources = (sections ?? [])
    .filter((section) => typeof section?.name === 'string' && section.name.startsWith('mcp:') && section.retire !== true)
    .map((section) => ({ name: section.name, text: typeof section.text === 'string' ? section.text : '' }))
  return revisionOf(sources)
}

/**
 * 提示词 section：第三方文本（MCP 描述）绝不被插值，否则一个 {{var}} 就让每步组装抛错。
 * `order` 只有走 `systemPrompt.section()` 注册时才需要（那个入口要求有限数）；
 * 在 assemble waterfall 里直接追加的 section 不需要。
 */
const GUIDANCE_SECTION_ORDER = 140
// 追加段也必须带 order（0.3 的会话日志做严格 JSON 校验，order: undefined 会让整轮失败）。
// 只决定排序：能力线索在目录之前，二者都排在引导段之后。
const CAPABILITY_SECTION_ORDER = 145
const CATALOG_SECTION_ORDER = 150
/** 静态引导段的段名。组装层要按名字把它摘掉，所以提成常量（两处共用）。 */
const GUIDANCE_SECTION_NAME = 'tool-search:guidance'
/** 活库存目录段的段名（每次组装追加）。 */
const CATALOG_SECTION_NAME = 'tool-search:catalog'

function promptSection(name, text, order) {
  return order === undefined ? { name, text, interpolate: false } : { name, text, interpolate: false, order }
}

/** 搜索工具的结果 schema：宽松对象，具体形状由 execute 决定（render 只做文本投影）。 */
const RESULT_SCHEMA = { type: 'object', additionalProperties: true }

/**
 * 视图算不出来时的零干预视图：回到 feature 前的全量可见行为。
 * **每次新造一份**而不是共享单例——它的集合若被将来某处误改，共享单例会把这个改动
 * 泄漏给所有 agent；新造一份让"视图是只读派生状态"这条不变量有结构性保证。
 */
function inertView(options = {}) {
  return {
    managed: new Map(),
    ownerOf: new Map(),
    catalog: new Map(),
    managedByServer: new Map(),
    // 视图算不出来（而不是"没有延迟服务器"）时要能在报错里说清是哪一种：
    // 两者都表现为 managed 为空，原因完全不同，混成一句话就是误导。
    degraded: options.degraded === true,
    entryUnavailable: options.entryUnavailable === true,
  }
}

/**
 * 装配到宿主。返回 cleanup（现代投影释放可 await）与 `cleanup.ready`（投影注册阶段的结果）。
 * ctx 契约：tools（register/guard/schemas）、on、effect、logger?。
 * agent 契约：agent.ctx.tools.schemas(agent) 与可用的会话投影。
 */
export function installToolSearchRuntime(ctx, config = {}) {
  // 硬校验（同 installAgentRuntime 对 ctx.on 的风格）：tools 服务的 register/guard 是本功能的
  // 地基，缺任何一样都不是"降级运行"能表达的——装一半比不装更坏。真实宿主恒提供二者
  // （dsh-tools 服务契约）；缺了即是宿主契约破坏，立刻炸掉好过日志沉底。
  if (typeof ctx.tools?.register !== 'function' || typeof ctx.tools?.guard !== 'function') {
    throw new Error('tool-search: 宿主 tools 服务不完整（缺 register/guard），无法装配')
  }
  // 装配期预热：目录监听 tools/change 并异步建 scope，越早创建越不会漏掉启动早期变化。
  toolCatalogFor(ctx)
  // 代次识别只在这里做一次（能力判定，见 host-generation.js）；后续端口全部消费同一个结果，
  // 热路径不再判代次。未知代次**当场失败**：装一半比不装更坏。
  const host = requireHostGeneration(ctx)
  const resolved = resolveRuntimeConfig(config)
  const runtimeInstance = randomUUID()
  /** 安装期/运行期的诊断事实：面板与 RPC 读它，而不是靠日志猜。 */
  const diagnostics = []
  const noteDiagnostic = (event) => {
    if (diagnostics.length < 20) diagnostics.push({ ...event, at: Date.now() })
    if (event?.code === 'ASSEMBLY_WITHOUT_SECTIONS') {
      warnOnce(ctx, 'assemblyWithoutSections',
        '宿主组装结果里没有 sections：本代宿主的接入点可能已变（目录/手册未生效）')
    }
  }
  // SDK 渲染器：形状在装配期已判定，这里只按结果懒解析宿主那一份 `renderToolsSdk`。
  const sdk = createSdkRenderer(ctx, { shape: host.shape })
  sdk.ready.then(() => {
    const status = sdk.status()
    if (status.state !== 'ready') {
      warnOnce(ctx, 'ptcRenderers', `PTC SDK 渲染器不可用（${status.reason ?? status.source}）：手册裁剪与签名将跳过`)
    }
  })
  // 安装的**清理栈**：任何一个阶段失败都要逆序释放已经拿到的资源。旧写法只把
  // disposer 塞进返回闭包，于是"装到一半失败"= 半套注册留在宿主里（工具名被占、守卫仍在拒）。
  const cleanups = []
  const track = (dispose) => {
    if (typeof dispose === 'function') cleanups.push(dispose)
    return dispose
  }
  let retired = false
  let disposing
  const cleanup = () => {
    if (disposing !== undefined) return disposing
    retired = true
    const pending = []
    for (let index = cleanups.length - 1; index >= 0; index -= 1) {
      try {
        const result = cleanups[index]?.()
        // 等现代投影真正释放，以免下一次注册复用或撞上上一份注册。
        if (typeof result?.then === 'function') pending.push(result)
      } catch { /* 单个失败不阻断其余释放 */ }
    }
    cleanups.length = 0
    if (pending.length > 0) disposing = Promise.allSettled(pending).then(() => undefined)
    return disposing
  }
  /** 获取一笔宿主资源；失败时逆序释放已经拿到的那些，再抛出原错误。 */
  const acquire = (fn) => {
    try {
      return track(fn())
    } catch (error) {
      cleanup()
      throw error
    }
  }
  // 重名预检（G4）：宿主的 NamedEntries.insert 对重名直接抛错，而这是构造函数里的同步
  // 路径——一个同名工具就会让整个 mcp-manager 装不上。换名 + 日志，好过装不上。
  const chosen = chooseToolName(ctx.tools, resolved.toolName, TOOL_NAME_CANDIDATES, { ctx })
  // toolName 参与视图划分（搜索工具自身永远稳定）与全部对外文案，换名后必须整体用它。
  // resolved 是 resolveRuntimeConfig 刚造出的局部对象，此处改写一个字段是与"换名"这件事
  // 最直接的表达——再拷贝一份反而会造出两个 toolName。
  if (chosen.renamed) resolved.toolName = chosen.name
  // per-agent 状态只剩"发现集"——它和视图正交，不该混在视图里。
  // 发现集的持久化载体（C4）：`ctx.sessionProjections` 的**内部投影**（无 `wire`，不暴露给
  // 客户端）。这是 PTC 下唯一能恢复发现状态的路径——PTC 的搜索发生在程序内部，只留
  // `tool/ptc-dispatch` 事件，而它不是 surface 事件，`deriveMessages()` 看不到。
  // 投影只当**恢复种子**：运行期状态仍是 per-agent 的 WeakMap，避免"一会话多 agent 共享"。
  // 异步装配和搜索等待注册结果；同步 guard 在 pending 时不碰状态，避免临时空种子固定到会话。
  const projectionPort = installProjectionPort(ctx, discoveryProjection({
    z,
    toolName: resolved.toolName,
    // 有界：状态是纯 JSON 且要随会话持久化，长会话不能无限增长。
    max: projectionBound(resolved.maxDiscovered),
    onDiagnostic: noteDiagnostic,
  }), { key: PROJECTION_KEY, onDiagnostic: noteDiagnostic })
  track(() => projectionPort.dispose())
  projectionPort.ready.then((result) => {
    if (result.state === 'failed') {
      warnOnce(ctx, 'projectionRegister', `注册发现集投影失败（运行期仍可搜索，但重装后无法恢复身份）：${result.reason}`)
    }
    // 投影就绪前沿迟到的读写一律 fail-open/不播种；就绪后立刻让网关对齐一次
    // （恢复种子与 native 注册/restrict 集合都靠这一步补齐）。
    if (typeof config.onProjectionReady === 'function') {
      try { config.onProjectionReady() } catch (error) {
        warnOnce(ctx, 'onProjectionReady', `发现集投影就绪后对齐失败：${error?.message ?? error}`)
      }
    }
  })

  // per-agent 视图缓存：revision 不变就复用。revision 由视图自己的输入算出来，
  // 所以不需要任何"脏标记"订阅——漏置标志导致静默不遮这一类失配不可能发生。
  const viewCache = new WeakMap()
  const browseIdentities = new WeakMap()

  // 发现集的所有者：按 agent 隔离（WeakMap 键就是 agent），随本服务实例存活。
  // 参数更新重装运行时**不会**先销毁它再猜回：新实例首次接触 agent 时从投影恢复
  // 一次带定义身份的有序快照（见 restoreFrom），之后只由搜索提交推进。
  const discovery = createDiscoveryStore({
    maxDiscovered: resolved.maxDiscovered,
    extraProtection: resolved.extraProtection,
    restore: restoreFrom,
    onDiagnostic: noteDiagnostic,
    onRestore: (agent) => {
      // 恢复可能发生在 guard/组装/搜索读取状态时；让出当前调用栈后再对齐
      // native 注册集合与限制，避免在 stateFor 内部重入 workspace 同步事务。
      queueMicrotask(() => {
        if (retired || typeof config.onDiscoveryCommitted !== 'function') return
        try {
          config.onDiscoveryCommitted(agent)
        } catch (error) {
          warnOnce(ctx, 'onDiscoveryRestored', `发现集恢复后对齐可见性失败：${error?.message ?? error}`)
        }
      })
    },
  })
  const managedIdentitiesCache = new WeakMap()
  const managedIdentitiesFor = (view) => {
    const cached = view !== null && typeof view === 'object' ? managedIdentitiesCache.get(view) : undefined
    if (cached !== undefined) return cached
    const admitted = new Map()
    const names = view?.managed === undefined
      ? []
      : typeof view.managed.keys === 'function'
        ? view.managed.keys()
        : view.managed
    for (const name of names) {
      const identity = view?.catalog?.get(name)?.identity
      if (identity !== undefined) admitted.set(name, identity)
    }
    if (view !== null && typeof view === 'object') managedIdentitiesCache.set(view, admitted)
    return admitted
  }
  const activeDiscovered = (agent, view) => discovery.activeNames(agent, managedIdentitiesFor(view))

  /** 还原发现集（旧 → 新）。只有携带完整定义身份的 v3 投影条目可以恢复。 */
  function restoreFrom(agent) {
    const result = typeof projectionPort.readStateOf === 'function'
      ? projectionPort.readStateOf(agent.session)
      : { ok: true, value: projectionPort.stateOf(agent.session) }
    if (result?.ok !== true) {
      return result?.reason === 'read-failed' || result?.reason === 'pending' ? RESTORE_PENDING : []
    }
    const saved = result.value
    if (!Array.isArray(saved?.entries)) return []
    return saved.entries.filter((entry) => typeof entry?.name === 'string' && entry.name !== ''
      && typeof entry.identity === 'string' && entry.identity !== '')
  }

  /**
   * 这个 agent 这一步的呈现模式。
   *
   * 判据按**代次事实**分流，全部只用公开事实：
   *
   *   · 0.2.2 的装配结果带 `assembly.tools`：它就是模型这一步看到的声明，含 `run_code` 即 PTC。
   *     这是 0.2.2 **唯一**可靠的判据——`ResolvedToolSet.view()` 里只有准入的业务工具，
   *     `run_code` 在 `assembly.tools` 里；按 `view()` 判会把 PTC 会话判成 native，于是
   *     `tools:sdk` 手册一字不裁、守卫给原生话术（真机症状：手册完全没省）。
   *   · 0.3 的 `ToolStep.declarations`：标准 PTC root 只声明 `run_code`，含它即 PTC。
   *   · 0.3 无步骤时：该 agent 选中的 root 是否只给 `run_code`（`ctx.tools.getAll(agent)`）。
   *   · 都判不出 → 装配时记下的那条，再没有就按 native。
   *
   * ⚠️ 这里**不能**用 `ctx.get('ptcRuntime')` 当判据：executor 是 per-scope 的，而 `ptcRuntime`
   * 对所有作用域都可见——"root 挂 PTC、某个 agent 作用域挂 native"时会把 native 会话判成 PTC，
   * 于是给原生调用附加"返回类型"签名。实测见 PLAN-1.11 §8.6。
   */
  const assembledMode = new WeakMap()
  const modeOf = (scope, step, assemblyTools) => {
    // 只缓存权威步骤观测（0.2.2 assembly.tools / 0.3 ToolStep.declarations）：
    // 无步骤期的试探结果绝不能永久写死——0.3 Preset 的 PTC root 可能晚挂，一旦误记
    // 'native' 会把该 Agent 永久毒化；0.2.2 上无步骤时也不存在可靠的模式事实。
    const remember = (mode) => {
      if (scope !== undefined) assembledMode.set(scope, mode)
      return mode
    }
    if (Array.isArray(assemblyTools)) {
      return remember(assemblyTools.some((tool) => tool?.name === RUN_CODE_TOOL) ? 'ptc' : 'native')
    }
    if (stepShapeOf(step) === 'declarations') return remember(modeOfStep(step.declarations))
    // 0.3 无步骤时优先读取此刻 root；预装的 PTC/Native root 可以热切换，不能沿用上一步缓存。
    try {
      if (typeof ctx.tools?.getAll === 'function') {
        const entries = ctx.tools.getAll(scope)
        if (Array.isArray(entries)) return entries.length === 1 && entries[0]?.name === RUN_CODE_TOOL ? 'ptc' : 'native'
      }
    } catch { /* root 暂不可读时再用已观测步骤 */ }
    const remembered = scope === undefined ? undefined : assembledMode.get(scope)
    if (remembered !== undefined) return remembered
    return 'native'
  }

  /**
   * 视图 / 手册 / 搜索共用的候选定义：目录（全局 + 本项目连接）。
   *
   * 视图的输入是**候选集**（策略要管的东西），不是"这个 Agent 已注册了什么"：
   * native 下未发现的工具本来就没注册，用已注册集合当输入会得到空集合（鸡生蛋）。
   */
  const candidateDefinitions = (agent, step, mode) => {
    try {
      const read = resolved.candidatesFor !== undefined
        ? resolved.candidatesFor(agent, step, mode)
        : toolCatalogFor(ctx).definitions(agent, step)
      if (Array.isArray(read)) return { status: 'ready', definitions: read }
      if (read !== null && typeof read === 'object' && typeof read.status === 'string') return read
      return { status: 'failed', reason: 'candidate-read-invalid' }
    } catch (error) {
      return { status: 'failed', reason: 'candidate-read-failed', error: error?.message ?? String(error) }
    }
  }
  const schemaOf = (definition) => ({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    output: definition.output?.schema,
  })
  const partitionSetsFor = (agent, schemas) => {
    const policy = policySetsOf(resolved, agent, schemas)
    return {
      toolName: resolved.toolName,
      serverNames: new Set(resolved.serverNamesOf(agent)),
      deferServers: new Set(resolved.deferServersOf(agent)),
      ...(policy === null ? {} : { deferredNames: policy.deferred, residentNames: policy.resident }),
    }
  }
  /**
   * 本步受管集为空时，从**全量候选**用轻量 partitionSchemas（不建 BM25 索引）判断
   * 究竟是「没配任何按需」还是「配了但工具尚未进入本步」。
   */
  const configuredDeferredFor = (agent, all) => {
    const schemas = all.map(schemaOf)
    const sets = partitionSetsFor(agent, schemas)
    const managed = partitionSchemas(schemas, sets).managed.size
    if (managed > 0) return managed
    if (sets.deferServers.size > 0 || (sets.deferredNames?.size ?? 0) > 0) return 1
    return 0
  }

  /**
   * 取（或按 revision 重建）视图，并判定这个 agent 的呈现模式。
   *
   * 0.3 的取数面是**工具目录**：它按 viewer 作用域解析定义（PTC root 下 `ctx.tools.getAll`
   * 只有 run_code，不能当目录）。定义对象原样使用——`parameters`/`output.schema` 是同一份。
   *
   * **唯一的错误边界**：ToolSearch 是优化不是正确性机制，目录不可用、配置读不了都退回
   * 全量可见并记账，绝不让 assemble/guard 抛错——那会否决建会话或让 agent loop 每步失败。
   * `revision` 挂在视图上：目录文本与 SDK 裁剪的缓存键要用它。
   */
  let searchToolDefinition
  const guidanceMissingAgents = new WeakSet()
  const suppressSearchEntryAgents = new WeakSet()
  const notedEntryUnavailable = new Set()
  const noteEntryUnavailable = (reason) => {
    if (notedEntryUnavailable.has(reason)) return
    notedEntryUnavailable.add(reason)
    noteDiagnostic({ code: 'SEARCH_ENTRY_UNAVAILABLE', reason })
  }
  const recordGuidancePreservation = (agent, preserved, suppressSearchEntry = false) => {
    if (agent === undefined) return
    const wasMissing = guidanceMissingAgents.has(agent)
    const wasSuppressed = suppressSearchEntryAgents.has(agent)
    const nextMissing = !preserved
    const nextSuppressed = !preserved && suppressSearchEntry === true
    if (wasMissing === nextMissing && wasSuppressed === nextSuppressed) return
    if (nextMissing) guidanceMissingAgents.add(agent)
    else guidanceMissingAgents.delete(agent)
    if (nextSuppressed) suppressSearchEntryAgents.add(agent)
    else suppressSearchEntryAgents.delete(agent)
    if (typeof config.onEntryAdmissionChanged !== 'function') return
    try { config.onEntryAdmissionChanged(agent) } catch (error) {
      warnOnce(ctx, 'entryAdmissionSync', `准入状态变化后对齐失败：${error?.message ?? error}`)
    }
  }
  const stepDeclaresSearchEntry = (step) => {
    if (searchToolDefinition === undefined || stepShapeOf(step) !== 'declarations') return undefined
    return step.declarations.some((definition) => definitionIsDerivedFrom(definition, searchToolDefinition))
  }
  const presentedSearchEntry = (assembly, step) => {
    const declared = stepDeclaresSearchEntry(step)
    if (declared !== undefined) return declared
    return (Array.isArray(assembly?.tools) ? assembly.tools : []).some((definition) =>
      definition?.name === resolved.toolName || definitionIsDerivedFrom(definition, searchToolDefinition))
  }
  const hostAdmissionForSearchEntry = (agent) => {
    const tools = ctx.tools
    if (typeof tools?.get === 'function') {
      let definition
      try {
        definition = tools.get(resolved.toolName, agent)
      } catch (error) {
        return { state: 'unknown', reason: 'host-read-failed', detail: error?.message ?? String(error) }
      }
      return definitionIsDerivedFrom(definition, searchToolDefinition)
        ? { state: 'admitted' }
        : { state: 'not-admitted', reason: 'not-admitted-by-root' }
    }
    if (typeof tools?.getAll === 'function') {
      let definitions
      try {
        definitions = tools.getAll(agent)
      } catch (error) {
        return { state: 'unknown', reason: 'host-read-failed', detail: error?.message ?? String(error) }
      }
      if (!Array.isArray(definitions)) return { state: 'unknown', reason: 'host-read-not-array' }
      const found = definitions.some((definition) => definitionIsDerivedFrom(definition, searchToolDefinition))
      return found ? { state: 'admitted' } : { state: 'not-admitted', reason: 'not-admitted-by-root' }
    }
    return { state: 'unknown', reason: 'host-read-unavailable' }
  }
  const ptcBindingAdmitsSearchEntry = (agent) => {
    // 0.4 把私有 `registered()` 提升成公开的 `getRegistration()`；0.3 的旧名继续支持。
    const read = typeof ctx.tools?.getRegistration === 'function'
      ? ctx.tools.getRegistration.bind(ctx.tools)
      : typeof ctx.tools?.registered === 'function'
        ? ctx.tools.registered.bind(ctx.tools)
        : undefined
    if (read === undefined) return { state: 'unknown', reason: 'binding-read-unavailable' }
    try {
      const definition = read(resolved.toolName, agent)
      return definitionIsDerivedFrom(definition, searchToolDefinition)
        ? { state: 'admitted' }
        : { state: 'not-admitted', reason: 'binding-not-admitted' }
    } catch (error) {
      return { state: 'unknown', reason: 'binding-read-failed', detail: error?.message ?? String(error) }
    }
  }
  /**
   * 本 Agent 的实际搜索入口准入：0.3 Native 上所选 root 必须真的准入本插件的搜索定义；
   * PTC 顶层只有 run_code，不经这条判据。完整 persona 丢掉本插件的引导段时同样不可用。
   * 三态：明确准入 / 明确未准入 / 暂时无法确定。读失败属于"无法确定"，不能当成未准入而释放限制。
   * @returns {{state: 'admitted'|'not-admitted'|'unknown', reason?: string}}
   */
  const searchEntryAdmission = (mode, agent, step) => {
    if (searchToolDefinition === undefined) return { state: 'admitted' }
    if (guidanceMissingAgents.has(agent)) return { state: 'not-admitted', reason: 'guidance-not-preserved' }
    if (mode === 'ptc') return ptcBindingAdmitsSearchEntry(agent)
    const declared = stepDeclaresSearchEntry(step)
    if (declared === false) return { state: 'not-admitted', reason: 'step-not-declared' }
    return hostAdmissionForSearchEntry(agent)
  }
  const currentToolsGeneration = () => {
    try { return typeof config.toolsGeneration === 'function' ? config.toolsGeneration() : undefined } catch { return undefined }
  }
  const cachedViewIsCurrent = (cached) => {
    if (cached?.generation === undefined) return false
    const current = currentToolsGeneration()
    return current !== undefined && cached.generation === current
  }
  const viewFor = (agent, step, assemblyTools) => {
    try {
      // 模式必须先判：0.3 的候选集真值按 Native/PTC 分流（见 index.js 的 toolCandidatesFor）。
      const mode = modeOf(agent, step, assemblyTools)
      const admission = searchEntryAdmission(mode, agent, step)
      if (admission.state === 'not-admitted') {
        noteEntryUnavailable(admission.reason)
        return {
          mode,
          view: inertView({ entryUnavailable: true }),
          availableToolNames: new Set(),
          entryUnavailable: true,
          entryState: 'not-admitted',
          entryReason: admission.reason,
        }
      }
      if (admission.state === 'unknown') {
        // 读不到 ≠ 明确未准入：沿用已有视图但标记为不可读，限制同步据此保持现状。
        const cached = viewCache.get(agent)
        return {
          mode,
          view: cached?.view ?? inertView({ degraded: true }),
          availableToolNames: cached === undefined ? new Set() : new Set(cached.view.catalog.keys()),
          entryUnavailable: false,
          entryState: 'unknown',
          entryReason: admission.reason,
          viewUnavailable: true,
          viewFromCache: cached !== undefined,
          viewCacheCurrent: cachedViewIsCurrent(cached),
          viewReason: admission.reason,
        }
      }
      const candidates = candidateDefinitions(agent, step, mode)
      const cached = viewCache.get(agent)
      if (candidates.status !== 'ready') {
        if (cached !== undefined) {
          return {
            mode,
            view: cached.view,
            availableToolNames: new Set(cached.view.catalog.keys()),
            entryUnavailable: false,
            entryState: 'admitted',
            viewUnavailable: true,
            viewFromCache: true,
            viewCacheCurrent: cachedViewIsCurrent(cached),
            viewReason: candidates.reason ?? candidates.status,
          }
        }
        return {
          mode,
          view: inertView({ degraded: true }),
          availableToolNames: new Set(),
          entryUnavailable: false,
          entryState: 'admitted',
          viewUnavailable: true,
          viewFromCache: false,
          viewReason: candidates.reason ?? candidates.status,
        }
      }
      const all = candidates.definitions
      const definitions = all
      const schemas = definitions.map(schemaOf)
      // agent 一路带下去：项目族的加载策略、保护名单与老 defer 都按**这个会话所在项目**解析。
      // 全量候选只在「受管集为空」的报错路径上需要：用 O(N) 的 partitionSchemas 区分
      // 「真的没配按需」与「配了但本步不可见/仍在连接」，不再重复建一整份 BM25 索引。
      const revision = viewRevision(schemas, resolved, agent, undefined)
      let view = cached !== undefined && cached.revision === revision ? cached.view : undefined
      if (view === undefined) {
        view = { ...buildToolSearchView(schemas, resolved, agent), revision }
      }
      viewCache.set(agent, { revision, view, generation: currentToolsGeneration() })
      if (!projectionPort.pending) discovery.reconcile(agent, view.catalog, view.managed)
      if (view.managed.size === 0) {
        view.configuredDeferred = configuredDeferredFor(agent, all)
      }
      return {
        mode,
        view,
        availableToolNames: new Set(schemas.map((schema) => schema.name)),
        entryUnavailable: false,
        entryState: 'admitted',
        viewUnavailable: false,
      }
    } catch (error) {
      ctx.logger?.error?.(`mcp-manager: ToolSearch 视图不可用，本轮退回全量可见：${error?.message ?? error}`)
      return {
        mode: 'native',
        view: inertView({ degraded: true }),
        availableToolNames: new Set(),
        entryUnavailable: false,
        entryState: 'unknown',
        viewUnavailable: true,
        viewFromCache: false,
        viewReason: error?.message ?? String(error),
      }
    }
  }

  // 目录显示文本缓存（B11 修正）：视图只按 revision 缓存，目录文本还取决于 MCP 说明段与预算，
  // 所以必须给文本单独一个缓存，否则每次组装都要重算（735 工具 ~11ms）。
  // 目录与能力线索基于全量受管集：发现/淘汰不改缓存键（去掉 versionOf(state)），
  // 字节在整段会话里保持锁定。只留两个 slot，避免无界增长。
  // R13a：最近一次目录组装的体检数据（**全局一份**，见 catalogTextFor 里的理由）。
  let lastCatalogAssembly = null
  const promptSources = new WeakMap()
  const promptSourcesFor = (agent) => {
    let state = promptSources.get(agent)
    if (state === undefined) {
      state = { instructions: new Map(), version: 0 }
      promptSources.set(agent, state)
    }
    return state
  }
  // 同一 Agent 的异步原文观察按开始顺序编号；提交时旧序号不能覆盖已提交的新观察。
  // 说明缓存与引导保留状态共用一个提交点，避免两处各自判断“是否仍有效”。
  const promptObservations = new WeakMap()
  const beginPromptObservation = (agent) => {
    let record = promptObservations.get(agent)
    if (record === undefined) {
      record = { started: 0, committed: 0 }
      promptObservations.set(agent, record)
    }
    record.started += 1
    return record.started
  }
  // 「模型搜过什么」**不在这里**：它属于**会话**，从会话日志数（lib/context-report.js 的
  // foldToolSearchStats），按会话、带结果字符数、顺手就能回答"这个会话搜了几次"。
  // 这里曾有一份全局环形记录（R13b，20 条、只写不给模型看），展示搬去上下文页之后它就没有
  // 读者了；留着就是第二个"搜索记录"真相源，迟早与日志那份对不上。热路径上那次
  // `JSON.stringify(全部 schema)` 也跟着一起没了。
  const catalogCache = new WeakMap()
  const discoveryTextFor = (agent, view, sections) => {
    // Names and optional purpose hints share one scoped derivation and content identity.
    // 说明段被遮罩时组装文本为空，摘要改从“遮罩前的原文缓存”取；缓存变化也算内容身份，
    // 否则重连换了说明仍会命中旧摘要。
    const sources = promptSourcesFor(agent)
    const key = `${view.revision}:${instructionFingerprint(sections)}:${sources.version}:${resolved.maxCatalogChars ?? 'all'}`
    let cache = catalogCache.get(agent)
    if (cache === undefined) {
      cache = new Map()
      catalogCache.set(agent, cache)
    }
    let entry = cache.get(key)
    if (entry === undefined) {
      const catalog = view.catalog
      const assembledInstructions = instructionReader(sections)
      const instructionsOf = (server) => {
        const text = assembledInstructions(server)
        return text !== '' ? text : (sources.instructions.get(server) ?? '')
      }
      const named = catalogSectionText(catalog, resolved, {
        ownerOf: view.ownerOf,
        instructionsOf,
      })
      const cues = capabilityCues(catalog, groupCatalogByOwner(catalog, view.ownerOf), instructionsOf)
      entry = {
        texts: { catalog: named.text, capability: cues.text },
        facts: {
          revision: view.revision, listed: named.listed, truncated: named.truncated, total: named.total,
          chars: named.text.length, capabilityChars: cues.chars, capabilityCount: cues.count,
          discoveryChars: named.text.length + cues.chars, budget: resolved.maxCatalogChars ?? null,
        },
      }
      if (named.truncated > 0) {
        warnOnce(ctx, `catalogTruncated:${view.revision}`,
          `目录因 maxCatalogChars=${resolved.maxCatalogChars} 未列出 ${named.truncated} 个工具名`
          + `（被砍掉的名字模型不知道，不能用 select: 精确取，只能靠关键词碰）；想全列就调大它`)
      }
      cache.set(key, entry)
      if (cache.size > 2) cache.delete(cache.keys().next().value)
    }
    // The latest assembly facts must follow the text actually served, including cache hits.
    lastCatalogAssembly = { ...entry.facts, at: Date.now() }
    return entry.texts
  }

  // SDK 手册裁剪的取数缓存：全量绑定 schema（定义对象原样，不做深拷贝）按 revision 缓存。
  const sdkCache = new WeakMap()
  // 0.4 权威 SDK 原文里的单行签名，按 agent + revision/mode/runtime confinement 缓存。
  const sdkSignatures = new WeakMap()
  // 基础段缓存：按 (revision, mode, language, programFormat, toolName) 缓存全集原文与基础段文本，
  // 稳态直接跳过 render(schemas) / render(baseSchemas)。上限 32 条 FIFO 淘汰。
  const sdkBaseCache = new Map()
  // 单工具最终段正文缓存：按 (revision, mode, language, 实际 format, name) 缓存
  // renderDiscoveredSdkSection 结果；提取失败缓存 null。上限 512 条 FIFO 淘汰。
  const sdkDiscoveredCache = new Map()
  // 回退单段文本缓存：按 agent 隔离，键含 revision/mode/language/format/toolName/state.version，
  // 每个 agent 上限 16 条 FIFO 淘汰。用于拆段不受支持时的稳态零渲染。
  const sdkFallbackCache = new WeakMap()
  const sdkCacheScope = (view, mode, language, format) => (
    `${view.revision}\u0000${mode}\u0000${language ?? ''}\u0000${format ?? ''}`
  )
  const rememberBounded = (cache, key, value, limit) => {
    if (!cache.has(key) && cache.size >= limit) cache.delete(cache.keys().next().value)
    cache.set(key, value)
  }
  const renderDiscoveredCached = (view, mode, language, format, name, schema, hostSection) => {
    const key = `${sdkCacheScope(view, mode, language, format)}\u0000${name}`
      + (hostSection === undefined ? '' : `\u0000${hostSection}`)
    if (sdkDiscoveredCache.has(key)) return sdkDiscoveredCache.get(key)
    let text = null
    try {
      const single = hostSection ?? sdk.render([schema], format, language)
      if (typeof single === 'string') {
        const section = renderDiscoveredSdkSection(name, single)
        if (section !== undefined) text = section
      }
    } catch {
      text = null
    }
    rememberBounded(sdkDiscoveredCache, key, text, 512)
    return text
  }
  let notedSplitUnsupported = false
  const sdkSchemasFor = (agent, view, step, mode) => {
    const cached = sdkCache.get(agent)
    if (cached !== undefined && cached.revision === view.revision && cached.mode === mode) return cached.schemas
    let schemas
    try {
      // PTC 手册的渲染输入是**绑定**（root 绑定的全部注册），不是 `getAll()`：后者只返回声明（run_code）。
      // 候选集恰好就是"这个会话能看到的全部注册"，与 root 的绑定集合同源；若两者不一致，
      // 下面的前提自检会失败并退回原文（安全侧）。本步准入同样要守住：这本手册只描述
      // 这一步真正绑定的东西。
      const read = candidateDefinitions(agent, step, mode)
      if (read.status !== 'ready') return undefined
      schemas = read.definitions
        .filter((definition) => definition.name !== RUN_CODE_TOOL)
        .map((definition) => ({
          name: definition.name,
          description: definition.description,
          parameters: definition.parameters,
          output: definition.output?.schema,
        }))
    } catch (error) {
      schemas = undefined
      warnOnce(ctx, 'sdkSchemas', `读取绑定集合失败（本次不裁手册）：${error?.message ?? error}`)
    }
    sdkCache.set(agent, { revision: view.revision, mode, schemas })
    return schemas
  }

  /**
   * 裁/拆 `tools:sdk` 手册（PTC 下唯一真正省字的一处）。
   *
   * 四道门，顺序即正确性：
   * 1. 段存在且**文本非空**——native agent 的 step 下也可能有这段（文本为 ''）；
   * 2. `requireDiscovery` 为真（B12）——否则藏了签名却允许盲调 = 半失效；
   * 3. 有 `ptcRuntime`——`programFormat` 从它来，没有它就不可能有 PTC 会话；
   * 4. 渲染器就绪且能取到绑定集合（取不到一律放弃，绝不发一份少签名的手册）。
   *
   * 0.3（registry）：基础段只含非受管绑定（字节锁定）+ 每个已发现受管工具独立段；
   * 片段提取失败时记录 `SDK_SPLIT_UNSUPPORTED` 并回退单段 `trimSdkText`。
   * 0.2.2（definitions）：保持单段 `trimSdkText`（该代把全部 sections 拼成单一字符串）。
   * 整个函数在调用点包在 try/catch 里：任何异常都沿用宿主原文。
   * Note: Section-level append-only contract and per-tool SDK deltas — .agents/notes/implemented/2026-12-15-toolsearch-append-only-sections.md
   * @returns {{sections: object[], splitActive: boolean}} 段数组与是否走了拆段成功路径（失败时原样返回同一个引用）。
   */
  const trimSdkSections = async (snapshot, sections) => {
    const { agent, view, step, mode, state } = snapshot
    const section = (sections ?? []).find((entry) => entry?.name === SDK_SECTION_NAME)
    if (section === undefined || typeof section.text !== 'string' || section.text === '') {
      return { sections, splitActive: false }
    }
    const runtime = typeof ctx.get === 'function' ? ctx.get('ptcRuntime') : undefined
    if (runtime === undefined) return { sections, splitActive: false }
    const confine = runtime.sandboxMode !== undefined
    if (resolved.requireDiscovery !== true) {
      const schemas = sdkSchemasFor(agent, view, step, mode)
      if (schemas !== undefined) {
        const parsed = parseSectionedSdk(section.text, schemas)
        if (parsed !== undefined) {
          sdkSignatures.set(agent, { revision: view.revision, mode, confine, signatures: parsed.signatures })
        }
      }
      return { sections, splitActive: false }
    }
    await sdk.ready
    if (typeof sdk.render !== 'function') return { sections, splitActive: false }
    const schemas = sdkSchemasFor(agent, view, step, mode)
    if (schemas === undefined) {
      warnOnce(ctx, 'sdkSchemas:none', `取不到绑定集合：本次不裁 ${SDK_SECTION_NAME}`)
      return { sections, splitActive: false }
    }
    const programFormat = typeof runtime.programFormat === 'string' ? runtime.programFormat : undefined
    // 语言显式下发：0.2 同一份手册有 TS 与 Python 两套渲染器，0.3 只有 TS。
    // 在边界里按宿主真实语言选函数，业务层不假设语言。
    const language = typeof runtime.language === 'string' ? runtime.language : undefined
    const render = (list, format) => sdk.render(list, format, language)
    const managed = view.managed
    const discovered = state.discovered
    const hasManaged = managed.size > 0
    const isRegistryShape = true
    if (isRegistryShape) {
      const baseKey = `${sdkCacheScope(view, mode, language, programFormat)}\u0000${resolved.toolName}`
      const cachedBase = sdkBaseCache.get(baseKey)
      const rememberBase = (fullText, baseText) => {
        if (typeof fullText !== 'string') return
        const existing = sdkBaseCache.get(baseKey)
        if (existing !== undefined && existing.fullText === fullText && typeof existing.baseText === 'string') return
        rememberBounded(sdkBaseCache, baseKey, {
          fullText,
          baseText: typeof baseText === 'string' ? baseText : null,
        }, 32)
      }
      const split = splitSdkSections({
        hostText: section.text,
        schemas,
        managed,
        discovered,
        activeSections: snapshot.activeDynamicSections,
        render,
        programFormat,
        sdkOrder: section.order,
        toolName: resolved.toolName,
        requireDiscovery: resolved.requireDiscovery,
        cachedBase,
        renderDiscovered: (name, schema, hostSection) => (
          renderDiscoveredCached(view, mode, language, programFormat, name, schema, hostSection)
        ),
      })
      if (split.ok) {
        if (split.signatures instanceof Map) {
          sdkSignatures.set(agent, { revision: view.revision, mode, confine, signatures: split.signatures })
        }
        rememberBase(section.text, split.baseText)
        const replaced = split.baseText === section.text
          ? sections
          : sections.map((entry) => (entry === section ? { ...entry, text: split.baseText } : entry))
        return {
          sections: split.sections.length === 0 ? replaced : [...replaced, ...split.sections],
          splitActive: true,
        }
      }
      if (split.reason !== 'split-unsupported') {
        if (split.reason === 'premise-mismatch') rememberBase(split.fullText, split.baseText)
        if (split.reason !== 'no-drop') {
          warnOnce(ctx, `trim:${split.reason}`, `${SDK_SECTION_NAME} 本次未拆段（${split.reason}）：沿用宿主原文`)
        }
        return { sections, splitActive: false }
      }
      rememberBase(split.fullText, split.baseText)
      if (!notedSplitUnsupported) {
        notedSplitUnsupported = true
        noteDiagnostic({ code: 'SDK_SPLIT_UNSUPPORTED', message: `${SDK_SECTION_NAME} 单工具片段提取不受支持：回退单段裁剪` })
      }
      warnOnce(ctx, 'SDK_SPLIT_UNSUPPORTED', `${SDK_SECTION_NAME} 单工具片段提取不受支持：回退单段裁剪`)
    }
    // 0.2.2 或 0.3 片段提取失败的安全回退：单段手册保留非受管工具与已发现受管工具。
    const drop = hasManaged
      ? deferredOf(managed, discovered)
      : (schemas.some((entry) => entry?.name === resolved.toolName) ? new Set([resolved.toolName]) : new Set())
    let fallbackCache
    let fallbackKey
    if (isRegistryShape) {
      fallbackKey = `${sdkCacheScope(view, mode, language, programFormat)}\u0000${resolved.toolName}\u0000${state.version ?? 0}`
      fallbackCache = sdkFallbackCache.get(agent)
      const cachedText = fallbackCache?.get(fallbackKey)
      if (typeof cachedText === 'string') {
        return {
          sections: sections.map((entry) => (entry === section ? { ...entry, text: cachedText } : entry)),
          splitActive: false,
        }
      }
    }
    const result = trimSdkText({
      hostText: section.text,
      schemas,
      drop,
      render,
      programFormat,
      ...(isRegistryShape ? { cachedFullText: section.text } : {}),
    })
    if (!result.ok) {
      // `no-drop` 是正常情形（没有可裁的东西）；其余是"裁剪没发生"，记一次便于排查，
      // 但都**不抛错**——最坏 = 今天的净亏，不会更坏（B3）。
      if (result.reason !== 'no-drop') {
        warnOnce(ctx, `trim:${result.reason}`, `${SDK_SECTION_NAME} 本次未裁剪（${result.reason}）：沿用宿主原文`)
      }
      return { sections, splitActive: false }
    }
    if (isRegistryShape) {
      if (fallbackCache === undefined) {
        fallbackCache = new Map()
        sdkFallbackCache.set(agent, fallbackCache)
      }
      rememberBounded(fallbackCache, fallbackKey, result.text, 16)
    }
    return {
      sections: sections.map((entry) => (entry === section ? { ...entry, text: result.text } : entry)),
      splitActive: false,
    }
  }

  /**
   * `tool_search` 结果里的签名（C1）：参数类型 + 返回类型，用**宿主自己的** TS 渲染器生成。
   * 这样签名与手册里写的是同一种语言、同一套渲染规则，模型不用在两套写法之间翻译。
   *
   * 拿不到语言、或拿不到某工具的 `output.schema` 时返回 `undefined`（不给这个字段）：
   * 猜一个类型比不给更坏，而"没有返回类型"恰恰是 C1 要消除的半失效。
   * @returns {{of: (name: string) => string|undefined}|undefined}
   */
  const signatureSource = async (agent, view, step, mode) => {
    const runtime = typeof ctx.get === 'function' ? ctx.get('ptcRuntime') : undefined
    const language = runtime?.language
    const confine = runtime?.sandboxMode !== undefined
    if (typeof language !== 'string') return undefined
    await sdk.ready
    if (typeof sdk.typeOf !== 'function') return undefined
    const schemas = sdkSchemasFor(agent, view, step, mode)
    if (schemas === undefined) return undefined
    const byName = new Map(schemas.map((entry) => [entry.name, entry]))
    const cachedSignatures = sdkSignatures.get(agent)
    const hostSignatures = cachedSignatures !== undefined
      && cachedSignatures.revision === view.revision
      && cachedSignatures.mode === mode
      && cachedSignatures.confine === confine
      ? cachedSignatures.signatures
      : undefined
    // Remove only host layout newlines and their indentation. Quoted JSON keys/values escape
    // embedded newlines; spaces within a key or enum literal are part of the actual schema.
    const compact = (text) => String(text ?? '').replace(/\n[ \t]*/g, ' ')
    const typeText = (schema) => compact(sdk.typeOf(schema, language))
    return {
      of: (name) => {
        if (hostSignatures?.has(name)) {
          const signature = compact(hostSignatures.get(name))
          return `${sdkBinding(name)}${signature.startsWith('(') ? '' : ' '}${signature}`
        }
        if (confine) return undefined
        const entry = byName.get(name)
        if (entry === undefined || entry.output === undefined) return undefined
        const binding = `${sdkBinding(name)}(args: ${typeText(entry.parameters)})`
        // Python 会话沿用 0.2 就有的返回类型写法；0.3 只有 TS，这条分支在那边自然不触发。
        return language === 'python'
          ? `${binding} -> ${typeText(entry.output)}`
          : `${binding} => Promise<${typeText(entry.output)}>`
      },
    }
  }

  // 提示词每个面只带**它那个时刻需要的信息**，规则措辞只准有一份：
  // - 工具描述 = 决策（要不要调、调了得到什么）——常驻，所以不放规则，省每个请求的钱；
  // - query 参数 = 组成查询（怎么写才命中）——与描述在同一次请求里同时可见，是规则的**唯一**真源；
  // - 回执 = 调用后（模型唯一会读到"失败了"原文的时刻）——按确定结果分流，只引用匹配规则。
  // 内容全部有据：词元来自当前名称、描述和 schema，可用语言由每个来源自己决定；
  // ASCII 不是语言证据，词面匹配也不等于语义翻译。
  // 限定在**关键词形态**：`select:`/`+server` 不按词匹配，而这句话紧跟在三形态之后，不限定就是假话。
  // 说"按词不按义"而不是"字面"：`stem: true` 会把单复数归一，说"字面"仍然是过强的断言。
  const MATCH_RULE = 'For keyword queries, matching is lexical by word tokens, not semantic translation: a query hits only tokens found in a tool name, description or parameter names.'
  const TERM_RULE = 'Use action and object words copied from a relevant identifier or the source description; do not assume a particular human language.'
  // Note: PTC promises the binding, not a native declaration — .agents/notes/implemented/2026-11-23-toolsearch-recovery-and-ptc-receipts.md
  const NO_REPEAT = 'Do not search again for the same capability.'
  const NATIVE_SUCCESS = `All returned schemas are complete: call the tool directly by its exact name with arguments matching its parameters. ${NO_REPEAT}`
  const PTC_SUCCESS = `All returned schemas are complete: inside a ${RUN_CODE_TOOL} program, call the SDK binding by exact name, e.g. await ${sdkBinding('<exact name>')}(args), with arguments matching its parameters. ${NO_REPEAT}`
  const NATIVE_SUCCESS_OTHERS = `All other returned schemas are complete: call them directly by their exact name with arguments matching their parameters. ${NO_REPEAT}`
  const PTC_SUCCESS_OTHERS = `All other returned schemas are complete: inside a ${RUN_CODE_TOOL} program, call their SDK bindings by exact name, e.g. await ${sdkBinding('<exact name>')}(args), with arguments matching its parameters. ${NO_REPEAT}`
  const PARTIAL_SELECT_NOTE = 'The found:false entries were not found and still need valid exact names. Correct only those entries (copy a real name into select:, or switch to a capability search); do not repeat the requests that succeeded.'
  const AMBIGUOUS_SELECT_NOTE = 'A requested bare name matched multiple sources: full exact names distinguish distinct tools across matches and alsoMatching. Only entries in matches include loaded schemas. Compare source and schemas before choosing, then call only the chosen full exact name; do not drop its source prefix.'
  // 尾部候选说明：**只**在真有多出来的未加载名字时追加。说清它"没加载、调用会被拒、
  // 要 select: 才拿得到"——否则模型会把它当成"这些也能直接调"，而守卫会拒绝，自相矛盾。
  const ALSO_MATCHING_NOTE = ' "alsoMatching" names more tools that matched but were NOT loaded: their schemas are not loaded and calling one is refused — load one with "select:<exact name>" before using it.'
  // 零命中只证明当前目录的词面范围没命中，不证明能力不存在。回执要求换词、抄真实名或
  // browse 陌生来源，并明确不要重复同一查询。
  const ZERO_HIT_INSTRUCTION = `No tool in the current deferred catalog matched. ${MATCH_RULE} This does not prove the capability is absent. Retry once with different action and object words, an exact name copied from the catalog via "select:<name>", or mode="browse" for an unfamiliar source. Do not repeat the same query; if no fitting tool is found, report the gap instead of guessing.`
  // `select:` 落空和关键词落空是**两个病**：前者是"这个名字解析不到"，后者是"词不匹配"。
  // 共用一段话就会把前者诊成后者。而"名字解析不到"本身又有两个原因：写法不认（工具在）／根本没有这个工具。
  // 插件**分不出、也不该猜**（猜就要做模糊匹配，踩 R2），所以给两条**动作**而不是一个诊断：
  // 抄来的名字 ⇒ 那就是不存在，改按能力搜；自己拼的名字 ⇒ 逐字复制。两条都不需要知道是哪一种。
  const SELECT_MISS_INSTRUCTION = 'That exact name is not in the catalog. "select:" matches catalog names character for character — it does not search descriptions, and it does not guess near-misses. If the name came from the catalog or from a result, then no such tool exists: switch to a capability search (plain keywords, or "+<server> <words>"). Do not repeat the same name.'
  const EMPTY_SELECT_INSTRUCTION = '"select:" needs at least one exact name, for example "select:<name>" or "select:<name>,<name>". Copy names from the catalog or a previous result; empty items and commas alone are not names.'
  const FILTER_MISSING_TERMS_INSTRUCTION = 'The nonempty text after "+<server>" contains no searchable action or object words. Add real action/object words after the server filter, use a source-only "+<server>" to request tools from that source, or use mode="browse" with server="<exact server>" to inspect it without loading schemas. Do not repeat this query unchanged.'
  // 近名候选说明：与 ALSO_MATCHING_NOTE 同一条纪律（只读、未加载、不替模型选），
  // 但措辞独立——`select:` 落空是"名字解析不到"，不是"词不匹配"。
  const NEAR_MATCH_NOTE = ' "nearMatches" lists existing tools whose names share a word with a name you gave; they are not loaded either — copy one character for character into "select:" only if it is the tool you meant.'
  const hostPresentationOf = (agent, step) => {
    if (step === undefined) return undefined
    const presented = hostPresentedSteps.get(step)
    return presented?.agent === agent ? presented : undefined
  }

  // 从这里开始**获取宿主资源**：每一笔都登记进清理栈。任何一步失败都逆序释放，
  // 不让"装了一半"留在进程里（工具名被占、守卫还在拒、装饰器没摘）。
  const searchTool = {
    name: resolved.toolName,
    // 描述刻意不列服务器清单：那是活数据，会过期；活库存由目录 section 按组装承载（决策 9）。
    // 描述只讲调用决策，完整形态与词面规则由 query 参数承载，避免常驻重复。
    description: 'Find capabilities in the current host, plugin and MCP catalog. Search loads complete schemas for returned matches. Use browse to inspect actual purposes and argument names when a source is unfamiliar; browsing alone never loads or executes tools.',
    parameters: {
      type: 'object',
      properties: {
        mode: {
          type: 'string', enum: ['search', 'browse'],
          description: 'Omit for search and load. Browse inspects metadata only; use it to learn what an unfamiliar source offers.',
        },
        server: {
          type: 'string',
          description: 'Browse only: exact MCP server ID from a catalog group. Omit to include all servers and host/plugin tools.',
        },
        cursor: {
          type: 'string',
          description: 'Browse only: copy nextCursor to continue the same query/server in this scope. If stale, restart without a cursor.',
        },
        query: {
          type: 'string',
          // 三种形态**互斥**，必须这么写清楚：实测里模型把 `select:` 与 `+server` 混成
          // `select:browser take_screenshot`——形态列表写得像能组合，模型就会组合。
          // 名字那条用**正向动作**（Copy character-for-character）而不是禁令：模型不觉得自己
          // 在拼，它觉得在精确表达，所以"禁止拼接"打不中；"逐字复制"才是它认识的动作。
          // 末句给判据而非叮嘱：拼出来的名字就是不存在——这句比三条禁令更省字也更硬。
          description: `Required for search, optional for browse. Search picks exactly one form: (a) "select:<name>[,<name>...]" for copied exact names; (b) "+<server> <action> <object>" to require a server and search its tools; (c) plain action/object keywords. A nonempty select: needs real names, and text after +<server> needs searchable words. Browse treats query as plain filter words; use the separate server field for an exact owner filter. Copy names character-for-character. ${MATCH_RULE} ${TERM_RULE}`,
        },
        max_results: {
          type: 'integer',
          description: `Maximum complete schemas for keyword/+server queries (1-${resolved.maxResults}); defaults to ${resolved.maxResults}. Use 1 for one clear target. select: ignores this limit.`,
        },
      },
      anyOf: [
        { properties: { mode: { const: 'browse' } }, required: ['mode'] },
        { required: ['query'] },
      ],
      additionalProperties: false,
    },
    output: {
      schema: RESULT_SCHEMA,
      // 累积发现快照只进 meta，render 剥掉——否则每次搜索都把不断增长的发现表泄回提示词。
      render: (_args, value) => {
        const rendered = { ...value }
        delete rendered.discoverySnapshot
        return [{ type: 'text', text: JSON.stringify(rendered) }]
      },
      // 恢复种子走**宿主一等公民**的 meta（tool/result.meta），不是模型可读正文：
      // 正文可能被渲染器改写/截断，而 meta 是宿主为投影原样保存的事实。
      presentationMeta: (_args, value) => value.protocol === BROWSE_PROTOCOL
        ? { protocol: BROWSE_PROTOCOL }
        : { protocol: META_PROTOCOL_V3, discoverySnapshot: { orderedEntries: value.discoverySnapshot?.orderedEntries ?? [] } },
    },
    async execute(args, exec) {
      if (exec.agent === undefined) throw new Error(`${resolved.toolName} requires an agent-scoped execution`)
      if (hostPresentationOf(exec.agent, stepHandleOf(exec))?.searchObsolete) {
        throw new Error(`${resolved.toolName}: deferred tool loading is unavailable in this step (the host did not preserve ToolSearch guidance)`)
      }
      const operation = args.mode ?? 'search'
      if (operation !== 'search' && operation !== 'browse') throw new Error('mode must be search or browse')
      if (operation === 'search' && (args.cursor !== undefined || args.server !== undefined)) throw new Error('server and cursor are browse-only parameters; use +server in a search query')
      if (operation === 'search' && projectionPort.pending) await projectionPort.ready
      if (typeof config.refreshToolSearchEvidence === 'function') {
        try {
          config.refreshToolSearchEvidence(exec.agent)
        } catch (error) {
          warnOnce(ctx, 'refreshToolSearchEvidence', `刷新工具可见性证据失败：${error?.message ?? error}`)
        }
      }
      const { mode, view, entryUnavailable, entryReason, viewUnavailable, viewReason } = viewFor(exec.agent, stepHandleOf(exec))
      if (entryUnavailable) {
        throw new Error(`${resolved.toolName}: deferred tool loading is unavailable in this session (this Agent's host root does not admit ${resolved.toolName}; reason: ${entryReason ?? 'not-admitted'})`)
      }
      if (viewUnavailable) {
        throw new Error(`${resolved.toolName}: the current tool view is unavailable; no discovery was committed (reason: ${viewReason ?? 'unknown'})`)
      }
      // 没东西可搜 → **明确报错**（B13）。判据是 `managed = ∅`（一个延迟服务器都没有），
      // 不是 `D = ∅`（都发现了——再搜一次是合法的）。修复前这里是"空结果 + 指向一个不存在的
      // 目录段"（F10），那是最坏的一种反馈：模型看不出自己错在哪。
      if (view.managed.size === 0) {
        throw new Error(deferredUnavailableMessage({
          toolName: resolved.toolName,
          degraded: view.degraded === true,
          configuredDeferred: view.configuredDeferred,
        }))
      }
      let limit = resolved.maxResults
      if (args.max_results !== undefined) {
        if (!Number.isSafeInteger(args.max_results)
          || args.max_results < 1
          || args.max_results > resolved.maxResults) {
          throw new Error(`max_results must be an integer between 1 and ${resolved.maxResults}`)
        }
        limit = args.max_results
      }
      if (operation === 'browse') {
        let scopeIdentity = browseIdentities.get(exec.agent)
        if (scopeIdentity === undefined) { scopeIdentity = randomUUID(); browseIdentities.set(exec.agent, scopeIdentity) }
        return browseCatalog(view.catalog, {
          ownerOf: view.ownerOf, revision: view.revision, scopeIdentity,
          query: args.query, server: args.server, cursor: args.cursor,
          limit, stem: resolved.stem, toolName: resolved.toolName,
        })
      }
      if (typeof args.query !== 'string') {
        throw new Error('query must be a string for search mode; use mode="browse" when only inspecting a source')
      }
      const query = args.query.trim()
      if (query === '') {
        throw new Error('query must not be empty for search mode; use "select:<exact name>", action/object keywords, or mode="browse"')
      }
      // 解析**一次**、两处共用：搜索要按形态决定给不给尾部候选，回执分诊也要用 kind
      // （原实现为了"不打乱纯函数契约"解析两遍，代价很小，但既然本函数已经要它了，
      // 再解析一遍就是两处对同一个事实各写一次）。
      const parsed = parseQuery(query)
      const byExactName = parsed.kind === 'select'
      const exactResolution = byExactName && parsed.issue === undefined
        ? resolveExactQuery(view.catalog, parsed, view.ownerOf)
        : undefined
      // 关键词 / `+server` 形态多取一批尾部候选（只列名字、不加载）；`select:` 按名字取，
      // 没有"尾部"这个概念——它返回的就是请求的全部名字。
      // `filter-missing-terms` 也要先做一次精确名解析：后缀可能是真实工具名（如 `+alpha the`）。
      const analysable = parsed.issue === undefined || parsed.issue === 'filter-missing-terms'
      const analysed = analysable
        ? (byExactName
          ? exactResolution.matches
          : searchCatalog(view.catalog, query, limit + MORE_MATCH_LIMIT, resolved.stem, {
            ownerOf: view.ownerOf,
            parsed,
          }))
        : []
      // A keyword query equal to a complete public name or bare identifier identifies that
      // definition without semantic guessing. Load only those exact matches; the remaining
      // ranked hits stay as lightweight candidates, with the same total candidate window as
      // maxResults + MORE_MATCH_LIMIT. This reduces complete-schema cost without lowering
      // maxResults, truncating a schema, or requiring a second model round.
      const exactNameMatches = byExactName ? [] : analysed.filter((match) => match.found && match.exact !== undefined)
      const primaryMatches = exactNameMatches.length > 0 ? exactNameMatches : analysed
      const matches = byExactName ? analysed : primaryMatches.slice(0, limit)
      const ambiguousSelections = (() => {
        if (byExactName) return exactResolution?.ambiguous === true ? [parsed.raw] : []
        const owners = new Set(exactNameMatches.map((match) => view.ownerOf.get(match.name) ?? null))
        return exactNameMatches.length > 1 && owners.size > 1 ? [parsed.raw] : []
      })()
      const discoveredBefore = activeDiscovered(exec.agent, view)
      // 尾部候选：本次没加载、且**还没被发现过**的工具，只给名字与用途线索。
      // 剔除已发现的——把已加载的工具说成"schema 未加载"是自相矛盾；它们本来就在模型手里。
      const candidatePool = byExactName
        ? []
        : exactNameMatches.length > 0
          ? [
            ...exactNameMatches.slice(limit),
            ...analysed.filter((match) => match.found && match.exact === undefined),
          ]
          : analysed.slice(limit)
      const candidateLimit = Math.max(MORE_MATCH_LIMIT, limit + MORE_MATCH_LIMIT - matches.length)
      const returned = matches.filter((match) => match.found).map((match) => match.name)
      const returnedNames = new Set(returned)
      const alsoMatching = candidatePool
        .filter((match) => match.found && !discoveredBefore.has(match.name) && !returnedNames.has(match.name))
        .slice(0, candidateLimit)
        .map((match) => ({ name: match.name, purpose: descriptionPurpose(match.description) ?? null }))
      // `select:` 落空时的**只读**近名候选：只比对名字 token 重合（见 findNearToolNames），
      // 不加载、不进发现集、不占 maxDiscovered。名字对不上是"解析不到"，与关键词落空的
      // "词不匹配"是两种病——所以它只挂在 select 形态的落空结果上，不混进 alsoMatching。
      const nearMatches = byExactName
        ? matches
          .filter((match) => !match.found)
          .map((match) => ({
            requested: match.name,
            candidates: findNearToolNames(view.catalog, match.name, undefined, resolved.stem, { ownerOf: view.ownerOf })
              .filter((candidate) => !discoveredBefore.has(candidate.name) && !returnedNames.has(candidate.name))
              .map((candidate) => ({ name: candidate.name, purpose: descriptionPurpose(candidate.description) ?? null })),
          }))
          .filter((entry) => entry.candidates.length > 0)
        : []
      // 发现、承诺、淘汰与替换快照在状态层一次提交完成；尚未恢复的历史状态
      // 不允许被搜索覆盖（例如投影临时不可读时的零命中）。
      const returnedEntries = returned.map((name) => ({
        name,
        identity: view.catalog.get(name)?.identity,
      }))
      let committed
      try {
        committed = discovery.commit(exec.agent, returnedEntries, returned.length, {
          admitted: managedIdentitiesFor(view),
          step: stepHandleOf(exec),
        })
      } catch (error) {
        if (error?.code === 'DISCOVERY_RESTORE_PENDING') {
          throw new Error(`${resolved.toolName}: ${error.message}`)
        }
        throw error
      }
      const discoveredNow = committed.discoveredNow
      // 实际可调用集合变了就要把注册集合（native）/项目投射/CUA 指针对齐一次。保护项
      // 重新进入基础集合时 discoveredNow 可以为空，但其他工具可能因此退出活跃集合。
      if (committed.activeChanged) {
        let resynchronized = false
        if (typeof config.onDiscoveryCommitted === 'function') {
          try {
            config.onDiscoveryCommitted(exec.agent)
            resynchronized = true
          } catch (error) {
            warnOnce(ctx, 'onDiscoveryCommitted', `发现提交后对齐注册集合失败：${error?.message ?? error}`)
          }
        }
        if (!resynchronized) syncGuidanceSafely(exec.agent, stepHandleOf(exec))
      }
      // 快照来自这一次完整提交，不在 await 之后再读累计状态。
      const orderedEntries = committed.entries
      const discoveredCount = committed.size
      // C1：非 native 会话补"签名"（参数 + **返回类型**）。PTC 下模型是在程序里调用工具，
      // 手册给的正是这两样；只还参数就等于"比不延迟时更少"——那是半失效。
      // native 下不给：原生调用没有"返回类型"这个契约，加了是噪声。
      // 拿不到语言或拿不到 output.schema 就不给（退回现状），绝不猜。
      let signatures
      if (mode !== 'native') {
        try {
          signatures = await signatureSource(exec.agent, view, stepHandleOf(exec), mode)
        } catch (error) {
          noteDiagnostic({ code: 'SIGNATURE_RENDER_FAILED', message: error?.message ?? String(error) })
          warnOnce(ctx, 'signatureRender', `PTC 签名生成失败；本次仍返回完整 schema，但不附加签名：${error?.message ?? error}`)
        }
      }
      const signatureOf = (name) => {
        if (signatures === undefined) return undefined
        try {
          return signatures.of(name)
        } catch (error) {
          signatures = undefined
          noteDiagnostic({ code: 'SIGNATURE_RENDER_FAILED', message: error?.message ?? String(error) })
          warnOnce(ctx, 'signatureRender', `PTC 签名生成失败；本次仍返回完整 schema，但不附加签名：${error?.message ?? error}`)
          return undefined
        }
      }
      // 回执按确定事实分流：完整成功、部分命中、同名异源、空/无效查询、零命中与只读候选；
      // 只有对应状态成立时才追加说明，避免把成功项、缺失项和未加载项混成一句。
      const cuaGuidancePending = returned.some(isComputerUseToolName)
        && dshCuaIsActive()
        && !cuaGuidanceAdmitted(exec.agent, stepHandleOf(exec))
      const otherReturned = returned.filter((name) => !isComputerUseToolName(name))
      const successInstruction = cuaGuidancePending
        ? (otherReturned.length > 0
          ? (mode === 'ptc' ? PTC_SUCCESS_OTHERS : NATIVE_SUCCESS_OTHERS)
          : '')
        : (mode === 'ptc' ? PTC_SUCCESS : NATIVE_SUCCESS)
      const selectionNotes = [
        matches.some((match) => !match.found) ? PARTIAL_SELECT_NOTE : '',
        ambiguousSelections.length > 0 ? AMBIGUOUS_SELECT_NOTE : '',
      ].filter(Boolean)
      const baseInstruction = returned.length > 0
        ? [
          successInstruction,
          ...selectionNotes,
          alsoMatching.length > 0 ? ALSO_MATCHING_NOTE.trim() : '',
        ].filter(Boolean).join(' ')
        : parsed.issue === 'select-empty'
          ? EMPTY_SELECT_INSTRUCTION
          : parsed.issue === 'filter-missing-terms'
            ? FILTER_MISSING_TERMS_INSTRUCTION
            : byExactName
              ? SELECT_MISS_INSTRUCTION + (nearMatches.length > 0 ? NEAR_MATCH_NOTE : '')
              : ZERO_HIT_INSTRUCTION
      const instruction = returned.length > 0 && cuaGuidancePending
        ? (otherReturned.length > 0
          ? `${baseInstruction}\n\n${cuaGuidanceWaitMessage(mode)}`
          : [cuaGuidanceWaitMessage(mode), NO_REPEAT, ...selectionNotes].join(' '))
        : baseInstruction
      return {
        protocol: META_PROTOCOL_V3,
        query,
      // 刻意不带内部排序分数或精确命中标签；数组顺序和回执已经表达模型需要的事实。
      matches: matches.map((match) => {
        if (!match.found) return { name: match.name, found: false }
        const entry = { name: match.name, description: match.description, parameters: match.parameters }
        const signature = signatureOf(match.name)
        // 可选字段：老客户端/老协议不认它也照常工作（协议仍是 v1，只增不改）。
        if (signature !== undefined) entry.signature = signature
        return entry
      }),
      discoveredTools: discoveredNow,
      discoveredCount,
      catalogTools: view.catalog.size,
      // 只读尾部候选（可选字段）：不在 `matches` 里、不进发现集、不占 `maxDiscovered`。
      // 无候选时**整个字段不出现**——一个空数组会让模型以为是"候选列表是空的"这样一条事实。
      ...(alsoMatching.length > 0 ? { alsoMatching } : {}),
      // 只读近名候选（可选字段）：`select:` 落空时的抓手，同样不加载。
      ...(nearMatches.length > 0 ? { nearMatches } : {}),
      // v3 有序身份替换快照（旧 → 新）。顺序是 LRU 事实，身份用于逐项验证。
      discoverySnapshot: { orderedEntries },
      // 判据是"**真的找到了**"，不是"数组非空"：`select:` 未命中也会返回一条 found:false
      // 条目（协议要告诉模型这个名字不存在），`matches.length > 0` 会把这种情况判成成功，
      // 于是模型收到"schema 都齐了，直接调吧"——而它手里什么都没有。实测抓到的就是这个
      // （`select:browser take_screenshot` → matched: [] 却拿到成功回执）。
      // 分诊判据是**查询语法**（parseQuery 的 kind），不是对文本内容做启发式：确定事实，不是猜。
      instruction,
      }
    },
  }
  acquire(() => ctx.tools.register(searchTool))
  searchToolDefinition = searchTool

  const currentGuardDefinition = (agent, name, mode) => {
    if (mode === 'ptc') {
      const read = typeof ctx.tools?.getRegistration === 'function'
        ? ctx.tools.getRegistration.bind(ctx.tools)
        : typeof ctx.tools?.registered === 'function'
          ? ctx.tools.registered.bind(ctx.tools)
          : undefined
      if (read !== undefined) {
        try {
          const definition = read(name, agent)
          return definition === undefined ? { status: 'missing' } : { status: 'ready', definition }
        } catch {
          return { status: 'unavailable' }
        }
      }
    }
    if (typeof ctx.tools?.get === 'function') {
      try {
        const definition = ctx.tools.get(name, agent)
        return definition === undefined ? { status: 'missing' } : { status: 'ready', definition }
      } catch {
        return { status: 'unavailable' }
      }
    }
    return { status: 'unavailable' }
  }

  /**
   * Guard fallback when the full admitted view cannot be read. Policy still
   * classifies the requested name without a catalog read; only a current
   * definition can prove the persisted identity, and a managed definition
   * without that proof is denied until the view recovers.
   */
  const guardFactsWithoutView = (agent, name, mode) => {
    const current = currentGuardDefinition(agent, name, mode)
    let schema = { name }
    let verified = false
    if (current.status === 'ready') {
      try {
        schema = schemaOf(current.definition)
        verified = true
      } catch { /* malformed/unreadable definition is handled as unverified below */ }
    }
    let partition
    try {
      partition = partitionWithPolicy([schema], resolved, agent)
    } catch {
      return { managed: true, verified: false, identity: undefined }
    }
    if (!partition.managed.has(name)) return { managed: false, verified: false, identity: undefined }
    if (!verified) return { managed: true, verified: false, identity: undefined }
    return {
      managed: true,
      verified: true,
      identity: definitionIdentity(partition.managed.get(name), partition.ownerOf.get(name)),
    }
  }

  const admittedIdentities = new WeakMap()
  acquire(() => ctx.tools.guard((execution) => {
    if (execution.agent === undefined) return undefined
    const step = stepHandleOf(execution)
    const { mode, view, entryUnavailable, viewUnavailable, viewCacheCurrent } = viewFor(execution.agent, step)
    const discoveryReady = !projectionPort.pending
    let managed = view.managed
    let discovered = discoveryReady ? activeDiscovered(execution.agent, view) : undefined
    let currentIdentity
    if (viewUnavailable && viewCacheCurrent !== true) {
      const current = guardFactsWithoutView(execution.agent, execution.name, mode)
      if (!current.managed) {
        managed = new Set()
        discovered = new Set()
      } else {
        managed = new Set([execution.name])
        discovered = current.verified && discoveryReady
          && discovery.hasActiveIdentity(execution.agent, execution.name, current.identity)
          ? new Set([execution.name])
          : new Set()
        currentIdentity = current.identity
      }
    }
    const presented = hostPresentationOf(execution.agent, step)
    const cuaNeedsAdmission = isComputerUseToolName(execution.name)
      && dshCuaIsActive()
      && !cuaGuidanceAdmitted(execution.agent)
      && (presented?.cuaGuidanceOwned === true || presented?.completePersona === true)
    if (cuaNeedsAdmission) {
      if (presented?.completePersona === true) return CUA_GUIDANCE_PERSONA_BLOCKED
      if (entryUnavailable) return CUA_GUIDANCE_UNAVAILABLE
      const undiscovered = resolved.requireDiscovery
        && managed.has(execution.name)
        && !(discovered?.has(execution.name) === true)
      if (undiscovered) {
        return guardDecision(execution.name, { managed, discovered, mode }, resolved)
      }
      return cuaGuidanceWaitMessage(mode)
    }
    // 宿主没保留本插件的引导（独占提示词等）时，本步**不声称**延迟加载生效：
    // 搜索入口自己会拒绝，这里也放行（守卫不额外否决宿主已准入的调用）。
    if (hostPresentationOf(execution.agent, step)?.searchObsolete === true) return undefined
    // 只有终态（含明确降级）才能播种；同步 guard 不能等待，也不把暂时读不到当成已恢复。
    if (managed.size === 0) return undefined
    const denial = guardDecision(execution.name, { managed, discovered, mode }, resolved)
    if (denial !== undefined) return denial
    if (discovered?.has(execution.name) === true) {
      const identity = currentIdentity ?? view.catalog.get(execution.name)?.identity
      if (identity !== undefined) {
        discovery.admitCall(execution.agent, execution.name, identity)
        admittedIdentities.set(execution, identity)
      }
    }
    return undefined
  }))
  acquire(() => ctx.on('tools/result', (execution, result) => {
    if (execution?.agent === undefined) return
    const identity = admittedIdentities.get(execution)
    if (identity === undefined) return
    admittedIdentities.delete(execution)
    if (result?.isError === false) {
      discovery.recordSuccessfulUse(execution.agent, execution.name, identity)
    }
  }))

  // 引导段必须**注册**进宿主提示词：0.3 在 `assemble` 返回前就捕获用于提交的文本，
  // 事后改数组不进入 `systemUpdates`。独占提示词（complete 段）会把它丢掉——那时本步
  // 不声称延迟加载生效（见 present）。
  const guidanceSection = promptSection(GUIDANCE_SECTION_NAME,
    `Some tools are deferred, not disabled. When a task requires external facts, verification or an action that no loaded capability can supply, use ${resolved.toolName} with the needed action and object even if names are unfamiliar. Copy exact names character-for-character, and for one clear target request max_results=1. Use mode="browse" to inspect an unfamiliar source's purposes and argument names without loading schemas, then search or select a fitting tool. Metadata is non-exhaustive and is not permission to act. Existing skill/provider entries may activate other tools. Answer directly without tools when the supplied information is sufficient. Stop discovery once you have enough to act or answer; if targeted exploration finds no fitting capability, report the limitation instead of guessing or repeating the same query.`,
    GUIDANCE_SECTION_ORDER)
  {
    const systemPrompt = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined
    if (typeof systemPrompt?.section === 'function') acquire(() => systemPrompt.section(guidanceSection))
    else noteDiagnostic({ code: 'GUIDANCE_SECTION_UNAVAILABLE', message: 'ctx.systemPrompt.section() is unavailable: the model will not be told about deferred tools' })
  }

  /**
   * 同一次组装捕获的**一致快照**：策略视图 + 发现集 + 呈现模式 + 该步声明。
   *
   * 目录、SDK、守卫三处只读这一份——各自重算会读到不同版本的事实（例如策略在两次读之间
   * 被用户改了），那会让"目录说藏了、声明却没藏"，正是本功能最不该出现的自相矛盾。
   */
  // 活跃动态段的降级真值：仅在会话投影不可用时生效；投影就绪时严格只读投影状态。
  const fallbackActiveSections = new WeakMap()
  const activeSectionsFor = (agent) => {
    if (projectionPort.status().state === 'ready') {
      const saved = projectionPort.stateOf(agent.session)
      return Array.isArray(saved?.activeSections) ? saved.activeSections : []
    }
    return [...(fallbackActiveSections.get(agent) ?? [])]
  }
  const snapshotFor = (agent, step, assemblyTools) => {
    const { mode, view, availableToolNames, entryUnavailable, entryState, entryReason, viewUnavailable, viewReason } = viewFor(agent, step, assemblyTools)
    const state = discovery.presentationSnapshot(agent, managedIdentitiesFor(view))
    return {
      agent,
      scope: agent,
      step,
      mode,
      view,
      state,
      cuaGuidanceState: cuaGuidanceStateFor(agent).state,
      entryUnavailable,
      entryState: entryState ?? (entryUnavailable ? 'not-admitted' : 'admitted'),
      entryReason,
      viewUnavailable: viewUnavailable === true,
      viewReason,
      guidanceMissing: guidanceMissingAgents.has(agent),
      config: resolved,
      activeDynamicSections: activeSectionsFor(agent),
      availableToolNames,
    }
  }

  // The first-party CUA provider registers its prompt through `systemPrompt.section()` in an
  // Agent-keyed scope, and every MCP client does the same for its `mcp:<server>` instructions.
  // Registering an empty same-name section through the Agent's own `systemPrompt` service
  // targets exactly that scope without creating a second one (Cordis get binds the caller).
  // Neither consumer's text is copied or mutated; disposing the shadow restores the Host's
  // current original wording verbatim.
  // Note: CUA 先例 — .agents/notes/implemented/2026-12-18-cua-guidance-deferral.md
  // Note: MCP 说明按需 — .agents/notes/implemented/2026-12-20-mcp-instruction-deferral.md
  const dshCuaIsActive = () => {
    const provider = typeof ctx.get === 'function' ? ctx.get('computerUse') : undefined
    return provider?.providerName === 'dsh-cua'
  }
  function cuaGuidanceStateFor(agent) {
    if (!dshCuaIsActive()) return { state: 'inactive' }
    const session = agent?.session
    const result = typeof projectionPort.readStateOf === 'function'
      ? projectionPort.readStateOf(session)
      : { ok: false, reason: 'projection-read-unavailable' }
    if (result?.ok !== true) return { state: 'unknown', reason: result?.reason }
    const saved = result.value
    if (saved === undefined || saved === null) return { state: 'unknown', reason: 'projection-empty' }
    const loaded = Array.isArray(saved.activeSections) && saved.activeSections.includes(CUA_GUIDANCE_SECTION_NAME)
    return { state: loaded ? 'loaded' : 'pending' }
  }
  const cuaGuidanceAdmitted = (agent) => {
    if (!dshCuaIsActive()) return true
    const state = cuaGuidanceStateFor(agent).state
    return state === 'loaded'
  }

  const MAX_INSTRUCTION_SOURCES = 128
  /** 把一次已确认仍有效的组装观察写入说明缓存（只读 assembly）。 */
  const applyPromptSources = (state, agent, assembly, sample) => {
    const sections = Array.isArray(assembly?.sections) ? assembly.sections : undefined
    if (sections === undefined) return
    const seen = new Set()
    for (const section of sections) {
      if (!isMcpInstructionSection(section?.name)) continue
      const server = section.name.slice('mcp:'.length)
      seen.add(server)
      if (section.retire === true) {
        if (state.instructions.delete(server)) state.version += 1
        continue
      }
      if (typeof section.text !== 'string' || section.text.trim() === '') {
        // 采样上下文绑定采样那一刻的遮罩集合；普通请求按当前遮罩状态判断。
        const ownShadow = sample === undefined
          ? shadows.isShadowed(agent, section.name)
          : sample.has(section.name)
        if (!ownShadow && state.instructions.delete(server)) state.version += 1
        continue
      }
      // 每步组装都会看到同一份原文：只有真的变了才推进缓存版本，否则目录缓存每步失效。
      if (state.instructions.get(server) === section.text) continue
      state.instructions.delete(server)
      state.instructions.set(server, section.text)
      state.version += 1
      if (state.instructions.size > MAX_INSTRUCTION_SOURCES) {
        state.instructions.delete(state.instructions.keys().next().value)
      }
    }
    for (const server of [...state.instructions.keys()]) {
      if (seen.has(server)) continue
      state.instructions.delete(server)
      state.version += 1
    }
  }

  /** 说明缓存与引导保留状态的唯一提交入口；过期观察两项都不写。 */
  const commitPromptObservation = (agent, observation, {
    assembly, sample, preserved, suppressSearchEntry = false,
  }) => {
    const record = promptObservations.get(agent)
    if (record === undefined || observation <= record.committed) return false
    record.committed = observation
    applyPromptSources(promptSourcesFor(agent), agent, assembly, sample)
    recordGuidancePreservation(agent, preserved, suppressSearchEntry)
    return true
  }

  // 无提交、同 scope 的公开组装预检：在首次挂本插件限制之前识别 complete persona 等
  // 会由宿主丢弃引导段的最终形态。assemble 不接 session，因此不会播种投影或写会话。
  const preflightGuidancePreservation = async (agent, sample) => {
    const service = agentSystemPrompt(agent)
    if (typeof service?.assemble !== 'function') return
    const observation = beginPromptObservation(agent)
    try {
      const assembly = await service.assemble({
        scope: agent,
        ...(sample === undefined ? {} : { [PROMPT_SHADOW_SAMPLE]: sample }),
      })
      if (retired) return
      const preserved = Array.isArray(assembly?.sections)
        && assembly.sections.some((section) => section?.name === GUIDANCE_SECTION_NAME
          && typeof section.text === 'string' && section.text.trim() !== '')
      const completePersona = Array.isArray(assembly?.sections)
        && assembly.sections.some((section) => section?.complete === true)
      commitPromptObservation(agent, observation, {
        assembly,
        sample,
        preserved,
        suppressSearchEntry: completePersona
          && (suppressSearchEntryAgents.has(agent) || presentedSearchEntry(assembly)),
      })
    } catch (error) {
      noteDiagnostic({ code: 'GUIDANCE_PREFLIGHT_FAILED', message: error?.message ?? String(error) })
    }
  }

  // 一台服务器的说明被遮时，宿主若把 provider 的注册也释放了，最后一条同名注册（我们的空
  // section）会决定 retirement 文案；照抄 mcp-client 自己的原句，避免退化成通用措辞。
  const mcpInstructionRetired = (server) => `The earlier instructions supplied by MCP server ${JSON.stringify(server)} no longer apply.`

  /**
   * 本次组装该遮哪些段：CUA 与逐台服务器的 MCP 说明共用同一份策略/发现快照。
   * 取不到快照或投影未就绪时返回空计划——**揭示原文**，不猜。
   * @param {object|undefined} agent
   * @param {object} [step]
   * @returns {Map<string, {orderName: string, replacement?: string, retirement?: string}>}
   */
  const promptShadowPlan = (agent, step) => {
    const plan = new Map()
    if (agent === undefined) return plan
    if (projectionPort.status().state !== 'ready') return plan
    const snapshot = snapshotFor(agent, step)
    if (snapshot.entryUnavailable || snapshot.guidanceMissing || snapshot.viewUnavailable) return plan
    if (dshCuaIsActive() && snapshot.cuaGuidanceState === 'pending' && shouldDeferComputerUseGuidance(snapshot)) {
      plan.set(CUA_GUIDANCE_SECTION_NAME, { orderName: 'TOOL_COMPUTER_USE' })
    }
    for (const server of deferredInstructionServers(snapshot)) {
      const text = mcpInstructionRetired(server)
      plan.set(`mcp:${server}`, { orderName: 'MCP_SERVERS', replacement: text, retirement: text })
    }
    return plan
  }

  const shadows = createPromptShadowManager({
    ctx,
    acquire,
    noteDiagnostic,
    onChange: (agent) => {
      // 采样集合随本次预检上下文传递；遮罩可以立即同步重挂（CUA 等 provider 重注册后
      // 必须马上继续隐藏），但采样结果按采样那一刻的集合归因。
      const sample = shadows.beginSampling(agent)
      const observed = preflightGuidancePreservation(agent, sample)
      syncGuidanceSafely(agent)
      return observed.then(() => {
        if (!retired) syncGuidanceSafely(agent)
      })
    },
  })

  async function preflightThenSync(agent) {
    if (retired) return
    // 宿主提示词变化后先把新的 provider 原文抓进摘要缓存，再重算计划；
    // 同时在遮罩已存在时这一步也只读，不会改写 provider 的注册。
    const sample = shadows.beginSampling(agent)
    await preflightGuidancePreservation(agent, sample)
    if (!retired) syncGuidanceSafely(agent)
  }
  const syncGuidance = (agent, step) => {
    if (agent === undefined || agent === null) return
    shadows.sync(agent, promptShadowPlan(agent, step))
  }
  const syncGuidanceSafely = (agent, step) => {
    try {
      syncGuidance(agent, step)
    } catch (error) {
      // Prompt optimization must never veto Agent creation or a provider-owned registration.
      noteDiagnostic({ code: 'PROMPT_SHADOW_SYNC_FAILED', message: error?.message ?? String(error) })
      try { shadows.sync(agent, new Map()) } catch { /* 已尽力退回原文 */ }
    }
  }

  // Agent creation is serialized and awaited before the first request. Register after CUA
  // so every shadow is in place before the first system-prompt assembly.
  acquire(() => ctx.on('agent/created', async ({ agent }) => {
    if (retired) return
    const sample = shadows.beginSampling(agent)
    await preflightGuidancePreservation(agent, sample)
    if (!retired) syncGuidanceSafely(agent)
  }, { append: true }))
  // Reconcile live policy changes before later steps. The event's message decision remains
  // provider-owned; policy mutations also call this sync function from their commit path.
  acquire(() => ctx.on('agent/pre-step', (payload, next) => {
    if (retired) return next()
    syncGuidanceSafely(payload?.agent)
    return next()
  }, { append: true }))
  for (const agent of (typeof ctx.get === 'function' ? ctx.get('agents')?.list?.() ?? [] : [])) {
    void preflightThenSync(agent)
  }
  const notifyEntryAdmissionChanged = (agent) => {
    if (typeof config.onEntryAdmissionChanged !== 'function') return
    try { config.onEntryAdmissionChanged(agent) } catch (error) {
      warnOnce(ctx, 'entryAdmissionSync', `准入状态变化后对齐失败：${error?.message ?? error}`)
    }
  }

  const presentationHandlers = {
    catalogText: (snapshot, sections) => discoveryTextFor(
      snapshot.agent, snapshot.view, sections,
    ).catalog,
    capabilityText: (snapshot, sections) => discoveryTextFor(
      snapshot.agent, snapshot.view, sections,
    ).capability,
    // 手册只在 ptc 下裁（presentAssembly 已判过模式）；任何异常都沿用宿主原文——
    // 少裁一次是净亏，发一份错的手册是错误行为。
    trimSdk: async (snapshot, sections) => {
      try {
        return await trimSdkSections(snapshot, sections)
      } catch (error) {
        warnOnce(ctx, 'trim threw', `裁 ${SDK_SECTION_NAME} 时抛错，沿用宿主原文：${error?.message ?? error}`)
        return { sections, splitActive: false }
      }
    },
  }

  const loadObservations = new WeakMap()
  const loadStateReason = (snapshot) => {
    if (snapshot?.guidanceMissing === true) return 'guidance-not-preserved'
    if (snapshot?.entryUnavailable === true) return 'entry-unavailable'
    if (snapshot?.viewUnavailable === true) return 'view-unavailable'
    if (snapshot?.view?.degraded === true) return 'view-unavailable'
    if ((snapshot?.view?.managed?.size ?? 0) === 0) {
      return (snapshot?.view?.configuredDeferred ?? 0) > 0
        ? 'deferred-not-in-current-step'
        : 'disabled-or-empty'
    }
    return 'managed'
  }
  const observedSectionChars = (presented, name) => {
    const section = (presented?.sections ?? []).find((entry) => entry?.name === name)
    return typeof section?.text === 'string' ? section.text.length : null
  }
  const recordLoadObservation = (agent, step, snapshot, presented, reason) => {
    if (agent === undefined || agent === null) return
    const managed = snapshot?.view?.managed
    const discovered = snapshot?.state?.discovered
    const declared = stepShapeOf(step) === 'declarations' && Array.isArray(step.declarations)
      ? new Set(step.declarations.map((definition) => definition?.name).filter((name) => typeof name === 'string'))
      : null
    const native = snapshot?.mode === 'native'
    const deferred = snapshot === null || snapshot === undefined || managed === undefined || discovered === undefined
      ? null
      : deferredOf(managed, discovered)
    // 视图不可读或入口未准入时，依赖当前候选的计数与声明差集无法证明：报 null，不报 0 或旧值。
    const viewObserved = snapshot !== null && snapshot !== undefined
      && snapshot.entryUnavailable !== true
      && snapshot.viewUnavailable !== true
      && snapshot.view?.degraded !== true
    const entryState = snapshot === null || snapshot === undefined
      ? null
      : snapshot.entryState ?? (snapshot.entryUnavailable === true ? 'not-admitted' : 'admitted')
    loadObservations.set(agent, {
      step,
      observedAt: Date.now(),
      reason,
      mode: snapshot?.mode ?? null,
      runtimeGeneration: host.generation,
      runtimeInstance,
      projection: projectionPort.status().state,
      entryAvailable: entryState === 'admitted' ? true : entryState === 'unknown' || entryState === null ? null : false,
      entryReason: snapshot?.entryReason ?? null,
      availableToolCount: viewObserved ? snapshot.availableToolNames?.size ?? null : null,
      managedCount: viewObserved ? managed?.size ?? null : null,
      discoveredCount: viewObserved ? discovered?.size ?? null : null,
      deferredCount: viewObserved && deferred !== null ? deferred.size : null,
      declarationsObserved: declared !== null,
      declaredDeferredCount: viewObserved && declared !== null && native && deferred !== null
        ? [...deferred].filter((name) => declared.has(name)).length
        : null,
      declaredDiscoveredCount: viewObserved && declared !== null && native && managed !== undefined && discovered !== undefined
        ? [...managed.keys()].filter((name) => discovered.has(name) && declared.has(name)).length
        : null,
      catalogChars: observedSectionChars(presented, CATALOG_SECTION_NAME),
      capabilityChars: observedSectionChars(presented, 'tool-search:capabilities'),
    })
  }
  const loadStateFor = (agent, step) => {
    const runtimeStatus = {
      generation: host.generation,
      instance: runtimeInstance,
      retired,
    }
    const saved = agent !== null && typeof agent === 'object' ? loadObservations.get(agent) : undefined
    if (saved === undefined) {
      return {
        state: 'unobserved',
        runtime: runtimeStatus,
        projection: projectionPort.status().state,
        stepMatches: null,
      }
    }
    return {
      state: saved.reason,
      observedAt: saved.observedAt,
      runtime: { ...runtimeStatus, generation: saved.runtimeGeneration },
      projection: saved.projection,
      stepMatches: step === undefined ? null : saved.step === step,
      mode: saved.mode,
      entry: { available: saved.entryAvailable, reason: saved.entryReason },
      counts: {
        available: saved.availableToolCount,
        managed: saved.managedCount,
        discovered: saved.discoveredCount,
        deferred: saved.deferredCount,
      },
      actualDeclarations: {
        observed: saved.declarationsObserved,
        deferredVisibleCount: saved.declaredDeferredCount,
        discoveredVisibleCount: saved.declaredDiscoveredCount,
      },
      promptSections: {
        catalogChars: saved.catalogChars,
        capabilityChars: saved.capabilityChars,
      },
    }
  }

  let recordedMissingGuidance = false

  /**
   * 呈现端口的唯一入口（0.3：`system-prompt/assemble` waterfall）。
   *
   * 只处理 sections：工具声明由注册集合（native）或标准 root（ptc）决定，waterfall 改不动
   * （W0 E4）。宿主没保留引导段时**不加任何段**——那是独占提示词，不是我们能补充的场合。
   */
  const present = async (assembly, context) => {
    const agent = context?.agent
    if (agent === undefined) return assembly
    // 步骤句柄：0.3 是 `toolStep`，0.2 是 `toolSet`（见 host-step.js）。
    const step = stepHandleOf(context)
    const sections = Array.isArray(assembly?.sections) ? assembly.sections : undefined
    if (sections === undefined) {
      noteDiagnostic({ code: 'ASSEMBLY_WITHOUT_SECTIONS' })
      return assembly
    }
    const observation = beginPromptObservation(agent)
    const completePersona = sections.some((section) => section?.complete === true)
    const cuaGuidanceVisible = !completePersona && sections.some((section) => section?.name === CUA_GUIDANCE_SECTION_NAME
      && typeof section.text === 'string' && section.text.trim() !== '')
    const cuaGuidanceOwned = !completePersona && !cuaGuidanceVisible
      && shadows.isShadowed(agent, CUA_GUIDANCE_SECTION_NAME)
    const searchGuidancePreserved = !completePersona
      && sections.some((section) => section?.name === GUIDANCE_SECTION_NAME && section.text === guidanceSection.text)
    commitPromptObservation(agent, observation, {
      assembly,
      sample: context?.[PROMPT_SHADOW_SAMPLE],
      preserved: searchGuidancePreserved,
      suppressSearchEntry: completePersona
        && (suppressSearchEntryAgents.has(agent) || presentedSearchEntry(assembly, step)),
    })
    if (!searchGuidancePreserved) {
      lastCatalogAssembly = null
      if (!recordedMissingGuidance) {
        noteDiagnostic({ code: 'PRESENTATION_GUIDANCE_NOT_PRESERVED', message: 'the host did not preserve ToolSearch guidance; this step keeps the host presentation' })
        recordedMissingGuidance = true
      }
      if (step !== undefined) hostPresentedSteps.set(step, { agent, searchObsolete: true, cuaGuidanceVisible, completePersona, cuaGuidanceOwned })
      recordLoadObservation(agent, step, null, null,
        completePersona ? 'host-exclusive-guidance' : 'guidance-not-preserved')
      return assembly
    }
    if (projectionPort.pending) await projectionPort.ready
    const snapshot = snapshotFor(agent, step, assembly?.tools)
    if (step !== undefined) hostPresentedSteps.set(step, { agent, searchObsolete: false, cuaGuidanceVisible, completePersona, cuaGuidanceOwned })
    const observedReason = loadStateReason(snapshot)
    recordLoadObservation(agent, step, snapshot, null, observedReason)
    if (snapshot.viewUnavailable) return assembly
    const presented = await presentAssembly(assembly, snapshot, presentationHandlers, {
      guidanceSection: GUIDANCE_SECTION_NAME,
      catalogSection: CATALOG_SECTION_NAME,
      capabilitySection: 'tool-search:capabilities',
      catalogOrder: CATALOG_SECTION_ORDER,
      capabilityOrder: CAPABILITY_SECTION_ORDER,
      declarationMask: false,
      onDiagnostic: noteDiagnostic,
    })
    recordLoadObservation(agent, step, snapshot, presented, observedReason)
    // 投影不可用时用本步实际输出的非空受管动态段同步降级集合（投影就绪时不双写）。
    if (projectionPort.status().state !== 'ready') {
      const active = new Set()
      for (const section of presented?.sections ?? []) {
        if (isManagedDynamicSection(section?.name) && typeof section.text === 'string' && section.text.trim() !== '') {
          active.add(section.name)
        }
      }
      fallbackActiveSections.set(agent, active)
    }
    return presented
  }

  let presentationPort
  acquire(() => {
    presentationPort = installPresentationPort(ctx, present, { onDiagnostic: noteDiagnostic, shape: host.shape })
    return presentationPort.dispose
  })


  /**
   * 能力状态：面板与 RPC 读这一份，而不是"supported: true"一个布尔。
   * 每一项都分开报（声明 / PTC 手册 / 签名 / 恢复），并且**只在真的成立时**写 ready。
   */
  const capabilities = () => {
    const portStatus = presentationPort.status()
    const runtime = typeof ctx.get === 'function' ? ctx.get('ptcRuntime') : undefined
    const sdkStatus = sdk.status()
    return {
      // 代次来自装配期的真实判定（能力），不写死字面量：写死就等于在另一代上撒谎。
      generation: host.generation,
      toolsShape: host.shape,
      toolName: resolved.toolName,
      presentation: {
        state: portStatus.attached ? 'ready' : 'failed',
        kind: portStatus.kind,
        // 文本/目录段能接上 ≠ 能把未发现的 native 工具藏掉（0.2.2 改 waterfall 的 tools 无效）。
        // 分开报：面板据此决定能不能显示"延迟加载已生效"。
        nativeHiding: nativeHidingOf(host.shape),
      },
      // native 的"声明"= 注册集合：投影层按 isVisibleFor() 决定注册哪些工具。
      nativeDeclaration: {
        state: portStatus.attached ? 'ready' : 'failed',
        reason: portStatus.attached ? undefined : 'the presentation port is not attached to the host assembly',
      },
      ptcSdk: {
        state: runtime === undefined
          ? 'unsupported'
          : (sdkStatus.state === 'ready' ? (resolved.requireDiscovery ? 'ready' : 'disabled') : sdkStatus.state),
        reason: runtime === undefined ? 'ctx.ptcRuntime is absent: this deployment has no PTC sessions' : sdkStatus.reason,
        source: sdkStatus.source,
      },
      signatures: {
        state: typeof runtime?.language === 'string' ? 'ready' : 'unsupported',
        reason: typeof runtime?.language === 'string' ? undefined : 'the PTC runtime does not expose a program language',
      },
      restore: restoreStatus(),
      diagnostics: [...diagnostics],
    }
  }

  /**
   * 恢复能力：投影可用时按它的真实就绪状态报；不可用时运行期仍能搜索，但重建后
   * 无法恢复发现权限。绝不把"有目录但恢复不了"写成 ready。
   */
  function restoreStatus() {
    const { state, reason, legacy } = projectionPort.status()
    if (state === 'ready') return { state, legacy }
    if (state === 'unavailable' || state === 'failed') {
      return {
        state: state === 'unavailable' ? 'degraded' : state,
        reason: `${reason}; name-only session messages cannot prove definition identity; reload needs a projection`,
      }
    }
    return { state, reason }
  }

  /**
   * 某个工具此刻是否应当对某个 agent **注册可见**（native 的声明 = 注册集合）。
   *
   * PTC 下恒为 true：绑定必须留在步骤快照里，隐藏只发生在 SDK 文本上（W0 E6）。
   * 读取失败一律 fail-open（返回 true）——优化不能变成"工具消失"。
   * @param {object} agent 目标会话
   * @param {string} name 工具名
   * @returns {boolean}
   */
  const isVisibleFor = (agent, name) => {
    try {
      // 恢复种子未就绪时不读发现状态（否则会把临时空种子固化进会话），同步调用按 fail-open 处理；
      // 就绪后 onProjectionReady 会触发一次对齐。
      if (projectionPort.pending) return true
      const { mode, view } = viewFor(agent)
      if (mode !== 'native') return true
      if (!view.managed.has(name)) return true
      return activeDiscovered(agent, view).has(name)
    } catch {
      return true
    }
  }
  /**
   * 给 0.3 Native 的 restrict 同步提供的只读事实：模式 + 本插件策略判为「受管且未发现」的工具名。
   * 投影未就绪时返回 undefined（暂不同步，避免把空发现集当成权威）；PTC 返回空集，调用方据此
   * 释放任何本插件挂上的 restrict。读不到任何视图时返回 undefined，保持现状直到下一轮对齐。
   */
  const nativeDeferralFor = (agent) => {
    try {
      if (projectionPort.pending) return { status: 'waiting', reason: 'projection-pending', observed: false }
      const { mode, view, entryUnavailable, entryReason, viewUnavailable, viewReason } = viewFor(agent)
      if (mode === 'native' && suppressSearchEntryAgents.has(agent)) {
        return {
          status: 'entry-suppressed',
          mode,
          deferred: new Set(),
          entryUnavailable: true,
          suppressToolName: resolved.toolName,
          observed: true,
        }
      }
      if (viewUnavailable) return { status: 'unavailable', mode, reason: viewReason ?? 'view-unavailable', observed: false }
      if (mode !== 'native') return { status: 'ready', mode, deferred: new Set(), observed: true }
      if (entryUnavailable) return {
        status: 'entry-unavailable',
        mode,
        deferred: new Set(),
        entryUnavailable: true,
        entryReason,
        observed: true,
      }
      return {
        status: 'ready',
        mode,
        deferred: deferredOf(view.managed, activeDiscovered(agent, view)),
        observed: true,
      }
    } catch {
      return undefined
    }
  }

  const runtime = Object.assign(cleanup, {
    // `ready` 保持"发现集投影安装结果"的原语义（调用方读它的 state）；
    // SDK 渲染器在真正用到的地方各自 await。
    ready: projectionPort.ready,
    status: capabilities,
    generation: host.generation,
    catalog: () => lastCatalogAssembly,
    isVisibleFor,
    nativeDeferralFor,
    loadStateFor,
    syncCuaGuidanceFor: (agent) => syncGuidanceSafely(agent),
  })
  // Object.assign 会立即求值 getter；注册实际名称必须保留活动期语义，dispose 一开始即为 null。
  Object.defineProperty(runtime, 'toolName', {
    enumerable: true,
    configurable: false,
    get() { return retired ? null : resolved.toolName },
  })
  return runtime
}
