// Agent 作用域的同名空 section 遮罩：把**别的插件**注册的提示词段按名字在**本 Agent 的
// 作用域**里注册一份空文本，让宿主的“最近作用域胜出”规则把它遮住；销毁遮罩即逐字恢复原文。
//
// 为什么是这一种机制（而不是在 `system-prompt/assemble` 里清空文本）：
//   - `assemble` 的 waterfall 可以改 sections，但那是在改**别人拥有的**提示词内容；本插件的
//     原则是只动自己注册的段（目录/能力线索/SDK 本来就是我们自己的）。
//   - `systemPrompt.section()` 是宿主公开的注册面，同名 section 在更近的作用域里注册即覆盖；
//     空文本在 0.3 的准入里表达“撤回已提交的说明”，不会伪造一个新事实。
//   - 生命周期天然跟随 Agent 作用域：Agent 销毁，注册随之释放；本模块只额外管“现在该不该遮”。
//
// 两个消费者（首方 CUA 说明、普通 MCP 服务器的 `mcp:<server>` 说明）共用这一个生命周期：
// 记录、去重注册、宿主 section registry 变化后的重申、Agent 销毁与插件卸载清理都只写在这里。
// Note: 逐段准入语义与 append-only 撤回 — .agents/notes/implemented/2026-12-15-toolsearch-append-only-sections.md
// Note: CUA 首个消费者 — .agents/notes/implemented/2026-12-18-cua-guidance-deferral.md

/**
 * 预检采样上下文标记：把"采样那一刻本插件实际挂着哪些遮罩"随本次 assemble 一起带到
 * waterfall 处理器。异步组装返回时遮罩可能已经重挂，不能按那一刻的状态归因空文本。
 */
export const PROMPT_SHADOW_SAMPLE = Symbol('toolbox.promptShadowSample')

/**
 * 取某个 Agent 自己的 `systemPrompt` 服务。`agent.ctx.get()` 绑定调用方作用域，
 * 因此拿到的就是该 Agent 那一层（不新建作用域、不改全局服务）。
 * @param {object|undefined} agent
 * @returns {object|undefined}
 */
export function agentSystemPrompt(agent) {
  const agentCtx = agent?.ctx
  if (agentCtx === undefined || agentCtx === null) return undefined
  if (typeof agentCtx.get === 'function') {
    try {
      const service = agentCtx.get('systemPrompt')
      if (service !== undefined && service !== null) return service
    } catch { return undefined }
  }
  try { return agentCtx.systemPrompt } catch { return undefined }
}

/**
 * 一个计划项：要遮的段名 + 该段在宿主里的中央排序名 + 可选的准入提示文案。
 * @typedef {{orderName: string, replacement?: string, retirement?: string}} ShadowSpec
 */

/**
 * 创建遮罩管理器。
 *
 * 契约：
 *   - `sync(agent, plan)` 是**幂等对齐**：plan 里没有的遮罩被释放，缺的补注册；
 *     宿主 section registry 变化后，已注册的遮罩会被重新注册一次（provider 可能换了定义）。
 *   - 任何失败都只记诊断并退回“不遮”（原文可见），绝不抛进宿主事件链：提示词优化不能否决
 *     Agent 创建，也不能让一个坏掉的 provider 把会话卡死。
 *   - `onChange` 由运行时提供，用于在宿主提示词变化后**重算策略计划**（管理器只负责重申
 *     当前计划；策略事实仍归运行时）。
 *
 * @param {{ctx: object, acquire: (fn: () => (() => void)) => (() => void), noteDiagnostic: (event: object) => void, onChange?: (agent: object) => void|Promise<void>}} options
 * @returns {{sync: (agent: object|undefined, plan: Map<string, ShadowSpec>) => void, isShadowed: (agent: object, name: string) => boolean}}
 */
