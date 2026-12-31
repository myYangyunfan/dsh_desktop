// 发现集状态的所有者：**按 agent 隔离**、随服务实例存活、可被并发搜索安全提交。
//
// 为什么单独一层（而不是散在 runtime 的三个调用点）：
//   1. 发现集是**本机制唯一的可变领域状态**。它必须只有一个写入路径，否则
//      "目录说藏着、守卫说已发现"这类不一致会在两个调用点之间长出来；
//   2. 用户报过"A 会话搜到 15 个工具，别的工作区也变了"。发现集绝不能是模块级/全局的：
//      这里用 `WeakMap<agent, state>`，键就是 agent 对象本身——同工作区两个会话、不同工作区
//      的会话，天然是两份状态。**全局库存/策略共享不等于已发现集合共享**；
//   3. 淘汰（LRU）只调整"后续呈现"，不能撤销已经接受的调用或刚交给模型的 schema：
//      已承诺（promised）不进淘汰候选；而"已接受的调用"根本不受影响——淘汰不撤销注册、
//      不改准入（这正是"不用 restrict 做延迟"的直接结果），PTC 程序绑定同理。
//
// 并发语义：所有提交都是**同步**的（JS 单线程内无 await），搜索里"异步准备签名"发生在
// 提交之后，因此不会用旧快照覆盖新状态。

import {
  activeEntries,
  activeIdentities,
  admitCall as admitCallState,
  createState,
  discover,
  evict as evictState,
  hasActiveIdentity,
  orderedEntries,
  promise,
  reconcile as reconcileState,
  recordSuccessfulUse as recordSuccessfulUseState,
  seed,
  sizeOf,
  versionOf,
} from './tool-search-state.js'

/** Restore source exists but could not be read yet; retry on a later stateFor call. */
export const RESTORE_PENDING = Symbol('tool-search.restore-pending')

/** A search commit was attempted before the saved discovery state could be restored. */
export class DiscoveryRestorePendingError extends Error {
  constructor() {
    super('the saved discovery state is temporarily unavailable; no discovery was committed. Retry after the session projection can be read')
    this.name = 'DiscoveryRestorePendingError'
    this.code = 'DISCOVERY_RESTORE_PENDING'
    this.retryable = true
  }
}

/**
 * @param {object} options
 * @param {number} options.maxDiscovered - 运行期发现集上限。
 * @param {number} [options.extraProtection] - 仅保护近期成功使用且被容量移出基础集合的额外名额。
 * @param {(agent: object) => Array<{name: string, identity: string}>|undefined} options.restore - 首次接触某个 agent 时的恢复种子
 *   （有序，旧→新）。返回 `undefined` = 没有可用来源（保持空集）。
 * @param {(event: object) => void} [options.onDiagnostic]
 * @param {(agent: object) => void} [options.onRestore] - 恢复完成（false → true）时通知调用方重新对齐
 */
