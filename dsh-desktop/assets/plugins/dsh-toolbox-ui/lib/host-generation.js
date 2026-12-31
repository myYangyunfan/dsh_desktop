// 宿主代次识别：只在初始化边界判定一次，判据是公开能力而非版本号正则。
// 安装准入范围是 `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1`；发布矩阵实测
// 0.3.0-rc.5、0.4.0-rc.1、0.4.0-rc.2（注册表工具面：`getAll` + `setRoot` / `include` + `ToolStep`，各版共用）。
// `0.2.x`（`0.2.2` 的 `definitions/resolve/schemas`、`0.2.1` 的 `presentAs/modeFor/sdkSchemas`）
// 已退出支持窗口，识别到时明确拒绝并给出对应历史版本指引。

/** 插件看到的宿主代次。 */
export const HOST_GENERATION = Object.freeze({
  DSH_03: 'dsh-0.3',
  UNKNOWN: 'unknown',
})

/** tools 服务受支持的形状（仅 DSH 0.3 注册集合）。 */
export const TOOLS_SHAPE = Object.freeze({
  REGISTRY: 'registry',
  UNKNOWN: 'unknown',
})

/** 形状 → 代次。 */
const GENERATION_OF_SHAPE = Object.freeze({
  [TOOLS_SHAPE.REGISTRY]: HOST_GENERATION.DSH_03,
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
  const legacy021 = members.presentAs || members.modeFor || members.sdkSchemas
  if (registry && (definitions || legacy021)) {
    return {
      shape: TOOLS_SHAPE.UNKNOWN,
      generation: HOST_GENERATION.UNKNOWN,
      reason: '宿主 tools 服务同时出现多套代次能力（registry + 0.2 遗留接口）：拒绝猜一个',
      members,
    }
  }
  if (!registry) {
    const reason = definitions
      ? '这是 0.2.2 宿主（tools 服务为 definitions/resolve/schemas）：本版支持 >=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1（实测 0.3.0-rc.5、0.4.0-rc.1、0.4.0-rc.2），停在 0.2.2 的用户请继续用 2.1.0'
      : legacy021
        ? '这是 0.2.1 或更早的宿主（tools 服务只有 presentAs/modeFor/sdkSchemas 那一套呈现面）：本版支持 >=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1（实测 0.3.0-rc.5、0.4.0-rc.1、0.4.0-rc.2），停在 0.2.1 的用户请继续用 1.16.4'
        : '宿主 tools 服务缺少 0.3 注册表能力（getAll）'
    return { shape: TOOLS_SHAPE.UNKNOWN, generation: HOST_GENERATION.UNKNOWN, reason, members }
  }
  const shape = TOOLS_SHAPE.REGISTRY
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
    default:
      return { state: 'unsupported', reason: 'unknown host tools shape' }
  }
}
