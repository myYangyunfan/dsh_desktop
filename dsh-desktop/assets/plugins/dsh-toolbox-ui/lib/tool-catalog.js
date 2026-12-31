// 工具目录：**唯一**一处把宿主注册集合读成"定义"与"wire schema"的地方。
//
// 两代宿主的读面（可复现事实，见 host-generation.js）：
//   · 0.3：`getAll(scope)` 走该 scope 选中的 root；PTC root 下只有 `run_code`，native root 下是可见集。
//     目录用**自建独立 scope** 上的 `NativeToolRegistry` 读——该 scope 不在任何 Agent 祖先链上，
//     既不替换真实 Agent/preset root，也不改 `assembly.tools`（W0 E2 实跑过）。
//   · 0.2.2：`definitions(scope[, toolSet])`。`scope` 就是**调用方 agent**（`@deepseek-ai/dsh-tools`
//     的 `definitions` 文档原话："the viewing Agent or preset; omitted selects the global view"），
//     所以这里把 viewer 原样下传，不需要自己造 scope key；`toolSet` 是步骤准入，逐步骤传入。
//
// 三条硬约束（两代相同）：
//   1. 目录 **只读**：这里永不 `register()` 业务工具，否则它们会混进目录。
//   2. 定义对象**身份**原样保留：`ToolStep.declares()`、PTC 的 `offersBinding`、
//      连接的 `status.registers(def)` 都按 `===` 判断，投影时复制对象等于换掉归属。
//   3. schema 一律经宿主 `projectToolSchema(definition, true)`：它做 lossless 校验并断开
//      parameters 引用。Malformed schema 必须抛错，不能静默丢——也**不自己搓一份投影**，
//      那等于绕过宿主的校验，把不可无损序列化的 schema 放进模型可见面。
//
// 模块身份：`dsh-scope` 必须用**宿主那一份**（scope key 是身份比较），因此经 `ctx.loader.import`
// 解析；`dsh-tools/pipeline` 同理（只有 0.3 需要它）。loader 缺席（单测的假宿主）时退回本包依赖
// 并标记 degraded。

import { scopeParentOf as localScopeParentOf } from "@deepseek-ai/dsh-scope";
import * as localTools from "@deepseek-ai/dsh-tools";
import { rootContextOf } from "./host-context.js";
import { TOOLS_SHAPE, detectHostGeneration, toolsServiceOf } from "./host-generation.js";

const SCOPE_MODULE = "@deepseek-ai/dsh-scope";
const TOOLS_MODULE = "@deepseek-ai/dsh-tools";
const PIPELINE_MODULE = "@deepseek-ai/dsh-tools/pipeline";
const CATALOG_KEY = { dshToolboxCatalog: true };

/**
 * `own()` 的"读不到"取值。**不返回空数组**：空数组会被上层读成"这个作用域没有自己的工具"，
 * 而真相是"宿主 dsh-scope 模块还没就绪，归属判不了"。调用方必须显式处理它。
 */
const UNSUPPORTED = Symbol("toolbox.catalog.own.unsupported");

// app root -> catalog record。键与 hostStateOf 同一约定：属于某个 dsh app 实例的状态。
const catalogs = new WeakMap();

/**
 * 取得（按需创建）该 app 实例的工具目录。
 *
 * 首次调用会异步建立目录 scope；`ready` 在它可用时完成。就绪前的读取退回
 * `ctx.tools.getAll(viewer)`（Native 组成下正确，PTC 组成下只会得到 run_code），并把
 * `degraded` 置真——这是启动瞬间的窗口，面板读到 degraded 时必须如实说"目录尚未就绪"。
 *
 * @param {object} ctx 插件 context（需要 `inject` 里含 `tools`，作用域 ctx 才继承依赖 API）。
 * @returns {{ready: Promise<void>, definitions: Function, schemas: Function, own: Function, revision: Function, facts: Function, dispose: Function}}
 */
export function toolCatalogFor(ctx) {
  const root = rootContextOf(ctx) ?? ctx;
  let record = catalogs.get(root);
  if (record === undefined) {
    record = createCatalog(ctx);
    catalogs.set(root, record);
    // 目录 scope 由 ctx.plugin 建立，会随插件卸载自动释放；这里补一次显式清理，
    // 让 WeakMap 条目与监听器跟着同一次卸载走（否则同进程多次 HMR 会留下空记录）。
    if (typeof ctx?.effect === "function") {
      try {
        ctx.effect(() => () => record.dispose(), "toolbox.toolCatalog");
      } catch { /* 已 inactive 的 ctx：目录本就不可用，交给作用域树自清 */ }
    }
  }
  return record;
}

