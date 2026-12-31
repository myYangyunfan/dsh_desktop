// 组装呈现端口：**一次组装只做一件事**——把「宿主已经组装好的 assembly」按同一份
// 策略/发现快照投影成模型可见的形状。
//
// 为什么单独一层（而不是继续写在 runtime 的 assemble 处理器里）：
//   - 两代宿主的接入点不同（0.3 用 `system-prompt/assemble` waterfall，但声明由注册集合/
//     root 决定、不在这里改；0.2.2 的 waterfall 载荷没有 tools，宿主在 waterfall 之后才把
//     provider-owned 声明贴回最终 assembly，所以接入点是 `assemble` 返回值上的装饰），
//     但**投影规则完全相同**。规则写两份必然漂移，而漂移的后果是
//     "目录说藏了、声明没藏"——用户看到的是自相矛盾的功能。
//   - 校验需要能测：这里全部输入来自入参（assembly + snapshot），没有任何宿主探测。
//
// 不变量（对应 SOLUTION §2.1/§4.1）：
//   - V = A − (M − D)：只摘「策略选为延迟、且本 agent 还没发现」的工具；其余原样保留。
//   - 声明、SDK 手册、目录段、引导段**用同一个 snapshot**（同一份 view + 同一份发现集）。
//   - 没东西可做时返回**原 assembly 引用**：零干预是能被外部观察到的（宿主按引用判变化）。
// Note: Section-level append-only presentation contract — .agents/notes/implemented/2026-12-15-toolsearch-append-only-sections.md

import { withdrawStaleDiscoveredSdkSections } from './tool-search-sdk.js'
import { isComputerUseToolName } from './tool-search-state.js'

/** 本次要展示的延迟集：D = 已发现的，M = 策略选中的延迟集。 */

/**
 * @typedef {object} PresentationSnapshot
 * @property {'native'|'ptc'} mode - 本次组装的呈现模式。
 * @property {{managed: Map<string, object>, catalog: Map<string, object>, revision?: number, degraded?: boolean}} view - 策略视图。
 * @property {{discovered: Map<string, number>}} state - 本 agent 的运行期发现集（不含 CUA 准入状态）。
 * @property {'loaded'|'pending'|'unknown'|'inactive'} [cuaGuidanceState] - 从会话投影实时读取的 CUA 完整说明准入状态；未知不等于未加载。
 * @property {{toolName: string, requireDiscovery?: boolean}} config - 参与呈现的运行参数。
 * @property {object} [agent] - 快照所属 agent（只用于诊断，不参与决策）。
 * @property {object} [toolSet] - 本步准入（SDK 取数用）。
 * @property {Iterable<string>} [activeDynamicSections] - 会话已提交且仍 active 的受管动态段名（显式撤回真值）。
 * @property {Iterable<string>} [availableToolNames] - 当前步骤仍存在的工具名集合（撤回原因判定用）。
 * @property {object[]} [assemblyTools] - 当前组装可见的工具列表（缺少 availableToolNames 时的回退来源）。
 */

/**
 * @typedef {object} PresentationHandlers
 * @property {(snapshot: PresentationSnapshot, sections: object[]) => string} catalogText
 *   目录段正文。缓存与预算都在实现侧（runtime），这里只要求它只用 snapshot。
 * @property {(snapshot: PresentationSnapshot, sections: object[]) => string} [capabilityText]
 *   能力元数据线索，与目录共享同一快照，不加载或承诺工具。
 * @property {(snapshot: PresentationSnapshot, sections: object[]) => Promise<object[]|{sections: object[], splitActive?: boolean}>} [trimSdk]
 *   按快照裁 `tools:sdk` 段。失败时**必须**返回原 sections（不许丢手册）。
 */

/**
 * `D = managed − discovered`：还没被发现的受管工具。
 * 它仍是声明遮罩、native 可见性与 SDK 单段回退的集合；呈现基线（引导/目录/线索）
 * 已改由 `managed.size > 0` 决定，不再随发现集变化。
 * @param {Map<string, object>} managed - 策略选为延迟的工具。
 * @param {Set<string>|Map<string, number>} discovered - 已发现集。
 * @returns {Set<string>}
 */
export function deferredOf(managed, discovered) {
  const deferred = new Set()
  for (const name of managed.keys()) {
    if (!discovered.has(name)) deferred.add(name)
  }
  return deferred
}

