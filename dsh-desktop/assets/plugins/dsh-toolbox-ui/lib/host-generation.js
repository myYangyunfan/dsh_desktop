// 宿主代次识别：**只在初始化边界判定一次**，判据是公开能力，不是版本号正则、不是私有字段。
//
// 为什么需要这一层（真机事实，可复现）：
//   · DSH 0.2.2：`resolve()` / `definitions()` / `schemas(scope, toolSet?)` + 步骤准入 `ResolvedToolSet`；
//   · DSH 0.3：`getAll(scope)` + 可换 root 的注册集合（`setRoot` / `include`）与步骤快照 `ToolStep`。
// 两者互斥且都是**运行时**差异：静态 `import` 到只在一代存在的名字会在另一代**链接期**
// 直接 `SyntaxError`（0.2 上 `@deepseek-ai/dsh-mcp-client` 没有 `McpClientHost`、
// `@deepseek-ai/dsh-tool-registry-ptc` 这个包根本不存在）。所以共用入口不许静态导入代次专有值，
// 只在这里问能力，然后按结果懒加载。
//
// 支持窗口是 `>=0.2.2-rc.4 <0.4.0`：**0.2.1 及更早不再是支持的代次**。它那一套
// `presentAs()` / `modeFor()` / `sdkSchemas()` 呈现面在 0.2.2 已被删除，为它保留的适配
// （`TOOLS_SHAPE.PRESENTATION`、`both` 模式、fiber-state 关闭兜底、本地 lossless 投影）
// 全部随下限提升一起删掉了——留下它们就是在一个包里背三代互斥的代码，而没有任何腿会跑到。
// 停在 0.2.1 的用户继续用 npm 上的 `1.16.4`。
//
// 纪律：
//   · 不按"调用失败"猜上一代——猜错等于静默失效；
//   · 两套能力同时出现时**不选边**，返回 unknown 让调用方明确报错（真同时出现说明有人在打补丁）；
//   · 这里只描述宿主，不替宿主做决定，也不含本插件的任何策略。

/** 插件看到的宿主代次。`unknown` 是明确失败，不是"当成 0.2"。 */
export const HOST_GENERATION = Object.freeze({
  DSH_02: 'dsh-0.2',
  DSH_03: 'dsh-0.3',
  UNKNOWN: 'unknown',
})

/** tools 服务的两种受支持的真实形状（0.2.2 / 0.3 各一种）。 */
export const TOOLS_SHAPE = Object.freeze({
  REGISTRY: 'registry',
  DEFINITIONS: 'definitions',
  UNKNOWN: 'unknown',
})

/** 形状 → 代次。 */
const GENERATION_OF_SHAPE = Object.freeze({
  [TOOLS_SHAPE.REGISTRY]: HOST_GENERATION.DSH_03,
  [TOOLS_SHAPE.DEFINITIONS]: HOST_GENERATION.DSH_02,
})

/**
 * 宿主 tools 服务。经 `ctx.get('tools')` 读**已提供的服务**，`ctx.tools` 只是同一件事的
 * 便捷属性；两者都没有时返回 undefined（宿主没挂 tools 插件的场景）。
 * @param {object} ctx 插件 context
 * @returns {object|undefined}
 */
export function toolsServiceOf(ctx) {
  const get = typeof ctx?.get === 'function' ? ctx.get.bind(ctx) : undefined
  return (get && get('tools')) ?? ctx?.tools ?? undefined
}

/**
 * 按公开能力判定 tools 服务形状。
 *
 * 判据取"同一代一起出现/一起消失"的**读面**，不拿可选的装配成员（`setRoot`/`include`）当门槛：
 * - `getAll(scope)`：0.3 引入的按 viewer 读全集；0.2 没有这个方法，所以它单独就够区分；
 * - `definitions` + `resolve` + `schemas`：0.2.2 的可见集合读法（三者同进同出）。
 *
 * `presentAs` / `modeFor` / `sdkSchemas` 只作为**诊断证据**保留在 `members` 里：它们的出现
 * 说明这是一台 0.2.1 或更早的宿主，而那个形状已不在支持窗口内——报错时要说得出来是这个原因，
 * 不能只给一句"无法识别"。
 *
 * @param {object|undefined} tools 宿主 tools 服务（可以是 Cordis 代理）
 * @returns {{shape: string, generation: string, reason: string, members: object}}
 */
