// 宿主能力探测与工具层小工具：把宿主公开能力（代次/形状判定在 host-generation.js）一次性问清，
// 并收拢重名预检、run_code 传输名与 0.3 步骤模式判据。
//
// 两代呈现面都只使用公开 API（0.2.2：definitions/resolve/schemas + assembly.tools；
// 0.3：getAll/注册集合 + ToolStep.declarations）；0.2.1 那套 presentAs/modeFor/sdkSchemas
// 私有呈现面已不在支持窗口内，本模块不再探测或依赖它。缺项只影响可选优化：重名预检
// 拿不到 get() 时保留首选名，缺项记一次日志但不抛错；硬依赖只有 runtime 里校验的
// `ctx.tools.register` / `ctx.tools.guard`。

/**
 * 每个 ctx 上已报过的缺项。用 WeakMap 而不是模块级 Set：同一个进程里可以并存多个宿主
 * Context（测试、HMR），键必须按 ctx 隔离，否则一个 ctx 的告警会压掉另一个的。
 * @type {WeakMap<object, Set<string>>}
 */
const reported = new WeakMap()

/**
 * 同一个 ctx 上同一个 key 只记一次日志，返回"这次是否真的记了"。
 * 缺项是**退化**不是失败，所以不抛错；但必须显式记账——静默退化正是本项目禁止的
 * "看起来成功了其实没生效"。
 * @param {object} ctx - 宿主 Context（只需要可选的 logger）。
 * @param {string} key - 去重键（通常是缺的那个能力名）。
 * @param {string} message - 人读的说明，会带上 `mcp-manager:` 前缀。
 * @returns {boolean} 首次记录返回 true。
 */
export function warnOnce(ctx, key, message) {
  let seen = reported.get(ctx)
  if (seen === undefined) {
    seen = new Set()
    reported.set(ctx, seen)
  }
  if (seen.has(key)) return false
  seen.add(key)
  const logger = ctx?.logger
  const sink = typeof logger?.warn === 'function' ? logger.warn : logger?.error
  // 宿主 Context 恒有 logger；console 只作为"宿主没给 logger"时的最后出口，
  // 因为一条告警的代价远小于静默。
  if (typeof sink === 'function') sink.call(logger, `mcp-manager: ${message}`)
  else console.warn(`mcp-manager: ${message}`)
  return true
}

// 两代都不再探测 `modeFor`/`sdkSchemas`：0.2.2 的呈现面是 definitions/resolve/schemas 与
// assembly.tools，0.3 的公开面（`get`/`getAll`/`register`/`guard` + `system-prompt/assemble`）
// 足够装配本功能。只剩一条硬依赖留在 runtime 里硬校验：`ctx.tools.register` / `ctx.tools.guard`。

/**
 * 注册 `tool_search` 前的重名预检（G4）。
 *
 * 为什么需要：宿主的 `NamedEntries.insert` 对重名**直接抛错**（`packages/core/scope/src/store.ts`），
 * 而这是本插件构造函数里的同步路径——一个将来可能出现的同名工具（宿主自带、别的插件）
 * 会让整个 mcp-manager 装载失败。换名比装不上好，但换了必须说清楚。
 *
 * @param {object} tools - 宿主 tools 服务（只需要公开的 `get(name)`）。
 * @param {string} preferred - 首选名。
 * @param {string[]} candidates - 备选名（按确定性顺序，不含 preferred）。
 * @param {{ctx?: object}} [options] - 仅用于记日志；缺省则只返回结果。
 * @returns {{name: string, renamed: boolean}}
 * @throws 全部候选都被占用时抛错——明确失败优于静默装一个模型看不见的入口。
 */
export function chooseToolName(tools, preferred, candidates = [], options = {}) {
  const { ctx } = options
  const occupied = (name) => {
    if (typeof tools?.names === 'function') {
      try {
        const listed = tools.names()
        if (listed?.known instanceof Set) return listed.known.has(name)
        if (Array.isArray(listed?.known)) return listed.known.includes(name)
      } catch { /* fall through to the public get() probe */ }
    }
    if (typeof tools?.get !== 'function') return undefined
    try { return tools.get(name) !== undefined } catch { return undefined }
  }
  const preferredTaken = occupied(preferred)
  if (preferredTaken === undefined) {
    if (ctx !== undefined) warnOnce(ctx, 'toolNamePreflight', 'ctx.tools.names()/get() 不可读：跳过 tool_search 重名预检')
    return { name: preferred, renamed: false }
  }
  if (!preferredTaken) return { name: preferred, renamed: false }
  const tried = [preferred]
  for (const candidate of candidates) {
    if (candidate === preferred || tried.includes(candidate)) continue
    tried.push(candidate)
    if (occupied(candidate) === false) {
      if (ctx !== undefined) {
        warnOnce(ctx, 'toolNameRenamed',
          `工具名 ${JSON.stringify(preferred)} 已被占用，本插件改用 ${JSON.stringify(candidate)} 注册（目录/守卫/引导文案同步使用新名字）`)
      }
      return { name: candidate, renamed: true }
    }
  }
  throw new Error(`mcp-manager: tool-search 无可用的工具名：${tried.map((name) => JSON.stringify(name)).join(' / ')} 全部被占用`)
}

/**
 * `run_code` 的传输名。宿主 `dsh-tools` 导出 `RUN_CODE_NAME`；这里不 import 该包就为了一个
 * 字符串，但**同一个事实只写一次**：`test/tool-search-sdk.test.mjs` 断言本常量等于宿主导出，
 * 宿主改名时那条会红。
 */
export const RUN_CODE_TOOL = 'run_code'

/**
 * 工具定义身份判定：同一对象，或经宿主公开的 `origin` 链派生自它（执行主机包装会复制定义并把
 * 原定义放在 `origin` 上）。同名但身份不同不算——那可能是第三方占名工具。
 * @param {object|undefined} definition
 * @param {object|undefined} target
 * @returns {boolean}
 */
export function definitionIsDerivedFrom(definition, target) {
  if (definition === undefined || definition === null || target === undefined || target === null) return false
  const seen = new Set()
  for (let current = definition; current !== undefined && current !== null; current = current.origin) {
    if (current === target) return true
    if (seen.has(current)) return false
    seen.add(current)
  }
  return false
}

/**
 * 0.3 的呈现模式判据：**只看这一步的声明**。
 *
 * 标准 native root 的步骤声明是可见工具的完整集合；标准 PTC root 的步骤声明只有 `run_code`
 * （绑定在 SDK 段里，不是声明）。所以"声明里有没有 run_code"就是确定事实，不用猜形状。
 * `both` 在 0.3 不存在（一个步骤只由它选中的 root 出声明）。
 *
 * @param {{name?: string}[]|undefined} declarations - `ToolStep.declarations`。
 * @returns {'native'|'ptc'}
 */
export function modeOfStep(declarations) {
  const list = Array.isArray(declarations) ? declarations : []
  return list.some((definition) => definition?.name === RUN_CODE_TOOL) ? 'ptc' : 'native'
}
