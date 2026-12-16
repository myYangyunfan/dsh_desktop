// 0.2.2 的共享连接：用该代**公开**的生命周期接口挂载并观测。
//
// 事实（可复现，0.2.2-rc.4 / rc.5 的 `@deepseek-ai/dsh-mcp-client` 源码与实测一致）：
//   · 0.2.2 没有 `McpClientHost` 类（那是 0.3），但导出 `connectionStatusOf(fiber)`，返回
//     `{ current(), onChange(cb), closure() }`——与 0.3 的状态句柄同形状。
//   · 状态单元在 `apply()` 激活时才按 fiber 登记：刚 `plugin()` 时 `connectionStatusOf()`
//     返回 `undefined`，激活之后才读得到；释放后状态单元仍保留，`closure()` 继续可读。
//   · `closure()` 永远返回 `McpCloseResult`（`{ closeConfirmed: boolean, cleanupError?: string }`），
//     不存在 `'unknown'`：连接存活时是 `{ closeConfirmed: false }`（本代已打开、尚未关闭），
//     正常释放后是 `{ closeConfirmed: true }`，清理失败/超时则带 `cleanupError` 或
//     `closeConfirmed: false`。
// 缺少 `connectionStatusOf` 就是**宿主契约破了**（支持窗口是 >=0.2.2-rc.4 <0.4.0），挂载期当场
// 报错好过拿 fiber 状态猜一个"已连接"。
//
// 关闭语义：`fiber.dispose()` 的 Promise settle 即清理完成；是否**被确认**由句柄的 `closure()`
// 回答——必须先取句柄、再关闭，关闭后的 `closure()` 才记录着最终结果。

/**
 * 在连接上下文上挂一个 0.2.2 的 mcp-client 实例。
 *
 * @param {object} options
 * @param {object} options.connectionCtx 已准备好的连接作用域上下文（宿主那份 dsh-scope 造的）
 * @param {object} options.clientModule 宿主 loader 解析出的 `@deepseek-ai/dsh-mcp-client`
 * @param {object} options.clientConfig 已求值的 mcp-client 配置
 * @param {string} options.serverName 服务器名（诊断用）
 * @param {string} options.wsPath 项目路径（诊断用）
 * @returns {{host: object, instance: object, ready: Promise<object>, dispose: () => Promise<object|undefined>, source: string}}
 */
export function mountMcpClientFiber({ connectionCtx, clientModule, clientConfig, serverName, wsPath }) {
	if (typeof connectionCtx?.plugin !== 'function') throw new Error('mountMcpClientFiber: connection context has no ctx.plugin()')
	if (typeof clientModule?.apply !== 'function' && typeof clientModule?.default?.apply !== 'function') {
		throw new Error('mountMcpClientFiber: the host mcp-client module does not expose apply()')
	}
	const statusOf = clientModule.connectionStatusOf
	if (typeof statusOf !== 'function') {
		throw new Error(`mountMcpClientFiber: the host mcp-client module does not expose connectionStatusOf() (server ${serverName} of ${wsPath}): this host generation is outside the supported window (>=0.2.2-rc.4 <0.4.0)`)
	}
	const plugin = {
		apply: clientModule.apply,
		inject: clientModule.inject,
		name: clientModule.name,
		Config: clientModule.Config,
	}
	const fiber = connectionCtx.plugin(plugin, clientConfig)
	return {
		host: fiber,
		instance: fiber,
		source: 'host-status',
		// `await fiber` 会重抛启动错误：这就是"启动失败"的唯一事实来源，不做 try/catch 吞掉。
		// 状态单元在**激活过程里**登记：刚 plugin() 时还读不到，所以句柄必须在激活结束后再取。
		ready: Promise.resolve(fiber).then(() => {
			const handle = statusOf(fiber)
			if (handle === undefined) throw new Error(`mountMcpClientFiber: connectionStatusOf() returned nothing after activation (server ${serverName} of ${wsPath})`)
			return handle
		}),
		dispose: async () => {
			// 关闭结果要**先取句柄、后关闭**：`closure()` 读的是这条连接的状态单元，关闭时才会记录结果。
			const handle = statusOf(fiber)
			await fiber.dispose()
			// 拿不到句柄 = 这条连接从未激活登记状态单元（也就没有 supervisor 在跑）；与 0.3 `dispose()`
			// 返回 `undefined` 的公开语义同义（"从未注册过连接"），交还 `undefined` 让共享池视同已关。
			if (handle === undefined) return undefined
			// 有句柄就必须给出可判定的关闭结果：`closure()` 缺失或没有返回值时按**未确认**交还，
			// 既不能伪造 `closeConfirmed: true`，也不能漏成 `undefined` 被上层误读成"从未注册连接"。
			const result = typeof handle.closure === 'function' ? handle.closure() : undefined
			if (result === undefined) {
				return { closeConfirmed: false, cleanupError: 'connectionStatusOf(fiber).closure() returned no result' }
			}
			return result
		},
	}
}
