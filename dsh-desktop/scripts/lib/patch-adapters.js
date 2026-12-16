'use strict';

// ---------------------------------------------------------------------------
// 补丁适配器（唯一 transform 收口）。
//
// 所有运行时补丁的「变换」纯函数都从这里取用：
//   - runtime-patches.js 的 9 个 transform 原样 re-export（变换实现仍留在该
//     模块，锚点常量/注入代码字节级不变）；
//   - 原 main.js 内联的 transform 在此声明化（profile-patch-guard /
//     plugin-inventory-tab-merge / profile patch-layer guard 等；workspace-search-rail /
//     settings-section-guard 等锚点已随换代消失者，要么在函数上方写明休眠理由留在休眠名单里，要么直接删除，
//     见 unit-patch-deps-coverage.test.js G 的可达性判据；image-send /
//     vision-key / vision-toggle 一族属「只为已退役插件存在」，2026-10 连常量带
//     transform 整体删除，理由见下方退役说明）；
//   - profile-bundle-guard-appboot 与 profile-patch-layer-guard 两个 transform
//     委托 profile-bundle-heal.js 的唯一实现（rc.2 起 profile-boot 半边装配面消失，
//     原 profile-bundle-guard-profileboot 由 readProfilePatches 层的补丁层防护取代）；
//   - 包级补丁（web-search / menu-viewport / session-manage /
//     open-project-dir / workspace-pin / session-persistence）以「node_modules
//     根应用器」形态收口，patch-runner 直接调用，不复制其锚点逻辑。
//
// 本模块不读写文件（除 rootAppliers 委托的 patch-*.js 外），纯声明。
// ---------------------------------------------------------------------------

const {
  transformFlashFix,
  transformPersistenceAll,
  transformReleasedV0KeysTolerance,
  transformLegacySlotKey,
  transformSlotUnkeyedCompat,
  transformSlotErrorIsolation,
  transformShellDescriptionOptional,
  transformAttachmentMimeTrust,
  transformHistoryPageSize,
  SLOT_KEY_COMPAT_MARKER,
  SLOT_UNKEYED_COMPAT_MARKER,
  SLOT_ERROR_ISOLATE_MARKER,
  SLOT_ERROR_ISOLATE_MARKER_V2,
  HISTORY_PAGE_MARKER,
  // 会话持久化族正向替换对（pristine 逆运算按引用登记，不在测试里抄第二份）。
  PERSISTENCE_TORN_HEAD,
  PERSISTENCE_TORN_HEAD_V2,
  PERSISTENCE_FRAME_LOOP_OLD,
  PERSISTENCE_FRAME_LOOP_NEW,
  PERSISTENCE_WRITE_OLD,
  PERSISTENCE_WRITE_NEW,
  PERSISTENCE_COMPLETE_CHECK,
  PERSISTENCE_COMPLETE_CHECK_NEW,
  PERSISTENCE_CORRUPT_OLD,
  PERSISTENCE_CORRUPT_NEW,
  RELEASED_V0_HISTORY_MARKER,
} = require('./runtime-patches');

// journal-stream 历史续读补丁（BUG1：不连续历史页断头锁死 hasMore）。
// 独立模块，避免向 runtime-patches.js 插入含制表符/换行的字面量时误伤其正则。
const {
  transformJournalPrependContinuity,
  JOURNAL_PREPEND_MARKER,
} = require('./journal-history-patches');

// 聊天历史滚到顶自动翻页补丁（BUG1 体验收口：IntersectionObserver 顶部哨兵）。
const {
  transformChatAutoLoadOlder,
  CHAT_AUTOLOAD_MARKER,
} = require('./chat-scroll-patches');

// 会话装配「可观测化 + 自愈」补丁（BUG2 吞消息：捕获被静默吞的装配抛错，
// 从完整连续窗口安全重建 + 去重可见告警）。
const {
  transformConversationAssemblyResilience,
  ASSEMBLY_RESILIENCE_MARKER,
} = require('./assembly-resilience-patches');

const {
  PROFILE_BUNDLE_GUARD_MARKER,
  APP_BOOT_PATCH_LAYER_GUARD_MARKER,
  applyAppBootBundleGuard,
  applyAppBootPatchLayerGuard,
} = require('../../profile-bundle-heal');

// dsh-app-boot 的 bootstrapIncludes 单例化（macOS 路径大小写导致同一模块被
// ESM 加载两次、模块级 WeakMap 分裂 → profile reload 必抛 → 设置全线不可存）。
// 详见 appboot-singleton-patch.js 顶部的完整取证链。
const {
  BOOTSTRAP_SINGLETON_MARKER,
  applyBootstrapIncludesSingleton,
} = require('./appboot-singleton-patch');

// 包级补丁（node_modules 根应用器，唯一实现；签名 (nmRoot, log) => number）。
const { patchWebSearchBaseUrl } = require('../patch-web-search-baseurl');
const { patchMenuViewport } = require('../patch-menu-viewport');
const { patchOpenProjectDir } = require('../patch-open-project-dir');
const { patchWorkspacePin } = require('../patch-workspace-pin');
const { patchSessionPersistence } = require('../patch-session-persistence');
// 对话删除 / 归档管理补丁（删除 + 恢复归档 + 设置内归档管理链路；孤儿进程
// 清理已内联到 deleteSession，不再单列 session-orphans 补丁）。
const { patchSessionManage } = require('../patch-session-manage');
const { patchToolSourceCompat } = require('./tool-source-patch');
// 【已退役 0.2.1-rc.1】pi-ai opencode-go 模型目录补丁（deepseek-v4-flash-vision-exp）
// 连脚本一起删除——端点与 catalog 都不再有该型号，取证见 patch-registry 同位置注释。
// pi-ai 余额判定前置补丁（F2：第三方 provider 欠费 401+CreditsError 误判 AUTH
// →「API key is invalid」；此前仅 postinstall 应用，node_modules 刷新即丢，v0.5.3
// payload 实测缺失，补进 boot 期注册表幂等自愈）。
const { patchPiAiCredits } = require('../patch-pi-ai-credits');
// pi-ai 手声明路由思考档位默认（F4：v0.5.3「第三方思考强度不生效」——自定义
// 供应商模型条目无 reasoningEfforts 字典时 pi-ai 回落 reasoning:false，控件
// 永不出现；手声明条目回落标准 OpenAI 档位字典，开箱即用且未选档位不发字段）。
const { patchPiAiReasoningDefaults } = require('../patch-pi-ai-reasoning-defaults');
// pi-ai 裸 400/413 no body 友好文案补丁（第三方 OpenAI 兼容端点该形态是
// 模糊信号：超窗或供应商网关拒绝/故障两成因并列提示，避免「400 status code
// (no body)」死谜语，也不再误报成超限误导用户）。
const { patchPiAiOverflowMessage } = require('../patch-pi-ai-overflow-message');
// 设置写入韧性（PR5：v0.5.2「添加供应商没反应/灰」两层根治——设置页命名空间自愈 +
// settings-conflict 静默重试）。
// 0.2.0-rc.2：孤儿锁自愈那半边已退役（上游 withFileLock 原生 takeOverExitedLock，
// 见 patch-registry 退役说明），其 root 应用器接线随之摘除；
// patchAtomicWriteOrphanLock / transformOrphanLock 保留在
// patch-settings-write-resilience.js 内休眠，别在版本回退时误恢复。
const { patchSettingsModelsResilience } = require('./patch-settings-write-resilience');
// 0.2.0-rc.2：model-image-input 已退役（上游原生 inputModalities 控件 + adopt
// 白名单 + 门槛语义三处前提全部失效），root 应用器接线摘除；
// patch-model-image-input.js 保留休眠（参照 token-meter-clamp 先例）。
// 插件 client bundle 到达瞬态失败重试（E2/问题A：bundle script ... failed to
// load 单次 404/换内核即永久失败——浏览器半边 script 重试 + serveBundle 读盘
// 瞬态码短重试）。
const { patchBundleArrivalRetry } = require('./bundle-arrival-retry-patch');
// 工具调度器缺席防崩（E2/问题B：reading 'prepare'——agent-loop 跨副本解析守卫 +
// dsh-tools Symbol.for 全局镜像）。
const { patchSchedulerGuard } = require('./scheduler-guard-patch');
// 工具调用 name 为空指引（unknown tool ""——ToolNotFoundError 对空 name 特判
// 三向指引：协议错位 / 中转网关剥离 / 模型输出崩坏，非空 name 原语义不变）。
const { patchEmptyToolName } = require('./empty-tool-name-patch');
// 注：tool-name-mojibake（工具名 ¬ 噪音归一化）、schema-boolean-required
// （pi-ai google 路径布尔 required 出口清洗）、preset-seat-fix（0.1.5-rc.1 上游
// 原生修复 busy 复位）与 token-meter-clamp（0.1.5-rc.1 新公式恒非负）均已从
// boot 编排退役，其 rootAppliers 导出一并摘除（ta6 B 哨兵：无 spec 引用的导出
// 即红）。实现与单测保留在各自 patch 文件，需要时重登记 spec。

// ---------------------------------------------------------------------------
// 【已退役·2026-10 内置伴随插件批量拆除】文本模型自动识图（image-send-fix 及
// 其 vision-key / vision-toggle 两个休眠变体）的 transform 与全部锚点常量整体
// 删除。判据是「只为已退役插件存在」：注入体读的就是 dsh-vision 的设置命名空间
// （settings.get("dsh-vision") + describe 回落），门槛替换体也只为把图片转述成
// 文字再发；识图插件不在，这条 transform 连一条能跑到的路径都没有（旧内核树里的
// describeImagesWithVision helper 也随补丁态一并消失）。同批删除的还有
// scripts/verify-vision-upgrade.js（只检 assets/plugins/dsh-vision 与 settings.yaml
// 的 dsh-vision: 段）。
// 历史沿革（0.1.2-alpha.1 随内核拆分摘除 → alpha.5 按真实代码重锚并重新登记 →
// apiKey 宿主侧读取与 enabled 总开关内联进 helper 后两个变体转休眠）见
// CHANGELOG 与 git 记录。「锚点失配即自然退役」的休眠参照改指仍留在本文件的
// workspace-search-rail-fix（休眠名单见 unit-patch-deps-coverage.test.js G 的可达性判据）。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// dsh 装配层防护：profile patch 损坏自愈加载（原 applyProfilePatchGuard）。
// ---------------------------------------------------------------------------
const PROFILE_PATCH_GUARD_MARKER = 'function loadUserPatchLayer';
// 0.1.5-rc.1 重锚：loadProfileDirectory 的 patches 从对象键值改为 const 语句形态。
const PROFILE_PATCH_GUARD_CALL_SITE = '\tconst patches = options.userLayer !== false && existsSync(patchPath) ? loadOverlayPatches(binName, patchPath) : [];';
const PROFILE_PATCH_GUARD_CALL_REPLACEMENT = '\tconst patches = loadUserPatchLayer(binName, patchPath, options);';
const PROFILE_PATCH_GUARD_INSERT_AFTER = '\treturn parsePatchList(binName, file, content, "overlay");\n}';
const PROFILE_PATCH_GUARD_INJECTED =
  '/** dsh-desktop guard: the profile\'s own patch layer is user-owned data; a broken file must not brick\n' +
  ' * the surface. Back the broken file up, reset the layer to an empty list, and boot without it.\n' +
  ' */\n' +
  'function loadUserPatchLayer(binName, patchPath, options) {\n' +
  '\tif (options.userLayer === false || !existsSync(patchPath)) return [];\n' +
  '\ttry {\n' +
  '\t\treturn loadOverlayPatches(binName, patchPath);\n' +
  '\t} catch (error) {\n' +
  '\t\ttry {\n' +
  '\t\t\tconst backup = `${patchPath}.broken-${Date.now()}`;\n' +
  '\t\t\twriteFileSync(backup, readFileSync(patchPath, "utf8"));\n' +
  '\t\t\twriteFileSync(patchPath, "# recovered by dsh: the previous content failed to parse and was moved to\\n# " + backup + "\\n[]\\n");\n' +
  '\t\t} catch {}\n' +
  '\t\tprocess.stderr.write(`${binName}: ${patchPath} failed to parse (${String(error?.message ?? error)}); the broken file was moved aside and the profile booted without its patch layer\\n`);\n' +
  '\t\treturn [];\n' +
  '\t}\n' +
  '}';

function transformProfilePatchGuard(src, file) {
  if (src.includes(PROFILE_PATCH_GUARD_MARKER)) return { status: 'already' }; // 已应用（幂等，静默）
  if (!src.includes(PROFILE_PATCH_GUARD_CALL_SITE) || !src.includes(PROFILE_PATCH_GUARD_INSERT_AFTER)) {
    return { status: 'anchor-missing', detail: file + ' 锚点未匹配（dsh 版本可能已变化），跳过' };
  }
  const out = src.replace(PROFILE_PATCH_GUARD_CALL_SITE, PROFILE_PATCH_GUARD_CALL_REPLACEMENT);
  return { status: 'changed', src: out.replace(PROFILE_PATCH_GUARD_INSERT_AFTER, PROFILE_PATCH_GUARD_INSERT_AFTER + '\n\n' + PROFILE_PATCH_GUARD_INJECTED) };
}

// ---------------------------------------------------------------------------
// profile bundle 装配防护（原 applyProfileBundleGuard 的两个 transform）。
// ---------------------------------------------------------------------------
function transformProfileBundleAppBoot(src, file) {
  const out = applyAppBootBundleGuard(src);
  if (!out.changed) {
    if (!src.includes(PROFILE_BUNDLE_GUARD_MARKER)) {
      return { status: 'anchor-missing', detail: file + ' 锚点未匹配（dsh 版本可能已变化），跳过' };
    }
    return { status: 'already' }; // 已注入（幂等，静默）
  }
  return { status: 'changed', src: out.src };
}

// ---------------------------------------------------------------------------
// 用户补丁层自愈（0.2.0-rc.2 起收口到 dsh-app-boot 的 readProfilePatches）。
// ---------------------------------------------------------------------------
function transformProfilePatchLayerGuard(src, file) {
  const out = applyAppBootPatchLayerGuard(src);
  if (!out.changed) {
    if (!src.includes(APP_BOOT_PATCH_LAYER_GUARD_MARKER)) {
      return { status: 'anchor-missing', detail: file + ' 锚点未匹配（dsh 版本可能已变化），跳过' };
    }
    return { status: 'already' }; // 已注入（幂等，静默）
  }
  return { status: 'changed', src: out.src };
}

// ---------------------------------------------------------------------------
// dsh-app-boot bootstrapIncludes 单例化（2026-10-11 macOS 实机取证）。
//
// 背景与取证链见 scripts/lib/appboot-singleton-patch.js 顶部：macOS 壳 spawn
// 内核用 `Contents/resources`、loader 走 `Contents/Resources`，同一份
// dsh-app-boot 被 ESM 按 URL 字符串大小写敏感判成两个模块实例，各自持一份
// 模块级 WeakMap；profile reload 取 bootstrapIncludes.get(ctx) 落空即抛
// `requires the root Include entry`，被 dsh-api-settings-controller 包成
// `settings/rejected` → 任何设置写入全失败（引导页 + 设置页一起）。
//
// 修法：WeakMap 提升到 globalThis 上惰性建（`??=`），两个实例共享一张表；
// 顺带把 reconcile 落空时的静默 throw 补一条可检索日志。语义不变式：仍是
// WeakMap、键仍是 ctx，仍弱引用不泄漏，只换存放位置。
//
// 幂等：marker 短路 already；两处锚点任一失配即整体不写（不半改），由
// 调用方按 marker 判 anchor-missing —— 上游若原生修好，本补丁自然退役。
// ---------------------------------------------------------------------------
function transformAppBootBootstrapSingleton(src, file) {
  const out = applyBootstrapIncludesSingleton(src);
  if (!out.changed) {
    if (!src.includes(BOOTSTRAP_SINGLETON_MARKER)) {
      return {
        status: 'anchor-missing',
        detail: file + ' 锚点未匹配（dsh 版本可能已变化），跳过',
      };
    }
    return { status: 'already' }; // 已注入（幂等，静默）
  }
  return { status: 'changed', src: out.src };
}

// ---------------------------------------------------------------------------
// 【已退役】dsh-settings 注册防护：0.2.0-rc.2 起 SettingsForms 不再有消费侧
// register/installSection 调用点（this.register 全树 0 命中），设置行改由
// configEditor.configuration() 派生，describe() 的抛错已被上游 invalidate()
// 的 try/catch + logger.error 收口，legacy settings.yaml 逐 section try/catch。
// 防护失去插入点，故连 transform 一起删除。
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 【休眠·已被上游取代】dsh-client-ui-workspace 搜索栏修复（原 applyWorkspaceSearchRailFix）。
// 本函数未导出、未登记、无人调用（unit-patch-deps-coverage
// 守卫 G 会钉住这一事实并要求此处必须有【休眠】标注）。休眠依据：v0.6.0 alpha.2
// 重靶期摘除注册表条目，0.1.2-alpha.2 起上游原生包含同款守卫（guard + deps 双全，
// pristine :L1991 实证），补丁无增量。定义保留仅供历史安装副本回滚审计与 rc.7
// 及更早形态参考——不要据此以为现树还缺这个修复。
// ---------------------------------------------------------------------------
const WORKSPACE_SEARCH_RAIL_MARKER = 'dsh-desktop fix: rail search expansion';
// rc.8 起上游原生包含了同款守卫（无 marker 注释的裸形态）：`if (!wide ||
// !searchExpanded || searchOnExpand) return;`。命中即视为已修复（幂等），
// rc.7 及更早仍走下方 OLD 锚点路径（双形态兼容）。
const WORKSPACE_SEARCH_RAIL_NATIVE = 'if (!wide || !searchExpanded || searchOnExpand) return;';
const WORKSPACE_SEARCH_RAIL_OLD_GUARD = '\t\t\t\tif (!wide || !searchExpanded) return;';
const WORKSPACE_SEARCH_RAIL_NEW_GUARD = '\t\t\t\tif (!wide || !searchExpanded || searchOnExpand) return; // ' + WORKSPACE_SEARCH_RAIL_MARKER;
const WORKSPACE_SEARCH_RAIL_OLD_DEPS = '\t\t\t}, [\n\t\t\t\tnormalizedQuery,\n\t\t\t\twide,\n\t\t\t\tsearchExpanded\n\t\t\t]);';
const WORKSPACE_SEARCH_RAIL_NEW_DEPS = '\t\t\t}, [\n\t\t\t\tnormalizedQuery,\n\t\t\t\twide,\n\t\t\t\tsearchExpanded,\n\t\t\t\tsearchOnExpand\n\t\t\t]);';