/**
 * 目录就绪的单一判据：ready/hasScope 为真即可用；否则区分"还在初始化"与"初始化已失败"。
 * 初始化失败不能永远按等待处理，否则调用方会把宿主读面永远当成暂时不可读。
 * @param {{ready?: boolean, hasScope?: boolean, settled?: boolean, availability?: string}} facts
 * @returns {'ready' | 'initializing' | 'failed'}
 */
export function catalogAvailability(facts) {
  if (facts?.availability === 'ready' || facts?.availability === 'initializing' || facts?.availability === 'failed') {
    return facts.availability;
  }
  if (facts?.ready === true || facts?.hasScope === true) return 'ready';
  return facts?.settled === true ? 'failed' : 'initializing';
}

function createCatalog(ctx) {
  const host = detectHostGeneration(ctx);
  const tools = toolsServiceOf(ctx);
  const usesRegistry = host.shape === TOOLS_SHAPE.REGISTRY;
  const state = {
    ready: false,
    settled: false,
    degraded: false,
    shape: host.shape,
    generation: host.generation,
    scope: undefined,
    registry: undefined,
    scopeFiber: undefined,
    version: 0,
    disposed: false,
    failures: new Map(),
    // 投影器一开始就有：本包把 `@deepseek-ai/dsh-tools` 声明为 peer，这份副本必然可解析。
    // loader 解析到的宿主副本在 ready 里替换上来（同一个包、纯函数，结果不依赖实例）；
    // 这样"目录就绪之前读 schema"也不会拿不到投影器——那曾经表现为一次假的读取失败。
    toolsModule: localTools,
  };

  // 工具集合每一次变化都换 revision：调用方据此决定"要不要重算投影"。
  // 这里不猜测是谁改的——`tools/change` 没有载荷，过滤只能靠猜。
  let offChange;
  try {
    offChange = typeof ctx?.on === "function" ? ctx.on("tools/change", () => { state.version += 1; }) : undefined;
  } catch { offChange = undefined; }

  const ready = (async () => {
    // 宿主那一份 dsh-scope：`own()` 的父子差分与 scope key 的身份比较都靠它。
    const scopeModule = await importHostModule(ctx, SCOPE_MODULE);
    state.scopeModule = scopeModule;
    if (!usesRegistry || scopeModule === undefined) {
      state.degraded = true;
      return;
    }
    const pipeline = await importHostModule(ctx, PIPELINE_MODULE);
    if (pipeline === undefined) {
      state.degraded = true;
      return;
    }
    // 投影器用宿主 loader 解析到的那一份（本包已经先放了一份在 state 上，见 state 的注释）。
    state.toolsModule = await toolsModuleFor(ctx);
    const { createScope } = scopeModule;
    const Registry = pipeline.NativeToolRegistry;
    if (typeof createScope !== "function" || typeof Registry !== "function") {
      state.degraded = true;
      return;
    }
    // scope key 是**模块实例私有**的 symbol：必须用宿主那一份 `scopeOf` 才能读出来。
    // scope 必须在声明了 inject 的插件里创建：作用域 ctx 继承创建者的依赖 API，
    // 否则 `scope.ctx.tools` 会以 "cannot get property tools without inject" 拒绝。
    const fiber = ctx.plugin(Object.assign((inner) => {
      const scope = createScope(inner, CATALOG_KEY);
      const registry = new Registry("toolbox tool catalog");
      // 宿主的 setRoot 把注册集合作为 inclusion 交给这个 root；root 自己不注册任何工具。
      scope.ctx.tools.setRoot(registry);
      state.scope = scope;
      state.registry = registry;
    }, { inject: ["tools"] }));
    state.scopeFiber = fiber;
    await fiber.await();
    state.ready = state.registry !== undefined;
    if (!state.ready) state.degraded = true;
  })().catch(() => {
    // 目录建不起来时不能伪装成空目录：标记 degraded，读取按宿主真实读面重试。
    state.degraded = true;
  }).finally(() => {
    state.settled = true;
  });

  /**
   * 按 viewer 读可见定义。
   * @param {object|undefined} viewer agent（0.2 直接就是 ScopeKey 载体）或 scopeKey；undefined = 全局视图
   * @param {object} [admission] 步骤准入（0.2 的 `ResolvedToolSet`；0.3 由注册集合承担）
   * @returns {readonly object[]}
   */
  function definitions(viewer) {
    if (state.registry !== undefined) return state.registry.getAll(viewer);
    if (typeof tools?.getAll === "function") return tools.getAll(viewer);
    state.degraded = true;
    return [];
  }

  // 归属判定：某 scope 自己注册的那一层 = 该 scope 的可见集合 减去 父 scope（或全局）的可见集合，
  // 按**定义身份**做差。不看名字前缀——前缀只能选候选，不能证明归属。
  //
  // 父链必须由**宿主那一份** dsh-scope 读出：scope key 是模块实例私有的 symbol，拿本包副本去问
  // 另一份实例的 key 会得到错答案（症状是"工具对所有项目可见"）。真实宿主恒有 loader，所以
  // 生产路径永远是宿主那一份；只有 loader 缺席的夹具才退回本包依赖，并**如实标源**。
  function own(scopeKey) {
    const hostScope = state.scopeModule;
    let parent;
    if (typeof hostScope?.scopeParentOf === "function") {
      state.scopeSource = "host-loader";
      parent = hostScope.scopeParentOf(scopeKey);
    } else if (typeof ctx?.loader?.import === "function") {
      // 宿主有 loader 时 scope key 只认宿主那一份 dsh-scope：模块尚未就绪就如实报"判不了"，
      // 绝不能退回本包依赖副本去问（跨模块 Symbol 身份不同，会静默得出错误的父子归属）。
      return UNSUPPORTED;
    } else if (typeof localScopeParentOf === "function") {
      state.scopeSource = "plugin-dependency";
      parent = localScopeParentOf(scopeKey);
    } else {
      return UNSUPPORTED;
    }
    const scoped = definitions(scopeKey);
    const inherited = new Set(definitions(parent));
    return scoped.filter((definition) => !inherited.has(definition));
  }

  function schemas(viewer) {
    return definitions(viewer).map((definition) => project(definition));
  }

  function project(definition) {
    try {
      const hostProjector = state.toolsModule?.projectToolSchema;
      if (typeof hostProjector !== "function") {
        // 0.2.2 与 0.3 都导出 `projectToolSchema`。缺席说明宿主契约变了——这时**不能**
        // 自己搓一份"同形投影"顶上：那会绕过宿主的 lossless 校验，把 malformed schema
        // 悄悄放进模型可见面（旧实现为 0.2.1 保留了这条路，随窗口收窄一并删掉）。
        throw new Error("host @deepseek-ai/dsh-tools does not export projectToolSchema: refusing to hand out an unvalidated schema");
      }
      return hostProjector(definition, true);
    } catch (error) {
      state.failures.set(definition?.name ?? "<unnamed>", error?.message ?? String(error));
      throw error;
    }
  }

  /**
   * 一个**作用域载体**（MCP 条目的 `fiber.ctx` / 会话的 `agent.ctx`）自己那一层的 wire schema。
   *
   * 三步，按"事实有多硬"排：
   *   1. 宿主 `dsh-scope` 的 scope key → 让宿主的 tools 服务按那一层解析（0.3 走自建 registry
   *      的 `getAll`，0.2.2 走 `definitions(scopeKey)`）。真宿主恒能走到这一步。
   *   2. scope key 读不出来（目录还没就绪，或 loader 缺席的夹具）→ 用**载体自己的 tools 服务**：
   *      0.2 的条目/会话作用域各自持有一份，`schemas()` 返回的就是它那一层；
   *      0.3 的服务里没有 `schemas`/`definitions`，所以这一步在 0.3 上自然不触发。
   *   3. 还不行时，把 `viewer`（会话对象本身）原样交给宿主读面。
   *
   * 读不到返回 `undefined`：那是"不知道"，与"这一层没有工具"（`[]`）不是一回事。
   * @param {object|undefined} context 作用域载体（提供 scope key 或自己的 tools 服务）
   * @param {{viewer?: object, project?: boolean}} [options]
   *   `viewer`：最后一步的读面入参（会话那边就是 agent 本身）；
   *   `project`：是否把定义投影成 wire schema（`metadataOnly` 读取时不需要）。
   * @returns {readonly object[]|undefined}
   */
  function scopeSchemas(context, options = {}) {
    const projectOf = (list) => (options.project === false ? list : list.map((definition) => project(definition)));
    const scopeKey = state.scopeModule?.scopeOf?.(context);
    if (scopeKey !== undefined) return projectOf(definitions(scopeKey));
    const scoped = context?.tools;
    if (typeof scoped?.schemas === "function") {
      const listed = scoped.schemas();
      if (Array.isArray(listed)) return listed;
    }
    if (typeof scoped?.definitions === "function") {
      const listed = scoped.definitions(context);
      if (Array.isArray(listed)) return projectOf(listed);
    }
    if (options.viewer === undefined) return undefined;
    return projectOf(definitions(options.viewer));
  }

  async function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    try { offChange?.(); } catch { /* 监听器随 ctx 释放是幂等的 */ }
    const scope = state.scope;
    state.scope = undefined;
    state.registry = undefined;
    if (scope !== undefined) {
      try { await scope.dispose(); } catch { /* 释放失败不该拦住卸载 */ }
    }
    catalogs.delete(rootContextOf(ctx) ?? ctx);
  }

  return {
    ready,
    definitions,
    own,
    schemas,
    scopeSchemas,
    project,
    // scope key 只能由宿主那一份 dsh-scope 读出来（symbol 是模块实例私有的）；
    // 目录未就绪时返回 undefined，调用方据此跳过该作用域，而不是拿本包副本误读。
    scopeOf: (context) => state.scopeModule?.scopeOf?.(context),
    // 继承层（父作用域 + 全局）的有效定义：只看祖先链，含祖先的 restrict/条件工具过滤，
    // 不含 viewer 自己作用域上的限制与注册。父链模块未知时返回 undefined（"读不到"，不是空集）。
    inheritedDefinitions: (viewer) => {
      let parent;
      if (typeof state.scopeModule?.scopeParentOf === "function") {
        parent = state.scopeModule.scopeParentOf(viewer);
      } else if (typeof ctx?.loader?.import === "function") {
        return undefined;
      } else if (typeof localScopeParentOf === "function") {
        parent = localScopeParentOf(viewer);
      } else {
        return undefined;
      }
      return definitions(parent);
    },
    // 作用域父链（与 inheritedDefinitions 同一来源）：available:false 表示宿主 scope 模块
    // 尚未就绪或无法读取，调用方不得把它当成"没有父作用域"；parent:undefined 是真实的根作用域。
    parentOf: (viewer) => {
      if (typeof state.scopeModule?.scopeParentOf === "function") {
        return { available: true, parent: state.scopeModule.scopeParentOf(viewer) };
      }
      if (typeof ctx?.loader?.import === "function") return { available: false };
      if (typeof localScopeParentOf === "function") {
        return { available: true, parent: localScopeParentOf(viewer) };
      }
      return { available: false };
    },
    revision: () => state.version,
    facts: () => ({
      ready: state.ready,
      // ready 与 degraded 都可能在启动瞬间为 false；settled 才能区分"还在初始化"与"初始化已失败"。
      settled: state.settled,
      availability: state.ready || state.scope !== undefined
        ? "ready"
        : state.settled ? "failed" : "initializing",
      degraded: state.degraded,
      generation: state.generation,
      shape: state.shape,
      hasScope: state.scope !== undefined,
      scopeSource: state.scopeSource,
      version: state.version,
      failures: [...state.failures.keys()],
    }),
    dispose,
  };
}