/**
 * 只摘「受管且未发现」的工具。刻意用黑名单而不是"稳定集白名单"：
 * assembly 里可能有非本注册表来源的工具（其他插件的 provider），白名单会把它们误删。
 * @param {{name: string}[]|undefined} tools - assembly.tools。
 * @param {Set<string>|Map<string, object>} managed - 受管工具名集。
 * @param {Set<string>|Map<string, number>} discovered - 已发现集。
 * @returns {{name: string}[]}
 */
export function visibleTools(tools, managed, discovered) {
  return (tools ?? []).filter((tool) => !managed.has(tool.name) || discovered.has(tool.name))
}

/**
 * 清空静态引导段（没有延迟工具时它是假话）。返回新对象；段里没有它时原样返回。
 * @param {object[]} sections
 * @param {string} name - 引导段名。
 * @returns {object[]}
 */
export function maskSection(sections, name) {
  if (!(sections ?? []).some((section) => section?.name === name)) return sections
  return sections.map((section) => (section?.name === name ? { ...section, text: '' } : section))
}

/** 非空段恢复时静默对齐，避免宿主插入默认的 "The following replaces..." 提示。 */
function withSilentReplacement(sections, name) {
  if (!(sections ?? []).some((section) => section?.name === name && section.replacement === undefined)) return sections
  return sections.map((section) => (
    section?.name === name && section.replacement === undefined
      ? { ...section, replacement: '' }
      : section
  ))
}

/** 撤回原因判定用的可用工具名集合：优先快照显式注入，否则从已知集合回退。 */
function availableNamesOf(snapshot, managed) {
  if (snapshot.availableToolNames !== undefined) return snapshot.availableToolNames
  const names = new Set(managed.keys())
  for (const tool of snapshot.assemblyTools ?? []) {
    if (typeof tool?.name === 'string') names.add(tool.name)
  }
  for (const name of snapshot.view?.catalog?.keys?.() ?? []) names.add(name)
  return names
}

/**
 * Hide the built-in CUA section only when the Session projection proves its full
 * guidance has not been admitted yet and every CUA entry point in this Agent's
 * current tool set is deferred and undiscovered. Once admitted, keep it for the
 * rest of the Session instead of re-injecting it after an LRU eviction. Unknown
 * projection state is never treated as unloaded. The caller additionally
 * verifies that DSH's `dsh-cua` provider owns the section before installing the
 * scoped override.
 * @param {PresentationSnapshot} snapshot
 * @returns {boolean}
 */
export function shouldDeferComputerUseGuidance(snapshot) {
  if (snapshot?.config?.requireDiscovery !== true || snapshot?.cuaGuidanceState !== 'pending') return false
  const available = snapshot.availableToolNames
  const managed = snapshot.view?.managed
  const discovered = snapshot.state?.discovered
  if (available === undefined || typeof managed?.has !== 'function' || typeof discovered?.has !== 'function') return false
  const cuaNames = [...available].filter(isComputerUseToolName)
  return cuaNames.length > 0 && cuaNames.every((name) => managed.has(name) && !discovered.has(name))
}

/**
 * 哪些 MCP 服务器的 `mcp:<server>` 说明段可以跟随工具一起按需：**只有**当这台服务器
 * 当前可见的每一个入口都已被 ToolSearch 选中延迟、且都还没被发现时才遮。
 *
 * 判据刻意保守（对应 issue #37 的“保留原行为”要求）：
 *   1. 只知道这台服务器的一部分工具（归属歧义）→ 不遮；
 *   2. 只要有一个常驻工具 → 不遮（工具常驻说明说明也该常驻）；
 *   3. 已经发现过任何一个工具 → 不遮；
 *   4. 会话投影里已经准入过这段说明 → 不再遮（单调；LRU 淘汰不反口，避免重复追加）；
 *   5. requireDiscovery 关闭、或策略视图不可用时 → 不遮。
 *
 * 与 CUA 的 `shouldDeferComputerUseGuidance` 是一条同族规则，但 MCP 说明是**按服务器**
 * 分别判断的：同一会话里一台服务器可以遮、另一台保留。
 *
 * 为什么没有“服务器带 resources 就保留说明”这一条：宿主 `mcp-resource-servers` 段列出的是
 * **所有已注册 provider 的服务器名**（mcp-client 对每条连接无条件注册 `connection.resources`），
 * 并不区分该服务器有没有 resources 能力；把它当例外信号会让这条规则在真实宿主上永不生效。
 * 想让某台服务器的说明常驻，用既有的服务器/工具加载策略把它设为常驻即可——不新增第二条轴。
 *
 * @param {PresentationSnapshot} snapshot
 * @returns {string[]} 可以遮说明的服务器名（已排序，便于测试与稳定输出）。
 */
