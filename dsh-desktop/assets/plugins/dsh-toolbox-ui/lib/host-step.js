// 步骤手柄：读取 DSH 0.3 `ToolStep`（步骤开始时由宿主 root 捕获的声明快照）。
// 句柄原样透出以保持 WeakMap 身份语义；这里只读不缓存、不伪造。

/** 取本步骤的宿主句柄（0.3 `toolStep`）；没有步骤时返回 undefined。 */
export function stepHandleOf(source) {
  if (source === null || typeof source !== 'object') return undefined
  return source.toolStep ?? undefined
}

/** 本步骤句柄的形状：合法 0.3 `ToolStep` 返回 `'declarations'`，否则 `undefined`。 */
export function stepShapeOf(handle) {
  if (handle === undefined || handle === null || typeof handle !== 'object') return undefined
  if (Array.isArray(handle.declarations)) return 'declarations'
  return undefined
}

/** 本步骤声明的定义列表；读不出来返回 undefined。 */
export function declarationsOf(handle) {
  return stepShapeOf(handle) === 'declarations' ? handle.declarations : undefined
}