export function createPromptShadowManager({ ctx, acquire, noteDiagnostic, onChange }) {
  /** @type {Map<object, {shadows: Map<string, () => void>, plan: Map<string, ShadowSpec>, dirty: boolean, reported: Set<string>}>} */
  const records = new Map()
  const agents = new Set()
  let changing = false
  let retired = false

  const change = (operation) => {
    const previous = changing
    changing = true
    try { return operation() } finally { changing = previous }
  }
  const report = (code, agent, error) => {
    try {
      noteDiagnostic({ code, agent: agent?.id, message: error?.message ?? String(error) })
    } catch { /* 诊断本身失败不能再抛回宿主 */ }
  }
  const reportOnce = (record, code, agent, error) => {
    if (record.reported.has(code)) return
    record.reported.add(code)
    report(code, agent, error)
  }
  const recordOf = (agent) => {
    let record = records.get(agent)
    if (record === undefined) {
      record = { shadows: new Map(), plan: new Map(), dirty: false, reported: new Set() }
      records.set(agent, record)
    }
    return record
  }
  // 采样窗口：预检会暂时撤下遮罩，让宿主读到发布方原文（或发布方的空文本）。
  // 开始采样时记下当时真正挂着的遮罩集合；该集合随本次预检的 assemble 上下文传递，
  // 让采样结果按采样时刻归因，而不是按异步返回时的遮罩状态。
  const beginSampling = (agent) => {
    if (retired || agent === undefined || agent === null) return new Set()
    agents.add(agent)
    return new Set(recordOf(agent).shadows.keys())
  }
  const drop = (agent, name) => {
    const record = records.get(agent)
    const remove = record?.shadows.get(name)
    if (remove === undefined) return
    record.shadows.delete(name)
    change(() => {
      try { remove() } catch (error) {
        report('PROMPT_SHADOW_DISPOSE_FAILED', agent, error)
      }
    })
  }
  const dropAll = (agent) => {
    const record = records.get(agent)
    if (record === undefined) return
    for (const name of [...record.shadows.keys()]) drop(agent, name)
    record.plan = new Map()
    record.dirty = false
  }
  /**
   * 把一个计划落到某个 Agent 上。调用方已保证 agent 可见；这里只处理 section 注册。
   * @param {object} agent
   * @param {Map<string, ShadowSpec>} plan
   */
  function applyPlan(agent, plan) {
    const record = recordOf(agent)
    for (const name of [...record.shadows.keys()]) {
      if (!plan.has(name)) drop(agent, name)
    }
    record.plan = plan
    if (plan.size === 0) {
      record.dirty = false
      return
    }
    const service = agentSystemPrompt(agent)
    if (typeof service?.section !== 'function' || typeof service.getSectionOrder !== 'function') {
      reportOnce(record, 'PROMPT_SHADOW_UNAVAILABLE', agent, new Error('the Agent-scoped systemPrompt.section() API is unavailable; keeping provider text visible'))
      dropAll(agent)
      return
    }
    change(() => {
      for (const [name, spec] of plan) {
        if (record.shadows.has(name) && !record.dirty) continue
        if (record.shadows.has(name)) drop(agent, name)
        const order = service.getSectionOrder(spec.orderName)
        if (!Number.isFinite(order)) {
          reportOnce(record, `PROMPT_SHADOW_ORDER_UNAVAILABLE:${spec.orderName}`, agent, new Error(`systemPrompt.getSectionOrder(${spec.orderName}) did not return a finite number`))
          continue
        }
        try {
          const remove = service.section({
            name,
            order,
            text: '',
            interpolate: false,
            ...(spec.replacement === undefined ? {} : { replacement: spec.replacement }),
            ...(spec.retirement === undefined ? {} : { retirement: spec.retirement }),
          })
          if (typeof remove === 'function') record.shadows.set(name, remove)
        } catch (error) {
          reportOnce(record, `PROMPT_SHADOW_REGISTER_FAILED:${name}`, agent, error)
        }
      }
      record.dirty = false
    })
  }
  /**
   * 对齐一个 Agent 的遮罩集合。
   * @param {object|undefined} agent
   * @param {Map<string, ShadowSpec>} plan
   */
  const sync = (agent, plan) => {
    if (retired || agent === undefined || agent === null) return
    agents.add(agent)
    try {
      applyPlan(agent, plan instanceof Map ? plan : new Map())
    } catch (error) {
      report('PROMPT_SHADOW_SYNC_FAILED', agent, error)
      try { dropAll(agent) } catch { /* 已尽力退回原文 */ }
    }
  }

  // Agent 销毁：先释放遮罩再丢记录；本插件卸载：所有存活 Agent 一起释放（不留给宿主死注册）。
  acquire(() => ctx.on('agent/disposed', ({ agent }) => {
    if (retired) return
    dropAll(agent)
    records.delete(agent)
    agents.delete(agent)
  }, { append: true }))
  // provider 换一份同名定义（preset 切换、重连、重装）会发布这条**全局**通知（宿主契约写明它
  // 不过滤作用域）：先同步重申空遮罩（不能等异步策略计算），再让运行时重算计划。
  acquire(() => ctx.on('system-prompt/change', () => {
    if (retired || changing) return
    for (const agent of [...agents]) {
      const record = records.get(agent)
      const plan = record?.plan
      change(() => {
        if (record !== undefined && record.shadows.size > 0) {
          record.dirty = true
          for (const name of [...record.shadows.keys()]) drop(agent, name)
        }
        let reapply = typeof onChange !== 'function'
        try {
          if (!reapply) {
            const pending = onChange(agent)
            if (typeof pending?.catch === 'function') pending.catch((error) => report('PROMPT_SHADOW_CHANGE_FAILED', agent, error))
          }
        } catch (error) {
          reapply = true
          report('PROMPT_SHADOW_CHANGE_FAILED', agent, error)
        }
        if (reapply && record !== undefined && plan !== undefined && plan.size > 0) {
          try { applyPlan(agent, plan) } catch (error) {
            report('PROMPT_SHADOW_CHANGE_FAILED', agent, error)
          }
        }
      })
    }
  }, { append: true }))
  acquire(() => () => {
    retired = true
    for (const agent of [...records.keys()]) {
      try { dropAll(agent) } catch (error) { report('PROMPT_SHADOW_DISPOSE_FAILED', agent, error) }
    }
    records.clear()
    agents.clear()
  })

  return {
    sync,
    beginSampling,
    /** 某个 Agent 当前是否挂着一份指定段名的遮罩（呈现层判断“是我遮的”用）。 */
    isShadowed: (agent, name) => records.get(agent)?.shadows.has(name) === true,
  }
}