function transformWorkspaceSearchRailFix(src, file) {
  if (src.includes(WORKSPACE_SEARCH_RAIL_MARKER)) return { status: 'already' };
  // rc.8+ 原生守卫（无 marker）：视为已修复，不算版本漂移。
  if (src.includes(WORKSPACE_SEARCH_RAIL_NATIVE)) return { status: 'already' };
  if (!src.includes(WORKSPACE_SEARCH_RAIL_OLD_GUARD) || !src.includes(WORKSPACE_SEARCH_RAIL_OLD_DEPS)) {
    return { status: 'anchor-missing', detail: '锚点未匹配（dsh 版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(WORKSPACE_SEARCH_RAIL_OLD_GUARD, WORKSPACE_SEARCH_RAIL_NEW_GUARD).replace(WORKSPACE_SEARCH_RAIL_OLD_DEPS, WORKSPACE_SEARCH_RAIL_NEW_DEPS) };
}

// ---------------------------------------------------------------------------
// K25 手动排序拖拽失效修复（dsh-client-ui-workspace 会话行拖拽）。
//
// 根因：会话行 HTML5 拖拽在 onDragStart 里 setDrag（React 18 批处理，非离散
// 事件默认优先级，不保证同步 flush），随后浏览器连续派发 dragover/drop 时，
// 行级 onDragOver/onDrop 闭包里的 `drag.active`（渲染期布尔）仍是上一次渲染的
// false，导致 e.preventDefault() 未执行 → 浏览器判定目标不可 drop → 拖拽无效，
// 顺序既未提交也未持久化。修法：在 onDragStart 内用 react-dom 的 flushSync 同步
// 提交 drag 状态，确保首个 dragover 到达前 drag.active 已更新为 true。
// 仅改会话行（node.id）拖拽起点，不动工作区行（row.key）、不动排序/持久化逻辑。
// ---------------------------------------------------------------------------
const MANUAL_SORT_DRAG_MARKER = 'dsh-desktop fix: manual sort drag sync';

// 0.2.2-rc.1 的可读多行形态：保留，供历史产物与既有夹具复算。
const MANUAL_SORT_DRAG_REQUIRE_ANCHOR = 'let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");';
const MANUAL_SORT_DRAG_REQUIRE_INSERT = MANUAL_SORT_DRAG_REQUIRE_ANCHOR + '\n\t\tlet react_dom = require("react-dom"); // ' + MANUAL_SORT_DRAG_MARKER;

const MANUAL_SORT_DRAG_START_ANCHOR = 'e.dataTransfer.setData("text/plain", node.id);\n\t\t\t\t\t\tdrag.start();';
const MANUAL_SORT_DRAG_START_FIX = 'e.dataTransfer.setData("text/plain", node.id);\n\t\t\t\t\t\treact_dom.flushSync(() => {\n\t\t\t\t\t\t\tdrag.start();\n\t\t\t\t\t\t});';

// 0.2.2-rc.2 起重锚：client bundle 整体压缩——require 行没有空格、拖拽起点压成
// `e.dataTransfer.setData(`text/plain`,node.id);drag.start();`（注意是 row.key，不是 node.id）。
// 压缩产物是单行文件：插入体若用 `//` 注释会吃掉后半份文件，所以这里用块注释并显式补换行。
// 0.3.0-rc.2 再重锚：primitives 进口改成 `/client` 子路径并单独 require react；
// 会话行拖拽起点被包进 `if(reorderDraggable){…}`，且主 MIME 改用 SESSION_DRAG_TYPE
// （只有 reorder 开启时才写 text/plain）。锚点按压缩字节逐字录，插入体仍是块注释 + 换行。
const MANUAL_SORT_DRAG_REQUIRE_ANCHOR_MIN = 'let react=require("react");';
const MANUAL_SORT_DRAG_REQUIRE_INSERT_MIN = MANUAL_SORT_DRAG_REQUIRE_ANCHOR_MIN + '\nlet react_dom=require("react-dom"); /* ' + MANUAL_SORT_DRAG_MARKER + ' */\n';

const MANUAL_SORT_DRAG_START_ANCHOR_MIN = 'if(reorderDraggable){e.dataTransfer.setData(`text/plain`,node.id);drag.start()}';
const MANUAL_SORT_DRAG_START_FIX_MIN = 'if(reorderDraggable){e.dataTransfer.setData(`text/plain`,node.id);react_dom.flushSync(()=>{drag.start()})}';

function transformManualSortFix(src, file) {
  if (src.includes(MANUAL_SORT_DRAG_MARKER)) return { status: 'already' };
  const hasMin = src.includes(MANUAL_SORT_DRAG_REQUIRE_ANCHOR_MIN) && src.includes(MANUAL_SORT_DRAG_START_ANCHOR_MIN);
  const hasLegacy = src.includes(MANUAL_SORT_DRAG_REQUIRE_ANCHOR) && src.includes(MANUAL_SORT_DRAG_START_ANCHOR);
  if (!hasMin && !hasLegacy) {
    return { status: 'anchor-missing', detail: '锚点未匹配（dsh 版本可能已变化），跳过 ' + file };
  }
  const [reqAnchor, reqInsert, startAnchor, startFix] = hasMin
    ? [MANUAL_SORT_DRAG_REQUIRE_ANCHOR_MIN, MANUAL_SORT_DRAG_REQUIRE_INSERT_MIN, MANUAL_SORT_DRAG_START_ANCHOR_MIN, MANUAL_SORT_DRAG_START_FIX_MIN]
    : [MANUAL_SORT_DRAG_REQUIRE_ANCHOR, MANUAL_SORT_DRAG_REQUIRE_INSERT, MANUAL_SORT_DRAG_START_ANCHOR, MANUAL_SORT_DRAG_START_FIX];
  let out = src.replace(reqAnchor, reqInsert);
  out = out.replace(startAnchor, startFix);
  return { status: 'changed', src: out };
}


// ---------------------------------------------------------------------------
// 插件页标签合并补丁（原 applyPluginInventoryTabMergeFix）。
// ---------------------------------------------------------------------------
const PLUGIN_INVENTORY_TAB_MARKER = 'dsh-desktop fix: hide inventory tab';
// 0.2.2-rc.2 重锚：settings-plugins 的 lib/client.js 变成压缩产物（8KB / 3 行），
// 上一代按 2-tab 缩进写的多行锚点 0 命中。压缩态里 tabs 派生是单行语句
// `tabs=ctx.slots.entries(`settings.plugins.tab`).map(entry=>({...`
// ——整行唯一，且 filter 插在 entries(...) 与 map(...) 之间，不改变后续逐字内容。
// 注意注入体末尾必须补一个换行：该文件是一整行，`// marker` 后面若直接接原有
// 后续字节（`id:entry.options.id??...`），整行余下产物会被注释掉。
const PLUGIN_INVENTORY_TAB_OLD = 'tabs=ctx.slots.entries(`settings.plugins.tab`).map(entry=>({';
const PLUGIN_INVENTORY_TAB_NEW = 'tabs = ctx.slots.entries("settings.plugins.tab").filter((entry) => (entry.options.id ?? "") !== "all").map((entry) => ({ // ' + PLUGIN_INVENTORY_TAB_MARKER + '\n';

function transformPluginInventoryTabMergeFix(src, file) {
  if (src.includes(PLUGIN_INVENTORY_TAB_MARKER)) return { status: 'already' };
  if (!src.includes(PLUGIN_INVENTORY_TAB_OLD)) {
    return { status: 'anchor-missing', detail: '锚点未匹配（dsh 版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(PLUGIN_INVENTORY_TAB_OLD, PLUGIN_INVENTORY_TAB_NEW) };
}

// ---------------------------------------------------------------------------
// 持久 shell 停止修复（会话内停止任务停不下来，Windows 主现场）。
//
// 根因（调查定案）：持久 shell 工具 executeCommand 里 `await operation.done`
// 在用户中止后只能等 PTY 侧 300s 发送超时才醒来——中止动作只是向 PTY 写
// \x03，对 trap/忽略 SIGINT 的命令（dev server 等）无效；而兜底杀梯
// （SIGTERM/SIGKILL descendants）在 Windows 上因 node-pty 1.2.0-beta.15
// 返回 pid=0、rootIdentity 恒 undefined 而恒空，是死代码。实测
// terminal.kill()（经 shells.reset 收口）能杀掉附着进程（含 Ctrl+C 掩码者）。
//
// 修法：`await operation.done` 改为与「工具 signal 的 abort latch」race；
// abort 先醒即 shells.reset(...) 复位会话，让 terminal.kill() 生效。正常
// 完成路径逐字不变（race 只加 abort 分支）；pwsh / bash 两包共用同一
// transform，方言（reset reason 措辞）按包内既有字面量推导。
// 上游修复意向：上游在 persistent 工具内内置 abort race 后，本补丁经
// already / anchor-missing 自然退役（参照 workspace-search-rail-fix 休眠先例）。
// ---------------------------------------------------------------------------
const PERSISTENT_ABORT_RACE_MARKER = 'dsh-desktop fix: race the persistent send against tool abort';
const PERSISTENT_ABORT_RACE_ANCHOR = '\t\t\t\tfirst = false;\n\t\t\t\tresult = await operation.done;';
// `upstream` 形参名护栏：注入代码直接引用 upstream；若上游重命名形参而
// 锚点串恰好仍命中，会在运行时抛 ReferenceError。此锚点证明 executeCommand
// 内仍是 `deadline(upstream, ...)` 原名，缺它按失配跳过（不冒险注入）。
const PERSISTENT_ABORT_RACE_SCOPE_GUARD = 'deadline(upstream, config.timeoutMs, TIMEOUT_CODE)';

function persistentAbortRaceInjection(reason) {
  return '\t\t\t\tfirst = false;\n' +
    '\t\t\t\t// ' + PERSISTENT_ABORT_RACE_MARKER + '. On Windows the kill ladder is dead code\n' +
    '\t\t\t\t// (node-pty 1.2.0-beta.15 reports pid=0, so descendants() never resolves the tree)\n' +
    '\t\t\t\t// and a bare \\x03 cannot stop commands that trap/ignore SIGINT (dev servers),\n' +
    '\t\t\t\t// so this await used to hang until the 300s send timeout. Racing the tool abort\n' +
    '\t\t\t\t// signal lets us reset now; terminal.kill() does kill attached processes.\n' +
    '\t\t\t\tconst abortWake = { dshDesktopToolAbort: true };\n' +
    '\t\t\t\tlet wakeOnToolAbort = null;\n' +
    '\t\t\t\tconst abortLatch = new Promise((wake) => {\n' +
    '\t\t\t\t\twakeOnToolAbort = () => wake(abortWake);\n' +
    '\t\t\t\t\tif (upstream.aborted) wake(abortWake);\n' +
    '\t\t\t\t\telse upstream.addEventListener("abort", wakeOnToolAbort, { once: true });\n' +
    '\t\t\t\t});\n' +
    '\t\t\t\ttry {\n' +
    '\t\t\t\t\tresult = await Promise.race([operation.done, abortLatch]);\n' +
    '\t\t\t\t\tif (result === abortWake) {\n' +
    '\t\t\t\t\t\tawait shells.reset(owner, "' + reason + '");\n' +
    '\t\t\t\t\t\tcommandDeadline.signal.throwIfAborted();\n' +
    '\t\t\t\t\t}\n' +
    '\t\t\t\t} finally {\n' +
    '\t\t\t\t\tif (wakeOnToolAbort !== null) upstream.removeEventListener("abort", wakeOnToolAbort);\n' +
    '\t\t\t\t}';
}

function transformPersistentShellAbortRace(src, file) {
  if (src.includes(PERSISTENT_ABORT_RACE_MARKER)) return { status: 'already' };
  if (!src.includes(PERSISTENT_ABORT_RACE_ANCHOR) || !src.includes(PERSISTENT_ABORT_RACE_SCOPE_GUARD)) {
    return { status: 'anchor-missing', detail: '锚点未匹配（版本可能已变化），跳过 ' + file };
  }
  // 方言推导：复用包内既有中止分支的 reason 字面量，注入分支与其一致。
  for (const reason of ['persistent pwsh command aborted', 'persistent bash command aborted']) {
    if (src.includes('"' + reason + '"')) {
      return { status: 'changed', src: src.replace(PERSISTENT_ABORT_RACE_ANCHOR, persistentAbortRaceInjection(reason)) };
    }
  }
  return { status: 'anchor-missing', detail: '未识别持久 shell 方言（pwsh/bash reason 字面量缺失），跳过 ' + file };
}

// ---------------------------------------------------------------------------
// PTY 中断升级（dsh-terminal-bash interruptOnce）。
//
// 根因同上：中断只是 signalForeground("SIGINT")（Windows 上等价向 PTY 写
// \x03），对掩码 SIGINT 的前台命令无效；杀梯因 pid=0 恒空。中断后 operation
// 长时间不 settle，消费方只能等 300s 发送超时。
//
// 修法：中断发出后挂 2s 定时器，届时 operation 仍未 settle 且句柄仍 active
// → 直接 close("interrupt escalation") 复位会话（terminate 会杀附着进程，
// 并以 session_exit settle 挂起的发送），不再等 300s。
// 上游修复意向：上游内置中断升级后本补丁经 already / anchor-missing 退役。
// ---------------------------------------------------------------------------
const INTERRUPT_ESCALATION_MARKER = 'dsh-desktop fix: interrupt escalation';
// 0.1.2-alpha.1：`this.clearActive()` 重命名为 `this.releaseSettledActive()`（语义
// 不变：中断后 settle 即释放 active）。锚点与注入体同步改用新方法名。
const INTERRUPT_ESCALATION_ANCHOR = '\t\tif (this.active === operation && operation.settled) this.releaseSettledActive();\n\t\telse if (this.active === operation && !this.closing) {\n\t\t\tthis.pollingReady = operation;\n\t\t\tthis.schedulePoll(operation, 0);\n\t\t}\n\t}\n\tasync closeOnce(reason) {';
const INTERRUPT_ESCALATION_INJECTION =
  '\t\tif (this.active === operation && operation.settled) this.releaseSettledActive();\n' +
  '\t\telse if (this.active === operation && !this.closing) {\n' +
  '\t\t\tthis.pollingReady = operation;\n' +
  '\t\t\tthis.schedulePoll(operation, 0);\n' +
  '\t\t\t// ' + INTERRUPT_ESCALATION_MARKER + ': a bare SIGINT/\\x03 cannot stop foreground\n' +
  '\t\t\t// commands that trap or ignore it, and the pid-based kill ladder is dead code on\n' +
  '\t\t\t// Windows (node-pty 1.2.0-beta.15 reports pid=0). If the operation is still\n' +
  '\t\t\t// unsettled 2s after the interrupt, close the session: terminate() kills the\n' +
  '\t\t\t// attached process tree and settles the pending send with session_exit.\n' +
  '\t\t\tsetTimeout(() => {\n' +
  '\t\t\t\tif (this.active !== operation || operation.settled || this.closing) return;\n' +
  '\t\t\t\tthis.close("interrupt escalation").catch(() => {});\n' +
  '\t\t\t}, 2e3);\n' +
  '\t\t}\n' +
  '\t}\n' +
  '\tasync closeOnce(reason) {';

function transformTerminalInterruptEscalation(src, file) {
  if (src.includes(INTERRUPT_ESCALATION_MARKER)) return { status: 'already' };
  if (!src.includes(INTERRUPT_ESCALATION_ANCHOR)) {
    return { status: 'anchor-missing', detail: '锚点未匹配（版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(INTERRUPT_ESCALATION_ANCHOR, INTERRUPT_ESCALATION_INJECTION) };
}

// ---------------------------------------------------------------------------
// agent-preset 未知 id 回落补丁（0.5.0 存量用户 resume 变砖修复）。
//
// 根因（真实用户 0.5.0 反馈）：Electron 老版本随包装过 minimal-win 预设，
// 用户 profile/会话 header 引用了它；0.5.0 Tauri 版内核 dsh-agent-presets 的
// roster 只有 standard/code/minimal/cordis，resolve() 查无此 id 即抛
// UnknownPresetError，resume 硬失败且无任何回落——会话永久变砖（第二轮白屏）。
//
// 修法：「查无此 id」分支改为 warn 降级回落（minimal-win→语义最近的 minimal；
// 其余未知 id→保底 standard；回落目标必须真实存在于 roster），回落时 console.warn
// 中文日志（原 id / 回落目标 / 原因）。roster 全空或回落目标也缺失时维持原样抛错
//（此时无可回落，硬抛是对的）。只动 not-found：broken 预设（组合文件损坏 = 部署
// 真坏了）的 agent-preset/invalid 与 resolve 返回的 broken 字段不经本补丁、保持响亮。
// 目标双文件：lib/index.js（运行时经 exports "." 实际加载的唯一入口）与同源
// 的 lib/invariant.js（无人加载，一并覆盖防未来消费方；两文件锚点文本一致）。
// 上游修复意向：上游在 resolve()/resume 链内置同款回落后，本补丁经 already /
// anchor-missing 自然退役（参照 workspace-search-rail-fix 休眠先例）。
//
// rc.2 重锚（2026-10-05）：预设 roster 包 dsh-agent-presets 已拆成
// dsh-agent-preset（声明）+ dsh-agent-preset-registry（注册表，UnknownPresetError
// 时代的 resolve 硬抛点在那里）。resolve()（只读身份）与 retain()（mount 的引用
// 计数路径，包在 while(true) CAS 循环内）两处都抛 not-found，故两处都回落——
// 各 return this.resolve/retain(fallbackId) 递归一次即命中存在项终止。旧的
// completions 形态锚（presets.find + return found）随包名一起移除。
// ---------------------------------------------------------------------------
const AGENT_PRESET_FALLBACK_MARKER = 'dsh-desktop fix: agent-preset-fallback';
// 注入位：注册表类的闭包头（helper 与 resolve/retain 同作用域，两处运行时副本一致）。
const AGENT_PRESET_FALLBACK_CLASS_ANCHOR = '\treturn class AgentPresetRegistry extends _classSuper {';
const AGENT_PRESET_FALLBACK_HELPER = [
  '// ' + AGENT_PRESET_FALLBACK_MARKER + ' — a session or profile may reference a preset',
  '// id this deployment no longer ships (0.5.0 dropped the Electron-era "minimal-win").',
  '// A hard not-found bricks resume forever, so fall back to the closest semantic preset',
  '// and warn. Returns void 0 when there is nothing to fall back to, and the caller keeps',
  '// the upstream not-found throw.',
  'function __dshAgentPresetFallbackId(wanted, available) {',
  '\tif (available.length === 0) return void 0;',
  '\tif (wanted === "minimal-win" && available.includes("minimal")) return "minimal";',
  '\treturn available.includes("standard") ? "standard" : void 0;',
  '}',
  '',
  AGENT_PRESET_FALLBACK_CLASS_ANCHOR,
].join('\n');
// 回落告警（resolve/retain 共用措辞，mount 路径额外注明，便于日志里区分两条链路）。
function agentPresetFallbackWarn(wanted, available, fallbackId, channel) {
  return '\t\t\t\t\tconsole.warn(`[dsh] agent-preset 预设回落' + channel + '：引用的预设 "${wanted}" 在当前安装中不存在（可用：${available.join(", ") || "无"}），已自动回落到语义最近的预设 "${fallbackId}"（原因：该预设随版本升级移除，回落规则 minimal-win→minimal、其余未知 id→standard）。会话将以回落预设继续恢复，建议在预设选择中重新挑选。`);';
}
// 站点 ①：resolve()（3 tab 方法体）。
const AGENT_PRESET_FALLBACK_RESOLVE_ANCHOR = [
  '\t\t\tif (record === void 0) throw new RemoteError("agent-preset/not-found", `Unknown agent preset: ${wanted}`, {',
  '\t\t\t\tagentPreset: wanted,',
  '\t\t\t\tavailable: [...this.definitions.keys()]',
  '\t\t\t});',
].join('\n');
const AGENT_PRESET_FALLBACK_RESOLVE_INJECTION = [
  '\t\t\tif (record === void 0) {',
  '\t\t\t\tconst available = [...this.definitions.keys()];',
  '\t\t\t\tconst fallbackId = __dshAgentPresetFallbackId(wanted, available);',
  '\t\t\t\tif (fallbackId !== void 0) {',
  agentPresetFallbackWarn('wanted', 'available', 'fallbackId', ''),
  '\t\t\t\t\treturn this.resolve(fallbackId);',
  '\t\t\t\t}',
  '\t\t\t\tthrow new RemoteError("agent-preset/not-found", `Unknown agent preset: ${wanted}`, {',
  '\t\t\t\t\tagentPreset: wanted,',
  '\t\t\t\t\tavailable',
  '\t\t\t\t});',
  '\t\t\t}',
].join('\n');
// 站点 ②：retain()（4 tab，while(true) CAS 循环内；mount 链路经此）。
const AGENT_PRESET_FALLBACK_RETAIN_ANCHOR = [
  '\t\t\t\tif (record === void 0) throw new RemoteError("agent-preset/not-found", `Unknown agent preset: ${wanted}`, {',
  '\t\t\t\t\tagentPreset: wanted,',
  '\t\t\t\t\tavailable: [...this.definitions.keys()]',
  '\t\t\t\t});',
].join('\n');
const AGENT_PRESET_FALLBACK_RETAIN_INJECTION = [
  '\t\t\t\tif (record === void 0) {',
  '\t\t\t\t\tconst available = [...this.definitions.keys()];',
  '\t\t\t\t\tconst fallbackId = __dshAgentPresetFallbackId(wanted, available);',
  '\t\t\t\t\tif (fallbackId !== void 0) {',
  agentPresetFallbackWarn('wanted', 'available', 'fallbackId', '（mount）'),
  '\t\t\t\t\t\treturn this.retain(fallbackId);',
  '\t\t\t\t\t}',
  '\t\t\t\t\tthrow new RemoteError("agent-preset/not-found", `Unknown agent preset: ${wanted}`, {',
  '\t\t\t\t\t\tagentPreset: wanted,',
  '\t\t\t\t\t\tavailable',
  '\t\t\t\t\t});',
  '\t\t\t\t}',
].join('\n');

const AGENT_PRESET_FALLBACK_PAIRS = [
  [AGENT_PRESET_FALLBACK_RESOLVE_ANCHOR, AGENT_PRESET_FALLBACK_RESOLVE_INJECTION],
  [AGENT_PRESET_FALLBACK_RETAIN_ANCHOR, AGENT_PRESET_FALLBACK_RETAIN_INJECTION],
];

function transformAgentPresetFallback(src, file) {
  if (src.includes(AGENT_PRESET_FALLBACK_MARKER)) return { status: 'already' };
  const missing = [];
  if (src.split(AGENT_PRESET_FALLBACK_CLASS_ANCHOR).length - 1 !== 1) missing.push('AgentPresetRegistry 类头');
  for (const [name, anchor] of [['resolve', AGENT_PRESET_FALLBACK_RESOLVE_ANCHOR], ['retain', AGENT_PRESET_FALLBACK_RETAIN_ANCHOR]]) {
    if (src.split(anchor).length - 1 !== 1) missing.push(name + ' not-found 抛错点');
  }
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未唯一命中 agent-preset 回落锚点（' + missing.join(' / ') + '，版本可能已变化），跳过 ' + file };
  }
  // 函数替换器：注入文本含 ${...} 模板字面量，规避 String.replace 对 $ 序列的替换语义。
  let out = src.replace(AGENT_PRESET_FALLBACK_CLASS_ANCHOR, () => AGENT_PRESET_FALLBACK_HELPER);
  for (const [from, to] of AGENT_PRESET_FALLBACK_PAIRS) out = out.replace(from, () => to);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// prompt-context-literal 补丁（context/section 文本里的字面 {{...}} 不再炸整轮）。
//
// 立论理由（插件无关）：内核 dsh-system-prompt 的 interpolate() 对所有 section 与
// context 文本做 {{name}} 插值扫描，VARIABLE_NAME=/^[a-z][a-z0-9_]*$/，而这两类文本
// 里装的大量是**不可信数据**——任何把动态内容（DB 行、检索原文、用户粘贴文本）拼进
// context 的插件，其数据里只要有一个字面量长得像 {{state.gold}}（名字带点），就
// malformed 硬抛 → 整轮 prompt 组装失败，会话每轮必瘫。这是「不可信数据进了模板
// 插值器」的经典注入类问题，守卫按数据面立论，不随某个插件的存废失效。
// 历史触发源（2026-09 真实用户现场）：graph-memory 从图数据库 recall 出的节点/
// episode 内容里存了这类字面量；该插件已随 2026-10 内置伴随插件批量退役，本补丁
// 保留——中招的一直是「写入非法变量名模板的任意插件」这一整类。
//
// 修法：name 不合法（含点、大写、空格等）时不再硬抛，改为 console.warn（附
// kind / context 名 / 原文字面组 / 邻近片段）+ 按字面透传该组，渲染继续。
// **只放宽 name-invalid，不放宽 unknown-variable**（下一分支 {{合法名}} 但变量
// 未注册保持硬抛）：不合法名字出现在 context 文本里几乎必然是数据碰巧长得像
// 模板（DB 内容、用户粘贴文本），透传即用户本意；而合法名字的 {{name}} 是刻意的
// 模板作者语法（dsh-workspace-anchor 的 section 就有意引用 {{cwd}}），引用了未
// 注册变量是真实作者错误，静默透传会把真错误漏成悄悄不渲染的文本——必须响亮。
// value===void 0 分支同理不动（合法引用取到 undefined 属装配期真错误）。
// 原与 graph-memory 插件侧 defuseTemplateGroups（打断 {{ / }} 序列，护存量 DB）
// 双层互补；该半边随插件退役消失后，内核侧放宽就是唯一一层，兜的仍是其他一切
// 动态数据源。
// 上游修复意向：上游在 interpolate 内置同款「无效名透传 + warn」后，本补丁经
// already / anchor-missing 自然退役（参照 workspace-search-rail-fix 休眠先例）。
// ---------------------------------------------------------------------------
const PROMPT_CONTEXT_LITERAL_MARKER = 'dsh-desktop fix: prompt-context-literal';
// 锚点 = interpolate() 的 name-invalid 抛错整行（含上一行 const name 取组名，
// 双行保证唯一；dsh-system-prompt lib/index.js:117-118 逐字抄录）。
const PROMPT_CONTEXT_LITERAL_ANCHOR = '\t\tconst name = group[0].slice(2, -2);\n\t\tif (!VARIABLE_NAME.test(name)) throw new Error(`malformed prompt variable reference "{{${name}}}" in ${kind} "${input.name}" (variable names match ${String(VARIABLE_NAME)})`);';
const PROMPT_CONTEXT_LITERAL_INJECTION = [
  '\t\tconst name = group[0].slice(2, -2);',
  '\t\tif (!VARIABLE_NAME.test(name)) {',
  '\t\t\t// dsh-desktop fix: prompt-context-literal — context/section text is often',
  '\t\t\t// untrusted data (graph-memory recalls DB node/episode content verbatim),',
  '\t\t\t// so a stored literal like {{state.gold}} reaching this scanner is not a',
  '\t\t\t// template authoring error. Pass the group through verbatim and warn instead',
  '\t\t\t// of killing the whole prompt assembly. Only the invalid-name case is',
  '\t\t\t// relaxed: the unknown-variable throw below stays loud, because a valid',
  '\t\t\t// {{name}} that resolves to nothing IS a real author error',
  '\t\t\t// (dsh-workspace-anchor sections intentionally reference {{cwd}}).',
  '\t\t\tconsole.warn(`[dsh] system-prompt: ${kind} "${input.name}" carries literal "${group[0]}" which is not a variable reference (names match ${String(VARIABLE_NAME)}); passing through unchanged. Fragment: ${JSON.stringify(text.slice(open, open + 32))}`);',
  '\t\t\tresult += text.slice(last, open) + group[0];',
  '\t\t\tlast = open + group[0].length;',
  '\t\t\tcontinue;',
  '\t\t}',
].join('\n');

function transformPromptContextLiteral(src, file) {
  if (src.includes(PROMPT_CONTEXT_LITERAL_MARKER)) return { status: 'already' };
  if (!src.includes(PROMPT_CONTEXT_LITERAL_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到 dsh-system-prompt interpolate 抛错锚点（版本可能已变化），跳过 ' + file };
  }
  // 函数替换器：注入文本含 ${...} 模板字面量，规避 String.replace 对 $ 序列的替换语义。
  return { status: 'changed', src: src.replace(PROMPT_CONTEXT_LITERAL_ANCHOR, () => PROMPT_CONTEXT_LITERAL_INJECTION) };
}

// ---------------------------------------------------------------------------
// K1 根因修复（2026-08）：「credentials service is absent」偶发于桌面端。
//
// 根因链（历史现场；第 2 步的 heal 子系统已在 rc.2 被上游删除，见下方退役说明）：
//   1. `$DSH_HOME/profiles/node_modules/@deepseek-ai/*` fallback junction 曾被
//      指向一个后来被删除的安装（活体现场：全部指向已不存在的
//      `%TEMP%\dsh-portable-sandbox\...`）；
//   2. `healProfilesModuleFallback`（dsh-app-boot）是「单点中断、整体放弃」：
//      写链接循环里任何一个名字抛错（Windows AV/EPERM 瞬时锁、真实目录占位、
//      双安装并发 heal 的 EEXIST 竞态）→ 整轮 heal 中止 → 半套 fallback 树
//      （受保护核心 dsh-base/dsh-web-app 恰在 BFS 序前段已写好，而
//      dsh-credentials-local 之类的宿主组合服务条目留在悬空/被占状态）；
//   3. loader-isolation 补丁把「非受保护条目导入/激活失败」静默降级为
//      stderr 标记 + 跳过 → boot 照常成功 → 用户直到在模型设置页保存
//      API key 才看到 apiproxy 的「credentials service is absent」。
// 网页端不共享 `%TEMP%`/双安装现场，故表现为「桌面端偶发」。
//
// 两层修复（均为幂等纯变换）：
//   a. credentials-initial-retry（dsh-credentials-local）：activate 首读的
//      stat/readFile 对 Windows 瞬时 EBUSY/EPERM/EACCES 重试 3 次（递增退避），
//      「AV 锁瞬时报错 → 激活失败 → 静默缺席」的触发面收窄；
//   b. credentials-absent-guidance（dsh-host-apiproxy）：报错文案追加修复指引，
//      即使降级态发生，用户看到的也是「重启一次自动修复」而不是死谜语。
//
// 【已退役】原 (a) fallback-heal-isolation：0.2.0-rc.2 删掉了整个 fallback
// junction heal 子系统（healProfilesModuleFallback / ensureModuleProxy /
// ensureSymlink / modulesDir 在 rc.2 全树 0 命中），改为 link projections
// （removeLinkProjections + readProfileVersionExemptions + 兼容门禁），
// 单点中断的写链接循环不复存在，故删除。
// ---------------------------------------------------------------------------

// a. credentials-local activate 首读的瞬时文件错误重试。
const CREDENTIALS_INITIAL_RETRY_MARKER = 'dsh-desktop compat: transient initial credentials read retries';
const CREDENTIALS_LOAD_INITIAL_OLD = [
  '\t\tlet text;',
  '\t\ttry {',
  '\t\t\ttext = await readFile(this.spec.filename, "utf8");',
  '\t\t} catch (error) {',
  '\t\t\tif (!isENOENT(error)) throw error;',
  '\t\t\treturn;',
  '\t\t}',
].join('\n');
const CREDENTIALS_LOAD_INITIAL_NEW = [
  '\t\tlet text;',
  '\t\ttry {',
  '\t\t\t// ' + CREDENTIALS_INITIAL_RETRY_MARKER + ' (K1): Windows AV/indexer can hold',
  '\t\t\t// the document through a transient EBUSY/EPERM/EACCES at exactly the boot read;',
  '\t\t\t// a failed activation silently drops the credentials service for the whole',
  '\t\t\t// session (loader isolation), so retry transient failures before giving up.',
  '\t\t\ttext = await readInitialDocumentWithRetry(this.spec.filename);',
  '\t\t} catch (error) {',
  '\t\t\tif (!isENOENT(error)) throw error;',
  '\t\t\treturn;',
  '\t\t}',
].join('\n');
const CREDENTIALS_OWNER_STAT_OLD = '\t\tmode = (await stat(filename)).mode;';
const CREDENTIALS_OWNER_STAT_NEW = '\t\tmode = (await statInitialWithRetry(filename)).mode;';
const CREDENTIALS_HELPERS_ANCHOR = [
  '/** Whether a filesystem error means absence; every non-ENOENT failure must surface. */',
  'function isENOENT(error) {',
  '\treturn error?.code === "ENOENT";',
  '}',
].join('\n');
// 注入体的两个函数头：既用来拼 CREDENTIALS_HELPERS_CODE，也用来做「已打」判定——
// 必须是定义在位，裸标识符在改写后的调用行里同样出现（见 transformCredentialsInitialRetry）。
const CREDENTIALS_STAT_HELPER_HEAD = 'async function statInitialWithRetry(filename) {';
const CREDENTIALS_READ_HELPER_HEAD = 'async function readInitialDocumentWithRetry(filename) {';
const CREDENTIALS_HELPERS_CODE = [
  CREDENTIALS_STAT_HELPER_HEAD,
  '\tfor (let attempt = 0; ; attempt += 1) {',
  '\t\ttry {',
  '\t\t\treturn await stat(filename);',
  '\t\t} catch (error) {',
  '\t\t\tif (attempt >= 2 || !isTransientInitialReadError(error)) throw error;',
  '\t\t\tawait new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));',
  '\t\t}',
  '\t}',
  '}',
  CREDENTIALS_READ_HELPER_HEAD,
  '\tfor (let attempt = 0; ; attempt += 1) {',
  '\t\ttry {',
  '\t\t\treturn await readFile(filename, "utf8");',
  '\t\t} catch (error) {',
  '\t\t\tif (attempt >= 2 || !isTransientInitialReadError(error)) throw error;',
  '\t\t\tawait new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));',
  '\t\t}',
  '\t}',
  '}',
  'function isTransientInitialReadError(error) {',
  '\treturn error?.code === "EBUSY" || error?.code === "EPERM" || error?.code === "EACCES";',
  '}',
].join('\n');

function transformCredentialsInitialRetry(src, file) {
  // 「已打」必须三处注入全部在位，且注入体是按函数头（定义）而不是裸标识符判定。
  // 旧判据写的是 src.includes('readInitialDocumentWithRetry')，而这个词在改写后的
  // 调用行里同样出现：实测「调用行在、注入体被删」的孤儿态会被判 already 永不重打，
  // 而该文件一加载就 ReferenceError: readInitialDocumentWithRetry is not defined ——
  // 正是本补丁要修的 K1 症状本身。
  const hasHelperDefs = src.includes(CREDENTIALS_STAT_HELPER_HEAD) && src.includes(CREDENTIALS_READ_HELPER_HEAD);
  if (src.includes(CREDENTIALS_INITIAL_RETRY_MARKER) && hasHelperDefs
    && src.includes(CREDENTIALS_LOAD_INITIAL_NEW) && src.includes(CREDENTIALS_OWNER_STAT_NEW)) return { status: 'already' };
  // 只要有一处还能补就不算锚点丢失。旧实现要求三个锚点同时在场才动手，于是
  // 「只丢一处」的半补丁态直接 anchor-missing 跳过，同样永远不会被修好。
  if (!src.includes(CREDENTIALS_LOAD_INITIAL_OLD) && !src.includes(CREDENTIALS_OWNER_STAT_OLD)
    && !(src.includes(CREDENTIALS_HELPERS_ANCHOR) && !hasHelperDefs)) {
    return { status: 'anchor-missing', detail: '未找到 credentials 首读锚点（版本可能已变更），跳过 ' + file };
  }
  // 三处注入各自条件应用、缺哪补哪（已在位的跳过，保证幂等）。
  let out = src;
  if (out.includes(CREDENTIALS_LOAD_INITIAL_OLD)) out = out.replace(CREDENTIALS_LOAD_INITIAL_OLD, CREDENTIALS_LOAD_INITIAL_NEW);
  if (out.includes(CREDENTIALS_OWNER_STAT_OLD)) out = out.replace(CREDENTIALS_OWNER_STAT_OLD, CREDENTIALS_OWNER_STAT_NEW);
  if (!hasHelperDefs) out = out.replace(CREDENTIALS_HELPERS_ANCHOR, CREDENTIALS_HELPERS_ANCHOR + '\n\n' + CREDENTIALS_HELPERS_CODE);
  return { status: 'changed', src: out };
}

// c. apiproxy「credentials service is absent」报错文案追加修复指引。
// 0.1.2-alpha.2：报错从 `message: "…",` 属性形态改为内联
// `throw new RemoteError("gateway/internal", "…", {});`（pristine
// dsh-api-settings-controller/lib/index.js provider() 实证），锚点与注入体同步
// 改用新形态；指引语义零变化（报错文案追加一步修复指引）。
const CREDENTIALS_ABSENT_GUIDANCE_MARKER = 'dsh-desktop compat: credentials-absent guidance';
const CREDENTIALS_ABSENT_OLD = '\t\t\tif (credentials === void 0) throw new RemoteError("gateway/internal", "credentials service is absent: this deployment does not mount a credential provider (e.g. @deepseek-ai/dsh-credentials-local) in its composition", {});';
const CREDENTIALS_ABSENT_NEW = [
  '\t\t\t// ' + CREDENTIALS_ABSENT_GUIDANCE_MARKER + ' (K1): the absent provider is almost always a',
  '\t\t\t// half-healed profile module fallback (`~/.dsh/profiles/node_modules`), not a',
  '\t\t\t// broken deployment — tell the user the one-step remedy instead of a riddle.',
  '\t\t\tif (credentials === void 0) throw new RemoteError("gateway/internal", "credentials service is absent: this deployment does not mount a credential provider (e.g. @deepseek-ai/dsh-credentials-local) in its composition — a required plugin failed to load this boot; restart DSH Desktop once to auto-repair the profile module fallback, then save the key again —— 请完全退出并重启 DSH Desktop 一次（启动链会自动修复），再重新保存密钥", {});',
].join('\n');

function transformCredentialsAbsentGuidance(src, file) {
  if (src.includes(CREDENTIALS_ABSENT_GUIDANCE_MARKER)) return { status: 'already' };
  if (!src.includes(CREDENTIALS_ABSENT_OLD)) {
    return { status: 'anchor-missing', detail: '未找到 credentialsAbsent 报错文案锚点（版本可能已变更），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(CREDENTIALS_ABSENT_OLD, CREDENTIALS_ABSENT_NEW) };
}

// ---------------------------------------------------------------------------
// 设备未授权指引（2026-08 用户实机反馈）：DeepSeek 服务端 403 风控原文
// 「This device is not authorized. Please contact the administrator or try
// again later.」经 dsh-llm-deepseek 透传，前端红框只显示这句英文死谜语——
// 用户既不知道是凭据/风控问题，也不知道该干什么（点「重试」无用、重装无用）。
// 本补丁在 401/403 且报文命中设备授权/风控特征时追加中文可操作指引。
// 一般性 401（密钥填错，已有 INVALID_CREDENTIAL 链路文案）不追加，防噪音。
// ---------------------------------------------------------------------------
const DEVICE_AUTH_GUIDANCE_MARKER = 'dsh-desktop compat: device-auth guidance';
// 双形态锚点（A1 验证：上游 rc.1 重构了非 2xx 块——3-tab + response.text() +
// JSON.parse；rc.8 及更早为 2-tab + response.json()。V2 优先，V1 兜底）。
const DEVICE_AUTH_THROW_ANCHOR_V2 = [
  '\t\t\tif (!response.ok) {',
  '\t\t\t\tlet message = `DeepSeek API error (HTTP ${response.status})`;',
  '\t\t\t\tlet providerError;',
  '\t\t\t\tconst rawResponse = await response.text();',
  '\t\t\t\ttry {',
  '\t\t\t\t\tproviderError = JSON.parse(rawResponse).error;',
  '\t\t\t\t\tif (providerError?.message) message = providerError.message;',
  '\t\t\t\t} catch {}',
].join('\n');
const DEVICE_AUTH_THROW_ANCHOR = [
  '\t\tif (!response.ok) {',
  '\t\t\tlet message = `DeepSeek API error (HTTP ${response.status})`;',
  '\t\t\tlet providerError;',
  '\t\t\ttry {',
  '\t\t\t\tproviderError = (await response.json()).error;',
  '\t\t\t\tif (providerError?.message) message = providerError.message;',
  '\t\t\t} catch {}',
].join('\n');
// 0.2.0-rc.2 第三形态（V3，最优先）：非 2xx 分支改走 providerErrorDetail →
// providerError → files.errorMessage(status, message, detail)，不再存在可变的
// message 变量，前两代「往 message 追加一句」的锚点因此全部失配。这里吃
// failure + throw 两行，把指引拼在最终抛出文案的尾部（errorMessage 的返回值就是
// 用户看到的那句），命中条件与前两代逐字相同。
const DEVICE_AUTH_THROW_ANCHOR_V3 = [
  '\t\t\t\t\tconst failure = providerError(raw, response.status, response.headers);',
  '\t\t\t\t\tthrow new LlmError(files.errorMessage(response.status, failure.message, detail), failure.code, {',
].join('\n');
const DEVICE_AUTH_THROW_REPLACEMENT_V3 = [
  '\t\t\t\t\tconst failure = providerError(raw, response.status, response.headers);',
  '\t\t\t\t\t// ' + DEVICE_AUTH_GUIDANCE_MARKER + ': a provider-side device/risk-control',
  '\t\t\t\t\t// rejection (e.g. "This device is not authorized. Please contact the',
  '\t\t\t\t\t// administrator or try again later.") is a credential problem the client',
  '\t\t\t\t\t// cannot retry or reinstall its way out of — append the actionable remedy',
  '\t\t\t\t\t// so the user is not left with an English riddle.',
  '\t\t\t\t\tconst __dshDeviceAuthHint = (response.status === 401 || response.status === 403) && /not authorized|\\u8bbe\\u5907\\u672a\\u6388\\u6743|contact the administrator|device.{0,24}(unauthorized|not allowed)/i.test(`${failure.message ?? ""} ${detail ?? ""}`) ? " ——【凭据被 DeepSeek 服务端拒绝（令牌失效或账号设备风控）】请到 chat.deepseek.com 重新登录获取新令牌，在 设置 → 模型 页重新填入 API 密钥后重试；重装客户端或反复点「重试」无效。" : "";',
  '\t\t\t\t\tthrow new LlmError(files.errorMessage(response.status, failure.message, detail) + __dshDeviceAuthHint, failure.code, {',
].join('\n');
// 0.2.2-rc.2 第四形态（V4）：rc.2 把非 2xx 分支收口到 `LlmError.fromFailure(...)`，
// 不再有 `throw new LlmError(..., {` 尾巴，三代「吃 failure + throw 两行」的锚点全部
// 失配。新字节（逐字）为：
//   const failure = providerError(raw, response.status, response.headers);
//   const message = files.errorMessage(response.status, failure.message, detail);
//   throw LlmError.fromFailure({ ...failure.failure, message }, { cause: new Error(text) });
// 修法不变：把指引拼在 errorMessage(...) 的返回值尾部（它就是用户看到的那句）。
// 锚点按缩进捕获整行（不写死 tab 数），且只吃这两行，不碰 fromFailure 尾巴。
const DEVICE_AUTH_THROW_ANCHOR_V4 = /([ \t]*)const failure = providerError\(raw, response\.status, response\.headers\);\r?\n[ \t]*const message = files\.errorMessage\(response\.status, failure\.message, detail\);/;
const DEVICE_AUTH_THROW_REPLACEMENT_V4 = (match, indent) => [
  indent + 'const failure = providerError(raw, response.status, response.headers);',
  indent + '// ' + DEVICE_AUTH_GUIDANCE_MARKER + ': a provider-side device/risk-control',
  indent + '// rejection (e.g. "This device is not authorized. Please contact the',
  indent + '// administrator or try again later.") is a credential problem the client',
  indent + '// cannot retry or reinstall its way out of — append the actionable remedy',
  indent + '// so the user is not left with an English riddle.',
  // 判定读 failure.message + 响应原文（text）：providerErrorDetail(raw) 是对象，
  // 直接插值只会得到 "[object Object]"，与上一代读 detail 的写法不同。
  indent + 'const __dshDeviceAuthHint = (response.status === 401 || response.status === 403) && /not authorized|\\u8bbe\\u5907\\u672a\\u6388\\u6743|contact the administrator|device.{0,24}(unauthorized|not allowed)/i.test(`${failure.message ?? ""} ${text ?? ""}`) ? " ——【凭据被 DeepSeek 服务端拒绝（令牌失效或账号设备风控）】请到 chat.deepseek.com 重新登录获取新令牌，在 设置 → 模型 页重新填入 API 密钥后重试；重装客户端或反复点「重试」无效。" : "";',
  indent + 'const message = files.errorMessage(response.status, failure.message, detail) + __dshDeviceAuthHint;',
].join('\n');
/** 指引注入体（indent = 抛错块 if 体的缩进层级；注释/if/message 行随层）。 */
function deviceAuthGuidanceBlock(indent) {
  const inner = indent + '\t';
  return [
    indent + '// ' + DEVICE_AUTH_GUIDANCE_MARKER + ': a provider-side device/risk-control',
    indent + '// rejection (e.g. "This device is not authorized. Please contact the',
    indent + '// administrator or try again later.") is a credential problem the client',
    indent + '// cannot retry or reinstall its way out of — append the actionable remedy',
    indent + '// so the user is not left with an English riddle.',
    indent + 'if ((response.status === 401 || response.status === 403) && /not authorized|\\u8bbe\\u5907\\u672a\\u6388\\u6743|contact the administrator|device.{0,24}(unauthorized|not allowed)/i.test(message)) {',
    inner + 'message += " ——【凭据被 DeepSeek 服务端拒绝（令牌失效或账号设备风控）】请到 chat.deepseek.com 重新登录获取新令牌，在 设置 → 模型 页重新填入 API 密钥后重试；重装客户端或反复点「重试」无效。";',
    indent + '}',
  ].join('\n');
}

function transformDeviceAuthGuidance(src, file) {
  if (src.includes(DEVICE_AUTH_GUIDANCE_MARKER)) return { status: 'already' };
  // 0.2.2-rc.2 形态（providerError + errorMessage 两行，LlmError.fromFailure 尾巴）。
  const v4 = DEVICE_AUTH_THROW_ANCHOR_V4.test(src);
  if (v4) {
    return { status: 'changed', src: src.replace(DEVICE_AUTH_THROW_ANCHOR_V4, DEVICE_AUTH_THROW_REPLACEMENT_V4) };
  }
  // 0.2.0-rc.2 形态（failure + throw 两行，指引拼在抛出文案尾部）。
  if (src.includes(DEVICE_AUTH_THROW_ANCHOR_V3)) {
    return { status: 'changed', src: src.replace(DEVICE_AUTH_THROW_ANCHOR_V3, () => DEVICE_AUTH_THROW_REPLACEMENT_V3) };
  }
  // rc.1/rc.2 形态（3-tab if 体 → 指引 4-tab 基准）。
  if (src.includes(DEVICE_AUTH_THROW_ANCHOR_V2)) {
    return { status: 'changed', src: src.replace(DEVICE_AUTH_THROW_ANCHOR_V2, () => DEVICE_AUTH_THROW_ANCHOR_V2 + '\n' + deviceAuthGuidanceBlock('\t\t\t\t')) };
  }
  // rc.8 及更早形态（2-tab if 体 → 指引 3-tab 基准）。
  if (src.includes(DEVICE_AUTH_THROW_ANCHOR)) {
    return { status: 'changed', src: src.replace(DEVICE_AUTH_THROW_ANCHOR, () => DEVICE_AUTH_THROW_ANCHOR + '\n' + deviceAuthGuidanceBlock('\t\t\t')) };
  }
  return { status: 'anchor-missing', detail: '未找到 dsh-llm-deepseek 非 2xx 抛错锚点（V4/V3/V2/V1 均未命中，版本可能已变更），跳过 ' + file };
}

// ---------------------------------------------------------------------------
// wsl-picker-browse 补丁（W1 问题四，2026-08）：目录选择器在 WSL 内误判 native。
//
// 根因（真实 WSL2 实机）：dsh-host-directory-picker-auto 的
// resolveDirectoryPickerBackend 在 platform=linux 且 DISPLAY 在场（WSLg 默认
// 设 DISPLAY=:0）且 PATH 上有 zenity/kdialog 时判 "native"——zenity 窗口弹在
// WSLg 的 Linux 桌面会话里，Windows 用户看不见，表现为「点选择目录没反应」。
//
// 修法：检测到 WSL 环境标记（WSL_INTEROP / WSL_DISTRO_NAME，WSL 内 Microsoft
// 注入、Linux 裸机不可能有）时强制返回 "browse"（网页内浏览交互，Windows
// 浏览器直接可见）。非 WSL 的 Linux 裸机行为不变（真在 Linux 桌面前的用户
// zenity 仍是最优交互）。
// 上游修复意向：上游 resolver 内置同款 WSL 判定后，本补丁经 already /
// anchor-missing 自然退役（参照 workspace-search-rail-fix 休眠先例）。
// ---------------------------------------------------------------------------
const WSL_PICKER_BROWSE_MARKER = 'dsh-desktop fix: WSL picker must browse, not zenity into WSLg';
// 锚点 = resolveDirectoryPickerBackend 的 SSH 分支行（该函数唯一出现处，
// dsh-host-directory-picker-auto lib/index.js:65 逐字抄录）。
// 0.1.5-rc.1 重锚：resolver 重构为 facts.ssh 布尔判定链
// （bindHost → ssh → platform/linuxChooser → DISPLAY），SSH 分支锚点相应更新。
const WSL_PICKER_ANCHOR = '\tif (facts.ssh) return "browse";';
const WSL_PICKER_INJECTION = [
  '\tif (facts.ssh) return "browse";',
  '\t// ' + WSL_PICKER_BROWSE_MARKER + ': under WSL (WSLg) DISPLAY=:0 is always set and',
  '\t// zenity/kdialog exist on PATH, so the resolver would mount the native backend —',
  '\t// but the chooser window opens in the Linux session desktop the Windows user',
  '\t// never sees. WSL_INTEROP/WSL_DISTRO_NAME are Microsoft-injected WSL markers',
  '\t// (never present on bare Linux), so force the web browse flow there.',
  '\tif (present(facts.env.WSL_INTEROP) || present(facts.env.WSL_DISTRO_NAME)) return "browse";',
].join('\n');

function transformDirectoryPickerWslBrowse(src, file) {
  if (src.includes(WSL_PICKER_BROWSE_MARKER)) return { status: 'already' };
  if (!src.includes(WSL_PICKER_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到 directory-picker-auto SSH 分支锚点（版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(WSL_PICKER_ANCHOR, () => WSL_PICKER_INJECTION) };
}

// ---------------------------------------------------------------------------
// api-gateway 缺席指引补丁（E1，2026-08 v0.5.2 用户反馈）：
// 「报错: 加载提供方目录失败: transport failure for /api/agentPreset.list:
//   HTTP 404，整个桌面端都没法用了」。
//
// 根因链（与 K1 credentials 缺席同族）：
//   1. `/api` 前缀路由由 dsh-client-connection 注册，其 fallback fetch 里
//      `if (apiProxy === void 0) return 404` —— api-gateway 插件
//      （@deepseek-ai/dsh-host-apiproxy，提供 ctx.apiProxy）一旦本 boot
//      加载/激活失败（半套 profile fallback 树 + loader-isolation 静默跳过
//      非保护核心，即 K1 的半树窗口恰好砸中网关本身），**所有** /api 方法
//      一律裸 404；
//   2. 前端每个面（模型设置页 llm.providers、预设 agentPreset.list、会话
//      session.list…）首载即炸，各面只显示「transport failure … HTTP 404」
//      英文死谜语，用户观感即「整个桌面端都没法用了」且无路可走。
//   注意：agentPresets 服务缺席 / 预设目录缺失都不产生 404——apiproxy 的
//   handler 在服务缺席时返回空目录 ok，scanRoot 对 ENOENT 返回 []；此 404
//   只能来自 apiProxy 服务整体缺席。
//
// 修法：缺席分支对 POST（unary 调用腿）改为回 200 + 错误信封——code 用
// "internal"（客户端 rpcErrorSchema 是闭合 discriminated union，新 code 会
// 在 client 侧 parse 失败换一种谜语），message 携带中英双语的一步修复指引
// （完全退出重启一次，boot 链会重 heal 模块回落树；不愈再重装）。rpcId 回
// 读请求体回显（客户端 callUnary 校验 echo）。非 POST 腿（SSE 打开器）保留
// 原 404，与其传输契约一致。上游内置同款缺席指引后本补丁经 already /
// anchor-missing 自然退役。
// ---------------------------------------------------------------------------
const API_GATEWAY_ABSENT_MARKER = 'dsh-desktop compat: api-gateway-absent';
// 锚点 = apply() fallback fetch 的 apiProxy 缺席三分支（payload rc.2 逐字节；
// 三行联合在文件内唯一，toFetchHandler(apiProxy) 全文件仅此一处）。
const API_GATEWAY_ABSENT_ANCHOR = [
  '\t\tconst apiProxy = ctx.get("apiProxy");',
  '\t\tif (apiProxy === void 0) return new Response("not found", { status: 404 });',
  '\t\treturn toFetchHandler(apiProxy).fetch(request);',
].join('\n');
const API_GATEWAY_ABSENT_INJECTION = [
  '\t\tconst apiProxy = ctx.get("apiProxy");',
  '\t\tif (apiProxy === void 0) {',
  '\t\t\t// ' + API_GATEWAY_ABSENT_MARKER + ' (E1): the api-gateway plugin',
  '\t\t\t// (@deepseek-ai/dsh-host-apiproxy) can fail to load on a half-healed',
  '\t\t\t// profile module fallback (the K1 family). The old bare 404 read as',
  '\t\t\t// "transport failure … HTTP 404" on EVERY surface at once with no way',
  '\t\t\t// forward. Unary POSTs now get a well-formed error envelope with the',
  '\t\t\t// one-step remedy instead; non-POST legs (SSE openers) keep the 404,',
  '\t\t\t// matching their transport contract.',
  '\t\t\tif (request.method !== "POST") return new Response("not found", { status: 404 });',
  '\t\t\tlet rpcId = INVALID_REQUEST_RPC_ID;',
  '\t\t\ttry {',
  '\t\t\t\tconst body = await request.json();',
  '\t\t\t\tif (typeof body?.rpcId === "string") rpcId = RpcId(body.rpcId);',
  '\t\t\t} catch {}',
  '\t\t\treturn errorResponse(rpcId, {',
  '\t\t\t\tcode: "internal",',
  '\t\t\t\tmessage: "api gateway service is absent: the API gateway plugin (@deepseek-ai/dsh-host-apiproxy) failed to load this boot, so every /api method answers with this error — fully exit and restart DSH Desktop once (the boot chain auto-repairs the profile module fallback), and reinstall only if it persists —— 桌面端后端服务（API 网关）本次启动未能加载，所有接口暂不可用：请完全退出并重启 DSH Desktop 一次（启动链会自动修复），若仍报此错请重装。",',
  '\t\t\t\tdetails: {}',
  '\t\t\t});',
  '\t\t}',
  '\t\treturn toFetchHandler(apiProxy).fetch(request);',
].join('\n');

// 【休眠·已失效】本函数未导出、未登记、无人调用（unit-patch-deps-coverage 守卫 G 会钉住这一
// 事实并要求此处必须有标注）。失效依据（dev 树 vendor 全树 693 个 js 实测）：
//   API_GATEWAY_ABSENT_ANCHOR 原样/空白归一命中均为 0；`apiProxy` 与包 `dsh-host-apiproxy`
//   在现树已不存在（只剩 dsh-api-gateway）。即 E1 描述的「网关插件缺席 → 全接口裸 404」
//   靶形态已随上游重构消失，接回注册表也只会 anchor-missing。
// 若同类「每个面都报 transport failure … HTTP 404」再现：按 dsh-api-gateway 现体重锚，
// 不要直接拿下面的旧锚点当真相。原根因链记录保留在上方注释里。
// ---------------------------------------------------------------------------
function transformApiGatewayAbsent(src, file) {
  // CRLF 归一化匹配（对齐 loader-isolation 先例）；写回保持原 EOL。
  const crlf = src.includes('\r\n');
  const text = crlf ? src.replace(/\r\n/g, '\n') : src;
  // 幂等判定 = marker 存在 且 新形态注入体存在（仅 marker 残留的损坏文件必须重注入）。
  if (text.includes(API_GATEWAY_ABSENT_MARKER) && text.includes('code: "internal",') && text.includes('api gateway service is absent')) {
    return { status: 'already' };
  }
  if (!text.includes(API_GATEWAY_ABSENT_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到 dsh-client-connection apiProxy 缺席分支锚点（版本可能已变更），跳过 ' + file };
  }
  // 函数替换器：注入文本含 ${...} 无，但保持与同族补丁一致的防御式替换语义。
  const out = text.replace(API_GATEWAY_ABSENT_ANCHOR, () => API_GATEWAY_ABSENT_INJECTION);
  return { status: 'changed', src: crlf ? out.replace(/\n/g, '\r\n') : out };
}

// ---------------------------------------------------------------------------
// 内核 web UI boot 看门狗（#154 第三根因 + 1.0.9「插件装崩就进不去客户端」）：
// 前端 boot 页静默卡死 / 装配失败时的有界兜底；也是本仓**唯一**在运行时真实执行的
// 客户端侧判据（原因见下）。
//   · 形态一（静默挂起）：内核进程活着、HTTP 正常，但启动数据（__DSH_BOOT__ /
//     client module system / 插件 boot）一直不落定——boot 页 spinner 无限转，
//     壳侧恢复页不会出现（内核没死，探活恒过）。
//   · 形态二（装配失败，1.0.9 用户反馈）：客户端插件 failed，boot 卡片换成
//     `Failed to load plugins`——内核不抛错、页面不冒泡、desktop.log 零行，用户
//     看到的只是一个进不去的界面，重载同一结果，只能手删 profile 自救。
//   · 为什么不在 dsh-client-web 里做：`dsh-client-web/lib/index.js` 是构建期源码，
//     服务端发的 `dsh-web-frontend/dist/index.html` 只加载一个自包含 assets chunk，
//     与之无关（整包 grep `dsh-client-web` / `dshBootReport` 均 0 命中）。在那里
//     注入的生产者永不被调用，却能骗过 `patch-surface verify`——只有本文件注入的
//     index.html 才是运行时路径。
//   · 判定依据（按被服务 chunk 的真字节核过，不是猜的）：页面入口 AppWebEntry
//     `new JZ(container)` 把 boot UI 根节点 append 进 #root，并给它
//     `dataset.dshBoot = ""`；失败时 `page.fail()` 渲染 `_failed_<hash>` 容器，条目
//     是 `_failedItem_<hash>`（CSS modules 名，chunk 内实测
//     `_failed_u7vgf_72` / `_failedItem_u7vgf_86`）。挂载成功时 React 接管容器、
//     boot 根节点被移除。另记：失败只有在 `globalThis.dshDesktopBoot === undefined`
//     时才走 `page.fail`（有它则走宿主回调，卡片不出现）——本仓壳从不定义它
//     （全仓只有一条注释提到），所以用户看到的就是这张卡片。
//   · 判据：`#root` 里 `[data-dsh-boot]` 仍在 = 应用没挂载；卡片里出现失败容器
//     → 连看两轮（≈2s，避瞬时重渲染误判）即判致命，经既有 page_error 通道上报
//     `[client-boot] FAILED …`，由壳侧转恢复页（那里有「以安全模式重启」）。
//     45s 仍停在卡片则就地给覆盖层（重新加载 / 以安全模式重启两条出口），只记
//     `[client-boot] NOTE` **不换页**——超时不等于确证失败，不得把一个可能还在
//     启动的页面踢走。
//     纯 DOM 实现（零 React 依赖），页面/内核版本差异只影响锚点失配跳过。
// ---------------------------------------------------------------------------
const KERNEL_BOOT_WATCHDOG_MARKER = 'dsh-desktop compat: kernel web boot watchdog';
// 锚点 = index.html 的 mount 点（payload 与 pristine 均含；client-compat.js
// 注入差异不影响锚点）。注入在 mount 点之后、</body> 之前。
const KERNEL_BOOT_WATCHDOG_ANCHOR = '    <div id="root"></div>';
// 看门狗脚本（ES5；运行期文本中的换行经 \n 转义，构造为行数组保持可读）。
const KERNEL_BOOT_WATCHDOG_SCRIPT = [
  '  <script>',
  '  /* ' + KERNEL_BOOT_WATCHDOG_MARKER + '（#154 + 1.0.9）：boot 页有界等待；装配失败即刻上报壳侧并给出恢复出口 */',
  '  (function () {',
  "    'use strict';",
  '    var START = Date.now();',
  '    var LIMIT_MS = 45000;',
  '    var POLL_MS = 2000;',
  '    var failStreak = 0;',
  '    var reported = false;',
  '    function rootEl() { return document.getElementById("root"); }',
  '    // boot 卡片还在 = React 尚未接管容器（挂载成功时容器被清空、卡片必消失）。',
  '    function bootCard() {',
  '      var root = rootEl();',
  '      if (!root) return null;',
  "      return root.querySelector('[data-dsh-boot]');",
  '    }',
  '    // 失败面：容器 class 形如 `_failed_<hash>`，条目 `_failedItem_<hash>`。',
  '    // 取条目原文（插件 id / 错误文案）；class 名漂移时退回整卡文本判定。',
  '    function failedInfo(card) {',
  '      var out = [];',
  '      var box = null;',
  '      try { box = card.querySelector(\'[class*="_failed_"]\'); } catch (e) { box = null; }',
  '      var nodes = [];',
  '      try { nodes = box ? box.querySelectorAll(\'[class*="_failedItem_"]\') : []; } catch (e) { nodes = []; }',
  '      for (var i = 0; i < nodes.length && out.length < 6; i++) {',
  "        var t = (nodes[i].textContent || '').replace(/\\s+/g, ' ').trim();",
  '        if (t && out.indexOf(t) === -1) out.push(t.length > 120 ? t.slice(0, 120) : t);',
  '      }',
  '      if (out.length) return out;',
  "      var all = (box || card).textContent || '';",
  "      if (all.indexOf('Failed to load plugins') !== -1) out.push('Failed to load plugins');",
  '      return out;',
  '    }',
  '    // 挂载判定：容器被 React 接管（有子节点且 boot 卡片已消失）；卡片还在但容器',
  '    // 里另有真 UI 时同样算已挂载，避免把能用的界面误判成致命。',
  '    function isMounted() {',
  '      var root = rootEl();',
  '      if (!root) return false;',
  '      var card = bootCard();',
  '      if (!card) return root.children.length > 0;',
  '      return root.children.length > 1;',
  '    }',
  '    // 页面侧唯一既有通道：壳侧 page_error 命令（不新建桥命令）。',
  '    function invoke(cmd, args) {',
  '      try {',
  '        var inv = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;',
  "        if (typeof inv !== 'function') return null;",
  '        return inv(cmd, args);',
  '      } catch (e) { return null; }',
  '    }',
  '    function report(message) {',
  '      if (reported) return;',
  '      reported = true;',
  "      invoke('page_error', { message: message });",
  '    }',
  '    function mkButton(label, primary, onClick) {',
  '      var b = document.createElement("button");',
  '      b.textContent = label;',
  "      b.style.cssText = primary ? 'padding:9px 22px;border-radius:8px;border:1px solid #4a7cb5;background:#2d5b8f;color:#fff;cursor:pointer;font-size:14px;' : 'padding:9px 22px;border-radius:8px;border:1px solid #32405280;background:#1a222c;color:#d7dde4;cursor:pointer;font-size:14px;';",
  "      b.addEventListener('click', onClick);",
  '      return b;',
  '    }',
  '    function showRecovery(titleText, msgText) {',
  '      var root = rootEl();',
  "      if (!root || document.getElementById('dsh-boot-watchdog')) return;",
  '      var panel = document.createElement("div");',
  "      panel.id = 'dsh-boot-watchdog';",
  "      panel.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#0b1220;color:#d7dde4;font:14px/1.7 \"Segoe UI\",\"Microsoft YaHei\",sans-serif;text-align:center;padding:24px;';",
  '      var box = document.createElement("div");',
  '      var title = document.createElement("div");',
  "      title.style.cssText = 'font-size:18px;font-weight:600;margin-bottom:12px;';",
  '      title.textContent = titleText;',
  '      var msg = document.createElement("div");',
  "      msg.style.cssText = 'max-width:560px;margin:0 auto 16px;color:#9fb0c0;white-space:pre-wrap;';",
  '      msg.textContent = msgText;',
  '      var btns = document.createElement("div");',
  "      btns.style.cssText = 'display:flex;gap:12px;justify-content:center;';",
  "      btns.appendChild(mkButton('重新加载', false, function () { location.reload(); }));",
  "      btns.appendChild(mkButton('以安全模式重启', true, function () {",
  "        var p = invoke('recovery_safe_mode');",
  "        if (p && typeof p.then === 'function') p.then(function () {}, function () { location.reload(); });",
  '        else location.reload();',
  '      }));',
  '      box.appendChild(title); box.appendChild(msg); box.appendChild(btns);',
  '      panel.appendChild(box);',
  '      root.appendChild(panel);',
  '    }',
  '    function tick() {',
  '      if (isMounted()) return;',
  '      var card = bootCard();',
  '      var bad = card ? failedInfo(card) : [];',
  '      if (bad.length) {',
  '        // 连看两轮才算数：避开一次瞬时重渲染把「能用的界面」判成致命。',
  '        failStreak += 1;',
  '        if (failStreak >= 2) {',
  "          var detail = bad.join(' | ');",
  "          report('[client-boot] FAILED 客户端插件装配失败：' + detail);",
  "          showRecovery('客户端插件装配失败', '有插件未能装载，客户端因此没有启动。\\n可点「以安全模式重启」禁用全部伴随插件后重进（保留内置插件管理页），再逐个启用排查。\\n\\n失败项：' + detail);",
  '          return;',
  '        }',
  '        setTimeout(tick, POLL_MS);',
  '        return;',
  '      }',
  '      failStreak = 0;',
  '      if (Date.now() - START >= LIMIT_MS) {',
  "        report('[client-boot] NOTE 客户端 ' + Math.round(LIMIT_MS / 1000) + 's 内未挂载，已就地给出恢复面板');",
  "        showRecovery('内核服务异常', '启动数据（客户端模块）长时间不可达，页面已停止等待。\\n可点「重新加载」重试；若反复出现，请点「以安全模式重启」禁用全部伴随插件后重进，或完全退出并重启 DSH Pack。');",
  '        return;',
  '      }',
  '      setTimeout(tick, POLL_MS);',
  '    }',
  "    if (document.readyState === 'complete' || document.readyState === 'interactive') {",
  '      setTimeout(tick, 1000);',
  '    } else {',
  "      window.addEventListener('DOMContentLoaded', function () { setTimeout(tick, 1000); });",
  '    }',
  '  })();',
  '  </script>',
].join('\n');

/**
 * 内核 web UI boot 看门狗（#154 第三根因 + 1.0.9 客户端装配失败兜底）：
 * index.html 注入有界等待 + 失败上报看门狗。
 * 幂等，并且**版本自愈**：注入体本身变了（同 marker、不同字节）就地替换旧块——
 * 否则 dev 树会一直停在旧字节上（marker 命中即 already），快照与产物互证假绿。
 * 锚点失配（内核版本差异）跳过不阻断。
 */
function transformKernelBootWatchdog(src, file) {
  const crlf = src.includes('\r\n');
  const text = crlf ? src.replace(/\r\n/g, '\n') : src;
  const INJECTED = KERNEL_BOOT_WATCHDOG_ANCHOR + '\n' + KERNEL_BOOT_WATCHDOG_SCRIPT;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (text.includes(KERNEL_BOOT_WATCHDOG_MARKER)) {
    const re = new RegExp(esc(KERNEL_BOOT_WATCHDOG_ANCHOR) + '\\n  <script>\\n  /\\* '
      + esc(KERNEL_BOOT_WATCHDOG_MARKER) + '[\\s\\S]*?\\n  </script>');
    const hit = text.match(re);
    if (!hit) return { status: 'already' }; // marker 在但块形状不可识别：不重复注入
    if (hit[0] === INJECTED) return { status: 'already' };
    const out = text.replace(re, () => INJECTED);
    return { status: 'changed', detail: '看门狗注入体已更新（就地替换旧块）', src: crlf ? out.replace(/\n/g, '\r\n') : out };
  }
  if (!text.includes(KERNEL_BOOT_WATCHDOG_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到内核 web UI index.html mount 点锚点（版本可能已变更），跳过 ' + file };
  }
  const out = text.replace(KERNEL_BOOT_WATCHDOG_ANCHOR, () => INJECTED);
  return { status: 'changed', src: crlf ? out.replace(/\n/g, '\r\n') : out };
}

// ---------------------------------------------------------------------------
// adapter prepareCall 守卫（R7，2026-08 v0.5.3 用户反馈）：
// 「registration.adapter.prepareCall is not a function」——v0.5.3 内核升级到
// 0.1.1-rc.2 后 LlmRuntime.prepareCall（dsh-llm/lib/index.js:1498）开始调用
// adapter.prepareCall（新增契约：基类 LlmAdapter 补上默认 prepareCall，内置
// DeepSeekAdapter / PiAiAdapter 自带实现，不受影响）；而内置唯一「不自带
// prepareCall」的自定义 provider 适配器 dsh-openclaw-bridge 的
// OpenAiCompatAdapter 只 `extends LlmAdapter`、依赖基类 prepareCall——一旦它
// 经 profile fallback junction 解析到旧内核（0.1.0-rc.7/8，基类无 prepareCall），
// registration.adapter.prepareCall 即为 undefined → 对话整轮炸。同一文件两处
// 调用点（prepareCall 主路径 + adapterStream 直连路径）同源同险。
//
// 修法：在 LlmRuntime 注入 prepareAdapterCall 守卫——adapter.prepareCall 缺失
// 时回落基类语义（resolveModel + stream）并 console.warn 升级指引，不裸抛
// 「is not a function」。幂等 marker + 方法注入点 + 双调用点三锚点校验。
// 上游修复意向：上游为内置/自定义适配器统一稳定 prepareCall 契约后，本补丁
// 经 already / anchor-missing 自然退役。
// ---------------------------------------------------------------------------
const ADAPTER_PREPARE_CALL_GUARD_MARKER = 'dsh-desktop fix: adapter prepareCall guard';
// 0.2.1-rc.1 起 prepareCall(config, signal, configure) 先把 provider/model 解构成本地量，
// 调用点因此从 config.provider/config.model 变成裸 provider/model。
const ADAPTER_PREPARE_CALL_ANCHOR_PREPARED = '\t\tconst adapterCall = await registration.adapter.prepareCall(provider, model, signal);';
const ADAPTER_PREPARE_CALL_ANCHOR_DIRECT = '\t\t\t\tconst adapterCall = await adapter.prepareCall(options.provider, options.model, options.signal);';
// 注入点 = registration(provider) 方法签名（prepareCall 结束之后，避免把
// prepareCall 的 JSDoc 注释错挂到注入方法上）。
const ADAPTER_PREPARE_CALL_METHOD_ANCHOR = '\tregistration(provider) {';
const ADAPTER_PREPARE_CALL_METHOD_INJECTION = [
  '\t/**',
  '\t* ' + ADAPTER_PREPARE_CALL_GUARD_MARKER + ' — a custom-provider adapter built',
  '\t* against a pre-rc.2 kernel (the base LlmAdapter had no prepareCall) can be',
  '\t* missing prepareCall entirely. Fall back to the base semantics so the call',
  '\t* still works, and warn the user that the kernel needs an upgrade/reinstall.',
  '\t*/',
  '\tasync prepareAdapterCall(adapter, provider, model, signal) {',
  '\t\tif (typeof adapter.prepareCall === "function") {',
  '\t\t\treturn adapter.prepareCall(provider, model, signal);',
  '\t\t}',
  "\t\tconsole.warn('[dsh] LLM adapter for provider ' + provider + ' is missing prepareCall (built against an older kernel); falling back to base LlmAdapter.prepareCall semantics. Upgrade or reinstall the kernel to clear this warning.');",
  '\t\treturn {',
  '\t\t\tmodel: await adapter.resolveModel(provider, model, signal),',
  '\t\t\tstream: (options) => adapter.stream(options)',
  '\t\t};',
  '\t}',
  ADAPTER_PREPARE_CALL_METHOD_ANCHOR,
].join('\n');

function transformAdapterPrepareCallGuard(src, file) {
  if (src.includes(ADAPTER_PREPARE_CALL_GUARD_MARKER)) return { status: 'already' };
  // 方法注入点 + 双调用点三者缺一即版本漂移，按失配跳过（不冒险半补）。
  if (!src.includes(ADAPTER_PREPARE_CALL_METHOD_ANCHOR)
    || !src.includes(ADAPTER_PREPARE_CALL_ANCHOR_PREPARED)
    || !src.includes(ADAPTER_PREPARE_CALL_ANCHOR_DIRECT)) {
    return { status: 'anchor-missing', detail: '未找到 dsh-llm prepareCall 调用点/方法注入锚点（版本可能已变更），跳过 ' + file };
  }
  let out = src;
  out = out.replace(ADAPTER_PREPARE_CALL_METHOD_ANCHOR, ADAPTER_PREPARE_CALL_METHOD_INJECTION);
  out = out.replace(ADAPTER_PREPARE_CALL_ANCHOR_PREPARED, '\t\tconst adapterCall = await this.prepareAdapterCall(registration.adapter, provider, model, signal);');
  out = out.replace(ADAPTER_PREPARE_CALL_ANCHOR_DIRECT, '\t\t\t\tconst adapterCall = await this.prepareAdapterCall(adapter, options.provider, options.model, options.signal);');
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// contentHasImage 非数组守卫（v0.6.0 用户反馈「本轮运行失败 Cannot read
// properties of undefined (reading 'some')」）。dsh-llm 的 contentHasImage 是
// 所有图片策略（capability gating / text-only serialization / compaction survey）
// 共用的唯一递归图片遍历；调用方按 message.content / block.content 传入，任何
// 一处缺字段即 undefined → 裸 content.some 抛 "Cannot read properties of
// undefined (reading 'some')"，经 adapterStream → turn/end 冒泡成整轮失败。
// 非数组内容天然不含图片，直接返回 false 即可。
// 锚点只取「函数头 + return content.some(」这一段：0.2.0-rc.2 把 tool-result
// 递归从函数体里删掉了（改为单层 image 判定），函数体锚点因此失配，而这段前缀
// 在两代内核里都逐字唯一命中。上游给 contentHasImage 加 Array 守卫后，本补丁
// 经 already / anchor-missing 自然退役。
// ---------------------------------------------------------------------------
const CONTENT_HAS_IMAGE_GUARD_MARKER = 'dsh-desktop fix: contentHasImage non-array guard';
const CONTENT_HAS_IMAGE_OLD = 'function contentHasImage(content) {\n\treturn content.some(';
const CONTENT_HAS_IMAGE_NEW = 'function contentHasImage(content) {\n\tif (!Array.isArray(content)) return false; // ' + CONTENT_HAS_IMAGE_GUARD_MARKER + ' (callers pass message.content / block.content which may be undefined; non-array holds no image)\n\treturn content.some(';

// dsh-tools 家族（同 bug 类：轮内裸 result.content.some 图片扫描，非数组即崩 reading 'some'）——
// run_code/PTC 结果 finalize 处把图片结果下沉为 user message；某 tool-result 块 content 非数组
// 时裸 .some 抛错冒泡成整轮失败。与 dsh-llm contentHasImage 共用同一 marker（本 spec 多靶）。
const TOOLS_IMAGE_RESULT_OLD = '\t\t\t\t\t\t\tif (!result.isError && result.content.some((block) => block.type === "image")) exec.deferContext(createUserMessage({';
const TOOLS_IMAGE_RESULT_NEW = '\t\t\t\t\t\t\t// ' + CONTENT_HAS_IMAGE_GUARD_MARKER + ' (dsh-tools: a tool-result block may carry non-array content; guard the image scan instead of crashing the turn)\n' + '\t\t\t\t\t\t\tif (!result.isError && Array.isArray(result.content) && result.content.some((block) => block.type === "image")) exec.deferContext(createUserMessage({';

// 0.2.2-rc.1：run_code/PTC 从 dsh-tools/lib/index.js 拆到独立包
// @deepseek-ai/dsh-tool-executor-ptc，同一行图片扫描的缩进从 7 tab 变成 8 tab（工厂层多一级）。
// 写死 tab 数只能打中一边，故锚点改成缩进捕获整行正则，替换体按 $1 回填同一缩进。
const TOOLS_IMAGE_RESULT_RE = /^(\t*)if \(!result\.isError && result\.content\.some\(\(block\) => block\.type === "image"\)\) exec\.deferContext\(createUserMessage\(\{$/gm;
function toolsImageResultReplacement(indent) {
  return indent + '// ' + CONTENT_HAS_IMAGE_GUARD_MARKER + ' (dsh-tools: a tool-result block may carry non-array content; guard the image scan instead of crashing the turn)\n'
    + indent + 'if (!result.isError && Array.isArray(result.content) && result.content.some((block) => block.type === "image")) exec.deferContext(createUserMessage({';
}

/** contentHasImage / result.content.some 非数组守卫（多靶：dsh-llm + dsh-tools，按锚点分派）。 */
// 0.3.0-rc.2：PTC 包迁到 dsh-tool-registry-ptc（lib/index.js:754），落点形态为 settle(...) 参数。
const PTC_SETTLE_IMAGE_SCAN_RE = /^(\t*)settle\(result, parked\.result\.content\.some\(\(block\) => block\.type === "image"\) && images\.length === 0, programValue\);$/gm;
function ptcSettleImageScanReplacement(indent) {
  return indent + '// ' + CONTENT_HAS_IMAGE_GUARD_MARKER + ' (dsh-tools: a tool-result block may carry non-array content; guard the image scan instead of crashing the turn)\n'
    + indent + 'settle(result, Array.isArray(parked.result.content) && parked.result.content.some((block) => block.type === "image") && images.length === 0, programValue);';
}

function transformContentHasImageGuard(src, file) {
  if (src.includes(CONTENT_HAS_IMAGE_GUARD_MARKER)) return { status: 'already' };
  // dsh-llm 家族：contentHasImage 递归遍历函数头守卫。
  if (src.includes(CONTENT_HAS_IMAGE_OLD)) {
    if (src.split(CONTENT_HAS_IMAGE_OLD).length - 1 !== 1) {
      return { status: 'anchor-missing', detail: 'dsh-llm contentHasImage 锚点非唯一，跳过 ' + file };
    }
    return { status: 'changed', src: src.replace(CONTENT_HAS_IMAGE_OLD, CONTENT_HAS_IMAGE_NEW) };
  }
  // dsh-tools 家族：run_code/PTC 图片结果 finalize 处 result.content.some 守卫。
  // 正则先行（缩进无关，覆盖 0.2.1 的 7 tab 与 0.2.2 的 8 tab 两种落点），
  // 字符串锚点作为旧布局兜底（正则命中后它已不存在）。
  TOOLS_IMAGE_RESULT_RE.lastIndex = 0;
  if (TOOLS_IMAGE_RESULT_RE.test(src)) {
    TOOLS_IMAGE_RESULT_RE.lastIndex = 0;
    let hits = 0;
    const out = src.replace(TOOLS_IMAGE_RESULT_RE, (_m, indent) => { hits++; return toolsImageResultReplacement(indent); });
    if (hits !== 1) {
      return { status: 'anchor-missing', detail: 'dsh-tools result.content.some 锚点非唯一（' + hits + ' 处），跳过 ' + file };
    }
    return { status: 'changed', src: out };
  }
  if (src.includes(TOOLS_IMAGE_RESULT_OLD)) {
    if (src.split(TOOLS_IMAGE_RESULT_OLD).length - 1 !== 1) {
      return { status: 'anchor-missing', detail: 'dsh-tools result.content.some 锚点非唯一，跳过 ' + file };
    }
    return { status: 'changed', src: src.replace(TOOLS_IMAGE_RESULT_OLD, TOOLS_IMAGE_RESULT_NEW) };
  }
  // 0.3.0-rc.2：PTC 执行器包迁到 dsh-tool-registry-ptc，图片扫描落点改成 settle(...) 参数里的
  // `parked.result.content.some((block) => block.type === "image")`；缩进无关匹配，守卫语义同前。
  PTC_SETTLE_IMAGE_SCAN_RE.lastIndex = 0;
  if (PTC_SETTLE_IMAGE_SCAN_RE.test(src)) {
    PTC_SETTLE_IMAGE_SCAN_RE.lastIndex = 0;
    let hits = 0;
    const out = src.replace(PTC_SETTLE_IMAGE_SCAN_RE, (_m, indent) => { hits++; return ptcSettleImageScanReplacement(indent); });
    if (hits !== 1) {
      return { status: 'anchor-missing', detail: 'dsh-tool-registry-ptc parked.result.content.some 锚点非唯一（' + hits + ' 处），跳过 ' + file };
    }
    return { status: 'changed', src: out };
  }
  return { status: 'anchor-missing', detail: '未找到 contentHasImage / result.content.some 锚点（版本可能已变更），跳过 ' + file };
}

// 会话事件有界保留（K4：v0.5.4 多子代理渲染进程 OOM 根治）。内核
// Session.events / ConversationNodeAssembler.inputs 无上限累积，多 Session 的
// 流式事件线性堆积吃光 WebView2 渲染进程内存。保守两步根治（不砍结构性事件，
// rewind/compaction/replay 语义不回归）：
//   1) appendLive 追加后 trimSessionWindow()：events 超 SESSION_EVENT_BOUND 时按
//      turn/start 对齐裁掉最旧切片并 flip hasMore，loadOlder 仍可按需回翻（host
//      会话日志是持久真相，客户端窗口只是镜像）；
//   2) dispose() 实装 + drop() 调用：会话被 prune/drop 时清空 events/views/
//      conversation 派生态，解决「切会话/删会话后仍常驻」。
const SESSION_EVENT_BOUND_MARKER = 'dsh-desktop compat: bounded session event retention';

const SESSION_EVENT_BOUND_CONSTANTS_OLD = '\t\tvar Session = class {';
const SESSION_EVENT_BOUND_CONSTANTS_NEW = [
  '\t\t/** ' + SESSION_EVENT_BOUND_MARKER + ' — hard cap on the in-memory raw window;',
  '\t\t * trimSessionWindow drops the oldest slice once the bound is exceeded',
  '\t\t * (turn/start-aligned), retaining SESSION_EVENT_KEEP. */',
  '\t\tconst SESSION_EVENT_BOUND = 2000;',
  '\t\tconst SESSION_EVENT_KEEP = 1200;',
  '\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (v4): after a loadOlder page, keep the expanded',
  '\t\t// window stable up to trimSuppressedFloor + this margin before re-trimming, so',
  '\t\t// streaming appends do not immediately drop the freshly paged history.',
  '\t\tconst SESSION_EVENT_SUPPRESS_MARGIN = 20000;',
  '\t\tvar Session = class {',
].join('\n');

const SESSION_EVENT_BOUND_DISPOSE_OLD = '\t\t\tdispose() {}';
const SESSION_EVENT_BOUND_DISPOSE_NEW = [
  '\t\t\tdispose() {',
  '\t\t\t\tif (this.disposed === true) return;',
  '\t\t\t\tthis.disposed = true;',
  '\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ': release retained event/derived state so a dropped',
  '\t\t\t\t// resident session stops holding its renderer memory (host log is durable',
  '\t\t\t\t// truth; a later get() lazily rebuilds and open() backfills).',
  '\t\t\t\tthis.events = [];',
  '\t\t\t\tthis.views = [];',
  '\t\t\t\tthis.baseSeq = 0;',
  '\t\t\t\tthis.hasMore = false;',
  '\t\t\t\tthis.trimSuppressed = false;',
  '\t\t\t\tthis.trimSuppressedFloor = 0;',
  '\t\t\t\tthis.liveBuffer = [];',
  '\t\t\t\tthis.subscribedLastSeq = null;',
  '\t\t\t\tthis.openGeneration++;',
  '\t\t\t\tthis.pending.clear();',
  '\t\t\t\tthis.pendingRev++;',
  '\t\t\t\tthis.pendingCache = null;',
  '\t\t\t\tthis.queueMirror.reset();',
  '\t\t\t\tthis.conversation.replaceWindow([], false);',
  '\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t}',
].join('\n');

const SESSION_EVENT_BOUND_DROP_OLD = ['\t\t\tdrop(sessionId) {', '\t\t\t\tthis.sessions.delete(sessionId);', '\t\t\t}'].join('\n');
const SESSION_EVENT_BOUND_DROP_NEW = [
  '\t\t\tdrop(sessionId) {',
  '\t\t\t\tconst session = this.sessions.get(sessionId);',
  '\t\t\t\tif (session !== void 0) session.dispose();',
  '\t\t\t\tthis.sessions.delete(sessionId);',
  '\t\t\t}',
].join('\n');

const SESSION_EVENT_BOUND_APPENDLIVE_OLD = '\t\t\t\treturn queueChanged ? "immediate" : publication;\n\t\t\t}';
const SESSION_EVENT_BOUND_APPENDLIVE_NEW = [
  '\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + '.',
  '\t\t\t\tthis.trimSessionWindow();',
  '\t\t\t\treturn queueChanged ? "immediate" : publication;',
  '\t\t\t}',
  '',
  '\t\t\t/**',
  '\t\t\t* ' + SESSION_EVENT_BOUND_MARKER + ' — keep the in-memory raw window (and the derived',
  '\t\t\t* Conversation state) bounded so long-lived multi-subagent streams cannot',
  '\t\t\t* grow the renderer without limit. The host session log stays the durable',
  '\t\t\t* truth: trimming only drops the oldest retained slice and flips hasMore so',
  '\t\t\t* loadOlder() can page it back on demand. The cut aligns to the nearest',
  '\t\t\t* turn/start boundary to avoid a half-trimmed turn at the window head.',
  '\t\t\t*/',
  '\t\t\ttrimSessionWindow() {',
  '\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (v4): never trim while a loadOlder page is in',
  '\t\t\t\t// flight — the request is keyed to the current baseSeq, and moving it would make',
  '\t\t\t\t// the returned page discontinuous (whole page discarded).',
  '\t\t\t\tif (this.loadingOlder) return;',
  '\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (v4): after a successful loadOlder, keep the',
  '\t\t\t\t// expanded window stable up to trimSuppressedFloor + SESSION_EVENT_SUPPRESS_MARGIN',
  '\t\t\t\t// so streaming appends don\'t immediately drop the freshly paged history.',
  '\t\t\t\tif (this.trimSuppressed === true) {',
  '\t\t\t\t\tif (this.events.length <= (this.trimSuppressedFloor ?? 0) + SESSION_EVENT_SUPPRESS_MARGIN) return;',
  '\t\t\t\t\tthis.trimSuppressed = false;',
  '\t\t\t\t\tthis.trimSuppressedFloor = 0;',
  '\t\t\t\t}',
  '\t\t\t\tif (this.events.length <= SESSION_EVENT_BOUND) return;',
  '\t\t\t\tlet cut = this.events.length - SESSION_EVENT_KEEP;',
  '\t\t\t\tfor (let index = cut; index < this.events.length; index++) {',
  '\t\t\t\t\tconst candidate = this.events[index];',
  '\t\t\t\t\tif (candidate !== void 0 && candidate.type === "turn/start") {',
  '\t\t\t\t\t\tcut = index;',
  '\t\t\t\t\t\tbreak;',
  '\t\t\t\t\t}',
  '\t\t\t\t}',
  '\t\t\t\tif (cut <= 0) return;',
  '\t\t\t\tthis.events = this.events.slice(cut);',
  '\t\t\t\tthis.views = this.views.slice(cut);',
  '\t\t\t\tthis.baseSeq = this.events[0]?.seq ?? 0;',
  '\t\t\t\tthis.hasMore = true;',
  '\t\t\t\tthis.conversation.replaceWindow(this.events.map((event, index) => ({',
  '\t\t\t\t\tevent,',
  '\t\t\t\t\tview: this.views[index]',
  '\t\t\t\t})), true);',
  '\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t}',
].join('\n');

// v4 接缝：loadOlder 成功页写入点（去重 + 抑制后续 trim）。锚点是
// loadOlder 里「拼接 older 到 events/views + 更新 baseSeq/hasMore + prepend」
// 的整块（5 tab 缩进），随上游缩进/变量名漂移即 anchor-missing 退役。
const SESSION_EVENT_BOUND_LOADOLDER_OLD = [
  '\t\t\t\t\tthis.events = [...older.map((e) => e.event), ...this.events];',
  '\t\t\t\t\tthis.views = [...older.map((e) => e.view), ...this.views];',
  '\t\t\t\t\t/* v8 ignore next -- the ?? arm needs older[0] undefined, but the empty-page branch above already returned. */',
  '\t\t\t\t\tthis.baseSeq = older[0]?.event.seq ?? this.baseSeq;',
  '\t\t\t\t\tthis.hasMore = result.value.hasMore;',
  '\t\t\t\t\tthis.conversation.prepend(older.map(conversationInput), this.hasMore);',
].join('\n');
const SESSION_EVENT_BOUND_LOADOLDER_NEW = [
  '\t\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (v4): dedup the paged batch against the window',
  '\t\t\t\t\t// so a trim/loadOlder seam can never double-count a boundary event (e.g. a',
  '\t\t\t\t\t// tool/call start → "more than one start Match").',
  '\t\t\t\t\tconst retainedSeqs = new Set(this.events.map((event) => event.seq));',
  '\t\t\t\t\tconst freshOlder = older.filter((entry) => !retainedSeqs.has(entry.event.seq));',
  '\t\t\t\t\tthis.events = [...freshOlder.map((e) => e.event), ...this.events];',
  '\t\t\t\t\tthis.views = [...freshOlder.map((e) => e.view), ...this.views];',
  '\t\t\t\t\t/* v8 ignore next -- the ?? arm needs older[0] undefined, but the empty-page branch above already returned. */',
  '\t\t\t\t\tthis.baseSeq = freshOlder[0]?.event.seq ?? this.baseSeq;',
  '\t\t\t\t\tthis.hasMore = result.value.hasMore;',
  '\t\t\t\t\tthis.conversation.prepend(freshOlder.map(conversationInput), this.hasMore);',
  '\t\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (v4): suppress re-trim after a successful',
  '\t\t\t\t\t// loadOlder so the freshly paged history stays visible while streaming',
  '\t\t\t\t\t// continues; trimSessionWindow only re-trims past floor + margin.',
  '\t\t\t\t\tthis.trimSuppressed = true;',
  '\t\t\t\t\tthis.trimSuppressedFloor = this.events.length;',
].join('\n');

// K22 滚动回底修复：trim 只在 turn 边界（running=false）裁窗。流式期间
// （running=true）用户常已上滚读更早历史，此时 trim → replaceWindow 重建会触发
// UI 的 follow/自动滚底（followSig 因 firstSeq/order.length 变化而 tipMoved）+ 内容
// 收缩把 scrollTop 钳到新底，把用户从顶部拉回底部。改为：流式期间仅在超过
// SESSION_EVENT_RUNNING_HARD_CAP 的紧急上限才裁（OOM 兜底），否则推迟到 turn
// 边界由下一次 append（running=false）照常裁回 SESSION_EVENT_KEEP。
const SESSION_EVENT_RUNNING_CAP_ANCHOR = '\t\tconst SESSION_EVENT_BOUND = 2000;';
const SESSION_EVENT_RUNNING_CAP_INJECTION = [
  '\t\tconst SESSION_EVENT_BOUND = 2000;',
  '\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (K22): hard cap while a turn is actively streaming.',
  '\t\tconst SESSION_EVENT_RUNNING_HARD_CAP = 6000;',
].join('\n');

const SESSION_EVENT_RUNNING_GUARD_ANCHOR = '\t\t\t\tif (this.events.length <= SESSION_EVENT_BOUND) return;';
const SESSION_EVENT_RUNNING_GUARD_INJECTION = [
  '\t\t\t\tif (this.events.length <= SESSION_EVENT_BOUND) return;',
  '\t\t\t\t// ' + SESSION_EVENT_BOUND_MARKER + ' (K22): do not trim while a turn is streaming —',
  '\t\t\t\t// the reader may have scrolled up to the window head, and replaceWindow would',
  '\t\t\t\t// snap them back to the bottom. Defer to the turn boundary (running === false),',
  '\t\t\t\t// keeping only the emergency hard cap so a pathological single turn cannot OOM.',
  '\t\t\t\tif (this.running === true && this.events.length <= SESSION_EVENT_RUNNING_HARD_CAP) return;',
].join('\n');

// 【休眠·已失效】未导出 / 未登记 / 无调用（守卫 G 钉住）。依据：现 vendor 全树里
// `SESSION_EVENT_BOUND` 与旧 events 裁剪路径 0 命中，本补丁 7 个锚点中 5 个原样不
// 在场（仅剩一个 23 字节的常量名同名片段），注入体里的 trimSuppressed /
// SESSION_EVENT_RUNNING_HARD_CAP 在现树也 0 命中 —— Session events 保留机制已被上游整体重写。
// 待跟项（**尚未实测，不得当作已修**）：K22 症状「流式期间上滚读历史被拉回底部」在新
// 实现里是否复现，需先在真机复现后按新字节重锚，而不是恢复本函数。
function transformSessionEventBound(src, file) {
  if (src.includes(SESSION_EVENT_BOUND_MARKER)) return { status: 'already' };
  const anchors = [SESSION_EVENT_BOUND_CONSTANTS_OLD, SESSION_EVENT_BOUND_DISPOSE_OLD, SESSION_EVENT_BOUND_DROP_OLD, SESSION_EVENT_BOUND_APPENDLIVE_OLD, SESSION_EVENT_BOUND_LOADOLDER_OLD];
  const missing = anchors.filter((anchor) => !src.includes(anchor));
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 Session events 有界保留锚点（版本可能已变更），跳过 ' + file };
  }
  let out = src;
  out = out.replace(SESSION_EVENT_BOUND_CONSTANTS_OLD, SESSION_EVENT_BOUND_CONSTANTS_NEW);
  out = out.replace(SESSION_EVENT_BOUND_DISPOSE_OLD, SESSION_EVENT_BOUND_DISPOSE_NEW);
  out = out.replace(SESSION_EVENT_BOUND_DROP_OLD, SESSION_EVENT_BOUND_DROP_NEW);
  out = out.replace(SESSION_EVENT_BOUND_APPENDLIVE_OLD, SESSION_EVENT_BOUND_APPENDLIVE_NEW);
  out = out.replace(SESSION_EVENT_BOUND_LOADOLDER_OLD, SESSION_EVENT_BOUND_LOADOLDER_NEW);
  // K22：流式期间暂缓 trim（running 门控 + 紧急硬上限），避免 replaceWindow 重建把上滚读者拉回底部。
  out = out.replace(SESSION_EVENT_RUNNING_CAP_ANCHOR, SESSION_EVENT_RUNNING_CAP_INJECTION);
  out = out.replace(SESSION_EVENT_RUNNING_GUARD_ANCHOR, SESSION_EVENT_RUNNING_GUARD_INJECTION);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// 一键加载全部历史（K24）：长会话不用反复点「加载更早」（每次 50 条，20 万事件
// 会话要点几十次）。给内核 Session 加 loadAllHistory()：按 400 条/批循环
// history({beforeSeq, maxMessages}) 拉取，每批 prepend 后 await 让出一帧并更新
// 进度，10000 条保护上限防超大会话把渲染进程打爆；再次点击 / 新会话可经
// cancelLoadAllHistory() 中断。复用 loadOlder 的去重 + baseSeq + hasMore + trim
// 抑制语义（与 K8 bounded-retention 组合，不破坏 loadOlder/trim/流式）。
// 目标：dsh-client-runtime/lib/client.js（FLASH_PKG_REL）。锚点独立于 K8。
// ---------------------------------------------------------------------------
const LOAD_ALL_HISTORY_MARKER = 'dsh-desktop compat: load-all-history';

const LOAD_ALL_HISTORY_INSERT_ANCHOR = [
  '\t\t\t\t} finally {',
  '\t\t\t\t\tthis.loadingOlder = false;',
  '\t\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\t}',
  '\t\t\t}',
  '\t\t\t/** Reconnect rebuild (manager calls this on onConnected for instances that were opened):',
].join('\n');

const LOAD_ALL_HISTORY_METHODS = [
  '\t\t\t/** One-click batch loader: pull the entire remaining history in bounded batches,',
  '\t\t\t*  yielding a frame between batches, with a hard message cap and a cancel token.',
  '\t\t\t*  Reuses loadOlder\'s page-application semantics (seq dedup + baseSeq + hasMore +',
  '\t\t\t*  trim suppression) so it composes with the bounded-retention trim. */',
  '\t\t\tasync loadAllHistory() {',
  '\t\t\t\t// ' + LOAD_ALL_HISTORY_MARKER + ' — re-entry + concurrency guards.',
  '\t\t\t\tif (this.openState !== "open" || !this.hasMore || this.loadingAllHistory === true || this.loadingOlder === true) return;',
  '\t\t\t\tthis.loadingAllHistory = true;',
  '\t\t\t\tthis.loadingOlder = true;',
  '\t\t\t\tthis.loadAllLoaded = 0;',
  '\t\t\t\tthis.loadAllLimitReached = false;',
  '\t\t\t\tthis.loadAllCancelled = false;',
  '\t\t\t\tconst token = this.loadAllToken = (this.loadAllToken ?? 0) + 1;',
  '\t\t\t\tconst generation = this.openGeneration;',
  '\t\t\t\tconst BATCH = 400;',
  '\t\t\t\tconst LIMIT = 10000;',
  '\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\ttry {',
  '\t\t\t\t\twhile (this.loadAllToken === token && !this.loadAllCancelled && this.openGeneration === generation && this.openState === "open" && this.hasMore && this.loadAllLoaded < LIMIT) {',
  '\t\t\t\t\t\tconst { result } = await this.history({ beforeSeq: this.baseSeq, maxMessages: BATCH });',
  '\t\t\t\t\t\tif (this.loadAllToken !== token || this.openGeneration !== generation) break;',
  '\t\t\t\t\t\tif (!result.ok) break;',
  '\t\t\t\t\t\tconst older = result.value.events;',
  '\t\t\t\t\t\tif (older.length === 0) {',
  '\t\t\t\t\t\t\tthis.hasMore = result.value.hasMore;',
  '\t\t\t\t\t\t\tthis.conversation.prepend([], this.hasMore);',
  '\t\t\t\t\t\t\tbreak;',
  '\t\t\t\t\t\t}',
  '\t\t\t\t\t\tconst tail = older[older.length - 1];',
  '\t\t\t\t\t\tif (tail === void 0 || tail.event.seq + 1 !== this.baseSeq) {',
  '\t\t\t\t\t\t\tconsole.error(`[web-runtime] loadAllHistory discontinuous: tail seq ${tail?.event.seq} vs baseSeq ${this.baseSeq}`);',
  '\t\t\t\t\t\t\tthis.hasMore = false;',
  '\t\t\t\t\t\t\tthis.conversation.prepend([], false);',
  '\t\t\t\t\t\t\tbreak;',
  '\t\t\t\t\t\t}',
  '\t\t\t\t\t\t// ' + LOAD_ALL_HISTORY_MARKER + ' — dedup the paged batch against the window',
  '\t\t\t\t\t\t// (same seam guard as loadOlder) so a trim boundary never double-counts an event.',
  '\t\t\t\t\t\tconst retainedSeqs = new Set(this.events.map((event) => event.seq));',
  '\t\t\t\t\t\tconst freshOlder = older.filter((entry) => !retainedSeqs.has(entry.event.seq));',
  '\t\t\t\t\t\tthis.events = [...freshOlder.map((e) => e.event), ...this.events];',
  '\t\t\t\t\t\tthis.views = [...freshOlder.map((e) => e.view), ...this.views];',
  '\t\t\t\t\t\tthis.baseSeq = freshOlder[0]?.event.seq ?? this.baseSeq;',
  '\t\t\t\t\t\tthis.hasMore = result.value.hasMore;',
  '\t\t\t\t\t\tthis.conversation.prepend(freshOlder.map(conversationInput), this.hasMore);',
  '\t\t\t\t\t\tthis.trimSuppressed = true;',
  '\t\t\t\t\t\tthis.trimSuppressedFloor = this.events.length;',
  '\t\t\t\t\t\tthis.loadAllLoaded += freshOlder.length;',
  '\t\t\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\t\t\t// yield a frame so the prepend and the progress counter actually paint.',
  '\t\t\t\t\t\tawait new Promise((resolve) => {',
  '\t\t\t\t\t\t\tif (typeof requestAnimationFrame === "function") requestAnimationFrame(resolve);',
  '\t\t\t\t\t\t\telse setTimeout(resolve, 0);',
  '\t\t\t\t\t\t});',
  '\t\t\t\t\t}',
  '\t\t\t\t\tif (this.loadAllToken === token && this.hasMore && this.loadAllLoaded >= LIMIT) {',
  '\t\t\t\t\t\tthis.loadAllLimitReached = true;',
  '\t\t\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\t\t}',
  '\t\t\t\t} catch (error) {',
  '\t\t\t\t\tconsole.error("[web-runtime] loadAllHistory failed:", error);',
  '\t\t\t\t} finally {',
  '\t\t\t\t\tthis.loadingAllHistory = false;',
  '\t\t\t\t\tthis.loadingOlder = false;',
  '\t\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\t}',
  '\t\t\t}',
  '\t\t\t/** Cancel an in-flight load-all-history run (re-click or session switch). */',
  '\t\t\tcancelLoadAllHistory() {',
  '\t\t\t\tthis.loadAllCancelled = true;',
  '\t\t\t\tthis.loadAllToken = (this.loadAllToken ?? 0) + 1;',
  '\t\t\t}',
];

const LOAD_ALL_HISTORY_INSERT_REPLACEMENT = [
  '\t\t\t\t} finally {',
  '\t\t\t\t\tthis.loadingOlder = false;',
  '\t\t\t\t\tthis.notifier.markDirty();',
  '\t\t\t\t}',
  '\t\t\t}',
  ...LOAD_ALL_HISTORY_METHODS,
  '\t\t\t/** Reconnect rebuild (manager calls this on onConnected for instances that were opened):',
].join('\n');

const LOAD_ALL_HISTORY_SNAPSHOT_ANCHOR = '\t\t\t\t\tloadingOlder: this.loadingOlder,';
const LOAD_ALL_HISTORY_SNAPSHOT_REPLACEMENT = [
  '\t\t\t\t\tloadingOlder: this.loadingOlder,',
  '\t\t\t\t\tloadingAllHistory: this.loadingAllHistory,',
  '\t\t\t\t\tloadAllLoaded: this.loadAllLoaded,',
  '\t\t\t\t\tloadAllLimitReached: this.loadAllLimitReached,',
].join('\n');

// 【休眠·已被取代】未导出 / 未登记 / 无调用（守卫 G 钉住）。依据：现 vendor 树里
// loadAllHistory / load-all-history 两个名字 0 命中，INSERT_ANCHOR 与 SNAPSHOT_REPLACEMENT
// 原样不在场；「回溯更早历史」现由四条**活**规格承载：history-page-size /
// chat-scroll-autoload-older / journal-prepend-continuity / conversation-assembly-resilience
// （靶字节里 loadOlder 仍在 7 个文件在场）。本函数为 v0.6.0 时期的旧实现，保留仅供历史副本回滚审计。
function transformLoadAllHistory(src, file) {
  if (src.includes(LOAD_ALL_HISTORY_MARKER)) return { status: 'already' };
  const missing = [];
  if (!src.includes(LOAD_ALL_HISTORY_INSERT_ANCHOR)) missing.push('loadOlder finally/Reconnect anchor');
  if (!src.includes(LOAD_ALL_HISTORY_SNAPSHOT_ANCHOR)) missing.push('buildSnapshot loadingOlder anchor');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 load-all-history 锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src;
  out = out.replace(LOAD_ALL_HISTORY_INSERT_ANCHOR, LOAD_ALL_HISTORY_INSERT_REPLACEMENT);
  out = out.replace(LOAD_ALL_HISTORY_SNAPSHOT_ANCHOR, LOAD_ALL_HISTORY_SNAPSHOT_REPLACEMENT);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// 一键加载全部历史 —— UI 侧（K24）：在「加载更早」旁加「加载全部历史」按钮 +
// 进度/停止/达上限提示。只追加新块、不动 K22 排查中的自动滚底 / loadOlder 锚点
// 逻辑。目标：dsh-client-ui-conversation/lib/client.js（CONVERSATION_PKG_REL）。
// ---------------------------------------------------------------------------
const LOAD_ALL_HISTORY_UI_MARKER = 'dsh-desktop compat: load-all-history button';

const LOAD_ALL_HISTORY_UI_CTRL_ANCHOR = [
  '\t\t\t/** Pull one older history page for the scoped Session. */',
  '\t\t\tasync loadOlder() {',
  '\t\t\t\tawait this.scopedSession("loadOlder").loadOlder();',
  '\t\t\t}',
].join('\n');
const LOAD_ALL_HISTORY_UI_CTRL_REPLACEMENT = [
  '\t\t\t/** Pull one older history page for the scoped Session. */',
  '\t\t\tasync loadOlder() {',
  '\t\t\t\tawait this.scopedSession("loadOlder").loadOlder();',
  '\t\t\t}',
  '\t\t\t/** ' + LOAD_ALL_HISTORY_UI_MARKER + ' — one-click batch load of the entire remaining history. */',
  '\t\t\tasync loadAllHistory() {',
  '\t\t\t\tawait this.scopedSession("loadAllHistory").loadAllHistory();',
  '\t\t\t}',
  '\t\t\t/** ' + LOAD_ALL_HISTORY_UI_MARKER + ' — cancel an in-flight batch load. */',
  '\t\t\tasync cancelLoadAllHistory() {',
  '\t\t\t\tawait this.scopedSession("loadAllHistory").cancelLoadAllHistory();',
  '\t\t\t}',
].join('\n');

const LOAD_ALL_HISTORY_UI_SIGNATURE_OLD = '\t\tfunction ChatView({ useSession, useSessions, useStore, renderSlot, sessionId, openFile, loadOlder, loadImage, inspectCall, chatScroll, forkAt, fileMentions, t }) {';
const LOAD_ALL_HISTORY_UI_SIGNATURE_NEW = '\t\tfunction ChatView({ useSession, useSessions, useStore, renderSlot, sessionId, openFile, loadOlder, loadAllHistory, cancelLoadAllHistory, loadImage, inspectCall, chatScroll, forkAt, fileMentions, t }) {';

const LOAD_ALL_HISTORY_UI_STATE_ANCHOR = '\t\t\tconst loadingOlder = useSession((s) => s.loadingOlder);';
const LOAD_ALL_HISTORY_UI_STATE_REPLACEMENT = [
  '\t\t\tconst loadingOlder = useSession((s) => s.loadingOlder);',
  '\t\t\t// ' + LOAD_ALL_HISTORY_UI_MARKER + ' — load-all progress / limit state.',
  '\t\t\tconst loadingAllHistory = useSession((s) => s.loadingAllHistory);',
  '\t\t\tconst loadAllLoaded = useSession((s) => s.loadAllLoaded);',
  '\t\t\tconst loadAllLimitReached = useSession((s) => s.loadAllLimitReached);',
].join('\n');

const LOAD_ALL_HISTORY_UI_ANCHORED_ANCHOR = [
  '\t\t\tconst loadOlderAnchored = () => {',
  '\t\t\t\tconst local = listRef.current;',
  '\t\t\t\t/* v8 ignore next -- ref-null guard: the paging button renders inside the list tree. */',
  '\t\t\t\tif (local !== null) {',
  '\t\t\t\t\tconst el = scrollerOf(local);',
  '\t\t\t\t\tconst row = pagingAnchor(local, el);',
  '\t\t\t\t\tif (row !== null && row.dataset.chatAnchorKey !== void 0) anchorRef.current = {',
  '\t\t\t\t\t\tkey: row.dataset.chatAnchorKey,',
  '\t\t\t\t\t\ttop: flowTop(row, el)',
  '\t\t\t\t\t};',
  '\t\t\t\t}',
  '\t\t\t\tloadOlder();',
  '\t\t\t};',
].join('\n');
const LOAD_ALL_HISTORY_UI_ANCHORED_REPLACEMENT = [
  '\t\t\tconst loadOlderAnchored = () => {',
  '\t\t\t\tconst local = listRef.current;',
  '\t\t\t\t/* v8 ignore next -- ref-null guard: the paging button renders inside the list tree. */',
  '\t\t\t\tif (local !== null) {',
  '\t\t\t\t\tconst el = scrollerOf(local);',
  '\t\t\t\t\tconst row = pagingAnchor(local, el);',
  '\t\t\t\t\tif (row !== null && row.dataset.chatAnchorKey !== void 0) anchorRef.current = {',
  '\t\t\t\t\t\tkey: row.dataset.chatAnchorKey,',
  '\t\t\t\t\t\ttop: flowTop(row, el)',
  '\t\t\t\t\t};',
  '\t\t\t\t}',
  '\t\t\t\tloadOlder();',
  '\t\t\t};',
  '\t\t\t// ' + LOAD_ALL_HISTORY_UI_MARKER + ' — same first-batch anchor as loadOlder (keeps reading',
  '\t\t\t// position stable while the batch stream prepends older content).',
  '\t\t\tconst loadAllHistoryAnchored = () => {',
  '\t\t\t\tconst local = listRef.current;',
  '\t\t\t\t/* v8 ignore next -- ref-null guard: the paging button renders inside the list tree. */',
  '\t\t\t\tif (local !== null) {',
  '\t\t\t\t\tconst el = scrollerOf(local);',
  '\t\t\t\t\tconst row = pagingAnchor(local, el);',
  '\t\t\t\t\tif (row !== null && row.dataset.chatAnchorKey !== void 0) anchorRef.current = {',
  '\t\t\t\t\t\tkey: row.dataset.chatAnchorKey,',
  '\t\t\t\t\t\ttop: flowTop(row, el)',
  '\t\t\t\t\t};',
  '\t\t\t\t}',
  '\t\t\t\tloadAllHistory();',
  '\t\t\t};',
].join('\n');

const LOAD_ALL_HISTORY_UI_BUTTON_ANCHOR = [
  '\t\t\t\t\t\t\thasMore && (0, react_jsx_runtime.jsx)("div", {',
  '\t\t\t\t\t\t\t\tclassName: ChatView_module_css_default.older,',
  '\t\t\t\t\t\t\t\tchildren: (0, react_jsx_runtime.jsx)("button", {',
  '\t\t\t\t\t\t\t\t\ttype: "button",',
  '\t\t\t\t\t\t\t\t\tdisabled: loadingOlder,',
  '\t\t\t\t\t\t\t\t\tonClick: loadOlderAnchored,',
  '\t\t\t\t\t\t\t\t\tchildren: loadingOlder ? t("loading") : t("chat.loadOlder")',
  '\t\t\t\t\t\t\t\t})',
  '\t\t\t\t\t\t\t}),',
].join('\n');
const LOAD_ALL_HISTORY_UI_BUTTON_REPLACEMENT = [
  '\t\t\t\t\t\t\thasMore && (0, react_jsx_runtime.jsx)("div", {',
  '\t\t\t\t\t\t\t\tclassName: ChatView_module_css_default.older,',
  '\t\t\t\t\t\t\t\tchildren: (0, react_jsx_runtime.jsx)("button", {',
  '\t\t\t\t\t\t\t\t\ttype: "button",',
  '\t\t\t\t\t\t\t\t\tdisabled: loadingOlder,',
  '\t\t\t\t\t\t\t\t\tonClick: loadOlderAnchored,',
  '\t\t\t\t\t\t\t\t\tchildren: loadingOlder ? t("loading") : t("chat.loadOlder")',
  '\t\t\t\t\t\t\t\t})',
  '\t\t\t\t\t\t\t}),',
  '\t\t\t\t\t\t\t// ' + LOAD_ALL_HISTORY_UI_MARKER + ' — progress line while a batch load is running.',
  '\t\t\t\t\t\t\tloadingAllHistory && (0, react_jsx_runtime.jsx)("div", {',
  '\t\t\t\t\t\t\t\tclassName: ChatView_module_css_default.older,',
  '\t\t\t\t\t\t\t\tchildren: t("chat.loadAllProgress", {',
  '\t\t\t\t\t\t\t\t\tloaded: loadAllLoaded ?? 0',
  '\t\t\t\t\t\t\t\t})',
  '\t\t\t\t\t\t\t}),',
  '\t\t\t\t\t\t\t// ' + LOAD_ALL_HISTORY_UI_MARKER + ' — start/cancel toggle (hidden once limit hit).',
  '\t\t\t\t\t\t\thasMore && !loadAllLimitReached && (0, react_jsx_runtime.jsx)("div", {',
  '\t\t\t\t\t\t\t\tclassName: ChatView_module_css_default.older,',
  '\t\t\t\t\t\t\t\tchildren: (0, react_jsx_runtime.jsx)("button", {',
  '\t\t\t\t\t\t\t\t\ttype: "button",',
  '\t\t\t\t\t\t\t\t\tonClick: loadingAllHistory ? cancelLoadAllHistory : loadAllHistoryAnchored,',
  '\t\t\t\t\t\t\t\t\tchildren: loadingAllHistory ? t("chat.loadAllCancel") : t("chat.loadAllHistory")',
  '\t\t\t\t\t\t\t\t})',
  '\t\t\t\t\t\t\t}),',
  '\t\t\t\t\t\t\t// ' + LOAD_ALL_HISTORY_UI_MARKER + ' — reached the protection cap; more is still available via loadOlder.',
  '\t\t\t\t\t\t\thasMore && !loadingAllHistory && loadAllLimitReached && (0, react_jsx_runtime.jsx)("div", {',
  '\t\t\t\t\t\t\t\tclassName: ChatView_module_css_default.older,',
  '\t\t\t\t\t\t\t\tchildren: t("chat.loadAllLimit", {',
  '\t\t\t\t\t\t\t\t\tloaded: loadAllLoaded ?? 0',
  '\t\t\t\t\t\t\t\t})',
  '\t\t\t\t\t\t\t}),',
].join('\n');

const LOAD_ALL_HISTORY_UI_INJECT_ANCHOR = [
  '\t\t\t\t\t\tloadOlder: () => {',
  '\t\t\t\t\t\t\tscoped.loadOlder();',
  '\t\t\t\t\t\t},',
].join('\n');
const LOAD_ALL_HISTORY_UI_INJECT_REPLACEMENT = [
  '\t\t\t\t\t\tloadOlder: () => {',
  '\t\t\t\t\t\t\tscoped.loadOlder();',
  '\t\t\t\t\t\t},',
  '\t\t\t\t\t\tloadAllHistory: () => {',
  '\t\t\t\t\t\t\tscoped.loadAllHistory();',
  '\t\t\t\t\t\t},',
  '\t\t\t\t\t\tcancelLoadAllHistory: () => {',
  '\t\t\t\t\t\t\tscoped.cancelLoadAllHistory();',
  '\t\t\t\t\t\t},',
].join('\n');

const LOAD_ALL_HISTORY_UI_ZH_ANCHOR = '\t\t\t"chat.loadOlder": "加载更早",';
const LOAD_ALL_HISTORY_UI_ZH_REPLACEMENT = [
  '\t\t\t"chat.loadOlder": "加载更早",',
  '\t\t\t"chat.loadAllHistory": "加载全部历史",',
  '\t\t\t"chat.loadAllProgress": "已加载 {loaded} 条历史…",',
  '\t\t\t"chat.loadAllCancel": "停止加载",',
  '\t\t\t"chat.loadAllLimit": "已加载 {loaded} 条历史（已达上限，可继续「加载更早」）",',
].join('\n');

const LOAD_ALL_HISTORY_UI_EN_ANCHOR = '\t\t\t"chat.loadOlder": "Load earlier",';
const LOAD_ALL_HISTORY_UI_EN_REPLACEMENT = [
  '\t\t\t"chat.loadOlder": "Load earlier",',
  '\t\t\t"chat.loadAllHistory": "Load all history",',
  '\t\t\t"chat.loadAllProgress": "Loaded {loaded} messages…",',
  '\t\t\t"chat.loadAllCancel": "Stop loading",',
  '\t\t\t"chat.loadAllLimit": "Loaded {loaded} messages (limit reached — use \u201cLoad earlier\u201d for more)",',
].join('\n');

// 【休眠·已被取代】未导出 / 未登记 / 无调用（守卫 G 钉住）。与 transformLoadAllHistory 同族：
// 该按钮的 SIGNATURE_OLD / BUTTON_ANCHOR / INJECT_ANCHOR 已不在现字节里（零散子锚点仍在场，
// 但 transform 要求全部命中），自动回溯已由 chat-scroll-autoload-older 接管，无需手点按钮。
function transformLoadAllHistoryUi(src, file) {
  if (src.includes(LOAD_ALL_HISTORY_UI_MARKER)) return { status: 'already' };
  const anchors = [
    LOAD_ALL_HISTORY_UI_CTRL_ANCHOR,
    LOAD_ALL_HISTORY_UI_SIGNATURE_OLD,
    LOAD_ALL_HISTORY_UI_STATE_ANCHOR,
    LOAD_ALL_HISTORY_UI_ANCHORED_ANCHOR,
    LOAD_ALL_HISTORY_UI_BUTTON_ANCHOR,
    LOAD_ALL_HISTORY_UI_INJECT_ANCHOR,
    LOAD_ALL_HISTORY_UI_ZH_ANCHOR,
    LOAD_ALL_HISTORY_UI_EN_ANCHOR,
  ];
  const missing = [];
  if (!src.includes(anchors[0])) missing.push('controller loadOlder');
  if (!src.includes(anchors[1])) missing.push('ChatView signature');
  if (!src.includes(anchors[2])) missing.push('loadingOlder state');
  if (!src.includes(anchors[3])) missing.push('loadOlderAnchored');
  if (!src.includes(anchors[4])) missing.push('loadOlder button');
  if (!src.includes(anchors[5])) missing.push('inject loadOlder');
  if (!src.includes(anchors[6])) missing.push('zh loadOlder');
  if (!src.includes(anchors[7])) missing.push('en loadOlder');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 load-all-history UI 锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src;
  out = out.replace(anchors[0], LOAD_ALL_HISTORY_UI_CTRL_REPLACEMENT);
  out = out.replace(anchors[1], LOAD_ALL_HISTORY_UI_SIGNATURE_NEW);
  out = out.replace(anchors[2], LOAD_ALL_HISTORY_UI_STATE_REPLACEMENT);
  out = out.replace(anchors[3], LOAD_ALL_HISTORY_UI_ANCHORED_REPLACEMENT);
  out = out.replace(anchors[4], LOAD_ALL_HISTORY_UI_BUTTON_REPLACEMENT);
  out = out.replace(anchors[5], LOAD_ALL_HISTORY_UI_INJECT_REPLACEMENT);
  out = out.replace(anchors[6], LOAD_ALL_HISTORY_UI_ZH_REPLACEMENT);
  out = out.replace(anchors[7], LOAD_ALL_HISTORY_UI_EN_REPLACEMENT);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// skill 工具行汉化（K27）：dsh-client-ui-skill 的 SkillRow 里「Skill」标题与
// 「Inspect」按钮是硬编码英文，绕过 locale 词典（zh/en 已齐备）。补丁把两处
// 改为 t("row.title") / t("row.inspect")，并在 zh/en 词典补齐对应键。工具名
// "skill"（keyed slot key 与注册名）、模型侧提示词（tool description / catalog
// system-reminder）与 skill 名均不动。目标：dsh-client-ui-skill/lib/client.js。
// ---------------------------------------------------------------------------
const SKILL_UI_ZH_MARKER = 'dsh-desktop i18n: skill row title/inspect';

const SKILL_UI_TITLE_OLD = '\t\t\t\t\t\t\tchildren: "Skill"';
const SKILL_UI_TITLE_NEW = '\t\t\t\t\t\t\tchildren: t("row.title")';

const SKILL_UI_INSPECT_OLD = '\t\t\t\t\t\tchildren: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutline12, {}), "Inspect"]';
const SKILL_UI_INSPECT_NEW = '\t\t\t\t\t\tchildren: [(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconInspectOutline12, {}), t("row.inspect")]';

const SKILL_UI_NS_OLD = '\t\tconst NS = "skill";';
const SKILL_UI_NS_NEW = '\t\tconst NS = "skill"; // ' + SKILL_UI_ZH_MARKER;

const SKILL_UI_ZH_ANCHOR = '\t\t\t"menu.userOnly": "仅用户"\n\t\t};';
const SKILL_UI_ZH_REPLACEMENT = [
  '\t\t\t"menu.userOnly": "仅用户",',
  '\t\t\t"row.title": "技能",',
  '\t\t\t"row.inspect": "查看"',
  '\t\t};',
].join('\n');

const SKILL_UI_EN_ANCHOR = '\t\t\t"menu.userOnly": "user-only"\n\t\t};';
const SKILL_UI_EN_REPLACEMENT = [
  '\t\t\t"menu.userOnly": "user-only",',
  '\t\t\t"row.title": "Skill",',
  '\t\t\t"row.inspect": "Inspect"',
  '\t\t};',
].join('\n');

// 【休眠·待重锚】未导出 / 未登记 / 无调用（守卫 G 钉住）。依据：SKILL_UI_TITLE_OLD 与
// SKILL_UI_INSPECT_OLD 在现 vendor 树原样/空白归一均 0 命中（上游 skill 行文案已改），
// 接回注册表只会 anchor-missing。后果面（诚实记录）：若 dsh-client-ui-skill 现字节仍含
// 英文 title/Inspect 文案，则中文环境下的该处观感退化**当前无人负责**；要恢复需按现文体重写
// 锚点并登记 PatchSpec，而不是直接改回本函数。与同文件的活规格 skill-dirs-compat 无关（后者只管目录）。
/** skill 工具行汉化变换（幂等，锚点失配跳过；工具名与模型侧提示词不动）。 */
function transformSkillUiZh(src, file) {
  if (src.includes(SKILL_UI_ZH_MARKER)) return { status: 'already' };
  const missing = [];
  if (!src.includes(SKILL_UI_TITLE_OLD)) missing.push('SkillRow 标题 "Skill"');
  if (!src.includes(SKILL_UI_INSPECT_OLD)) missing.push('Inspect 按钮');
  if (!src.includes(SKILL_UI_ZH_ANCHOR)) missing.push('zh 词典 menu.userOnly 尾行');
  if (!src.includes(SKILL_UI_EN_ANCHOR)) missing.push('en 词典 menu.userOnly 尾行');
  if (!src.includes(SKILL_UI_NS_OLD)) missing.push('const NS = "skill"');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 skill 行汉化锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src;
  out = out.replace(SKILL_UI_TITLE_OLD, SKILL_UI_TITLE_NEW);
  out = out.replace(SKILL_UI_INSPECT_OLD, SKILL_UI_INSPECT_NEW);
  out = out.replace(SKILL_UI_ZH_ANCHOR, SKILL_UI_ZH_REPLACEMENT);
  out = out.replace(SKILL_UI_EN_ANCHOR, SKILL_UI_EN_REPLACEMENT);
  out = out.replace(SKILL_UI_NS_OLD, SKILL_UI_NS_NEW);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// 会话 header 扫描缓存 + 读取上限（K5，v0.5.4 求稳）。
//
// 根因（用户实测，直接采信）：打开子代理 → dsh-subagent 调 persistence.list()
// → listArtifacts 全量扫描 291 个会话文件、每个都 zstd 解压 header；机器 commit
// 内存吃紧（WebView2 866MB + OpenCode/msedge/marktext），全量扫描把内核 node
// 进程顶爆 OOM（堆仅 150-260MB 就「Committing semi space failed」）→ 崩溃环。
//
// 修法（保守二级收敛，不破坏 list()/listSnapshots()/materialize 既有语义）：
//   1) header 扫描缓存：读 header 前先 stat，命中 (path,size,mtimeNs) 缓存直接
//      复用 header（二次 list()/刷新列表零解码），未命中才读首行并写缓存。缓存为
//      模块级 Map + FIFO 上限（跨 list() 调用生效、不随实例生命周期泄漏）；
//      size/mtimeNs 任一变化即失效重读，不掩盖真实变更。
//   2) 读取上限：readFirstZstdLine 累积缓冲超 256KB 仍未找到完整首帧即抛错，
//      被 listArtifacts 既有 corrupt-guard catch 跳过（损坏/写入中的文件不再整读
//      进内存反复扫描），不击穿启动扫描。
//
// rc.2 关键约束：listArtifacts 的 corrupt-guard（index.js:3043）只 `continue` 放过
// SessionFormatUnsupportedError / SessionPersistenceCorruptionError，其余原样重抛。
// 封顶必须抛 SessionPersistenceCorruptionError（该包 import 期即在模块作用域，
// index.js:9），抛裸 Error 会击穿扫描——这是 K5 在 rc.2 上的唯一语义变化点。
//
// 幂等 marker 双点注入（模块级常量注释 + 读上限注释），锚点失配自动退役。
// 目标：dsh-session-persistence-jsonl/lib/index.js（PERSISTENCE_PKG_REL）。
// ---------------------------------------------------------------------------
const SESSION_HEADER_SCAN_MARKER = 'dsh-desktop fix: session header scan cache + bounded read';

const SESSION_HEADER_SCAN_MODULE_ANCHOR = 'function isENOENT(error) {';
const SESSION_HEADER_SCAN_MODULE_INJECTION = [
  '// ' + SESSION_HEADER_SCAN_MARKER + ' (K5)：打开子代理全量扫描 291 个会话文件、每个都',
  '// zstd 解压 header，在 commit 内存吃紧时把内核 node 顶爆 OOM。二级收敛：1) 按',
  '// (path,size,mtimeNs) 缓存已解析 header（文件未变二次 list()/刷新列表零解码）；',
  '// 2) readFirstZstdLine 累积缓冲封顶 256KB（损坏/写入中文件不再整读进内存反复扫描）。',
  '// 缓存为模块级 Map + FIFO 上限，跨 list() 调用生效且不随实例生命周期泄漏；',
  '// size/mtimeNs 任一变化即失效重读，不掩盖真实变更。',
  'const ZSTD_HEADER_SCAN_MAX_BYTES = 256 * 1024;',
  'const SESSION_HEADER_SCAN_CACHE_MAX = 4096;',
  'const sessionHeaderScanCache = new Map();',
  'function sessionHeaderScanCacheGet(path, size, mtimeNs) {',
  '\tconst entry = sessionHeaderScanCache.get(path);',
  '\tif (entry !== void 0 && entry.size === size && entry.mtimeNs === mtimeNs) return entry.first;',
  '\tif (entry !== void 0) sessionHeaderScanCache.delete(path);',
  '\treturn void 0;',
  '}',
  'function sessionHeaderScanCacheSet(path, size, mtimeNs, first) {',
  '\tif (first === void 0) return;',
  '\tif (sessionHeaderScanCache.has(path)) sessionHeaderScanCache.delete(path);',
  '\tsessionHeaderScanCache.set(path, { size, mtimeNs, first });',
  '\tif (sessionHeaderScanCache.size > SESSION_HEADER_SCAN_CACHE_MAX) {',
  '\t\tconst oldestKey = sessionHeaderScanCache.keys().next().value;',
  '\t\tif (oldestKey !== void 0) sessionHeaderScanCache.delete(oldestKey);',
  '\t}',
  '}',
].join('\n');

// 双世代方法锚（同一 class 体内、1-tab 缩进，两处都只作「插入点 + 需原样重发的
// JSDoc」用）：
//   V2（0.1.5-rc.1 起、rc.2 唯一在位）——readGenerationHeader 的 JSDoc；
//   V1（0.1.6 及更早）——readFirstZstdLine 的 JSDoc，rc.2 已删该措辞（0 命中）。
// 顺序 V2 在前：0.1.6 两枚都在，选 V2 使注入体紧邻唯一的调用点（readGenerationHeader
// 内），与 rc.2 形态一致；末行按命中的那枚逐字重发，原方法的 JSDoc 不会挪花。
const SESSION_HEADER_SCAN_METHOD_ANCHOR_RC2 = '\t/** Read and translate one selected generation header without inspecting its body. */';
const SESSION_HEADER_SCAN_METHOD_ANCHOR_V1 = '\t/** Read and validate only the independently compressed header frame. */';
const SESSION_HEADER_SCAN_METHOD_ANCHORS = [SESSION_HEADER_SCAN_METHOD_ANCHOR_RC2, SESSION_HEADER_SCAN_METHOD_ANCHOR_V1];
function sessionHeaderScanMethodInjection(jsdoc) {
  return [
    '\t/**',
    '\t * ' + SESSION_HEADER_SCAN_MARKER + ' — stat 后命中缓存直接复用 header（size+mtimeNs',
    '\t * 未变），未命中才读首行并写缓存；miss 路径走 readFirstZstdLine/readFirstLine',
    '\t *（含其 256KB 读上限），解析/身份校验仍由 listArtifacts 原链路负责。',
    '\t */',
    '\tasync readHeaderLineCached(path, signal) {',
    '\t\tsignal?.throwIfAborted();',
    '\t\tconst identity = await stat(path, { bigint: true });',
    '\t\tsignal?.throwIfAborted();',
    '\t\tconst cached = sessionHeaderScanCacheGet(path, identity.size, identity.mtimeNs);',
    '\t\tif (cached !== void 0) return cached;',
    '\t\tconst first = this.compression === "zstd" ? await this.readFirstZstdLine(path, signal) : await this.readFirstLine(path, signal);',
    '\t\tsessionHeaderScanCacheSet(path, identity.size, identity.mtimeNs, first);',
    '\t\treturn first;',
    '\t}',
    jsdoc,
  ].join('\n');
}

// 0.1.5-rc.1 重锚：listArtifacts 首行读取改经 readGenerationHeader(selected)，
// 读取对象为 selected.sourcePath（原 path 参数名）。
const SESSION_HEADER_SCAN_READ_EXPR = 'this.compression === "zstd" ? await this.readFirstZstdLine(selected.sourcePath, signal) : await this.readFirstLine(selected.sourcePath, signal)';
// K5 把 listArtifacts 的读表达式改写成缓存调用（唯一一处的调用形态，与注入体内
// 的方法声明不重叠），逆运算按此常量还原，不另抄字面串。
const SESSION_HEADER_SCAN_CACHED_CALL = 'await this.readHeaderLineCached(selected.sourcePath, signal)';

const SESSION_HEADER_SCAN_CAP_ANCHOR = '\t\t\t\tcontent = Buffer.concat([content, chunk.subarray(0, bytesRead)]);';
const SESSION_HEADER_SCAN_CAP_INJECTION = [
  '\t\t\t\tcontent = Buffer.concat([content, chunk.subarray(0, bytesRead)]);',
  '\t\t\t\t// ' + SESSION_HEADER_SCAN_MARKER + ' — 累积缓冲封顶：损坏/写入中的日志不再被整读进',
  '\t\t\t\t// 内存反复扫描。错误类型必须是 SessionPersistenceCorruptionError——listArtifacts 的',
  '\t\t\t\t// corrupt-guard 只对该类与 SessionFormatUnsupportedError 跳过，裸 Error 会击穿启动扫描。',
  '\t\t\t\tif (content.length > ZSTD_HEADER_SCAN_MAX_BYTES) throw new SessionPersistenceCorruptionError(`corrupt Zstandard session log: no complete header frame within ${ZSTD_HEADER_SCAN_MAX_BYTES} bytes (raw log: ${path})`);',
].join('\n');

function transformSessionHeaderScanGuard(src, file) {
  if (src.includes(SESSION_HEADER_SCAN_MARKER)) return { status: 'already' };
  const methodAnchor = SESSION_HEADER_SCAN_METHOD_ANCHORS.find((a) => src.includes(a));
  const missing = [];
  if (!src.includes(SESSION_HEADER_SCAN_MODULE_ANCHOR)) missing.push('module anchor (isENOENT)');
  if (methodAnchor === void 0) missing.push('generation-header/readFirstZstdLine JSDoc');
  if (!src.includes(SESSION_HEADER_SCAN_READ_EXPR)) missing.push('readGenerationHeader read expression');
  if (!src.includes(SESSION_HEADER_SCAN_CAP_ANCHOR)) missing.push('readFirstZstdLine concat');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 session header scan 锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src;
  // 函数替换器：注入文本含 ${...} 模板字面量，规避 String.replace 对 $ 序列的替换语义。
  out = out.replace(SESSION_HEADER_SCAN_READ_EXPR, () => SESSION_HEADER_SCAN_CACHED_CALL);
  out = out.replace(SESSION_HEADER_SCAN_MODULE_ANCHOR, () => SESSION_HEADER_SCAN_MODULE_INJECTION + '\n\n' + SESSION_HEADER_SCAN_MODULE_ANCHOR);
  out = out.replace(methodAnchor, () => sessionHeaderScanMethodInjection(methodAnchor));
  out = out.replace(SESSION_HEADER_SCAN_CAP_ANCHOR, () => SESSION_HEADER_SCAN_CAP_INJECTION);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// 会话加载撕裂尾部优雅降级（K6，v0.5.4 求稳）。
//
// 根因（代码推演 + 用户反馈直接采信）：自动压缩（auto-compaction）把一个
// 多事件批次（compaction/start、compaction/summary、user/message replace、
// compaction/end）一次性追加落盘，帧体比单事件帧更大；中断/崩溃后既可能留下
// 「结构撕裂的最后一帧」（已被第 1 行 torn-tail 恢复兜住），也可能留下「结构
// 完整但校验失败 / seq 断档 / 中部非法 magic」的损坏帧——后者会让
// readZstdPrefix 抛致命错。而 loadHistory 读路径不像 listArtifacts 有
// corrupt-guard，于是「历史加载失败」直接击穿，随后渲染进程崩溃。
//
// 修法（保守，方向 c）：readZstdPrefix 的解码/校验失败时降级为「加载到最后一
// 个完整帧」——返回已解码前缀 + tornMarker（指向首个损坏帧起始），由
// commitRepair 截断损坏尾部并补 closers；console.warn 保留告警（不掩盖真实
// 损坏）；header 帧损坏仍致命（scanner 未建立即重抛）。listArtifacts 的
// corrupt-guard 语义与 K5 的 header 扫描缓存均不受影响。
//
// v2 收窄（本轮）：降级额外要求「损坏帧就是最后一个帧」。commitRepair 是按
// truncateTo 就地截磁盘文件的，v1 不区分位置 → 中部帧校验失败会把它之后的
// 完好帧一并截掉，把“可读的历史”变成“少一截且不合 upstream 契约的历史”。
//
// 幂等 marker 单点注入（catch 分支注释），锚点失配自动退役。
// 目标：dsh-session-persistence-jsonl/lib/index.js（PERSISTENCE_PKG_REL）。
// ---------------------------------------------------------------------------
const SESSION_LOAD_GRACEFUL_MARKER = 'dsh-desktop compat: degrade session load to last complete frame';
// v2（本文件当前形态）：降级只允许落在「损坏帧就是最后一个帧」时。v1（0.5.4~
// 0.6.1 在野副本）的 catch 不区分损坏帧位置，中帧损坏也返回 tornMarker，随后
// commitRepair 按 truncateTo 把磁盘文件就地截断 —— 损坏帧之后的完好帧被连带
// 销毁（打补丁前是抛错、历史完好保留）。上游 torn-tail 自身明文声明：
// "A torn record in any earlier frame ... remains a hard corruption error."
const SESSION_LOAD_GRACEFUL_MARKER_V2 = SESSION_LOAD_GRACEFUL_MARKER + ' (v2)';
// v3（本文件当前形态）：**只改返回体形态**，判定行与末帧守卫逐字沿用 v2。
// 0.1.5-rc.1 把 torn-tail 契约从嵌套的 `{tornMarker:{truncateTo,recoveredEvents}}`
// 改成扁平 state 字段（`tornTruncateTo` 驱动 truncateTornTail 截盘、`recoveredTail`
// 驱动 persistBatch 回灌；rc.1 pristine 全文 `tornMarker` 出现 0 次），故 v2 注入体
// 在 rc.1 上是死代码：降级只发生在内存里，损坏尾既不截盘也不回灌。
// v3 同时补上 rc.1 必填的 `inheritedEventCount`（缺失时 seeded 会话在
// toHeaderLine 抛 "seeded session header requires an inherited event count"）。
const SESSION_LOAD_GRACEFUL_MARKER_V3 = SESSION_LOAD_GRACEFUL_MARKER + ' (v3)';

// 锚点全部取「上游 pristine 与 torn-tail 已应用形态共有的稳定行」，故本补丁
// 既能在 pristine（.tmp-rc2-stage）命中，也能在 torn-tail/corrupt-guard/K5 已
// 应用的运行时副本上命中（二阶补丁不依赖一阶补丁注入的 frameIndex，改用自持
// loadFrameIndex 计数）。
const SESSION_LOAD_GRACEFUL_DECODER_OLD = '\t\tconst decoder = createZstdFrameDecoder();\n\t\tlet yieldDeadline = performance.now() + ZSTD_DECODE_YIELD_INTERVAL_MS;\n\t\ttry {';
const SESSION_LOAD_GRACEFUL_DECODER_NEW = '\t\tconst decoder = createZstdFrameDecoder();\n\t\tlet scanner;\n\t\tlet loadFrameIndex = 1;\n\t\tlet yieldDeadline = performance.now() + ZSTD_DECODE_YIELD_INTERVAL_MS;\n\t\ttry {';

const SESSION_LOAD_GRACEFUL_SCANNER_OLD = '\t\t\tconst scanner = new SessionLogScanner(headerFrame.value);';
const SESSION_LOAD_GRACEFUL_SCANNER_NEW = '\t\t\tscanner = new SessionLogScanner(headerFrame.value);';

// remainingFrames -= 1 后推进自持计数：解码帧 K 抛错（生成器 .next()）时
// loadFrameIndex === K；torn-JSONL/seq 断档在循环体中部抛错时 loadFrameIndex
// 仍 === K（尚未推进）——两种抛错点都指向首个损坏帧，catch 据此把 truncateTo
// 设为 frames[K].start。
const SESSION_LOAD_GRACEFUL_WRITE_OLD = '\t\t\t\tremainingFrames -= 1;';
const SESSION_LOAD_GRACEFUL_WRITE_NEW = '\t\t\t\tremainingFrames -= 1;\n\t\t\t\tloadFrameIndex += 1;';

const SESSION_LOAD_GRACEFUL_CATCH_OLD = '\t\t} catch (error) {\n\t\t\t/* v8 ignore next -- decoder failure plus concurrent abort is timing-dependent */\n\t\t\tif (signal?.aborted) signal.throwIfAborted();\n\t\t\tthrow error;\n\t\t} finally {';

// 降级判定行：v1 形态（在野副本）与 v2 形态（末帧守卫）。两者在各自产物中唯
// 一，且 v1→v2 就地升级只替换这一行 + marker，以保证升级产物与「pristine 全新
// 应用」逐字节相同（否则逆运算要面对第三种形态）。
const SESSION_LOAD_GRACEFUL_GUARD_V1 = '\t\t\tif (scanner !== void 0 && frames !== void 0) {';
const SESSION_LOAD_GRACEFUL_GUARD_V2 = [
  '\t\t\t// 收窄判定：仅当损坏帧就是最后一个帧时才降级。中帧损坏若照样返回',
  '\t\t\t// tornMarker，commitRepair 会按 truncateTo 截盘，把该帧之后的完好事件一并',
  '\t\t\t// 销毁（补丁前是抛错、不销毁）；torn-tail 自身亦声明 earlier frame 的撕裂',
  '\t\t\t// 记录仍是硬错误。loadFrameIndex 指向当前处理帧，循环收尾后为',
  '\t\t\t// frames.length（物理撕裂尾），两种都属「损坏落在尾巴上」，放行。',
  '\t\t\tif (scanner !== void 0 && frames !== void 0 && (loadFrameIndex === void 0 || loadFrameIndex >= frames.length - 1)) {',
].join('\n');

// torn-tail 返回块两代形态：v2 = alpha.5 嵌套契约（0.6.2~0.6.3 在野副本），
// v3 = rc.1 扁平契约。v2→v3 就地升级只替换 marker + 本返回块两处，以保证
// 「升级产物与 pristine 全新应用逐字节相同」这条既有不变量继续成立。
const SESSION_LOAD_GRACEFUL_TORN_RETURN_V2 = [
  '\t\t\t\treturn {',
  '\t\t\t\t\tmeta: prefix.meta,',
  '\t\t\t\t\tevents: prefix.events,',
  '\t\t\t\t\ttornMarker: {',
  '\t\t\t\t\t\ttruncateTo,',
  '\t\t\t\t\t\trecoveredEvents: []',
  '\t\t\t\t\t}',
  '\t\t\t\t};',
].join('\n');
const SESSION_LOAD_GRACEFUL_TORN_RETURN_V3 = [
  '\t\t\t\treturn {',
  '\t\t\t\t\tmeta: prefix.meta,',
  '\t\t\t\t\tinheritedEventCount: prefix.inheritedEventCount,',
  '\t\t\t\t\tevents: prefix.events,',
  '\t\t\t\t\ttornTruncateTo: truncateTo,',
  '\t\t\t\t\trecoveredTail: []',
  '\t\t\t\t};',
].join('\n');

// 注入体里描述返回契约的注释散文：同样分两代，使「就地升级产物」与「pristine
// 全新应用产物」在注释行上逐字一致（升级通道必须覆盖 v2→v3 的全部差异处）。
const SESSION_LOAD_GRACEFUL_TORN_DESC_V2 = [
  '\t\t\t// 返回已解码前缀 + tornMarker（指向首个损坏帧起始），由 commitRepair 截断损坏尾部',
  '\t\t\t// 并补 closers；console.warn 保留告警，不掩盖真实损坏（header 帧损坏仍重抛）。',
].join('\n');
const SESSION_LOAD_GRACEFUL_TORN_DESC_V3 = [
  '\t\t\t// 返回已解码前缀 + tornTruncateTo（指向首个损坏帧起始）+ recoveredTail，由',
  '\t\t\t// commitRepair 截断损坏尾部并补 closers；console.warn 保留告警，不掩盖真实',
  '\t\t\t// 损坏（header 帧损坏仍重抛）。',
].join('\n');

// v2 注入体（0.6.2~0.6.3 随 alpha.5 写入在野副本的真实字节）：保留为历史字面量，
// 仅供 ① 派生 v1 逆运算常量 ② 识别在野 v2 副本以就地升级。rc.1 下它是死代码。
const SESSION_LOAD_GRACEFUL_CATCH_V2 = [
  '\t\t} catch (error) {',
  '\t\t\t/* v8 ignore next -- decoder failure plus concurrent abort is timing-dependent */',
  '\t\t\tif (signal?.aborted) signal.throwIfAborted();',
  '\t\t\t// ' + SESSION_LOAD_GRACEFUL_MARKER_V2 + ': 解码/校验失败降级为「加载到最后一个完整帧」——',
  SESSION_LOAD_GRACEFUL_TORN_DESC_V2,
  SESSION_LOAD_GRACEFUL_GUARD_V2,
  '\t\t\t\tconst corruptStart = loadFrameIndex !== void 0 && loadFrameIndex < frames.length ? frames[loadFrameIndex].start : void 0;',
  '\t\t\t\tconst truncateTo = corruptStart ?? (frames.length > 0 ? frames[frames.length - 1].end : 0);',
  '\t\t\t\tconsole.warn(`[dsh-session-persistence] degraded session load to last complete frame (byte ${truncateTo}): ${error instanceof Error ? error.message : String(error)}`);',
  '\t\t\t\tconst prefix = scanner.finish();',
  SESSION_LOAD_GRACEFUL_TORN_RETURN_V2,
  '\t\t\t}',
  '\t\t\tthrow error;',
  '\t\t} finally {',
].join('\n');

const SESSION_LOAD_GRACEFUL_CATCH_NEW = [
  '\t\t} catch (error) {',
  '\t\t\t/* v8 ignore next -- decoder failure plus concurrent abort is timing-dependent */',
  '\t\t\tif (signal?.aborted) signal.throwIfAborted();',
  '\t\t\t// ' + SESSION_LOAD_GRACEFUL_MARKER_V3 + ': 解码/校验失败降级为「加载到最后一个完整帧」——',
  SESSION_LOAD_GRACEFUL_TORN_DESC_V3,
  SESSION_LOAD_GRACEFUL_GUARD_V2,
  '\t\t\t\tconst corruptStart = loadFrameIndex !== void 0 && loadFrameIndex < frames.length ? frames[loadFrameIndex].start : void 0;',
  '\t\t\t\tconst truncateTo = corruptStart ?? (frames.length > 0 ? frames[frames.length - 1].end : 0);',
  '\t\t\t\tconsole.warn(`[dsh-session-persistence] degraded session load to last complete frame (byte ${truncateTo}): ${error instanceof Error ? error.message : String(error)}`);',
  '\t\t\t\tconst prefix = scanner.finish();',
  SESSION_LOAD_GRACEFUL_TORN_RETURN_V3,
  '\t\t\t}',
  '\t\t\tthrow error;',
  '\t\t} finally {',
].join('\n');

// 0.5.4~0.6.1 实际写盘的 v1 catch 体（仅供 pristine 逆运算识别在野副本）。
// 从 v2 字面量反推而不抄两份：v1 与 v2 只差【守卫行 + marker】两处，其中
// marker 差异又是 V2 = V1 + ' (v2)' 的定义性差异，所以反向拼回去就是历史字节。
// 哨兵单测会拿真实在野副本断言本常量确实包含于其中，防止这里“推错历史”。
const SESSION_LOAD_GRACEFUL_CATCH_LEGACY = SESSION_LOAD_GRACEFUL_CATCH_V2
  .split(SESSION_LOAD_GRACEFUL_GUARD_V2).join(SESSION_LOAD_GRACEFUL_GUARD_V1)
  .split('// ' + SESSION_LOAD_GRACEFUL_MARKER_V2 + ':').join('// ' + SESSION_LOAD_GRACEFUL_MARKER + ':');

function transformSessionLoadGraceful(src, file) {
  if (src.includes(SESSION_LOAD_GRACEFUL_MARKER_V3)) return { status: 'already' };
  // 升级通道（关键）：transform 以 marker 短路做幂等，已带 v1/v2 catch 体的副本
  // 永远进不了下方 fresh-apply 分支（catch 锚点已被旧体吃掉）。担心于“重新 stage
  // 也修不了在野安装”，这里就地把 v1/v2 整块补成 v3。
  // 用「整块历史字面量 → 整块 CATCH_NEW」单次替换而非逐处替换：v3 相对 v2 的差异
  // 已有三处（marker 行 / 契约注释 / torn-tail 返回块），整块替换使「升级产物与
  // pristine 全新应用逐字节相同」由构造直接成立，不依赖差异处清单保持同步。
  // v2 体在 rc.1 上是死代码（消费端只读扁平 tornTruncateTo/recoveredTail），
  // 不重写就等于把这些副本永久留在「降级不截盘、不回灌」的形态。
  if (src.includes(SESSION_LOAD_GRACEFUL_CATCH_V2)) {
    return {
      status: 'changed',
      src: src.split(SESSION_LOAD_GRACEFUL_CATCH_V2).join(SESSION_LOAD_GRACEFUL_CATCH_NEW),
      note: 'v2-repair',
    };
  }
  if (src.includes(SESSION_LOAD_GRACEFUL_CATCH_LEGACY)) {
    return {
      status: 'changed',
      src: src.split(SESSION_LOAD_GRACEFUL_CATCH_LEGACY).join(SESSION_LOAD_GRACEFUL_CATCH_NEW),
      note: 'v1-repair',
    };
  }
  if (src.includes(SESSION_LOAD_GRACEFUL_MARKER) && src.includes(SESSION_LOAD_GRACEFUL_GUARD_V1)) {
    const upgraded = src
      .replace(SESSION_LOAD_GRACEFUL_GUARD_V1, () => SESSION_LOAD_GRACEFUL_GUARD_V2)
      .replace('// ' + SESSION_LOAD_GRACEFUL_MARKER + ':', () => '// ' + SESSION_LOAD_GRACEFUL_MARKER_V3 + ':');
    return { status: 'changed', src: upgraded, note: 'v1-repair' };
  }
  const missing = [];
  if (!src.includes(SESSION_LOAD_GRACEFUL_DECODER_OLD)) missing.push('decoder hoist anchor');
  if (!src.includes(SESSION_LOAD_GRACEFUL_SCANNER_OLD)) missing.push('scanner decl anchor');
  if (!src.includes(SESSION_LOAD_GRACEFUL_WRITE_OLD)) missing.push('remainingFrames anchor');
  if (!src.includes(SESSION_LOAD_GRACEFUL_CATCH_OLD)) missing.push('catch rethrow anchor');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 session load 优雅降级锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src;
  out = out.replace(SESSION_LOAD_GRACEFUL_DECODER_OLD, SESSION_LOAD_GRACEFUL_DECODER_NEW);
  out = out.replace(SESSION_LOAD_GRACEFUL_SCANNER_OLD, SESSION_LOAD_GRACEFUL_SCANNER_NEW);
  out = out.replace(SESSION_LOAD_GRACEFUL_WRITE_OLD, SESSION_LOAD_GRACEFUL_WRITE_NEW);
  out = out.replace(SESSION_LOAD_GRACEFUL_CATCH_OLD, SESSION_LOAD_GRACEFUL_CATCH_NEW);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// Codex CLI 本地二进制回落补丁（2026-08，安装包瘦身移除 @openai/codex-win32-x64
// 原生二进制 codex.exe 后）：@openai/codex/bin/codex.js 的 findCodexExecutable()
// 只解析 vendored 路径，缺失即抛 "Missing optional dependency ... Reinstall"。
// 补丁在抛错前追加回落：CODEX_BIN（显式指定）→ PATH 扫描 codex.exe/codex。
// vendored 路径仍为第一优先（已存在的 vendored 二进制分支完全不变）。
// ---------------------------------------------------------------------------
const CODEX_LOCAL_BIN_MARKER = 'dsh-desktop compat: codex-local-bin-fallback';
// 锚点 = findCodexExecutable() 抛错前的 packageManager 检测两行（2 空格缩进，
// 与顶层同名变量行 0 空格缩进区分，保证唯一命中函数内那一处）。
const CODEX_LOCAL_BIN_ANCHOR = [
  '  const packageManager = detectPackageManager();',
  '  const updateCommand =',
].join('\n');
const CODEX_LOCAL_BIN_INJECTION = [
  '  // ' + CODEX_LOCAL_BIN_MARKER + ' — installer slimmed by removing the bundled',
  '  // @openai/codex-win32-x64 native binary. When the vendored path above is absent,',
  '  // honor an explicit CODEX_BIN or a `codex`/`codex.exe` on PATH before giving up.',
  '  const localCodexBin = process.env.CODEX_BIN;',
  '  if (localCodexBin) {',
  '    if (existsSync(localCodexBin)) return localCodexBin;',
  '  } else if (process.env.PATH) {',
  '    const codexExeName = process.platform === "win32" ? "codex.exe" : "codex";',
  '    for (const codexPathDir of process.env.PATH.split(path.delimiter)) {',
  '      if (!codexPathDir) continue;',
  '      const codexCandidate = path.join(codexPathDir, codexExeName);',
  '      if (existsSync(codexCandidate)) return codexCandidate;',
  '    }',
  '  }',
  '',
  '  const packageManager = detectPackageManager();',
  '  const updateCommand =',
].join('\n');

function transformCodexLocalBinFallback(src, file) {
  if (src.includes(CODEX_LOCAL_BIN_MARKER)) return { status: 'already' };
  if (!src.includes(CODEX_LOCAL_BIN_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到 codex findCodexExecutable 抛错前锚点（版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(CODEX_LOCAL_BIN_ANCHOR, () => CODEX_LOCAL_BIN_INJECTION) };
}

// ---------------------------------------------------------------------------
// Claude Code 子代理本地二进制回落补丁（2026-08，安装包瘦身移除
// @anthropic-ai/claude-agent-sdk-win32-x64 原生二进制 claude.exe 后）：
// dsh-subagent-claude-code 的 startClaudeCodeRun() 调 query({...}) 时未透传
// pathToClaudeCodeExecutable，SDK 找不到内置二进制即失败。补丁把 options 从
// 直接调用改为展开合并 + pathToClaudeCodeExecutable: process.env.CLAUDE_BIN，
// 未设 CLAUDE_BIN 时为 undefined（SDK 语义回落到内置/自动发现，行为不变）。
// ---------------------------------------------------------------------------
const CLAUDE_LOCAL_BIN_MARKER = 'dsh-desktop compat: claude-local-bin-fallback';
const CLAUDE_LOCAL_BIN_ANCHOR = [
  '\t\tquery$1 = query({',
  '\t\t\tprompt,',
  '\t\t\toptions: claudeQueryOptions(spec, controller, captureChild, capturePermissionDiagnostic)',
  '\t\t});',
].join('\n');
const CLAUDE_LOCAL_BIN_INJECTION = [
  '\t\tquery$1 = query({',
  '\t\t\tprompt,',
  '\t\t\toptions: {',
  '\t\t\t\t// ' + CLAUDE_LOCAL_BIN_MARKER + ' — installer slimmed by removing the',
  '\t\t\t\t// bundled @anthropic-ai/claude-agent-sdk-win32-x64 native binary; point',
  '\t\t\t\t// the SDK at a local Claude Code CLI via CLAUDE_BIN when provided.',
  '\t\t\t\t...claudeQueryOptions(spec, controller, captureChild, capturePermissionDiagnostic),',
  '\t\t\t\tpathToClaudeCodeExecutable: process.env.CLAUDE_BIN || undefined',
  '\t\t\t}',
  '\t\t});',
].join('\n');

function transformClaudeLocalBinFallback(src, file) {
  if (src.includes(CLAUDE_LOCAL_BIN_MARKER)) return { status: 'already' };
  if (!src.includes(CLAUDE_LOCAL_BIN_ANCHOR)) {
    return { status: 'anchor-missing', detail: '未找到 claude subagent query({...}) 调用锚点（版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(CLAUDE_LOCAL_BIN_ANCHOR, () => CLAUDE_LOCAL_BIN_INJECTION) };
}

// ---------------------------------------------------------------------------
// skill 目录兼容补丁（2026-08 面板空白反馈 → 2026-09 收窄读取范围）：内核
// dsh-skill-filesystem 的 roots() 已扫 project × 2 + custom + user-dsh（.dsh/skills）
// + user-agents（.agents/skills）+ bundled 五类「自身」根，本补丁现仅保留一点：
//   构造器把 DSH_SKILL_DIRS（path.delimiter 分隔，过滤空段）并入 this.customSkillDirs，
//   与 config 条目同样 resolve + CUSTOM_RANK（用户自备技能根，显式环境变量注入）。
// 历史版本还曾在 roots() 追加 user-claude（~/.claude/skills）/ user-codex（~/.codex/skills）
// 两个跨代理约定根；用户要求技能读取固定到「只读自己的 skills」，该两处追加已移除
// （单 marker 幂等、锚点失配自动退役语义不变）。顺带把 node:path 命名导入扩 delimiter。
// ---------------------------------------------------------------------------
const SKILL_DIRS_COMPAT_MARKER = 'dsh-desktop compat: skill-dirs-compat';
// 0.3.0-rc.2：node:path 命名导入新增 posix / win32（同一行），delimiter 仍按字母序插最前。
const SKILL_DIRS_IMPORT_ANCHOR = 'import { dirname, isAbsolute, join, posix, relative, resolve, sep, win32 } from "node:path";';
const SKILL_DIRS_IMPORT_NEW = 'import { delimiter, dirname, isAbsolute, join, posix, relative, resolve, sep, win32 } from "node:path";';
// 锚点 1：构造器 customSkillDirs 装配行（DSH_SKILL_DIRS 并入，紧随其后）。
const SKILL_DIRS_CUSTOM_ANCHOR = '\t\tthis.customSkillDirs = (config.customSkillDirs ?? []).map((root) => resolve(root));';
const SKILL_DIRS_CUSTOM_NEW = [
  SKILL_DIRS_CUSTOM_ANCHOR,
  '\t\t// ' + SKILL_DIRS_COMPAT_MARKER + ' — DSH_SKILL_DIRS adds extra custom skill roots on top of',
  '\t\t// the config list (path.delimiter-separated, e.g. "C:\\skills;D:\\more"); entries',
  '\t\t// resolve and rank exactly like config customSkillDirs (CUSTOM_RANK).',
  '\t\tthis.customSkillDirs.push(...String(process.env.DSH_SKILL_DIRS ?? "")',
  '\t\t\t.split(delimiter)',
  '\t\t\t.filter((dir) => dir !== "")',
  '\t\t\t.map((dir) => resolve(dir)));',
].join('\n');

function transformSkillDirsCompat(src, file) {
  if (src.includes(SKILL_DIRS_COMPAT_MARKER)) return { status: 'already' };
  const missing = [];
  if (!src.includes(SKILL_DIRS_IMPORT_ANCHOR)) missing.push('node:path import');
  if (!src.includes(SKILL_DIRS_CUSTOM_ANCHOR)) missing.push('customSkillDirs constructor line');
  if (missing.length > 0) {
    return { status: 'anchor-missing', detail: '未找到 skill 目录兼容锚点（版本可能已变更）：' + missing.join(' / ') + '，跳过 ' + file };
  }
  let out = src.replace(SKILL_DIRS_IMPORT_ANCHOR, () => SKILL_DIRS_IMPORT_NEW);
  out = out.replace(SKILL_DIRS_CUSTOM_ANCHOR, () => SKILL_DIRS_CUSTOM_NEW);
  return { status: 'changed', src: out };
}

// ---------------------------------------------------------------------------
// 工作区标签闪跳补丁（workspace-chip-label-hold，2026-09「选择工作文件夹时
// 跳闪」反馈）：0.1.2-alpha 世代引入 Workspace 投影后，对话头 chip 标题按
// pendingWorkspace → sessionWorkspace（workspaces.items 中 sessionIds 含当前
// 会话者）取值，只有投影 phase !== "ready" 时才回退 session.cwd 派生标签。
// 选完文件夹的瞬间，会话已 open 且 cwd 即时就位（useSessions.byId[id].cwd），
// 而 workspaces.items[].sessionIds 要等宿主下一次 upsert 才回显——该帧内
// sessionWorkspace === undefined 且 phase 已 ready ⇒ chipTitle 塌成 undefined：
// chip 闪回「选择工作区」（并换成关闭态文件夹图标，宽度跳变 = 用户所述「跳」），
// 同时 inert = hero && chipTitle === void 0 命中 ⇒ 输入框 disabled、placeholder
// 变「选择一个工作区开始」。补丁只删该表达式里的 `workspaces.phase === "ready" ||`
// 一项，让 cwd 回退覆盖投影缺口帧；真正的「无工作目录」hero 仍由
// cwd === void 0 || cwd === "" 两项兜住，状态机与数据流零改动。
// 上游若在同帧回带 sessionIds（或去掉该 gate），本补丁经 already /
// anchor-missing 自然退役。目标 dsh-client-ui-conversation/lib/client.js:14405。
// ---------------------------------------------------------------------------
const WORKSPACE_CHIP_LABEL_MARKER = 'dsh-desktop fix: workspace chip keeps cwd label across projection gap';
// 锚点：chipTitle 派生行（0.1.2-alpha.5 pristine / node_modules / 运行副本三处
// 逐字一致，全文件唯一命中，三 tab 缩进）。
const WORKSPACE_CHIP_LABEL_ANCHOR = '\t\t\tconst chipTitle = pendingWorkspace?.title ?? (sessionId === void 0 ? void 0 : sessionWorkspace?.title ?? (workspaces.phase === "ready" || cwd === void 0 || cwd === "" ? void 0 : workspaceLabel(cwd)));';
const WORKSPACE_CHIP_LABEL_NEW = '\t\t\tconst chipTitle = pendingWorkspace?.title ?? (sessionId === void 0 ? void 0 : sessionWorkspace?.title ?? (cwd === void 0 || cwd === "" ? void 0 : workspaceLabel(cwd)));';
// 0.2.0-rc.2 把同一表达式拆成 storedChipTitle + chipTitle 两行（新增的
// workspaceDisplayTitle 只把 "default-workspace" 映射成本地化默认名），phase 门槛
// 原样保留 → 缺陷仍然成立。两代锚点各配一对，任一命中即打补丁。
const WORKSPACE_CHIP_LABEL_ANCHOR_V2 = '\t\t\tconst storedChipTitle = pendingWorkspace?.title ?? (sessionId === void 0 ? void 0 : sessionWorkspace?.title ?? (workspaces.phase === "ready" || cwd === void 0 || cwd === "" ? void 0 : workspaceLabel(cwd)));';
const WORKSPACE_CHIP_LABEL_NEW_V2 = '\t\t\tconst storedChipTitle = pendingWorkspace?.title ?? (sessionId === void 0 ? void 0 : sessionWorkspace?.title ?? (cwd === void 0 || cwd === "" ? void 0 : workspaceLabel(cwd)));';
// 0.2.2-rc.2 第三形态（V3）：conversation 的 lib/client.js 变成压缩产物
// （685KB / 27 行），前两代按 tab 缩进写的多行锚点 0 命中。压缩态里同一表达式是
// 单行、无空白变体（本包内唯一命中）：
//   const storedChipTitle=pendingWorkspace?.title??(sessionId===void 0?void 0:
//     sessionWorkspace?.title??(workspaces.phase===`ready`||cwd===void 0||cwd===``
//     ?void 0:workspaceLabel(cwd)));
// 缺陷不变：`workspaces.phase === "ready"` 这个门槛仍在，值仍会塌成 undefined。
// 注入体用块注释（整包是单行，`//` 会注释掉余下产物）；修法只挖掉 gate 这一项。
const WORKSPACE_CHIP_LABEL_ANCHOR_V3 = 'const storedChipTitle=pendingWorkspace?.title??(sessionId===void 0?void 0:sessionWorkspace?.title??(workspaces.phase===`ready`||cwd===void 0||cwd===``?void 0:workspaceLabel(cwd)));';
const WORKSPACE_CHIP_LABEL_NEW_V3 = 'const storedChipTitle=/* ' + WORKSPACE_CHIP_LABEL_MARKER + ': 选目录早一帧落到 sessions.byId[id].cwd，而 workspaces.phase 尚未 ready —— 旧 gate 让 chip 塌成「选择工作区」占位并让输入框变 inert；去掉 gate 后仍保留 cwd 空值折叠。 */pendingWorkspace?.title??(sessionId===void 0?void 0:sessionWorkspace?.title??(cwd===void 0||cwd===``?void 0:workspaceLabel(cwd)));';
// 机械可逆（inverse-replace）：NEW → ANCHOR 即回滚，注释块按 marker 定位挖除。
const WORKSPACE_CHIP_LABEL_COMMENTS = [
  '// ' + WORKSPACE_CHIP_LABEL_MARKER,
  '// Removed term: workspaces.phase === "ready" ||  (see chipTitle below).',
  '// A picked directory reaches this component through sessions.byId[id].cwd one',
  '// frame earlier than the workspace projection echoes the new sessionId into',
  '// workspaces.items[].sessionIds, so the old gate collapsed chipTitle to',
  '// undefined for that frame: the header chip fell back to the "choose a',
  '// workspace" placeholder (folder-closed icon, width jump) and the composer',
  '// turned inert. Keeping the cwd fallback covers the gap, while sessions with',
  '// no cwd still collapse to undefined through the remaining two terms.',
];
const WORKSPACE_CHIP_LABEL_INJECTION_FOR = (patchedLine) => WORKSPACE_CHIP_LABEL_COMMENTS
  .map((line) => '\t\t\t' + line).join('\n') + '\n' + patchedLine;

function transformWorkspaceChipLabelHold(src, file) {
  if (src.includes(WORKSPACE_CHIP_LABEL_MARKER)) return { status: 'already' };
  for (const [anchor, patched] of [
    [WORKSPACE_CHIP_LABEL_ANCHOR_V3, WORKSPACE_CHIP_LABEL_NEW_V3],
    [WORKSPACE_CHIP_LABEL_ANCHOR, WORKSPACE_CHIP_LABEL_NEW],
    [WORKSPACE_CHIP_LABEL_ANCHOR_V2, WORKSPACE_CHIP_LABEL_NEW_V2],
  ]) {
    if (src.includes(anchor)) {
      // V3 的 patched 自带 marker 块注释，不再前置 tab 缩进的注释块（整包是单行）。
      if (anchor === WORKSPACE_CHIP_LABEL_ANCHOR_V3) {
        return { status: 'changed', src: src.replace(anchor, () => patched) };
      }
      return { status: 'changed', src: src.replace(anchor, () => WORKSPACE_CHIP_LABEL_INJECTION_FOR(patched)) };
    }
  }
  return { status: 'anchor-missing', detail: '未找到 chipTitle 的 workspaces.phase gate 锚点（V3/V1/V2 三形态均未命中，版本可能已变化），跳过 ' + file };
}

// ---------------------------------------------------------------------------
// pristine 还原（版本漂移哨兵单测专用）。
//
// 为什么需要：漂移哨兵要一份「未打补丁」的靶字节来跑 changed 分支与注入行为。
// 早前它们直接抓 .tmp-rc2-stage / pp 副本当 pristine，但这两处都会
// 被打包链就地打补丁（stage-payload 之后必是补丁态），于是 changed 断言退化成
// already 假红 —— 更糟的是真漂移发生时它也只报 already，哨兵失去报警能力。
//
// 本段给出确定的逆运算：下列补丁的注入都是「固定文本替换」形态（追加式即
// anchor → anchor + 注入体），所以把 (from, to) 反向替换即可从任意补丁态字节
// 还原 pristine；源本就 pristine 时替换不命中，原样返回（幂等）。锚点文本全部
// 引用上方同名常量，杜绝「测试里再抄一份」的复制漂移。
//
// 新增哨兵时只需在此登记该补丁的正向替换对。
// ---------------------------------------------------------------------------
// 设备未授权指引 V4（0.2.2-rc.2）：靶行是 `const failure = providerError(...)` + `const message =
// files.errorMessage(...)`，注入体插在两者之间（5 行 marker 注释 + hint 行）并把 message 行
// 追加 `+ __dshDeviceAuthHint`。缩进用反向引用绑定，注释行数写死——剥不掉就让哨兵红。
const RE_DEVICE_AUTH_V4_INJECTED =
  /([ \t]*)const failure = providerError\(raw, response\.status, response\.headers\);\r?\n\1\/\/ dsh-desktop compat: device-auth guidance:[^\n]*\r?\n(?:\1\/\/ [^\n]*\r?\n){4}\1const __dshDeviceAuthHint = [^\n]*\r?\n\1const message = files\.errorMessage\(response\.status, failure\.message, detail\) \+ __dshDeviceAuthHint;/;
const PRISTINE_INJECTIONS = {
  // device-auth 指引：V3（0.2.0-rc.2+，providerError/errorMessage 形态）、
  // V2（rc.1+，3-tab if 体 → 4-tab 指引）与 V1（rc.8 及更早）三形态都登记，
  // revert 时按存在者命中。
  'device-auth-guidance': [

    // 0.2.2-rc.2 V4 形态（见 RE_DEVICE_AUTH_V4_INJECTED 头部说明）
    [
      RE_DEVICE_AUTH_V4_INJECTED,
      (match, indent) => {
        const nl = match.includes('\r\n') ? '\r\n' : '\n';
        return [
          indent + 'const failure = providerError(raw, response.status, response.headers);',
          indent + 'const message = files.errorMessage(response.status, failure.message, detail);',
        ].join(nl);
      },
    ],
    [DEVICE_AUTH_THROW_ANCHOR_V3, DEVICE_AUTH_THROW_REPLACEMENT_V3],
    [DEVICE_AUTH_THROW_ANCHOR_V2, DEVICE_AUTH_THROW_ANCHOR_V2 + '\n' + deviceAuthGuidanceBlock('\t\t\t\t')],
    [DEVICE_AUTH_THROW_ANCHOR, DEVICE_AUTH_THROW_ANCHOR + '\n' + deviceAuthGuidanceBlock('\t\t\t')],
  ],
  'kernel-web-boot-watchdog': [
    [KERNEL_BOOT_WATCHDOG_ANCHOR, KERNEL_BOOT_WATCHDOG_ANCHOR + '\n' + KERNEL_BOOT_WATCHDOG_SCRIPT],
  ],
  // 键名必须等于 patch-registry 里的 spec id（曾写作 manual-sort-fix，与 spec
  // id manual-sort-drag-fix 脱钩，按 id 反查靶点的工具会静默跳过这个键）。
  // 0.2.2-rc.2 起靶文件是整包 minify 的单行产物：require 行没有空格、拖拽起点紧贴、
  // 注入体用块注释（单行文件里 `//` 会吃掉后半份产物）。两种形态都必须登记——
  // 只登记可读态时，补丁态副本剥不回 pristine，哨兵对补丁态恒报 already（判据空转）。
  'manual-sort-drag-fix': [
    [MANUAL_SORT_DRAG_REQUIRE_ANCHOR, MANUAL_SORT_DRAG_REQUIRE_INSERT],
    [MANUAL_SORT_DRAG_START_ANCHOR, MANUAL_SORT_DRAG_START_FIX],
    [MANUAL_SORT_DRAG_REQUIRE_ANCHOR_MIN, MANUAL_SORT_DRAG_REQUIRE_INSERT_MIN],
    [MANUAL_SORT_DRAG_START_ANCHOR_MIN, MANUAL_SORT_DRAG_START_FIX_MIN],
  ],
  // credentials 首读重试（2026-09-05 补登记）。此前该族没有逆运算，它的单测只能「磁盘
  // 是什么态就断言什么态」：补丁态下走 already 分支，锚点真漂移时同样走 already，
  // 等于没有哨兵。marker 就在 CREDENTIALS_LOAD_INITIAL_NEW 的注释行里，所以剥该对
  // 会连同 marker 一并剥掉，无需 PRISTINE_HEAD_INJECTIONS。
  'credentials-initial-retry': [
    [CREDENTIALS_LOAD_INITIAL_OLD, CREDENTIALS_LOAD_INITIAL_NEW],
    [CREDENTIALS_OWNER_STAT_OLD, CREDENTIALS_OWNER_STAT_NEW],
    [CREDENTIALS_HELPERS_ANCHOR, CREDENTIALS_HELPERS_ANCHOR + '\n\n' + CREDENTIALS_HELPERS_CODE],
  ],
  // dsh-system-prompt interpolate 的非法变量名透传（靶文件 = 另一个包）。
  'prompt-context-literal': [
    [PROMPT_CONTEXT_LITERAL_ANCHOR, PROMPT_CONTEXT_LITERAL_INJECTION],
  ],
  // --- 会话持久化族（同一靶文件 dsh-session-persistence-jsonl 上叠加四个补丁）---
  // 单键对已全量打补丁的副本不保证成立：K6 把 `loadFrameIndex += 1` 插进了
  // torn-tail 的 WRITE_NEW 体内，K5 又把 corrupt-guard 注入体内的那行读表达式
  // 改成了缓存调用 —— 两者都要等 K5/K6 先被剥掉才能还原。整族还原请用
  // PRISTINE_FAMILIES 的族键（按应用逆序依次剥离）。
  'persistence-torn-tail': [
    [PERSISTENCE_FRAME_LOOP_OLD, PERSISTENCE_FRAME_LOOP_NEW],
    [PERSISTENCE_WRITE_OLD, PERSISTENCE_WRITE_NEW],
    [PERSISTENCE_COMPLETE_CHECK, PERSISTENCE_COMPLETE_CHECK_NEW],
  ],
  'persistence-corrupt-guard': [
    [PERSISTENCE_CORRUPT_OLD, PERSISTENCE_CORRUPT_NEW],
  ],
  'session-header-scan-guard': [
    // 改写型对（NEW 比 OLD 短）与三处追加型注入同列；顺序：先复原调用点，
    // 再剥含 OLD 文本的方法体，避免误命中。方法锚两世代各登记一对，循环只剥
    // 在位的那枚（rc.2 只有 V2，0.1.6 两枚都在但应用时恒选 V2）。
    [SESSION_HEADER_SCAN_READ_EXPR, SESSION_HEADER_SCAN_CACHED_CALL],
    [SESSION_HEADER_SCAN_MODULE_ANCHOR, SESSION_HEADER_SCAN_MODULE_INJECTION + '\n\n' + SESSION_HEADER_SCAN_MODULE_ANCHOR],
    [SESSION_HEADER_SCAN_METHOD_ANCHOR_RC2, sessionHeaderScanMethodInjection(SESSION_HEADER_SCAN_METHOD_ANCHOR_RC2)],
    [SESSION_HEADER_SCAN_METHOD_ANCHOR_V1, sessionHeaderScanMethodInjection(SESSION_HEADER_SCAN_METHOD_ANCHOR_V1)],
    [SESSION_HEADER_SCAN_CAP_ANCHOR, SESSION_HEADER_SCAN_CAP_INJECTION],
  ],
  'session-load-graceful': [
    [SESSION_LOAD_GRACEFUL_DECODER_OLD, SESSION_LOAD_GRACEFUL_DECODER_NEW],
    [SESSION_LOAD_GRACEFUL_SCANNER_OLD, SESSION_LOAD_GRACEFUL_SCANNER_NEW],
    [SESSION_LOAD_GRACEFUL_WRITE_OLD, SESSION_LOAD_GRACEFUL_WRITE_NEW],
    // catch 体三条变体全部登记：在野副本带 LEGACY（v1）或 CATCH_V2（v2），全新
    // 应用产出 NEW（v3）；三者在字节上互不包含，循环只剥存在的那一条，三个世代
    // 的副本都能还原。
    [SESSION_LOAD_GRACEFUL_CATCH_OLD, SESSION_LOAD_GRACEFUL_CATCH_NEW],
    [SESSION_LOAD_GRACEFUL_CATCH_OLD, SESSION_LOAD_GRACEFUL_CATCH_V2],
    [SESSION_LOAD_GRACEFUL_CATCH_OLD, SESSION_LOAD_GRACEFUL_CATCH_LEGACY],
  ],
};

// 族键 → 成员补丁的「还原顺序」（= 应用顺序的逆序）。应用侧：root 应用器
// patchSessionPersistence（torn-tail → corrupt-guard）先于 registry 文件补丁
// K5(order 275) → K6(order 280)，故逆序为 K6 → K5 → corrupt-guard → torn-tail。
const PRISTINE_FAMILIES = {
  'session-persistence-family': [
    'session-load-graceful',
    'session-header-scan-guard',
    'persistence-corrupt-guard',
    'persistence-torn-tail',
  ],
};

// 首部整行 marker 注入（区别于行内替换，split/join 碰不到“只存在一次的文件头
// 前置行”）：按成员登记，还原时从文件头剥掉。值可为字符串或字符串数组
// （torn-tail 头行在 rc.1 换为扁平契约的 V2 形态，两世代都要剥得动）。
const PRISTINE_HEAD_INJECTIONS = {
  'persistence-torn-tail': [PERSISTENCE_TORN_HEAD, PERSISTENCE_TORN_HEAD_V2],
};

const toCrlf = (text) => text.split('\n').join('\r\n');

/** 剥离单个补丁键（正向替换对 + 可选首部 marker 行）。 */
function revertPristineMember(key, src) {
  const pairs = PRISTINE_INJECTIONS[key];
  if (!pairs) throw new Error(`pristine 还原键未登记：${key}（需在 PRISTINE_INJECTIONS 补一条）`);
  let out = src;
  for (const [from, to] of pairs) {
    // RegExp 对：0.2.2-rc.2 起部分锚点带缩进捕获（缩进数不固定），字符串对表达不了，
    // 由反向正则抹掉注入体，`to` 可以是函数（拿捕获组）。
    if (from instanceof RegExp) {
      if (!from.test(out)) continue;
      out = out.replace(from, to);
      continue;
    }
    // 磁盘副本可能是 CRLF（打包链/编辑器会转），而常量是 LF；两种形态都尝试，
    // 并按命中的那种风格写回 from，避免在一个 CRLF 文件里插进一片 LF。
    for (const variant of [to, toCrlf(to)]) {
      if (!out.includes(variant)) continue;
      out = out.split(variant).join(variant === to ? from : toCrlf(from));
      break;
    }
  }
  const head = PRISTINE_HEAD_INJECTIONS[key];
  if (head) {
    for (const headLine of Array.isArray(head) ? head : [head]) {
      for (const variant of [headLine, toCrlf(headLine)]) {
        if (!out.startsWith(variant)) continue;
        out = out.slice(variant.length);
        break;
      }
    }
  }
  return out;
}

/**
 * 把已打补丁的靶字节还原为 pristine（供漂移哨兵单测构造 changed 分支输入）。
 * @param {string} key PRISTINE_INJECTIONS 登记键或 PRISTINE_FAMILIES 族键
 * @param {string} src 靶文件当前字节（补丁态或 pristine 皆可）
 * @returns {string} pristine 形态文本
 */
function toPristineSource(key, src) {
  const members = PRISTINE_FAMILIES[key];
  if (members) return members.reduce((acc, member) => revertPristineMember(member, acc), src);
  return revertPristineMember(key, src);
}

// pi-ai 4xx 请求落盘（独立脚本实现，registry 经此引用保持单一收口）。
const { transform4xxDump: transformPiAi4xxDump, MARKER: PI_AI_4XX_DUMP_MARKER } = require('../patch-pi-ai-4xx-dump');
const { transformToolSchemaSanitize: transformPiAiToolSchemaSanitize, MARKER: PI_AI_TOOL_SCHEMA_SANITIZE_MARKER } = require('../patch-pi-ai-tool-schema-sanitize');
// pi-ai Responses 路径工具名净化（姊妹补丁，靶 openai-responses-shared.js）：
// completions 那条不覆盖 Responses 三条路由共用的工具序列化/槽位构造。
const { transformResponsesToolNameSanitize: transformPiAiResponsesToolNameSanitize, MARKER: PI_AI_RESPONSES_TOOL_NAME_SANITIZE_MARKER } = require('../patch-pi-ai-responses-tool-name-sanitize');
// pi-ai 适配层工具名 wire 中央收口（一处覆盖 completions/responses/azure/codex/bedrock/
// google/mistral 全部 provider）：出站 toolsOf 洗名，回程两处 tool-call 还原原名。
const { transformPiAiToolNameWire, MARKER: PI_AI_TOOL_NAME_WIRE_MARKER } = require('../patch-pi-ai-tool-name-wire');
// pi-ai 配额耗尽不得重试（姊妹补丁，靶 @earendil-works/pi-ai/dist/utils/provider-retry.js）：
// isRetryableProviderError 把 429 一律当可重试，而 OpenAI 兼容渠道的 insufficient_quota
// 同为 429 却是终态 → 白等若干轮退避。判定顺序：x-should-retry 头优先，其后配额特征。
const { transformPiAiQuotaNotRetryable, MARKER: PI_AI_QUOTA_NOT_RETRYABLE_MARKER } = require('../patch-pi-ai-quota-not-retryable');
const { transformDsToolSchemaSanitize, MARKER: DS_TOOL_SCHEMA_SANITIZE_MARKER } = require('../patch-ds-tool-schema-sanitize');

// ---------------------------------------------------------------------------
// 跨版本 session 日志未知事件类型兜底（0.6.3 第二案；用户降级/换装后老对话
// 整个打不开的兜底）。上游 validateStoredEvents（旧版名 assertEventsSupported）
// 对「未知且未标 ignorable」的事件 fail-closed：一条未来类型事件（如新版
// harness 写入的 slice/digest）就让整个 observe 拒载（SessionFormatUnsupportedError
// → 历史加载失败）。历史会话以读为主，打不开比渲染有缺口更糟。修法：未知事件
// 改为「收集 + 跳过 + 固定前缀 [dsh-unknown-event-tolerance] 一次性告警（列
// 类型@seq，诚实说明若含语义事件渲染可能有缺口）」；assertVersion 的格式版本
// 拒绝仍 fail-closed（真正不兼容的日志照旧拒载）。跳过在每次读取时一致发生，
// 重建语义自洽。request/header 的 legacy fallback 拒绝保持原样。
// ---------------------------------------------------------------------------
const SESSION_UNKNOWN_EVENT_TOLERANCE_MARKER = 'dsh-desktop fix: tolerate unknown session event types (load instead of refuse)';
// 0.1.5-rc.1 重锚：方法改名 validateStoredEvents 且新增 location 形参、
// unsupported 由方法调用改为模块级函数（this.unsupported → unsupported）。
const SESSION_UNKNOWN_EVENT_FROM = 'function validateStoredEvents(meta, events, location) {\n\tfor (const event of events) {\n\t\tif (!KNOWN_SESSION_EVENT_TYPES.has(event.type) && event.ignorable !== true) throw unsupported(`session "${meta.id}" contains event type "${event.type}" (seq ${event.seq}) unknown to this harness and not marked ignorable; refusing to interpret the log — it was likely written by a newer harness`, location);\n\t\tif (event.type === "request/header") {\n\t\t\tconst data = event.data;\n\t\t\tif (typeof data === "object" && data !== null && data["reason"] === "fallback") throw unsupported(`session "${meta.id}" contains a request/header event (seq ${event.seq}) with the unsupported legacy reason "fallback"; refusing to interpret the log — it was written by a retired pre-release harness`, location);\n\t\t}\n\t}'
const SESSION_UNKNOWN_EVENT_TO = 'function validateStoredEvents(meta, events, location) {\n\t// dsh-desktop fix: tolerate unknown session event types (load instead of refuse) —\n\t// a single future-typed event (e.g. "slice/digest" from a newer harness) used to\n\t// fail the whole observe, so the session was unopenable after a downgrade.\n\t// Skip + one-shot warn with a fixed prefix keeps gaps observable; the format\n\t// version refusal in assertVersion still fail-closes incompatible logs.\n\tconst dshUnknown = [];\n\tfor (const event of events) {\n\t\tif (!KNOWN_SESSION_EVENT_TYPES.has(event.type) && event.ignorable !== true) {\n\t\t\tdshUnknown.push(`${event.type}@${event.seq}`);\n\t\t\tcontinue;\n\t\t}\n\t\tif (event.type === "request/header") {\n\t\t\tconst data = event.data;\n\t\t\tif (typeof data === "object" && data !== null && data["reason"] === "fallback") throw unsupported(`session "${meta.id}" contains a request/header event (seq ${event.seq}) with the unsupported legacy reason "fallback"; refusing to interpret the log — it was written by a retired pre-release harness`, location);\n\t\t}\n\t}\n\tif (dshUnknown.length !== 0) console.warn(`[dsh-unknown-event-tolerance] session "${meta.id}": skipping ${dshUnknown.length} unknown event(s) (${dshUnknown.slice(0, 5).join(", ")}${dshUnknown.length > 5 ? " …" : ""}) instead of refusing to load — the session may render with gaps if a newer harness wrote semantic events.`);'

function transformSessionUnknownEventTolerance(src, file) {
  if (src.includes(SESSION_UNKNOWN_EVENT_TOLERANCE_MARKER)) return { status: 'already' };
  if (!src.includes(SESSION_UNKNOWN_EVENT_FROM)) {
    return { status: 'anchor-missing', detail: '未知事件兜底锚点未匹配（dsh 版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(SESSION_UNKNOWN_EVENT_FROM, SESSION_UNKNOWN_EVENT_TO) };
}

// ---------------------------------------------------------------------------
// 思考行折叠态空白修复（0.6.3 第一案；群友实机 + 临时探测服务 DOM 实证）。
// 根因：dsh-client-ui-chat「思考」行折叠态 CSS（css 模板串）用了 contain:size
// layout——size containment 让浏览器把元素宽度按「内容为空」计算；第三方主题
// （如 maid-atelier）给助手消息内容区加 align-self:flex-start（宽度随内容收缩）
// 后两者叠加，折叠行宽度被算成 0px，只剩一条 24px 高的空白；展开态该规则不
// 适用故展开正常。修法：去掉清空宽度的 size containment、保留 layout，显式
// height 继续锁折叠高度——无主题用户零可感知差异（DOM 实测折叠行宽 0px →
// 614.8px、标题/摘要恢复可见）。锚点含 CSS modules 哈希类（0.1.5-rc.1 为
// .lcKema_root，旧内核为 .t2QtNG_root）：
// 靶是 compat-pin 锁版 vendored 固定字节，哈希即稳定锚；全文件唯一出现（探针实测）。
// ---------------------------------------------------------------------------
const REASONING_ROW_COLLAPSE_MARKER = 'dsh-desktop fix: reasoning row collapse width (contain:size removed)';
const REASONING_ROW_COLLAPSE_FROM = '.lcKema_root:not([data-expanded]){contain:size layout;height:calc(24px + var(--dsh-content-font-delta,0px))}';
const REASONING_ROW_COLLAPSE_TO = '.lcKema_root:not([data-expanded]){contain:layout;/* dsh-desktop fix: reasoning row collapse width (contain:size removed) */height:calc(24px + var(--dsh-content-font-delta,0px))}';

function transformReasoningRowCollapseWidth(src, file) {
  if (src.includes(REASONING_ROW_COLLAPSE_MARKER)) return { status: 'already' };
  if (!src.includes(REASONING_ROW_COLLAPSE_FROM)) {
    return { status: 'anchor-missing', detail: '思考行折叠态锚点未匹配（dsh 版本可能已变化），跳过 ' + file };
  }
  return { status: 'changed', src: src.replace(REASONING_ROW_COLLAPSE_FROM, REASONING_ROW_COLLAPSE_TO) };
}

module.exports = {
  // runtime-patches 的 transform（re-export）。其中 transformPersistenceAll 不被
  // registry 直接引用，其消费方是 rootAppliers.patchSessionPersistence
  // （session-persistence 以 root 应用器形态登记），此处 re-export 仅为保持
  // transform 收口的对称性，非死代码。
  transformPiAi4xxDump,
  PI_AI_4XX_DUMP_MARKER,
  PI_AI_TOOL_SCHEMA_SANITIZE_MARKER,
  transformPiAiToolSchemaSanitize,
  PI_AI_RESPONSES_TOOL_NAME_SANITIZE_MARKER,
  transformPiAiResponsesToolNameSanitize,
  PI_AI_TOOL_NAME_WIRE_MARKER,
  transformPiAiToolNameWire,
  PI_AI_QUOTA_NOT_RETRYABLE_MARKER,
  transformPiAiQuotaNotRetryable,
  DS_TOOL_SCHEMA_SANITIZE_MARKER,
  transformDsToolSchemaSanitize,
  transformFlashFix,
  transformPersistenceAll,
  transformReleasedV0KeysTolerance,
  transformLegacySlotKey,
  transformSlotUnkeyedCompat,
  transformSlotErrorIsolation,
  transformShellDescriptionOptional,
  transformAttachmentMimeTrust,
  transformHistoryPageSize,
  transformJournalPrependContinuity,
  transformChatAutoLoadOlder,
  transformConversationAssemblyResilience,
  transformReasoningRowCollapseWidth,
  transformSessionUnknownEventTolerance,
  transformProfilePatchGuard,
  transformProfileBundleAppBoot,
  transformProfilePatchLayerGuard,
  transformAppBootBootstrapSingleton,
  transformManualSortFix,
  transformPluginInventoryTabMergeFix,
  // 持久 shell 停止修复（abort race + 中断升级）。
  transformPersistentShellAbortRace,
  transformTerminalInterruptEscalation,
  // agent-preset 未知 id 回落（0.5.0 存量用户 resume 变砖修复）。
  transformAgentPresetFallback,
  // dsh-system-prompt 字面量透传（任何插件写入的非法变量名模板都不再炸整轮；
  // 历史触发源 graph-memory）。
  transformPromptContextLiteral,
  // K1（credentials service is absent 偶发）两层修复（第三层 fallback-heal 已随
  // rc.2 删除 heal 子系统而退役）。
  transformCredentialsInitialRetry,
  transformCredentialsAbsentGuidance,
  // 设备未授权（DeepSeek 服务端风控 403）报文追加可操作指引。
  transformDeviceAuthGuidance,
  // #154 第三根因：内核 web UI boot 看门狗（client module system 不可达不无限转圈）。
  transformKernelBootWatchdog,
  // W1 问题四：WSL 内目录选择器强制 browse（zenity 窗口在 WSLg 里不可见）。
  transformDirectoryPickerWslBrowse,
  // R7：adapter 缺 prepareCall 时回落基类语义 + 升级指引（v0.5.3 对话失败）。
  transformAdapterPrepareCallGuard,
  // contentHasImage 非数组守卫（v0.6.0 本轮运行失败 reading 'some' 根治）。
  transformContentHasImageGuard,
  // 多靶守卫锚点常量（dsh-llm contentHasImage + dsh-tools result.content.some，单测同源引用）。
  CONTENT_HAS_IMAGE_OLD,
  CONTENT_HAS_IMAGE_NEW,
  TOOLS_IMAGE_RESULT_OLD,
  TOOLS_IMAGE_RESULT_NEW,
  TOOLS_IMAGE_RESULT_RE,
  transformSessionHeaderScanGuard,
  transformSessionLoadGraceful,
  // Codex / Claude 子代理本地二进制回落（安装包瘦身移除原生二进制后）。
  transformCodexLocalBinFallback,
  transformClaudeLocalBinFallback,
  // skill 目录兼容（DSH_SKILL_DIRS 并入 custom 根；已移除 ~/.claude、~/.codex 跨代理根）。
  transformSkillDirsCompat,
  // 选择工作文件夹时 chip/输入框闪回「选择工作区」（workspace 投影缺口帧）。
  transformWorkspaceChipLabelHold,
  // 漂移哨兵单测的 pristine 逆运算与其正向替换对（单一数据源）。
  toPristineSource,
  PRISTINE_INJECTIONS,
  PRISTINE_FAMILIES,
  PRISTINE_HEAD_INJECTIONS,
  // 在野 v1 catch 体（哨兵用来证明“逆运算推的历史字节 = 真实副本里的字节”）。
  SESSION_LOAD_GRACEFUL_CATCH_LEGACY,
  // K1 注入体常量（单测 vm 行为验证用，与 transform 同源；非 marker）。
  CREDENTIALS_HELPERS_CODE,
  // 包级补丁 node_modules 根应用器（唯一实现）。
  rootAppliers: {
    patchWebSearchBaseUrl,
    patchMenuViewport,
    patchOpenProjectDir,
    patchWorkspacePin,
    patchSessionPersistence,
    patchSessionManage,
    patchToolSourceCompat,
    patchPiAiCredits,
    patchPiAiReasoningDefaults,
    patchPiAiOverflowMessage,
    patchSettingsModelsResilience,
    patchBundleArrivalRetry,
    patchSchedulerGuard,
    patchEmptyToolName,
  },
  // 幂等 marker（单一数据源）：registry 与 transform 的 already 判定引用同一常量，
  // 杜绝「marker 跨模块复制漂移」。slot 系 marker 来自 runtime-patches（与 slot
  // transform 同源），bundle-guard 系来自 profile-bundle-heal，loader 隔离系
  // 来自 loader-isolation，其余为本文档声明化。
  markers: {
  DS_TOOL_SCHEMA_SANITIZE_MARKER,
  PI_AI_TOOL_SCHEMA_SANITIZE_MARKER,
  PI_AI_RESPONSES_TOOL_NAME_SANITIZE_MARKER,
  PI_AI_TOOL_NAME_WIRE_MARKER,
  PI_AI_QUOTA_NOT_RETRYABLE_MARKER,
    SLOT_KEY_COMPAT_MARKER,
    SLOT_UNKEYED_COMPAT_MARKER,
    SLOT_ERROR_ISOLATE_MARKER,
    SLOT_ERROR_ISOLATE_MARKER_V2,
    PROFILE_PATCH_GUARD_MARKER,
    PROFILE_BUNDLE_GUARD_MARKER,
    APP_BOOT_PATCH_LAYER_GUARD_MARKER,
    BOOTSTRAP_SINGLETON_MARKER,
    PLUGIN_INVENTORY_TAB_MARKER,
    PERSISTENT_ABORT_RACE_MARKER,
    INTERRUPT_ESCALATION_MARKER,
    AGENT_PRESET_FALLBACK_MARKER,
    PROMPT_CONTEXT_LITERAL_MARKER,
    CREDENTIALS_INITIAL_RETRY_MARKER,
    CREDENTIALS_ABSENT_GUIDANCE_MARKER,
    DEVICE_AUTH_GUIDANCE_MARKER,
    KERNEL_BOOT_WATCHDOG_MARKER,
    WSL_PICKER_BROWSE_MARKER,
    ADAPTER_PREPARE_CALL_GUARD_MARKER,
    CONTENT_HAS_IMAGE_GUARD_MARKER,
    SESSION_HEADER_SCAN_MARKER,
    RELEASED_V0_HISTORY_MARKER,
    SESSION_LOAD_GRACEFUL_MARKER,
    SESSION_LOAD_GRACEFUL_MARKER_V2,
    SESSION_LOAD_GRACEFUL_MARKER_V3,
    MANUAL_SORT_DRAG_MARKER,
    CODEX_LOCAL_BIN_MARKER,
    CLAUDE_LOCAL_BIN_MARKER,
  PI_AI_4XX_DUMP_MARKER,
    SKILL_DIRS_COMPAT_MARKER,
    WORKSPACE_CHIP_LABEL_MARKER,
    HISTORY_PAGE_MARKER,
    JOURNAL_PREPEND_MARKER,
    CHAT_AUTOLOAD_MARKER,
    ASSEMBLY_RESILIENCE_MARKER,
    REASONING_ROW_COLLAPSE_MARKER,
    SESSION_UNKNOWN_EVENT_TOLERANCE_MARKER,
    ...require('./loader-isolation').markers,
    ...require('./onboarding-resilience').markers,
  },
};