/**
 * 经宿主 loader 解析模块；loader 不可用时返回 undefined（调用方标记 degraded）。
 * @param {object} ctx 插件 context
 * @param {string} name 裸模块名（可含子路径）
 * @returns {Promise<object|undefined>}
 */
async function importHostModule(ctx, name) {
  const loader = ctx?.loader;
  if (typeof loader?.import !== "function") return undefined;
  try {
    return await loader.import(name);
  } catch {
    return undefined;
  }
}

/**
 * 用来做 schema 投影的 `@deepseek-ai/dsh-tools` 模块。
 *
 * 优先 loader 解析到的那一份（真宿主上就是宿主自己那份实例）。loader 返回的模块**可能不含
 * 投影器**——夹具里的桩就是这种形状；此时用本包声明为 peer 的副本，二者是同一个包、
 * `projectToolSchema` 是纯函数，投影结果不依赖模块实例。
 *
 * 两步都要求投影器**真实存在**：投影只能由宿主实现（lossless 校验在里面）。都不含时
 * 返回最后拿到的那一份，由 {@link project} 当场报错——不自搓一份同形投影顶上。
 * @param {object} ctx 插件 context
 * @returns {Promise<object|undefined>}
 */
async function toolsModuleFor(ctx) {
  const hosted = await importHostModule(ctx, TOOLS_MODULE);
  if (typeof hosted?.projectToolSchema === "function") return hosted;
  if (typeof localTools?.projectToolSchema === "function") return localTools;
  return hosted ?? localTools;
}

export { TOOLS_MODULE, PIPELINE_MODULE, SCOPE_MODULE };