export function detectToolsShape(tools) {
  const has = (name) => typeof tools?.[name] === 'function'
  const members = Object.freeze({
    getAll: has('getAll'),
    setRoot: has('setRoot'),
    include: has('include'),
    definitions: has('definitions'),
    resolve: has('resolve'),
    schemas: has('schemas'),
    get: has('get'),
    register: has('register'),
    restrict: has('restrict'),
    guard: has('guard'),
    presentAs: has('presentAs'),
    modeFor: has('modeFor'),
    sdkSchemas: has('sdkSchemas'),
  })
  const registry = members.getAll
  const definitions = members.definitions && members.resolve && members.schemas
  const matched = [registry && TOOLS_SHAPE.REGISTRY, definitions && TOOLS_SHAPE.DEFINITIONS].filter(Boolean)
  if (matched.length === 0) {
    const legacy = members.presentAs || members.modeFor || members.sdkSchemas
    return {
      shape: TOOLS_SHAPE.UNKNOWN,
      generation: HOST_GENERATION.UNKNOWN,
      reason: legacy
        ? '这是 0.2.1 或更早的宿主（tools 服务只有 presentAs/modeFor/sdkSchemas 那一套呈现面）：本版支持的窗口是 >=0.2.2-rc.4 <0.4.0，停在 0.2.1 的用户请继续用 1.16.4'
        : '宿主 tools 服务没有可识别的代次能力集合（0.3 的 getAll / 0.2.2 的 definitions+resolve+schemas）',
      members,
    }
  }
  if (matched.length > 1) {
    return { shape: TOOLS_SHAPE.UNKNOWN, generation: HOST_GENERATION.UNKNOWN, reason: `宿主 tools 服务同时出现多套代次能力（${matched.join(' + ')}）：拒绝猜一个`, members }
  }
  const shape = matched[0]
  return { shape, generation: GENERATION_OF_SHAPE[shape], reason: `tools ${shape}`, members }
}

/**
 * 初始化边界的代次判定。
 *
 * @param {object} ctx 插件 context
 * @returns {{generation: string, shape: string, reason: string, operators: object}}
 *   `operators` 是该代**必须**存在的公开成员快照；缺哪个，装配处就报哪个，不做降级伪装。
 */
export function detectHostGeneration(ctx) {
  const tools = toolsServiceOf(ctx)
  const detected = detectToolsShape(tools)
  return {
    generation: detected.generation,
    shape: detected.shape,
    reason: tools === undefined ? '宿主没有提供 tools 服务' : detected.reason,
    operators: detected.members,
  }
}

/**
 * 与 {@link detectHostGeneration} 相同，但未知代次**当场抛错**——代次识别是装配前提，
 * 不是可选优化："不知道自己在哪一代"时继续装配只会产出静默失效的功能。
 * @param {object} ctx 插件 context
 * @returns {{generation: string, shape: string, reason: string, operators: object}}
 */
export function requireHostGeneration(ctx) {
  const detected = detectHostGeneration(ctx)
  if (detected.generation === HOST_GENERATION.UNKNOWN) {
    throw new Error(`toolbox: 无法识别宿主代次（${detected.reason}）：拒绝在未知宿主上装作已适配`)
  }
  return detected
}

/**
 * 代次 → `tools:sdk` 渲染器所在模块（按候选顺序）。
 *
 * 0.3 把 PTC 注册表叫 `dsh-tool-registry-ptc`；0.2.2 是 `dsh-tool-executor-ptc`
 * （0.2.2 起 `renderToolsSdk` 已移出 `dsh-tools` 包根）。
 * @param {string} shape {@link TOOLS_SHAPE} 之一
 * @returns {readonly string[]}
 */
export function ptcRendererModules(shape) {
  switch (shape) {
    case TOOLS_SHAPE.REGISTRY: return Object.freeze(['@deepseek-ai/dsh-tool-registry-ptc'])
    case TOOLS_SHAPE.DEFINITIONS: return Object.freeze(['@deepseek-ai/dsh-tool-executor-ptc'])
    default: return Object.freeze([])
  }
}

/**
 * 这一代**能否真的把未发现的 native 工具从模型可见面移除**。
 *
 * 事实差异（可复现）：
 * - 0.3：声明由注册集合决定，插件按发现集注册/撤销 → 能。
 * - 0.2.2：`system-prompt/assemble` 的 payload 只有 `sections/contexts/variables`，宿主随后把
 *   provider-owned `tools` 贴回最终结果，**改 payload.tools 静默无效** → 由
 *   `systemPrompt.assemble` 返回值上的装饰桥承担（见 tool-search-adapter.js 的
 *   `installAssembleDecorator`）。
 *
 * @param {string} shape {@link TOOLS_SHAPE} 之一
 * @returns {{state: 'ready'|'unsupported', reason?: string, mechanism?: string}}
 */
export function nativeHidingOf(shape) {
  switch (shape) {
    case TOOLS_SHAPE.REGISTRY:
      return { state: 'ready', mechanism: 'registry-declarations' }
    case TOOLS_SHAPE.DEFINITIONS:
      return { state: 'ready', mechanism: 'assemble-decorator' }
    default:
      return { state: 'unsupported', reason: 'unknown host tools shape' }
  }
}
