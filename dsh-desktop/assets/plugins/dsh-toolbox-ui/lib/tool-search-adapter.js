// 呈现端口（DSH 0.3）：通过 `system-prompt/assemble` waterfall 投影 `sections`
// （目录段 / 线索段 / PTC `tools:sdk` 拆段与裁剪）。
// 失败边界：投影是优化，不参与正确性。任何异常都返回宿主原文并记一条诊断，绝不让组装失败。

import { TOOLS_SHAPE } from './host-generation.js'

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
  if (shape === TOOLS_SHAPE.REGISTRY) {
    return { ...installAssembleWaterfall(ctx, present, options), mechanism: 'assemble-waterfall' }
  }
  throw new Error(`tool-search: 无法识别宿主提示词接入点（shape=${String(shape)}）：拒绝在未知代次上装作隐藏已生效`)
}