export function deferredInstructionServers(snapshot) {
  if (snapshot?.config?.requireDiscovery !== true) return []
  const available = snapshot.availableToolNames
  const view = snapshot.view
  const managed = view?.managed
  const ownerOf = view?.ownerOf
  const discovered = snapshot.state?.discovered
  if (!(available instanceof Set) || typeof managed?.has !== 'function' || typeof ownerOf?.get !== 'function'
    || typeof discovered?.has !== 'function' || typeof view?.managedByServer?.get !== 'function') return []
  const admitted = new Set(snapshot.activeDynamicSections ?? [])
  const servers = []
  for (const server of view.managedByServer.keys()) {
    if (typeof server !== 'string' || server === '') continue
    if (admitted.has(`mcp:${server}`)) continue
    const prefix = `mcp__${server}__`
    let seen = 0
    let deferable = true
    for (const name of available) {
      if (typeof name !== 'string' || !name.startsWith(prefix)) continue
      seen += 1
      // 归属歧义（例如另一个服务器名是本名的前缀）时不猜：保留原行为。
      if (ownerOf.get(name) !== server || !managed.has(name) || discovered.has(name)) {
        deferable = false
        break
      }
    }
    if (seen > 0 && deferable) servers.push(server)
  }
  return servers.sort()
}

/**
 * 把一次组装投影成模型可见的**提示词**形状。
 *
 * 顺序即正确性：
 * 1. 宿主没给 sections 数组 → 原样放行并报诊断；
 * 2. 唯一激活判据 `hasManaged = managed.size > 0`：
 *    - 真：保留引导段，按全量受管集追加能力线索 + 目录段；
 *    - 假：清空引导段，并对曾 active 的目录/能力线索发一次显式空文本撤回；
 * 3. （PTC）按完整快照裁/拆 SDK 手册。
 *
 * 工具声明只在**声明由 assembly 承载**的代次上摘（`options.declarationMask`）：
 * - 0.2.2：宿主的 provider 把声明贴进 assemble 的返回值，摘这里才真的让模型看不见；
 * - 0.3：声明由注册集合（native）或标准 PTC root（ptc）决定，改 assembly.tools 无声无效，
 *   所以这里不碰（native 隐藏由注册集合负责）。
 *
 * @param {object} assembly - 宿主组装结果（0.3 无 `tools`；0.2 有）。
 * @param {PresentationSnapshot} snapshot - 同次组装的策略/发现快照。
 * @param {PresentationHandlers} handlers - 目录正文与 SDK 裁剪。
 * @param {{guidanceSection: string, catalogSection: string, capabilitySection?: string, catalogOrder?: number, capabilityOrder?: number, declarationMask?: boolean, onDiagnostic?: (event: object) => void}} options
 * @returns {Promise<object>} 投影后的 assembly（无条件修改时是同一个引用）。
 */
