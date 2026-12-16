// 呈现端口：**一个入口，两种接入点**，由初始化边界判定的宿主形状选。
//
// 0.3（registry）：
//   `system-prompt/assemble` 是真正的 waterfall，返回值就是最终结果；改 `assembly.sections`
//   生效。工具声明由注册集合/标准 root 决定（0.3 的隐藏不靠这里：项目工具走注册可见性，
//   继承层走 per-agent restrict，PTC 只裁 `tools:sdk` 段），这里负责目录段/线索段与 PTC 手册裁剪。
//
// 0.2.2（definitions）：
//   waterfall 的载荷只有 `sections/contexts/variables`，宿主随后把 provider-owned 的 `tools`
//   贴回最终结果（`{...transformed, tools}`，见 dsh-system-prompt 的 `assemble`）。所以在这个
//   代次上"在 waterfall 里改 tools"是**无声无效**的——目录段出现了、声明却没消失，正是
//   "面板说延迟、模型其实全看得见"那种自相矛盾。
//   这一代的接入点因此是 `systemPrompt.assemble` 的**返回值**：装饰该方法，在原结果之后、
//   agent loop 记录 request/header 之前做统一投影（声明遮罩 + 目录段 + PTC/手册裁剪）。
//
// 装饰桥的边界（不是"随便改宿主对象"）：
//   · 解包 Cordis 的服务代理用 `Symbol.for('cordis.original')`（Cordis 公开符号；普通代理每次
//     读都会生成新 proxy，`===` 判不了所有权）；
//   · 同一服务实例只有一个分发层（模块级 WeakMap），多消费者共享；卸载只摘自己，最后一个走才
//     恢复 descriptor；
//   · 第三方在我们之前/之后装饰 `assemble` 都能识别：先装则链在它后面并报诊断，后装则在卸载时
//     **不覆盖**别人的实现，只报冲突；
//   · 服务重挂（HMR）按 `internal/service` 重新绑定，旧实例解绑。
//
// 失败边界：投影是优化，不参与正确性。任何异常都返回宿主原文并记一条诊断，绝不让组装失败。

import { HOST_GENERATION, TOOLS_SHAPE } from './host-generation.js'

/** Cordis 的公开符号：解包服务代理，拿到真实实例。两代 Cordis 都是 `Symbol.for`，跨模块实例稳定。 */
export const CORDIS_ORIGINAL = Symbol.for('cordis.original')

function unwrap(service) {
  if (service === null || typeof service !== 'object') return undefined
  return service[CORDIS_ORIGINAL] ?? service
}

/**
 * 同一进程里可能并存多个服务实例（测试、HMR、多 profile）。键是**真实服务实例**，不是代理。
 * @type {WeakMap<object, {wrapper: Function, descriptor: PropertyDescriptor|undefined, original: Function, consumers: Set<Function>, foreign: boolean}>}
 */
const installs = new WeakMap()

/**
 * 0.2.2 的呈现接入：装饰 `systemPrompt.assemble` 的返回值。
 *
 * 分发层语义：
 * - 第一个消费者装 wrapper；后来的消费者只是挂进同一个 consumers 集合（**不许再套一层**：
 *   多层装饰会让一次组装跑多遍投影，第二次看到的是已经裁过的结果）。
 * - 卸载时只摘自己；最后一个消费者离开才恢复 descriptor。
 * - 若此刻 `assemble` 已经不是我们的 wrapper（第三方替换），**不动它**，只报冲突。
 *
 * @param {object} ctx 插件 context（用来读/监听 systemPrompt 服务）
 * @param {(assembly: object, context: object) => Promise<object>} present 投影函数
 * @param {{onDiagnostic?: (event: object) => void}} [options]
 * @returns {{dispose: () => void, status: () => object, rebind: () => void}}
 */