export function createDiscoveryStore({ maxDiscovered, extraProtection = 0, restore, onDiagnostic, onRestore }) {
  /** @type {WeakMap<object, ReturnType<typeof createState> & {restored: boolean}>} */
  const states = new WeakMap()
  const stepIds = new WeakMap()
  let nextStepId = 1
  const stepIdOf = (step) => {
    if (step === null || (typeof step !== 'object' && typeof step !== 'function')) return step
    let id = stepIds.get(step)
    if (id === undefined) {
      id = nextStepId
      nextStepId += 1
      stepIds.set(step, id)
    }
    return id
  }

  const stateFor = (agent) => {
    let state = states.get(agent)
    if (state?.restored === true) return state
    if (state === undefined) {
      state = { ...createState(), restored: false }
      states.set(agent, state)
    }
    const saved = restore?.(agent)
    if (saved === RESTORE_PENDING) return state
    if (Array.isArray(saved)) {
      // 恢复是**有序替换**：投影给出完整集合与逐项身份，不是增量。
      assertEntries(saved)
      const restored = saved.length > maxDiscovered ? saved.slice(-maxDiscovered) : saved
      seed(state, restored)
    }
    state.restored = true
    onRestore?.(agent)
    return state
  }

  /**
   * Search results may only replace the saved snapshot after restore has settled.
   * Reads (browse, guard, rendering) still use stateFor and never throw here.
   */
  const writableStateFor = (agent) => {
    const state = stateFor(agent)
    if (state.restored !== true) throw new DiscoveryRestorePendingError()
    return state
  }

  const assertEntries = (entries) => {
    if (!Array.isArray(entries)
      || !entries.every((entry) => entry !== null && typeof entry === 'object'
        && typeof entry.name === 'string' && entry.name !== ''
        && typeof entry.identity === 'string' && entry.identity !== '')) {
      throw new TypeError('discovery entries require a nonempty name and definition identity')
    }
  }
  const sameActive = (left, right) => {
    if (left.size !== right.size) return false
    for (const [name, identity] of left) if (right.get(name) !== identity) return false
    return true
  }
  const admittedNames = (state, admitted) => {
    const names = new Set()
    for (const [name, identity] of activeIdentities(state)) {
      if (admitted === undefined || admitted.get(name) === identity) names.add(name)
    }
    return names
  }

  return {
    /**
     * 提交一次搜索的发现（同步）。返回本次**真正新增**的名字。
     * @param {object} agent
     * @param {Array<{name: string, identity: string}>} entries
     * @returns {string[]}
     */
    discover(agent, entries) {
      assertEntries(entries)
      const state = writableStateFor(agent)
      const fresh = discover(state, entries)
      return fresh
    },

    /** 记录"这些 schema 刚交给模型"（含本批里早就发现过的）。 */
    claim(agent, entries, step) {
      assertEntries(entries)
      const state = writableStateFor(agent)
      promise(state, entries, maxDiscovered, stepIdOf(step))
    },

    /** 守卫已接受调用：刷新基础 LRU 并兑现当前身份的搜索承诺。 */
    admitCall(agent, name, identity) {
      const state = stateFor(agent)
      if (state.restored !== true) return false
      return admitCallState(state, name, identity)
    },

    /** 调用成功结束：只记录近期使用证据，不改基础 LRU 或后续承诺。 */
    recordSuccessfulUse(agent, name, identity) {
      const state = stateFor(agent)
      if (state.restored !== true) return false
      return recordSuccessfulUseState(state, name, identity)
    },

    /**
     * 对齐当前目录：基础项只在同名身份变化时删除，暂时不可见仍保留历史证据；
     * 额外保护项还必须继续受管，失去资格立即释放。
     */
    reconcile(agent, currentEntries, managed) {
      const state = stateFor(agent)
      if (state.restored !== true) return []
      return reconcileState(state, currentEntries, managed)
    },

    /** 按预算淘汰；`cap` 传入本批长度以保护刚返回的整批。 */
    evict(agent, cap = 0, admitted) {
      return evictState(writableStateFor(agent), Math.max(maxDiscovered, cap), extraProtection, admitted)
    },

    /**
     * Atomically commit one search batch: discover, promise, converge, then
     * return the exact ordered identity snapshot written to the projection.
     * Fails before any mutation while the saved state is still unavailable.
     */
    commit(agent, entries, cap = 0, options = {}) {
      assertEntries(entries)
      const state = writableStateFor(agent)
      const before = activeIdentities(state)
      const discoveredNow = discover(state, entries)
      promise(state, entries, maxDiscovered, stepIdOf(options.step))
      evictState(state, Math.max(maxDiscovered, cap), extraProtection, options.admitted)
      const activeChanged = !sameActive(before, activeIdentities(state))
      return {
        discoveredNow,
        activeChanged,
        entries: orderedEntries(state),
        size: sizeOf(state),
      }
    },

    snapshot(agent) {
      return activeEntries(stateFor(agent)).map(({ name }) => name)
    },

    /** 当前运行期可调用集合，按当前受管定义身份取交集。 */
    activeNames(agent, admitted) {
      return admittedNames(stateFor(agent), admitted)
    },

    /** 呈现层需要的完整只读事实：当前活跃名字与同一次状态读取的版本号。 */
    presentationSnapshot(agent, admitted) {
      const state = stateFor(agent)
      return {
        discovered: admittedNames(state, admitted),
        version: versionOf(state),
      }
    },

    hasActiveIdentity(agent, name, identity) {
      return hasActiveIdentity(stateFor(agent), name, identity)
    },

    /** 基础集合的有序身份快照（旧 → 新）：额外保护是运行期事实，不写入恢复契约。 */
    snapshotEntries(agent) {
      return orderedEntries(stateFor(agent))
    },

    size(agent) {
      return sizeOf(stateFor(agent))
    },

    version(agent) {
      return versionOf(stateFor(agent))
    },

  }
}