export async function presentAssembly(assembly, snapshot, handlers, options) {
  const { guidanceSection, catalogSection, capabilitySection, catalogOrder, capabilityOrder, declarationMask, onDiagnostic } = options
  if (!Array.isArray(assembly?.sections)) {
    onDiagnostic?.({ code: 'ASSEMBLY_WITHOUT_SECTIONS', mode: snapshot.mode })
    return assembly
  }
  const managed = snapshot.view?.managed ?? new Map()
  // 延迟加载是否生效的**唯一事实**：受管集非空。全部已发现（deferred 为空）不再是"关闭延迟"。
  const hasManaged = managed.size > 0
  const activeDynamicSections = new Set(snapshot.activeDynamicSections ?? [])
  const capabilityHandler = capabilitySection !== undefined && typeof handlers.capabilityText === 'function'
  const capabilityText = hasManaged && capabilityHandler ? handlers.capabilityText(snapshot, assembly.sections) : ''
  // 0.3 的会话日志对 system message 做严格 JSON 校验：`order: undefined` 会让整轮 turn 失败。
  // 所以**要加段或撤回段**时必须给有限的 order；0.2 的段不带 order 也合法，但这里统一要求。
  if ((hasManaged || activeDynamicSections.has(catalogSection)) && !Number.isFinite(catalogOrder)) {
    throw new Error('presentAssembly: catalogOrder must be a finite number when a catalog section is added or withdrawn')
  }
  const needsCapabilitySection = capabilityText !== ''
    || (capabilitySection !== undefined && activeDynamicSections.has(capabilitySection))
  if (needsCapabilitySection && !Number.isFinite(capabilityOrder)) {
    throw new Error('presentAssembly: capabilityOrder must be a finite number when a capability section is added or withdrawn')
  }
  let sections = hasManaged
    ? withSilentReplacement(assembly.sections, guidanceSection)
    : maskSection(assembly.sections, guidanceSection)
  const additions = []
  if (hasManaged) {
    if (capabilityText !== '') {
      additions.push({
        name: capabilitySection,
        order: capabilityOrder,
        text: capabilityText,
        interpolate: false,
        replacement: '',
      })
    } else if (capabilitySection !== undefined && activeDynamicSections.has(capabilitySection)) {
      additions.push({ name: capabilitySection, order: capabilityOrder, text: '', interpolate: false })
    }
    // `order` 在 0.3 是**必填**：宿主把 system message 写进会话日志前会做严格 JSON 校验，
    // `order: undefined` 会被判成"非 JSON 可序列化"并整轮失败（W2 真实 loop 里踩到）。
    additions.push({
      name: catalogSection,
      order: catalogOrder,
      text: handlers.catalogText(snapshot, assembly.sections),
      interpolate: false,
      replacement: '',
    })
  } else {
    // 省略曾提交过的段不会撤回它：显式发一次空文本，提交后下次不再发。
    if (capabilitySection !== undefined && activeDynamicSections.has(capabilitySection)) {
      additions.push({ name: capabilitySection, order: capabilityOrder, text: '', interpolate: false })
    }
    if (activeDynamicSections.has(catalogSection)) {
      additions.push({ name: catalogSection, order: catalogOrder, text: '', interpolate: false })
    }
  }
  if (additions.length > 0) sections = [...sections, ...additions]
  // 手册只在 ptc 下裁：native 没有可裁的段（标准 root 对 native 不注册 `tools:sdk`）。
  let splitActive = false
  if (snapshot.mode === 'ptc' && typeof handlers.trimSdk === 'function') {
    try {
      const trimmed = await handlers.trimSdk(snapshot, sections)
      if (Array.isArray(trimmed)) {
        sections = trimmed
      } else if (Array.isArray(trimmed?.sections)) {
        sections = trimmed.sections
        splitActive = trimmed.splitActive === true
      } else {
        sections = trimmed
      }
    } catch (error) {
      // 裁剪是优化：失败就沿用宿主原文。发一份"少签名"的手册比不裁更坏。
      onDiagnostic?.({ code: 'SDK_TRIM_THREW', message: error?.message ?? String(error) })
    }
  }
  // 统一防漏撤收尾：无论模式、trimSdk 是否执行/拆段/回退/抛错，都把会话中仍 active 的
  // tools:sdk:discovered:* 与本次输出做差集补撤。拆段成功时存活与撤回段都已在场，自动零分配跳过。
  sections = withdrawStaleDiscoveredSdkSections(sections, activeDynamicSections, {
    mode: snapshot.mode,
    requireDiscovery: snapshot.config?.requireDiscovery === true,
    splitActive,
    managed,
    availableNames: availableNamesOf(snapshot, managed),
    toolName: snapshot.config?.toolName,
  })
  if (sections === assembly.sections && !declarationMask) return assembly
  // 声明遮罩：只摘「受管且本 agent 还没发现」的工具（黑名单，不看前缀）。
  // 0.3 不走这里（它的声明由注册集合 / 标准 PTC root 决定）。
  let tools = assembly.tools
  if (declarationMask === true && Array.isArray(tools)) {
    const visible = visibleTools(tools, managed, snapshot.state.discovered)
    if (visible.length !== tools.length) tools = visible
  }
  if (sections === assembly.sections && tools === assembly.tools) return assembly
  return { ...assembly, sections, ...(tools === assembly.tools ? {} : { tools }) }
}
