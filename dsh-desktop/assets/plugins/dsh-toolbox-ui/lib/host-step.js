// 步骤手柄：把"这一步模型被允许调用什么"的**两代事实**收成一个不透明句柄。
//
// 两代各有一个真实对象，业务层不该知道它们的名字：
//   · 0.3：`ToolStep`（步骤开始时由宿主的 root 捕获声明；`declarations` 是定义数组）。
//   · 0.2.2：`ResolvedToolSet`（`resolve()` 产出的准入集合；`view(scope)` 给出本步可见的定义 Map）。
// 两者都由宿主创建、随步骤释放；这里只做**读取**，不缓存、不替换、不伪造。
//
// 为什么句柄要原样透出：调用方把它当 WeakMap 键（一次组装留下的事实按步骤索引）。
// 换成我们自己的包装对象会丢掉宿主的身份语义（同一个步骤必须是同一个键）。
//
// ⚠️ 两代的句柄**不是同一种事实**，调用方不能一视同仁（见 {@link stepShapeOf}）：
//   · 0.3 的 `declarations` 是模型这一步看到的**全部能力**，PTC 下只有 `run_code`；
//   · 0.2.2 的 `view()` 是**步骤准入的业务工具**，`run_code` 不在这里（它在 `assembly.tools`）。
// 所以"按声明里有没有 run_code 判 native/PTC"只对 0.3 成立；0.2.2 的模式只能由装配事实定。

/**
 * 取本步骤的宿主句柄（0.3 `toolStep` / 0.2.2 `toolSet`）；没有步骤时返回 undefined。
 * @param {object|undefined} source 组装上下文或执行对象
 * @returns {object|undefined}
 */
export function stepHandleOf(source) {
  if (source === null || typeof source !== 'object') return undefined
  return source.toolStep ?? source.toolSet ?? undefined
}

/**
 * 本步骤句柄的**形状**：它承载的是哪一代的事实。
 *
 * `'declarations'`（0.3 `ToolStep`）—— `declarations` 就是模型这一步的全部能力，含 `run_code` 时即 PTC；
 * `'view'`（0.2.2 `ResolvedToolSet`）—— `view(scope)` 只给**准入的业务工具**，判不出 PTC，
 *   但它正是步骤级准入边界（条件工具、`when: () => false`）；
 * `undefined` —— 没有步骤，或两种成员都没有（宿主契约不明）。
 *
 * @param {object|undefined} handle {@link stepHandleOf} 的结果
 * @returns {'declarations'|'view'|undefined}
 */
export function stepShapeOf(handle) {
  if (handle === undefined || handle === null || typeof handle !== 'object') return undefined
  if (Array.isArray(handle.declarations)) return 'declarations'
  if (typeof handle.view === 'function') return 'view'
  return undefined
}

/**
 * 本步骤**声明/准入**的定义列表（`{name}` 至少）。判不出来返回 undefined（调用方按"不知道"处理）。
 *
 * @param {object|undefined} handle {@link stepHandleOf} 的结果
 * @param {object} agent 当前会话（0.2.2 的 `view(scope)` 只对**创建它的那个 agent** 返回内容）
 * @returns {{name?: string}[]|undefined}
 */
export function declarationsOf(handle, agent) {
  const shape = stepShapeOf(handle)
  if (shape === 'declarations') return handle.declarations
  if (shape !== 'view') return undefined
  try {
    const view = handle.view(agent)
    if (view !== null && typeof view?.values === 'function') return [...view.values()]
  } catch {
    // 返回 **undefined 而不是空数组**：这一步的声明读不出来 = "不知道"，不是"没有声明"。
    // 上层据此**不收窄**候选集（fail-open），而不是把工具当成"本步未声明"而误藏。
    return undefined
  }
  return undefined
}