export function installAssembleDecorator(ctx, present, options = {}) {
  const { onDiagnostic } = options
  let bound
  let disposed = false

  const consumer = async (assembly, context) => present(assembly, context)

  const unbind = () => {
    if (bound === undefined) return
    const { target, wrapper } = bound
    bound = undefined
    const registry = installs.get(target)
    if (registry === undefined || registry.wrapper !== wrapper) return
    registry.consumers.delete(consumer)
    if (registry.consumers.size > 0) return
    installs.delete(target)
    const current = Object.getOwnPropertyDescriptor(target, 'assemble')
    if (current === undefined || current.value !== wrapper) {
      // 第三方在我们之后替换了 assemble：**不许覆盖**它的实现。
      onDiagnostic?.({
        code: 'PRESENTATION_REPLACED',
        message: 'systemPrompt.assemble was replaced by another consumer; this port does not overwrite it on unload',
      })
      return
    }
    if (registry.descriptor === undefined) delete target.assemble
    else Object.defineProperty(target, 'assemble', registry.descriptor)
  }

  const bind = () => {
    if (disposed) return
    const service = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined
    const target = unwrap(service)
    if (target === undefined || typeof target?.assemble !== 'function') {
      onDiagnostic?.({ code: 'PRESENTATION_SERVICE_UNAVAILABLE', message: 'systemPrompt.assemble() is unavailable; deferred tools cannot be hidden in this host' })
      return
    }
    if (bound?.target === target) return
    if (bound !== undefined) unbind()
    const existing = installs.get(target)
    if (existing !== undefined) {
      existing.consumers.add(consumer)
      bound = { target, wrapper: existing.wrapper }
      return
    }
    const descriptor = Object.getOwnPropertyDescriptor(target, 'assemble')
    const original = target.assemble
    if (typeof original !== 'function') {
      onDiagnostic?.({ code: 'PRESENTATION_SERVICE_UNAVAILABLE', message: 'systemPrompt.assemble is not callable' })
      return
    }
    const foreign = descriptor !== undefined && typeof descriptor.value === 'function'
    const consumers = new Set([consumer])
    const wrapper = async function assemble(context = {}) {
      const assembly = await original.call(this, context)
      let presented = assembly
      // 顺序按注册顺序；每个消费者看到的是上一个的输出。目前只有一个业务消费者，
      // 这条规则是为了让将来的窄扩展有确定语义，而不是让结果依赖谁先注册。
      for (const decorate of consumers) {
        if (context?.agent === undefined) break
        presented = await decorate(presented, context)
      }
      return presented
    }
    Object.defineProperty(target, 'assemble', {
      value: wrapper,
      configurable: true,
      writable: true,
      enumerable: false,
    })
    installs.set(target, { wrapper, descriptor, original, consumers, foreign })
    bound = { target, wrapper }
    if (foreign) {
      onDiagnostic?.({
        code: 'PRESENTATION_CHAINED',
        message: 'another consumer already decorated systemPrompt.assemble(); this presentation port is chained behind it',
      })
    }
  }

  bind()
  // HMR：宿主服务重挂时拿到的是新实例；旧实例上的装饰由 unbind 摘掉。
  const offService = typeof ctx.on === 'function'
    ? ctx.on('internal/service', (name) => {
      if (name !== 'systemPrompt') return
      const service = typeof ctx.get === 'function' ? ctx.get('systemPrompt') : undefined
      const next = unwrap(service)
      if (next === bound?.target) return
      unbind()
      bind()
    })
    : undefined

  return {
    dispose: () => {
      if (disposed) return
      disposed = true
      try { offService?.() } catch { /* 监听器已随 ctx 释放：清理是幂等的 */ }
      unbind()
    },
    status: () => ({
      kind: 'assemble-decorator',
      attached: bound !== undefined,
      foreign: bound === undefined ? false : installs.get(bound.target)?.foreign === true,
    }),
    /** 服务晚到时的显式重试（安装期没拿到 systemPrompt）。 */
    rebind: bind,
  }
}

/**
 * 0.3 的呈现接入：waterfall 里投影 `sections`。
 * `prepend: true` 保证本插件的目录段/裁剪发生在其他消费者之前（与既有行为一致）。
 *
 * @param {object} ctx
 * @param {(assembly: object, context: object) => Promise<object>} present
 * @param {{onDiagnostic?: (event: object) => void}} [options]
 * @returns {{dispose: () => void, status: () => object}}
 */
export function installAssembleWaterfall(ctx, present, options = {}) {
  const { onDiagnostic } = options
  if (typeof ctx?.on !== 'function') throw new Error('tool-search: 宿主 context 没有 on()，无法接入提示词组装')
  let disposed = false
  const off = ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const resolved = await next()
    if (disposed || context?.agent === undefined) return resolved
    try {
      return await present(resolved, context)
    } catch (error) {
      onDiagnostic?.({ code: 'PRESENTATION_THREW', message: error?.message ?? String(error) })
      return resolved
    }
  }, { prepend: true })
  return {
    dispose: () => {
      if (disposed) return
      disposed = true
      try { off?.() } catch { /* 随 ctx 释放是幂等的 */ }
    },
    status: () => ({ kind: 'assemble-waterfall', attached: !disposed }),
  }
}

/**
 * 安装呈现端口。接入点由**初始化边界判定的形状**选，未知形状**明确报错**。
 *
 * @param {object} ctx
 * @param {(assembly: object, context: object) => Promise<object>} present
 * @param {{onDiagnostic?: (event: object) => void, shape?: string}} [options]
 * @returns {{dispose: () => void, status: () => object, mechanism: string}}
 */
export function installPresentationPort(ctx, present, options = {}) {
  const shape = options.shape
  if (shape === TOOLS_SHAPE.DEFINITIONS) {
    // 0.2.2：waterfall 改不动 tools，装饰 assemble 的返回值。
    return { ...installAssembleDecorator(ctx, present, options), mechanism: 'assemble-decorator' }
  }
  if (shape === TOOLS_SHAPE.REGISTRY) {
    return { ...installAssembleWaterfall(ctx, present, options), mechanism: 'assemble-waterfall' }
  }
  throw new Error(`tool-search: 无法识别宿主提示词接入点（shape=${String(shape)}）：拒绝在未知代次上装作隐藏已生效`)
}
