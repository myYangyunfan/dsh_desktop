window.__ModuleLoader__.load({
	id: 'dsh-toolbox-ui',
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
// MCP 市场 UI browser bundle：右下角浮动按钮打开响应式管理面板。
var React = require('react');
var __injectCss = function(text) {
  if (typeof document === 'undefined') return () => {};
  var id = 'dsh-toolbox-ui/mcp.css';
  var tag = document.querySelector('style[data-plugin-css="' + id + '"]');
  var created = false;
  if (!tag) {
    tag = document.createElement('style');
    // 两个属性都要盖，与官方构建器 styleInjectionModule 生成的一致
    // （packages/client/tsdown.client.ts）：
    //   data-plugin     模块加载器认领与清理样式的凭据（entry-lifecycle.ts 的
    //                   removeOwnedStyles 只删 data-plugin === 插件 id 的标签）
    //   data-plugin-css 本插件自己的去重键
    // 只盖 pluginCss 时，加载器只能靠「materialize 期间新出现的未打标 style」兜底认领；
    // 若标签在认领窗口之外插入，HMR 卸载就会留下孤儿 style。
    tag.dataset.plugin = 'dsh-toolbox-ui';
    tag.dataset.pluginCss = id;
    document.head.appendChild(tag);
    created = true;
  }
  try {
    tag.textContent = text;
  } catch (error) {
    if (created) tag.remove();
    throw error;
  }
  return () => tag.remove();
};
const React2 = React;
const { useState, useEffect, useLayoutEffect, useSyncExternalStore, useCallback, useMemo, useRef } = React2;

/* 主题令牌别名层。DSH 的 ui-theme 拥有全部颜色、几何与字体：插件只消费语义令牌，
   不写死色值、不写局部圆角数值（docs/web-styling.md：「Use --dsw-alias-* semantic
   tokens in feature components. Do not copy static palette values or write literal
   colors there.」）。要用的令牌在这里一次性收成 --mcp-* 别名，后面的规则只引用别名——
   换主题、调刻度都只改这一处。

   挂在 body 而不是 .dsh-mcp-wrap 上：本插件有三个互不相邻的 slot 子树
   （shell.overlay 的悬浮按钮、sidebar.footer.action 的侧栏入口、面板自己），它们
   没有公共祖先，别名必须定义在共同祖先上。

   也不能挂在 :root：ui-theme 把全部 --dsw-alias-* 定义在 **body** 上
   （design-platform.css 的 `body{}` 与 `body[data-ds-dark-theme]{}`），而 :root 是 body
   的祖先——自定义属性在声明处就完成替换，在 :root 上写 `var(--dsw-alias-*)` 会取到空值，
   整片别名失效（实测卡片与面板背景变透明）。

   两点容易踩：
   - 几何走 --dsw-radius-*（docs/ui-radius.md 的分级），不写字面数值。官方 spec 把
     「>4px 且 <99px 的字面圆角」判为违规，≤4px 才算绘图细节。
   - 等宽字体是 --ds-font-family-code（ui-theme/src/styles/base.css 的 :root 里定义的就是
     它，官方 51 处用它）。别用 --dsw-font-mono：那个名字全仓没有定义，只是个约定俗成的
     引用目标，用上它等于永远命中 fallback，等宽字形跟宿主代码块对不上。 */
const MCP_CSS = `body{--tb-rail:#EFF2F7;--tb-canvas:#F7F8FB;--tb-surface:#FFFFFF;--tb-surface-2:#F1F4F9;--tb-surface-hover:#E8EDF5;--tb-ink:#0F172A;--tb-ink-2:#475569;--tb-ink-3:#5B6B80;--tb-border:#DCE2EC;--tb-border-strong:#C2CDE0;--tb-border-soft:#E9EEF5;--tb-accent:#2563EB;--tb-accent-hover:#1D4ED8;--tb-accent-fg:#FFFFFF;--tb-accent-soft:rgba(37,99,235,.10);--tb-accent-ring:rgba(37,99,235,.22);--tb-ok:#16A34A;--tb-ok-soft:rgba(22,163,74,.11);--tb-warn:#d97706;--tb-warn-soft:rgba(217,119,6,.12);--tb-err:#DC2626;--tb-err-soft:rgba(220,38,38,.10);--tb-violet:#7C3AED;--tb-violet-soft:rgba(124,58,237,.11);--tb-shadow-card:0 1px 2px rgba(15,23,42,.04),0 4px 14px -4px rgba(15,23,42,.06);--tb-shadow-card-hover:0 6px 20px -6px rgba(15,23,42,.12),0 1px 3px rgba(15,23,42,.06);--tb-shadow-btn:0 1px 2px rgba(15,23,42,.05);--tb-specular:inset 0 1px 0 rgba(255,255,255,.9);--tb-brand-bg:linear-gradient(135deg,#2563EB,#4F46E5);--tb-rail-glow:radial-gradient(240px 180px at 0% 0%,rgba(37,99,235,.08),transparent 72%);--mcp-accent:var(--dsw-alias-brand-primary);--mcp-ok:var(--tb-ok);--mcp-err:var(--tb-err);--mcp-warn:var(--tb-warn);--mcp-info:var(--tb-accent);--mcp-violet:var(--tb-violet);--mcp-mut:var(--tb-ink-2);--mcp-rail:var(--tb-rail);--mcp-surface:var(--tb-surface);--mcp-surface-hover:var(--tb-surface-hover);--mcp-well:var(--tb-surface-2);--mcp-bg-1:var(--tb-surface);--mcp-bg-2:var(--tb-surface-2);--mcp-bg-3:var(--tb-surface-hover);--mcp-line:var(--tb-border);--mcp-line-soft:var(--tb-border-soft);--mcp-mono:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);--mcp-r-xs:var(--dsw-radius-xs);--mcp-r-sm:var(--dsw-radius-sm);--mcp-r-md:var(--dsw-radius-md);--mcp-r-lg:var(--dsw-radius-lg);--mcp-r-xl:var(--dsw-radius-xl);--mcp-r-panel:var(--dsw-radius-panel);--mcp-kind-system:var(--tb-ink-2);--mcp-kind-attachment:color-mix(in srgb,var(--tb-violet) 68%,var(--tb-err))}
body[data-ds-dark-theme]{--tb-rail:#0B0E14;--tb-canvas:#10141D;--tb-surface:#161C28;--tb-surface-2:#1D2434;--tb-surface-hover:#242D40;--tb-ink:#F1F5F9;--tb-ink-2:#AFBDD0;--tb-ink-3:#9AAAC2;--tb-border:rgba(148,163,184,.16);--tb-border-strong:rgba(148,163,184,.30);--tb-border-soft:rgba(148,163,184,.09);--tb-accent:#5B8DEF;--tb-accent-hover:#74A1F7;--tb-accent-fg:#081120;--tb-accent-soft:rgba(91,141,239,.16);--tb-accent-ring:rgba(91,141,239,.30);--tb-ok:#34D399;--tb-ok-soft:rgba(52,211,153,.14);--tb-warn:#FBBF24;--tb-warn-soft:rgba(251,191,36,.14);--tb-err:#F87171;--tb-err-soft:rgba(248,113,113,.15);--tb-violet:#A78BFA;--tb-violet-soft:rgba(167,139,250,.15);--tb-shadow-card:inset 0 1px 0 rgba(255,255,255,.05),0 8px 24px -12px rgba(0,0,0,.72);--tb-shadow-card-hover:inset 0 1px 0 rgba(255,255,255,.09),0 12px 30px -10px rgba(0,0,0,.85);--tb-shadow-btn:inset 0 1px 0 rgba(255,255,255,.07),0 1px 2px rgba(0,0,0,.40);--tb-specular:inset 0 1px 0 rgba(255,255,255,.06);--tb-brand-bg:linear-gradient(135deg,#3B82F6,#6366F1);--tb-rail-glow:radial-gradient(260px 200px at 0% 0%,rgba(91,141,239,.16),transparent 72%)}
.dsh-mcp-wrap,.dsh-mcp-panel-overlay,.dsh-mcp-overlay,.dsh-mcp-fab,.dsh-mcp-footer-action,.dsh-mcp-toast{color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit)}
.dsh-mcp-wrap{box-sizing:border-box;display:flex;flex-direction:row;height:100%;min-height:0;gap:0;padding:0;font-size:13px;color:var(--tb-ink);background:var(--tb-canvas);-webkit-font-smoothing:antialiased}
.dsh-mcp-wrap ::-webkit-scrollbar{width:8px;height:8px}
.dsh-mcp-wrap ::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2);border-radius:999px;corner-shape:round;border:2px solid transparent;background-clip:padding-box}
.dsh-mcp-wrap ::-webkit-scrollbar-thumb:hover{background:var(--dsw-alias-scrollbar-hover-l2);border:2px solid transparent;background-clip:padding-box}
.dsh-mcp-wrap ::-webkit-scrollbar-track{background:transparent}
/* ── 左侧工作室导航导轨（App-Shell Rail）与右侧主画布（Stage）─────────────── */
.dsh-mcp-rail{flex:none;width:216px;box-sizing:border-box;display:flex;flex-direction:column;gap:16px;padding:20px 12px 14px;background-color:var(--tb-rail);background-image:var(--tb-rail-glow);border-right:1px solid var(--tb-border);min-height:0}
.dsh-mcp-brand{display:flex;align-items:center;gap:11px;padding:2px 8px 6px}
.dsh-mcp-brand-mark{width:30px;height:30px;flex:none;border-radius:var(--mcp-r-sm);background:var(--tb-brand-bg);color:var(--tb-accent-fg);display:inline-flex;align-items:center;justify-content:center;box-shadow:var(--tb-shadow-btn)}
.dsh-mcp-rail-nav{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column}
.dsh-mcp-rail-nav .dsh-mcp-seg{display:flex;flex-direction:column;gap:4px;padding:0;background:transparent;border:0;border-radius:0;width:100%}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn{position:relative;box-sizing:border-box;width:100%;height:38px;padding:0 12px;justify-content:flex-start;gap:10px;border:1px solid transparent;border-radius:var(--mcp-r-md);background:transparent;box-shadow:none;color:var(--tb-ink-2);font-size:13px;font-weight:500;transition:background .15s,color .15s,border-color .15s,box-shadow .15s}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn:hover{background:var(--tb-surface-2);color:var(--tb-ink)}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn.sel{background:var(--tb-surface);color:var(--tb-ink);font-weight:600;border-color:var(--tb-border);box-shadow:var(--tb-shadow-btn)}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn.sel::before{content:"";position:absolute;left:-1px;top:9px;bottom:9px;width:3px;border-radius:2px;background:var(--tb-accent)}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn.sel .dsh-mcp-nav-ico{color:var(--tb-accent)}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-seg-count{margin-left:auto;padding:1px 7px;font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;background:var(--tb-surface-2);color:var(--tb-ink-2);border:1px solid var(--tb-border-soft)}
.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn.sel .dsh-mcp-seg-count{background:var(--tb-accent-soft);color:var(--tb-accent);border-color:transparent}
.dsh-mcp-nav-ico{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--tb-ink-3);transition:color .15s}
.dsh-mcp-rail-foot{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:12px;border-top:1px solid var(--tb-border-soft)}
.dsh-mcp-rail-foot .dsh-mcp-entry{width:100%}
.dsh-mcp-rail-foot .dsh-mcp-entry>.dsh-mcp-btn{width:100%;height:34px;justify-content:flex-start;background:transparent;border-color:transparent;box-shadow:none;color:var(--tb-ink-2)}
.dsh-mcp-rail-foot .dsh-mcp-entry>.dsh-mcp-btn:hover{background:var(--tb-surface-2);color:var(--tb-ink)}
.dsh-mcp-rail-foot .dsh-mcp-entry-pop{top:auto;bottom:calc(100% + 6px);left:0;right:auto}
.dsh-mcp-stage{flex:1;min-width:0;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;padding:16px 24px 20px;background:var(--tb-canvas);overflow:hidden}
/* 标题栏三列钉死：当前能力标题 | 操作区（右对齐）| 关闭按钮（固定最右）。 */
.dsh-mcp-head{flex:none;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;margin:-16px -24px 0;padding:14px 24px;background:var(--tb-surface);border-bottom:1px solid var(--tb-border);box-shadow:var(--tb-specular)}
.dsh-mcp-title{flex:none;white-space:nowrap;font-size:15px;font-weight:700;line-height:1.25;letter-spacing:-.015em;color:var(--tb-ink)}
.dsh-mcp-stage-title{display:inline-flex;align-items:center;gap:10px;min-width:0}
.dsh-mcp-stage-ico{width:30px;height:30px;flex:none;border-radius:var(--mcp-r-sm);background:var(--tb-accent-soft);border:1px solid var(--tb-accent-ring);color:var(--tb-accent);display:inline-flex;align-items:center;justify-content:center}
.dsh-mcp-stage-name{font-size:17px;font-weight:700;line-height:1.25;letter-spacing:-.02em;color:var(--tb-ink);white-space:nowrap}
.dsh-mcp-head-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;min-width:0}
/* 按钮体系：32px 主规格、28px 紧凑规格，带微高光与清晰轮廓，彻底告别塑料平块。 */
.dsh-mcp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-sm);padding:0 12px;height:32px;background:var(--tb-surface);color:var(--tb-ink);font-size:12.5px;font-weight:500;white-space:nowrap;cursor:pointer;box-shadow:var(--tb-shadow-btn);transition:background .13s,border-color .13s,color .13s,box-shadow .13s}
.dsh-mcp-btn:hover{background:var(--tb-surface-2);border-color:var(--tb-border-strong)}
.dsh-mcp-btn:active{background:var(--tb-surface-hover)}
.dsh-mcp-btn:disabled{opacity:.42;cursor:not-allowed;transform:none;box-shadow:none}
.dsh-mcp-btn.primary{background:var(--tb-accent);border-color:transparent;color:var(--tb-accent-fg);font-weight:600;box-shadow:var(--tb-specular),0 1px 2px var(--tb-accent-ring)}
.dsh-mcp-btn.primary:hover{background:var(--tb-accent-hover)}
.dsh-mcp-btn.icon{width:28px;height:28px;padding:0}
.dsh-mcp-btn.sm{padding:0 10px;height:28px;font-size:12px}
.dsh-mcp-btn.ghost{border-color:transparent;background:transparent;box-shadow:none;color:var(--tb-ink-2)}
.dsh-mcp-btn.ghost:hover{background:var(--tb-surface-2);border-color:transparent;color:var(--tb-ink)}
.dsh-mcp-btn.sel{background:var(--tb-accent-soft);border-color:var(--tb-accent);color:var(--tb-ink)}
.dsh-mcp-btn:focus-visible,
.dsh-mcp-toggle:focus-visible,
.dsh-mcp-eye:focus-visible,
.dsh-mcp-foot-btn:focus-visible,
.dsh-mcp-defer-all:focus-visible,
.dsh-mcp-ctx-back:focus-visible,
.dsh-mcp-ctx-allrow:focus-visible,
.dsh-mcp-ctx-viewswitch button:focus-visible,
.dsh-mcp-ctx-filter button:focus-visible,
.dsh-mcp-tool-filter button:focus-visible,
.dsh-mcp-tool-section-toggle:focus-visible,
.dsh-mcp-tool-group-toggle:focus-visible,
.dsh-mcp-source-tabs button:focus-visible,
.dsh-mcp-compactor-mode:focus-visible{outline:2px solid var(--tb-accent);outline-offset:2px}

/* 分段控件：精密切槽 + 抬升滑块卡片（iOS / Linear 分段手感）。 */
.dsh-mcp-seg{display:inline-flex;gap:2px;padding:3px;flex:none;border-radius:var(--mcp-r-md);background:var(--tb-surface-2);border:1px solid var(--tb-border)}
.dsh-mcp-seg .dsh-mcp-btn{border-color:transparent;background:transparent;box-shadow:none;padding:0 12px;height:26px;font-size:12.5px;border-radius:var(--mcp-r-sm);color:var(--tb-ink-2)}
.dsh-mcp-seg .dsh-mcp-btn:hover{background:var(--tb-surface-hover);color:var(--tb-ink)}
.dsh-mcp-seg .dsh-mcp-btn.sel{background:var(--tb-surface);color:var(--tb-ink);font-weight:600;border-color:var(--tb-border);box-shadow:var(--tb-shadow-btn)}
.dsh-mcp-seg-count{font-size:12px;font-weight:600;padding:0 5px;border-radius:999px;corner-shape:round;background:var(--tb-surface-hover);color:var(--tb-ink-2);line-height:18px}
.dsh-mcp-seg .dsh-mcp-btn.sel .dsh-mcp-seg-count{background:var(--tb-accent-soft);color:var(--tb-accent)}

/* ── 第二行：模式分段 | 作用域药丸 | 连接状态 ─────────────────────────────
   两个能力面共用这一条、共用这个三列节奏（与标题栏同款 grid）。
   三列钉死还有一个理由：右侧那句状态的长短会变（「宿主已连接」↔「skills 服务未就绪」），
   不钉死它就会推着中间的药丸左右晃——这正是标题栏关闭按钮当初漂移的同一个成因。 */
/* 第二行统一 32px 高：模式分段、作用域药丸、连接状态在同一水平线上。 */
.dsh-mcp-sub{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;flex:none;height:32px}
.dsh-mcp-sub-scope{min-width:0;display:flex;align-items:center}
/* ⚠️ 作用域条必须**吃掉中间那一列的剩余宽度**。
   .dsh-mcp-tabs-wrap 自己是 flex:none（它原来是 .dsh-mcp-wrap 这个**列**容器的直接子元素，
   靠 stretch 拿满宽度）。搬进第二行的 grid 之后，中间那列是 minmax(0,1fr)、而它在这个
   flex 行里 flex:none → 收缩到内容宽度，里面的 .dsh-mcp-tabs 的 clientWidth 于是只剩 47px，
   真机上整条只剩一个「…8」按钮（点得到、但作用域一个都看不见）。
   这条是位置与归属变更带来的回归，只有真机 getComputedStyle/clientWidth 看得见。
   （本注释里原本用反引号包了类名——那直接把 MCP_CSS 这个模板字符串**提前截断**了，
     后面的 CSS 全被当成 JS 解析，真机表现是「插件加载失败：mcp is not defined」。
     有 test/panel-css-invariants 的用例守着：样式常量正文里不得出现反引号。） */
.dsh-mcp-sub-scope .dsh-mcp-tabs-wrap{flex:1 1 auto;min-width:0}
.dsh-mcp-runtime{display:inline-flex;align-items:center;gap:5px;flex:none;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dsh-mcp-runtime svg{color:var(--mcp-ok)}
.dsh-mcp-runtime.err{color:var(--mcp-err)}
.dsh-mcp-runtime.err svg{color:var(--mcp-err)}

/* ── 列表底栏：统计文本 + 排序/刷新图标组 ────────────────────────────────
   原型的「批量」要一个多选启停的 Host RPC，这一版不做——画一个点了没反应的按钮更糟。 */
.dsh-mcp-side-foot{flex:none;display:flex;align-items:center;gap:6px;border-top:1px solid var(--mcp-line);padding-top:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dsh-mcp-foot-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.dsh-mcp-foot-spacer{flex:1}
.dsh-mcp-foot-btn{box-sizing:border-box;width:24px;height:24px;flex:none;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid transparent;border-radius:var(--mcp-r-sm);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:background .12s,color .12s}
.dsh-mcp-foot-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-mcp-foot-btn:disabled{opacity:.5;cursor:not-allowed}

/* 下拉菜单：「⋯ 更多」与底栏排序共用一个原语。 */
.dsh-mcp-dd{position:relative;display:inline-flex}
.dsh-mcp-dd-pop{position:absolute;top:calc(100% + 5px);right:0;z-index:60;display:flex;flex-direction:column;gap:2px;min-width:136px;width:max-content;max-width:240px;padding:5px;border-radius:var(--mcp-r-lg);background:var(--tb-surface);border:1px solid var(--tb-border);box-shadow:var(--tb-shadow-card-hover);animation:mcpFade .12s ease-out}
.dsh-mcp-dd-item{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:0;border-radius:var(--mcp-r-sm);background:transparent;color:var(--tb-ink);font:inherit;font-size:12px;font-weight:500;line-height:1.35;text-align:left;white-space:nowrap;cursor:pointer;transition:background .12s,color .12s}
.dsh-mcp-dd-item:hover:not(:disabled),.dsh-mcp-dd-item:focus-visible{background:var(--tb-surface-2);outline:none}
.dsh-mcp-dd-item.sel{color:var(--tb-accent);font-weight:600}
.dsh-mcp-dd-item.danger{color:var(--tb-err)}
.dsh-mcp-dd-item.danger:hover:not(:disabled),.dsh-mcp-dd-item.danger:focus-visible{background:var(--tb-err-soft);color:var(--tb-err)}
.dsh-mcp-dd-item:disabled{opacity:.42;cursor:not-allowed}
.dsh-mcp-dd-item svg{flex:none}
.dsh-mcp-dd-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.dsh-mcp-dd-sep{height:1px;margin:3px 2px;background:var(--tb-border-soft)}
/* 自定义下拉选择器：替代原生 select，消除系统默认箭头与白底蓝高亮弹层。 */
.dsh-mcp-select{position:relative;display:inline-flex;min-width:0;max-width:100%}
.dsh-mcp-select-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0;height:32px;padding:0 9px 0 11px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-sm);background:var(--tb-surface);color:var(--tb-ink);font:inherit;font-size:12px;line-height:1.2;text-align:left;cursor:pointer;box-shadow:var(--tb-shadow-btn);transition:border-color .12s,background .12s,box-shadow .12s}
.dsh-mcp-select-btn:hover:not(:disabled){border-color:var(--tb-border-strong);background:var(--tb-surface-2)}
.dsh-mcp-select.open .dsh-mcp-select-btn,.dsh-mcp-select-btn:focus-visible{border-color:var(--tb-accent);box-shadow:0 0 0 2px var(--tb-accent-ring);outline:none}
.dsh-mcp-select-btn:disabled{opacity:.45;cursor:not-allowed}
.dsh-mcp-select-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-select-label.is-placeholder{color:var(--tb-ink-3)}
.dsh-mcp-select-chev{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--tb-ink-3);transition:transform .14s}
.dsh-mcp-select.open .dsh-mcp-select-chev{transform:rotate(180deg);color:var(--tb-accent)}
.dsh-mcp-select-pop{position:absolute;top:calc(100% + 4px);left:0;z-index:70;display:flex;flex-direction:column;gap:2px;min-width:100%;width:max-content;max-width:320px;max-height:260px;overflow-y:auto;padding:4px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-md);background:var(--tb-surface);box-shadow:var(--tb-shadow-card-hover);animation:mcpFade .12s ease-out}
.dsh-mcp-select-pop.align-right{left:auto;right:0}
.dsh-mcp-select-opt{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:7px 10px;border:0;border-radius:var(--mcp-r-sm);background:transparent;color:var(--tb-ink-2);font:inherit;font-size:12px;line-height:1.35;text-align:left;white-space:nowrap;cursor:pointer;transition:background .1s,color .1s}
.dsh-mcp-select-opt:hover,.dsh-mcp-select-opt.active{background:var(--tb-surface-2);color:var(--tb-ink)}
.dsh-mcp-select-opt.sel{background:var(--tb-accent-soft);color:var(--tb-ink);font-weight:600}
.dsh-mcp-select-opt-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.dsh-mcp-select-check{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--tb-accent)}
/* 底栏的排序按钮在最左，弹层右对齐会跑出卡片外。 */
.dsh-mcp-foot-dd .dsh-mcp-btn.icon{width:24px;height:24px;border-color:transparent;background:transparent;color:var(--dsw-alias-label-tertiary)}
.dsh-mcp-foot-dd .dsh-mcp-btn.icon:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-mcp-foot-dd .dsh-mcp-dd-pop{top:auto;bottom:calc(100% + 8px);right:0;left:auto}
/* 详情操作栏的「⋯」：靠右，与主/次行为同高。 */
.dsh-mcp-d-more{flex:none}
.dsh-mcp-body{display:flex;gap:16px;flex:1;min-height:0}
.dsh-mcp-side{width:316px;min-width:264px;min-height:0;display:flex;flex-direction:column;gap:10px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card);padding:14px;overflow:hidden}
.dsh-mcp-side.embedded{width:auto;min-width:0;flex:1 1 auto;border:0;border-radius:0;background:transparent;box-shadow:none;padding:0;overflow:visible}
.dsh-mcp-search{position:relative;flex:none;min-width:0}
.dsh-mcp-search svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--tb-ink-3)}
.dsh-mcp-search input{width:100%;box-sizing:border-box;padding:0 11px 0 34px;height:34px;border-radius:var(--mcp-r-md);border:1px solid var(--tb-border);background:var(--tb-surface-2);color:var(--tb-ink);font-size:12.5px;outline:none;transition:border-color .14s,box-shadow .14s,background .14s}
.dsh-mcp-search input::placeholder{color:var(--tb-ink-3)}
.dsh-mcp-search input:focus{background:var(--tb-surface);border-color:var(--tb-accent);box-shadow:0 0 0 3px var(--tb-accent-ring)}
.dsh-mcp-list{flex:1 1 auto;min-height:52px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;margin:0 -4px;padding:0 4px}
.dsh-mcp-item{position:relative;flex:none;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--mcp-r-md);cursor:pointer;border:1px solid transparent;transition:background .13s,border-color .13s,box-shadow .13s}
.dsh-mcp-item:hover{background:var(--tb-surface-2);border-color:var(--tb-border-soft)}
.dsh-mcp-item.sel{background:var(--tb-accent-soft);border-color:var(--tb-accent-ring)}
.dsh-mcp-item.sel::before{content:"";position:absolute;left:0;top:18%;bottom:18%;width:3px;border-radius:2px;background:var(--tb-accent)}
.dsh-mcp-dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--mcp-mut);box-shadow:none;corner-shape:round}
.dsh-mcp-dot.connected{background:var(--mcp-ok);box-shadow:0 0 4px color-mix(in srgb,var(--mcp-ok) 55%,transparent)}
.dsh-mcp-dot.failed{background:var(--mcp-err);box-shadow:0 0 6px color-mix(in srgb,var(--mcp-err) 55%,transparent)}
.dsh-mcp-dot.loading{background:var(--mcp-warn);animation:mcpBlink 1.1s infinite}
@keyframes mcpBlink{50%{opacity:.35}}
.dsh-mcp-item-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.dsh-mcp-item-name-row{display:flex;align-items:center;gap:7px;min-width:0}
.dsh-mcp-item-name{font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.1px}
button.dsh-mcp-item-name{align-self:flex-start;max-width:100%;padding:0;border:0;background:transparent;color:inherit;font-family:inherit;line-height:inherit;text-align:start;cursor:pointer}
button.dsh-mcp-item-name:focus-visible,.dsh-mcp-tab:focus-visible,.dsh-skills-local-import:focus-within{outline:2px solid var(--mcp-accent);outline-offset:1px}
.dsh-skills-local-import{position:relative}
.dsh-skills-local-import>input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
/* 状态文本是这一行里唯一会变长的东西：让它自己省略，别去挤芯片。 */
.dsh-mcp-item-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-item-sub{font-size:12px;color:var(--mcp-mut);display:flex;gap:6px;align-items:center;min-width:0;overflow:hidden;white-space:nowrap;flex-wrap:wrap;row-gap:4px}
/* 状态芯片**不收缩**：窄面板下让它自己换行，而不是把 "HTTP" 挤成半截、被后一个芯片盖住。 */
.dsh-mcp-item-sub>.dsh-mcp-chip{flex:none}
/* ⚠️ 子行必须有 min-width:0 + overflow:hidden：它在 flex 列里（.dsh-mcp-item-main 是
   flex:1;min-width:0），只要里面放进任何**不收缩**的长文本（真机踩过：一整条根路径），
   它就会撑破 185px 的单元格并**没有省略号地**硬裁——显示成半截字，看起来像渲染坏了。
   .dsh-mcp-item-name 早就有 ellipsis，子行此前漏了。 */
.dsh-mcp-item-sub>*{min-width:0;flex:0 1 auto;overflow:hidden;text-overflow:ellipsis}
.dsh-mcp-badge{display:inline-flex;align-items:center;padding:1.5px 7px;border-radius:999px;font-size:12px;font-weight:500;line-height:18px;border:1px solid var(--mcp-line);color:var(--mcp-mut);background:var(--mcp-bg-1);corner-shape:round}
.dsh-mcp-badge.dot::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor;margin-right:5px;opacity:.85;corner-shape:round}
.dsh-mcp-badge.t-http{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-state-business-tertiary)}
.dsh-mcp-badge.t-stdio{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary)}
.dsh-mcp-badge.s-on{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-tertiary)}
.dsh-mcp-badge.s-on.dot::before{background:var(--dsw-alias-state-success-primary)}
.dsh-mcp-badge.s-err.dot::before{background:var(--dsw-alias-state-error-primary)}
.dsh-mcp-badge.s-off{color:var(--mcp-mut);border-color:var(--mcp-line)}
.dsh-mcp-badge.s-err{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-error-primary);background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-mcp-badge.scope-ws{color:var(--mcp-accent);border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent)}
.dsh-mcp-badge.t-defer{color:var(--mcp-accent);border-color:var(--mcp-accent);border-style:dashed;background:transparent}
/* 延迟开关芯片：直接复用「可点的药丸」原语（.dsh-mcp-chip，市场分类就是它）——用户在这块
   UI 里已经学会"药丸 = 可点"，所以它必须长得像药丸，而不是像状态徽标（.dsh-mcp-badge）。
   .sel = 已延迟（accent 边框 + accent 底），与市场里"选中的筛选项"同一套视觉。
   ⚠️ 这段是模板字符串：注释里**不能出现反引号**，否则会提前终止字符串（踩过，整份 CSS 变
   TypeError）。 */
.dsh-mcp-chip.sm{padding:2px 8px;font-size:12px;line-height:18px;gap:4px}
.dsh-mcp-chip.ro{cursor:default}
.dsh-mcp-chip.ro:hover{background:var(--mcp-bg-1);border-color:var(--mcp-line)}
.dsh-mcp-chip.ro.sel:hover{background:var(--dsw-alias-interactive-bg-hover-accent);border-color:var(--mcp-accent)}
.dsh-mcp-chip:focus-visible{outline:1px solid var(--mcp-accent);outline-offset:1px}
.dsh-mcp-detail{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;gap:14px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card);padding:20px 24px;overflow:hidden}
/* 只有正文滚：头与 Tab 行 flex:none，操作栏不再随内容滑走。
   之前 .dsh-mcp-detail 自己 overflow-y:auto，头、操作按钮、Tab 与正文一起滚，
   卡片一多就「滚动一下按钮就没了」。 */
.dsh-mcp-d-body{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:10px;padding-right:2px}
/* 非当前页签的卡片直接不参与布局——用 visibility/height 会让正文区留下空洞。
   ⚠️ 选择器**必须**带 .dsh-mcp-detail 前缀。样式表里有两条 .dsh-mcp-card：后面那条
   （市场样式所在的长行）把它定义成 display:flex。单类选择器 .dsh-mcp-pane-off 与它
   同特异性、位置更靠前 → 被压掉，三个页签会同时显示。真机实测就是这样：
   computed display 是 flex，而类名明明挂着。
   这里用 (0,2,0) 压过任何单类规则，位置就不必再依赖先后。 */
.dsh-mcp-detail .dsh-mcp-pane-off{display:none}
.dsh-mcp-d-body>.dsh-mcp-card{flex:none}
.dsh-mcp-item-sub>.dsh-mcp-badge{border-color:transparent;background:transparent;padding-inline:0;color:var(--mcp-mut)}
.dsh-mcp-d-diag{display:flex;flex-direction:column;gap:8px}
.dsh-mcp-d-note{font-size:12px;line-height:18px;color:var(--mcp-mut)}
/* 空状态：图标方块 + 标题 + 一句说明，居中成块（原先是单行灰字，看不出「这里没有东西」
   和「这里加载失败」的区别）。 */
.dsh-mcp-d-empty{display:flex;flex:1;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:var(--mcp-mut);font-size:13px;gap:4px;padding:24px 16px}
.dsh-mcp-d-empty>.dsh-mcp-d-actions{margin-top:14px;justify-content:center}
.dsh-mcp-d-empty b{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-mcp-d-empty span{font-size:12px;line-height:18px;color:var(--mcp-mut);max-width:320px}
.dsh-mcp-d-empty::before{content:"";width:26px;height:26px;border-radius:var(--mcp-r-md);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-d-head{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
/* 详情里的 Tab 行复用作用域那套 .dsh-mcp-tab 原语，但**必须换行而不是横滚**。
   作用域条用「横滚 + ⋯ 弹层」是因为它的条目数不可控；详情页签固定三项、且窄屏下
   横滚条的滚动条是隐藏的——实测 390px 视口下 scrollWidth 431 > clientWidth 309，
   「诊断」会静默跑到屏幕外且没有任何提示。换行则三项永远都在。 */
.dsh-mcp-detail>.dsh-mcp-tabs{flex:none;gap:20px;flex-wrap:wrap;overflow:visible;border-bottom:1px solid var(--mcp-line);padding:0}
.dsh-mcp-detail>.dsh-mcp-tabs>.dsh-mcp-tab{border:0;border-bottom:2px solid transparent;border-radius:0;background:transparent;padding:8px 0 10px}
.dsh-mcp-detail>.dsh-mcp-tabs>.dsh-mcp-tab.sel{border-bottom-color:var(--mcp-info);background:transparent}
.dsh-mcp-d-name{font-size:19px;font-weight:700;line-height:1.28;letter-spacing:-.02em;color:var(--tb-ink);display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere}
.dsh-mcp-d-meta{display:flex;gap:6px;align-items:center;margin-top:8px;flex-wrap:wrap}
.dsh-mcp-d-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.dsh-mcp-d-scope-hint{font-size:12px;color:var(--tb-ink-2)}
.dsh-mcp-d-desc{margin:6px 0 0;font-size:12.5px;line-height:1.6;color:var(--tb-ink-2);max-width:72ch;max-height:3.2em;overflow:hidden}
.dsh-mcp-d-description{font-size:12.5px;line-height:1.65;color:var(--tb-ink-2);white-space:pre-wrap;overflow-wrap:anywhere}
.dsh-mcp-d-title{flex:1;min-width:0}
/* 详情内部分区不再套第二层重边框卡片：用干净的区块排版 + 细分割线，消除「框套框」玩具感。 */
.dsh-mcp-card{border:1px solid var(--tb-border-soft);border-radius:var(--mcp-r-md);padding:16px 18px;background:var(--tb-surface-2)}
.dsh-mcp-card h4{margin:0 0 12px;font-size:12px;font-weight:700;color:var(--tb-ink-3);letter-spacing:.05em;text-transform:uppercase;display:flex;align-items:center;gap:8px}
.dsh-mcp-card h4::after{content:"";flex:1;height:1px;background:var(--tb-border);margin-left:2px}
.dsh-mcp-kv{display:grid;grid-template-columns:minmax(104px,auto) minmax(0,1fr);gap:10px 18px;font-size:12.5px;line-height:1.55;word-break:break-all}
.dsh-mcp-kv>*{min-width:0}
.dsh-mcp-kv b{color:var(--mcp-mut);font-weight:500;white-space:normal;overflow-wrap:anywhere}
.dsh-mcp-tools{display:flex;flex-direction:column;gap:5px}
.dsh-mcp-tool{display:flex;gap:9px;padding:7px 9px;border-radius:var(--mcp-r-sm);background:var(--mcp-bg-1);border:1px solid transparent;transition:background .12s,border-color .12s}
.dsh-mcp-tool:hover{border-color:var(--mcp-line);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-tool-name{font-family:var(--mcp-mono);font-size:12px;color:var(--dsw-alias-brand-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46%}
.dsh-mcp-tool-desc{font-size:12px;color:var(--mcp-mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-empty-list{display:flex;align-items:center;justify-content:center;min-height:120px;padding:24px 16px;text-align:center;color:var(--mcp-mut);font-size:12px;line-height:1.65}
/* 遮罩与 DSH 原生弹窗对齐用 --dsw-alias-bg-mask-1（浅色 / 深色主题各自定义透明度），
   --dsw-alias-bg-overlay 在 DSH 里是无透明度的实色，直接拿来铺满全屏会变成不透明蒙版。
   这里只换遮罩背景，面板/对话框本身仍用各自的 --mcp-bg-*，不受影响。 */
.dsh-mcp-overlay{position:fixed;inset:0;background:var(--dsw-alias-bg-mask-1);display:flex;align-items:center;justify-content:center;z-index:200;padding:12px;animation:mcpFade .15s ease-out}
.dsh-mcp-whatsnew{box-sizing:border-box;width:min(500px,92vw);background:var(--tb-surface);color:var(--tb-ink);border:0;border-radius:var(--mcp-r-panel);padding:24px;box-shadow:var(--dsw-elevation-prominent);animation:mcpPop .2s cubic-bezier(.2,0,0,1)}
.dsh-mcp-whatsnew-head{display:flex;flex-direction:column;gap:4px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--tb-border-soft)}
.dsh-mcp-whatsnew-head b{font-size:16.5px;font-weight:700;letter-spacing:-.015em;color:var(--tb-ink)}
.dsh-mcp-whatsnew-head span{font-size:12.5px;color:var(--tb-ink-2)}
.dsh-mcp-whatsnew-body{display:flex;flex-direction:column;gap:12px;max-height:52vh;overflow-y:auto}
.dsh-mcp-whatsnew-entry{display:flex;flex-direction:column;gap:8px}
.dsh-mcp-whatsnew-ver{font-size:12px;font-weight:700;color:var(--tb-accent);letter-spacing:.03em}
.dsh-mcp-whatsnew-item{display:flex;gap:10px;font-size:13px;line-height:1.65;color:var(--tb-ink)}
.dsh-mcp-whatsnew-code{padding:1px 6px;border-radius:var(--mcp-r-xs);background:var(--tb-surface-2);border:1px solid var(--tb-border);font-family:var(--mcp-mono);font-size:12px;color:var(--tb-ink)}
.dsh-mcp-whatsnew-dot{flex:none;color:var(--tb-accent);font-weight:700}
.dsh-mcp-whatsnew-where{display:block;margin-top:4px;width:fit-content;padding:1px 8px;border-radius:999px;background:var(--tb-surface-2);border:1px solid var(--tb-border-soft);color:var(--tb-ink-2);font-size:12px;line-height:18px;white-space:nowrap;corner-shape:round}
.dsh-mcp-whatsnew-foot{display:flex;justify-content:flex-end;margin-top:18px;padding-top:14px;border-top:1px solid var(--tb-border-soft)}
.dsh-mcp-modal{box-sizing:border-box;display:flex;flex-direction:column;width:580px;max-width:92vw;max-height:88dvh;overflow:hidden;background:var(--tb-surface);color:var(--tb-ink);border:0;border-radius:var(--mcp-r-panel);padding:0;box-shadow:var(--dsw-elevation-prominent);animation:mcpPop .2s cubic-bezier(.2,0,0,1)}
.dsh-mcp-modal-head{display:flex;align-items:center;gap:12px;flex:none;padding:18px 22px 14px;border-bottom:1px solid var(--tb-border-soft);background:var(--tb-surface-2)}
.dsh-mcp-modal h3{flex:1;min-width:0;margin:0;font-size:15.5px;line-height:1.4;font-weight:700;letter-spacing:-.015em;color:var(--tb-ink);overflow-wrap:anywhere}
.dsh-mcp-modal-body{min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:18px 22px 20px}
.dsh-mcp-field{margin-bottom:14px}
.dsh-mcp-field>label{display:block;font-size:12px;color:var(--mcp-mut);margin-bottom:6px;font-weight:500}
/* Note: 布局与滚动边界见 .agents/notes/implemented/2026-11-05-extension-center-workbench.md；控制边界见 2026-11-04-compact-tool-preview.md
   -- 工具加载工作区 -----------------------------------------------------------
   这是一个工作台，不是设置卡片堆：顶部给上下文，正文给决策，底部给提交。
   颜色、几何和层级全部从 DSH 主题令牌来；平面分隔用发丝线，抬升表面才用阴影。 */
.dsh-mcp-tool-loading-page{display:flex;flex:1;min-height:0;flex-direction:column;overflow:hidden}
.dsh-mcp-tool-scroll{flex:1 1 auto;min-height:128px;overflow-y:auto;overflow-x:hidden;padding:0 2px 2px 0}
/* 固定区域：参数、概览、工具条不滚；只有工具列表滚。
   ⚠️ 它必须**可压缩**（flex-shrink:1）且自带滚动条：真机上它曾经是 flex:none，一有内容
   长高就把下面那个 flex:1 的滚动区挤成 0 高——工具列表从此滚不到（用户原话："挤压的下面
   都滚动不了"）。修"把长内容搬走"只解决了这一次，把不可压缩改成可压缩才解决这一类。 */
.dsh-mcp-tool-fixed{flex:0 0 auto;max-height:64%;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}
.dsh-mcp-tool-hero{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:0 0 10px}
.dsh-mcp-tool-hero-copy{min-width:0}
.dsh-mcp-tool-title{margin:0;font-size:16px;font-weight:650;line-height:1.3;letter-spacing:0}
/* 概览条：一排小胶囊。第一版是四张大卡，占掉首屏却只回答四个数；页面真正要回答的是
   “哪台服务器的哪些工具该常驻”，所以数字压成一行，把高度还给列表。 */
.dsh-mcp-tool-overview{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 2px}
.dsh-mcp-tool-stat{display:inline-flex;align-items:center;gap:6px;min-width:0;padding:4px 11px;border:1px solid var(--mcp-line);border-radius:999px;corner-shape:round;background:var(--mcp-well)}
.dsh-mcp-tool-stat-mark{width:7px;height:7px;flex:none;border-radius:50%;corner-shape:round;background:var(--mcp-mut)}
.dsh-mcp-tool-stat-mark.resident{background:var(--mcp-ok)}
.dsh-mcp-tool-stat-mark.deferred{background:var(--mcp-accent)}
.dsh-mcp-tool-stat-mark.protected{background:var(--mcp-warn)}
.dsh-mcp-tool-stat-value{font-size:13px;font-weight:680;line-height:1.1;font-variant-numeric:tabular-nums}
.dsh-mcp-tool-stat-copy{min-width:0;display:inline-flex;align-items:center;gap:5px}
.dsh-mcp-tool-stat-label{color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600;line-height:1.3;white-space:nowrap}
.dsh-mcp-tool-stat-note{display:none}
/* 搜索参数固定在顶部：它是 ToolSearch 的核心配置（一次返回几条、目录多大、已发现集能留多久），
   默认可见、不折叠。它管的是 tool_search 本身，不是“这个工具要不要常驻”。 */
.dsh-mcp-tool-params{padding:14px 16px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card);margin-bottom:4px}
.dsh-mcp-tool-params-title{margin:0 0 10px;font-size:13px;font-weight:650;line-height:1.35}
.dsh-mcp-tool-params-note{color:var(--mcp-mut);font-size:12px;line-height:1.4}
.dsh-mcp-tool-params-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;align-items:start}
/* 体检是一段要读的文字，不跟控件挤一格：单独占一行，用一条细分隔线跟控件区开。 */
.dsh-mcp-tool-facts{margin-top:14px;padding-top:10px;border-top:.5px solid var(--mcp-line);display:grid;gap:3px}
/* 参数一格：**标签在上、控件在下**（竖排保证标签永远单行不挤压）；
   三个参数平铺三列，保证卡片高度紧凑。 */
.dsh-mcp-tool-param{display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:0}
.dsh-mcp-tool-param-label{display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:100%;white-space:nowrap;color:var(--tb-ink);font-size:12px;font-weight:600;line-height:1.35;overflow:hidden;text-overflow:ellipsis}
.dsh-mcp-tool-param-inline{display:flex;align-items:center;gap:8px;width:100%;min-width:0}
.dsh-mcp-tool-param-inline input{flex:1 1 0;min-width:64px}
.dsh-mcp-tool-param input[type='number']{width:100%;min-width:0;box-sizing:border-box;padding:0 10px;height:32px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-md);background:var(--tb-surface-2);color:var(--tb-ink);font:inherit;font-size:12px;line-height:1.35;outline:none;font-variant-numeric:tabular-nums;transition:border-color .12s,box-shadow .12s,background .12s}
.dsh-mcp-tool-param input[type='number']:hover:not(:disabled){border-color:var(--tb-border-strong)}
.dsh-mcp-tool-param input[type='number']:focus{background:var(--tb-surface);border-color:var(--tb-accent);box-shadow:0 0 0 2px var(--tb-accent-ring)}
.dsh-mcp-tool-param input:disabled{opacity:.5;cursor:not-allowed}
.dsh-mcp-tool-param-saved{margin:8px 0 0;color:var(--mcp-ok);font-size:12px;line-height:1.4}
/* 工具条：搜索 + 分段筛选。筛选用与顶栏能力层同一形态的浅槽分段控件——
   「看到哪一面」在面板里已经长这样，工具页不再发明第二种筛选长相。 */
.dsh-mcp-tool-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 0 10px}
.dsh-mcp-tool-toolbar .dsh-mcp-search{flex:1;min-width:180px}
.dsh-mcp-tool-filters{display:flex;align-items:center;gap:8px;flex-wrap:wrap;flex:none}
.dsh-mcp-tool-filter-label{color:var(--mcp-mut);font-size:12px;font-weight:600}
.dsh-mcp-tool-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 2px 6px;border-bottom:.5px solid var(--mcp-line);margin-bottom:8px}
.dsh-mcp-tool-section-toggle{display:flex;align-items:center;gap:6px;min-width:0;border:0;background:transparent;color:inherit;font:inherit;padding:0;cursor:pointer}
.dsh-mcp-tool-section-toggle:hover h4{color:var(--mcp-accent)}
.dsh-mcp-tool-section-toggle h4{pointer-events:none}
.dsh-mcp-tool-section-head:first-child{padding-top:2px}
.dsh-mcp-tool-section-head h4{margin:0;font-size:12px;font-weight:650;line-height:1.35;letter-spacing:.1px}
.dsh-mcp-tool-banner{margin:8px 0 0;padding:7px 10px;border:.5px solid var(--dsw-alias-state-warn-primary);border-radius:var(--mcp-r-md);background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.5}
.dsh-mcp-tool-hint{color:var(--mcp-mut);font-size:12px;line-height:1.4;padding:0 0 6px}
.dsh-mcp-tool-filter{display:inline-flex;gap:2px;flex:none;padding:3px;border-radius:var(--mcp-r-lg);background:var(--mcp-well);border:.5px solid var(--mcp-line)}
.dsh-mcp-tool-filter button{display:inline-flex;align-items:center;gap:5px;border:0;border-radius:var(--mcp-r-md);background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.3;padding:5px 11px;cursor:pointer;white-space:nowrap}
.dsh-mcp-tool-filter button[aria-pressed='true']{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted);font-weight:650}
/* 卡片网格：每张卡自带边框与底色，行间不再用发丝线分隔——线上排名字曾是
   「密密麻麻一整片」观感的来源；卡片之间的 8px 空隙就是分组。 */
.dsh-mcp-tool-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
/* 组：一台服务器一张卡包住它的工具。组头常驻在滚动区顶部（sticky），滚到 700 行时
   仍能看见“这是哪台服务器 + 整台默认是什么”。 */
.dsh-mcp-tool-groups{display:flex;flex-direction:column;gap:10px}
.dsh-mcp-tool-group{border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card);overflow:clip}
.dsh-mcp-tool-group-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 14px;background:var(--tb-surface-2)}
.dsh-mcp-tool-group.open .dsh-mcp-tool-group-head{border-bottom:.5px solid var(--mcp-line)}
.dsh-mcp-tool-group-toggle{display:flex;align-items:center;gap:8px;flex:1;min-width:0;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;padding:0}
.dsh-mcp-tool-group-name{overflow:hidden;font-size:12px;font-weight:650;line-height:1.4;white-space:nowrap;text-overflow:ellipsis}
.dsh-mcp-tool-group-count{flex:none;padding:0 7px;border-radius:999px;corner-shape:round;background:var(--mcp-line);color:var(--mcp-mut);font-size:12px;font-weight:650;line-height:18px;font-variant-numeric:tabular-nums}
.dsh-mcp-tool-group-summary{min-width:0;overflow:hidden;color:var(--mcp-mut);font-size:12px;white-space:nowrap;text-overflow:ellipsis}
.dsh-mcp-tool-group-only{flex:none;border:0;background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.4;padding:2px 4px;cursor:pointer;white-space:nowrap}
.dsh-mcp-tool-group-default{flex:none;color:var(--mcp-mut);font-size:12px;line-height:1.4;white-space:nowrap}
.dsh-mcp-tool-group-only:hover{color:var(--mcp-accent)}
.dsh-mcp-tool-group .dsh-mcp-tool-list{padding:8px 10px 10px}
.dsh-mcp-tool-group .dsh-mcp-tool-row{content-visibility:auto;contain-intrinsic-size:auto 92px}
/* ── 自定义分组与批量（DESIGN §16/§18）──────────────────────────────── */
/* 复选框放进已有的一行（行头 / 组头），不新增行高；窄屏由组头的 flex-wrap 接手。 */
.dsh-mcp-tool-check{flex:none;width:14px;height:14px;margin:0;accent-color:var(--mcp-accent);cursor:pointer}
.dsh-mcp-tool-row.is-selected{border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent)}
/* 动作条固定在滚动区上方：长列表里选完半屏看不到动作条等于没有。 */
.dsh-mcp-tool-batch{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-2)}
.dsh-mcp-tool-batch-count{flex:none;color:var(--mcp-mut);font-size:12px;line-height:1.4;white-space:nowrap;font-variant-numeric:tabular-nums}
.dsh-mcp-tool-batch-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-left:auto}
.dsh-mcp-tool-join .dsh-mcp-select-btn{height:28px;padding:0 8px 0 10px;font-size:12px;border-radius:var(--mcp-r-md)}
/* "N 个在自定义分组里"：少了的工具要有去处，不能凭空消失。 */
.dsh-mcp-tool-group-moved{flex:none;color:var(--mcp-mut);font-size:12px;line-height:1.4;white-space:nowrap;border-bottom:1px dotted var(--mcp-line)}
.dsh-mcp-tool-empty{padding:8px 2px;color:var(--mcp-mut);font-size:12px;line-height:1.5}
.dsh-mcp-tool-section-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
@media (max-width:480px){
  .dsh-mcp-tool-batch-count{white-space:normal}
  .dsh-mcp-tool-batch-actions{margin-left:0;width:100%}
}
.dsh-mcp-tool-scope{display:flex;align-items:center;gap:8px;min-width:0;padding:0 0 8px}
.dsh-mcp-tool-scope-label{flex:none;color:var(--mcp-mut);font-size:12px;font-weight:600}
.dsh-mcp-tool-scope .dsh-mcp-tabs-wrap{flex:1;min-width:0}
.dsh-mcp-tool-focus{display:flex;align-items:center;gap:8px;margin:0 0 8px;padding:6px 10px;border:.5px solid var(--mcp-accent);border-radius:var(--mcp-r-md);background:var(--dsw-alias-interactive-bg-hover-accent);font-size:12px;line-height:1.4}
.dsh-mcp-tool-focus span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-tools-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
/* 行 = 卡片：第 1 行 名称+中文短名+ⓘ | 常驻/按需分段；第 2 行 说明（截断，全文在 title）。
   说明截断是有意的：这页的决定是「加载方式」，说明只是辨认工具用的线索，
   整段铺开会让 34 张卡高低不一、网格错位。 */
.dsh-mcp-tool-row{position:relative;display:flex;flex-direction:column;gap:5px;margin:0;padding:10px 12px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-1);transition:border-color .12s,background .12s}
.dsh-mcp-tool-row.is-changed{border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent)}
.dsh-mcp-tool-row.is-overridden{border-color:var(--dsw-alias-border-l3)}
.dsh-mcp-tool-head{display:flex;align-items:center;gap:8px;justify-content:space-between}
.dsh-mcp-tool-override{flex:none;padding:1px 6px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--mcp-accent);font-size:12px;font-weight:650;line-height:18px}
.dsh-mcp-tool-info{display:flex;align-items:center;gap:6px;min-width:0;flex:1}
.dsh-mcp-tool-row .dsh-mcp-tool-name{flex:0 1 auto;max-width:100%;min-width:0;overflow:hidden;color:var(--dsw-alias-label-primary);font-family:var(--mcp-mono);font-size:12px;font-weight:650;line-height:1.4;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-tool-alias{min-width:0;overflow:hidden;color:var(--mcp-mut);font-size:12px;line-height:1.4;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-tool-desc{display:-webkit-box;overflow:hidden;color:var(--mcp-mut);font-size:12px;line-height:1.45;-webkit-box-orient:vertical;-webkit-line-clamp:2}
/* 常驻/按需：行内的选择控件与工具条的筛选分段同形同尺寸，差别只在选中色——
   常驻读语义绿、按需读 accent，与概览条的两个圆点一一对应。 */
.dsh-mcp-tool-pick{display:inline-flex;gap:2px;flex:none;padding:2px;border-radius:var(--mcp-r-md);background:var(--mcp-well);border:.5px solid var(--mcp-line-soft)}
.dsh-mcp-tool-pick button{border:0;border-radius:var(--mcp-r-sm);background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.3;padding:4px 10px;cursor:pointer;white-space:nowrap}
.dsh-mcp-tool-pick button:disabled{opacity:.55;cursor:not-allowed}
.dsh-mcp-tool-pick button[aria-pressed='true']{font-weight:650}
.dsh-mcp-tool-pick button[aria-pressed='true'].is-resident{background:var(--dsw-alias-state-success-tertiary);color:var(--dsw-alias-state-success-primary)}
.dsh-mcp-tool-pick button[aria-pressed='true'].is-deferred{background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--mcp-accent)}
.dsh-mcp-tool-pick button[aria-pressed='true'].is-inherit{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-mcp-tool-pick button:focus-visible{outline:1px solid var(--mcp-accent);outline-offset:1px}
/* 保存栏常驻底栏：左边一句话说清「改了几个/改完何时生效」，右边放弃+保存。
   改动徽标与脏行卡片同色同圆点——底部 promised 的改动数与列表里高亮的卡互相对得上。 */
.dsh-mcp-tool-save{display:flex;align-items:center;gap:10px;flex:none;margin-top:2px;padding:10px 12px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-2)}
.dsh-mcp-tool-save-hint{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;font-size:12px;line-height:1.4;color:var(--mcp-mut)}
.dsh-mcp-tool-save-dirty{display:inline-flex;align-items:center;gap:5px;flex:none;padding:1.5px 8px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--mcp-accent);font-size:12px;font-weight:650;line-height:18px;font-variant-numeric:tabular-nums}
.dsh-mcp-tool-save-spacer{flex:1}
.dsh-mcp-tool-save-actions{display:flex;align-items:center;gap:8px;flex:none}
.dsh-mcp-tool-loading-page .dsh-mcp-d-err{margin:12px 0 0}
@media (hover:hover){
  .dsh-mcp-tool-filter button:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
  .dsh-mcp-tool-row:hover{border-color:var(--dsw-alias-border-l3)}
  .dsh-mcp-tool-row.is-changed:hover{border-color:var(--mcp-accent)}
  .dsh-mcp-tool-pick button:not([aria-pressed='true']):hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
}
/* 761–980px：两列会把 MCP 工具名压到只剩几个字（实测 800px 下 mcp__jsh...），
   而名字是找工具的唯一线索。这一档改成单列；真正的窄屏规则在 760px 下。 */
@media (max-width:980px){
  .dsh-mcp-tool-list{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:760px){
  .dsh-mcp-tool-hero{display:block;padding-bottom:8px}
  /* 窄屏：组头与工具行都改成“名字一行、控件下一行”。
     共享一行时 430px 下面包屑只剩 4 个字（实测 "chro..." / "mcp__js..."）——
     名字是找工具的唯一线索，宁可多一行也不能截。 */
  .dsh-mcp-tool-group-head{flex-wrap:wrap;row-gap:6px}
  .dsh-mcp-tool-group-toggle{flex:1 1 100%;flex-wrap:wrap;row-gap:4px}
  .dsh-mcp-tool-group-summary{flex-basis:100%;order:3}
  .dsh-mcp-tool-group-only{display:none}
  .dsh-mcp-tool-head{flex-wrap:wrap;row-gap:6px}
  .dsh-mcp-tool-info{flex-basis:100%}
  .dsh-mcp-tool-stat-value{font-size:12px}
  .dsh-mcp-tool-params-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .dsh-mcp-tool-param-label{font-size:12px}
  .dsh-mcp-tool-param:last-child{grid-column:1 / -1}
  .dsh-mcp-tool-toolbar{align-items:stretch;flex-direction:column}
  .dsh-mcp-tool-toolbar .dsh-mcp-search{width:100%}
  .dsh-mcp-tool-filter{width:100%;justify-content:space-between}
  .dsh-mcp-tool-filter button{flex:1;padding-inline:6px}
  .dsh-mcp-tool-list{grid-template-columns:minmax(0,1fr)}
  .dsh-mcp-tool-save{align-items:stretch;flex-direction:column;gap:8px}
  .dsh-mcp-tool-save-spacer{display:none}
  .dsh-mcp-tool-save-actions{justify-content:flex-end}
}
/* 参数说明标记（C2）：短标签旁挂一个「?」，悬停/聚焦展示完整说明。 */
.dsh-mcp-hint{display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;padding:0;margin-left:5px;flex:none;color:var(--tb-ink-3);vertical-align:middle;cursor:help;border-radius:50%;corner-shape:round;background:var(--tb-surface-2);border:1px solid var(--tb-border-soft);font:inherit;appearance:none;transition:color .12s,background .12s,border-color .12s}
.dsh-mcp-hint:hover,.dsh-mcp-hint:focus-visible{color:var(--tb-accent);background:var(--tb-accent-soft);border-color:var(--tb-accent-ring)}
.dsh-mcp-hint:focus-visible{outline:1px solid var(--tb-accent);outline-offset:1px}
.dsh-mcp-hint-popover{position:fixed;z-index:1200;box-sizing:border-box;max-width:min(280px,calc(100vw - 24px));padding:7px 9px;border:1px solid var(--tb-border-strong);border-radius:var(--mcp-r-md);background:var(--tb-surface);color:var(--tb-ink);box-shadow:var(--tb-shadow-card);font-size:12px;font-weight:400;line-height:1.45;white-space:normal;pointer-events:none}
/* 开关关掉时输入框置灰（disabled）：可见、不可改、不生效——不卸载，避免表单跳动。 */
.dsh-mcp-field input:disabled{opacity:.45;cursor:not-allowed}
.dsh-mcp-field input,.dsh-mcp-field textarea{width:100%;box-sizing:border-box;padding:0 11px;height:32px;border-radius:var(--mcp-r-md);border:1px solid var(--mcp-line);background:var(--mcp-bg-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;outline:none;transition:border-color .1s,box-shadow .1s}
.dsh-mcp-field .dsh-mcp-select{width:100%}
.dsh-mcp-field .dsh-mcp-select-btn{width:100%;height:32px;font-size:12.5px}
.dsh-mcp-field textarea{padding:8px 11px;height:auto;min-height:72px}
.dsh-mcp-field input::placeholder{color:var(--mcp-mut)}
.dsh-mcp-field input:focus,.dsh-mcp-field textarea:focus{border-color:var(--mcp-accent);box-shadow:0 0 0 2px var(--dsw-alias-interactive-bg-hover-accent)}
.dsh-mcp-radio-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.dsh-mcp-radio-row label{display:flex;align-items:center;gap:8px;margin:0;border:1px solid var(--tb-border);border-radius:var(--mcp-r-md);padding:9px 12px;background:var(--tb-surface);color:var(--tb-ink);cursor:pointer;font-size:12.5px;transition:border-color .12s,background .12s,box-shadow .12s}
.dsh-mcp-radio-row label:hover{border-color:var(--tb-border-strong);background:var(--tb-surface-2)}
.dsh-mcp-radio-row label.sel{border-color:var(--tb-accent);background:var(--tb-accent-soft);box-shadow:0 0 0 1px var(--tb-accent-ring)}
.dsh-mcp-radio-row input[type='radio']{width:15px;height:15px;flex:none;margin:0;padding:0;appearance:none;-webkit-appearance:none;border:1.5px solid var(--tb-border-strong);border-radius:50%;background:var(--tb-surface);position:relative;cursor:pointer;transition:border-color .12s,background .12s,box-shadow .12s;corner-shape:round}
.dsh-mcp-radio-row input[type='radio']:checked{border-color:var(--tb-accent);background:var(--tb-accent);box-shadow:inset 0 0 0 3px var(--tb-surface)}
.dsh-mcp-radio-row input[type='radio']:hover{border-color:var(--tb-accent)}
.dsh-mcp-radio-row input[type='radio']:focus-visible{outline:2px solid var(--tb-accent-ring);outline-offset:2px}
.dsh-mcp-kv-edit{display:grid;grid-template-columns:38% 1fr auto;gap:8px;margin-bottom:8px;align-items:center}
.dsh-mcp-kv-edit input{width:100%;min-width:0;box-sizing:border-box}
.dsh-mcp-input-action{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:start}.dsh-mcp-input-action textarea{min-width:0}.dsh-mcp-kv-row-actions{display:flex;gap:5px;align-items:center;height:34px}.dsh-mcp-inline-icon{box-sizing:border-box;width:34px!important;height:34px!important;padding:0!important;flex:none}
.dsh-mcp-kv-del{box-sizing:border-box;width:34px;height:34px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;flex:none}
.dsh-mcp-secret{display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%}.dsh-mcp-secret-value{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:pre-wrap;word-break:break-all}.dsh-mcp-secret-btn{width:24px;height:24px;flex:none;padding:0;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-sm);background:var(--dsw-alias-button-elevated-fill);color:var(--mcp-mut);cursor:pointer}.dsh-mcp-secret-btn:hover{color:var(--dsw-alias-label-primary);border-color:var(--mcp-accent)}.dsh-mcp-secret-list{display:flex;flex-direction:column;gap:5px;min-width:0}.dsh-mcp-secret-row{display:grid;grid-template-columns:minmax(0,40%) minmax(0,1fr);gap:8px;align-items:center;min-width:0}.dsh-mcp-secret-row b{min-width:0;overflow-wrap:anywhere}.dsh-mcp-log{margin-top:10px;padding:9px 11px;border-left:3px solid var(--mcp-err);background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--mcp-err);font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word}.dsh-mcp-log.warn{border-left-color:var(--mcp-warn);color:var(--mcp-warn);background:var(--dsw-alias-state-warn-tertiary)}
.dsh-mcp-kv-add{display:flex;justify-content:flex-end;margin-top:2px}
.dsh-mcp-kv-del{border:1px solid var(--mcp-line);background:var(--dsw-alias-button-elevated-fill);color:var(--mcp-mut);cursor:pointer;font-size:14px;padding:3px 9px;border-radius:var(--mcp-r-sm);line-height:18px;transition:color .12s,background .12s,border-color .12s}
.dsh-mcp-kv-del:hover{color:var(--mcp-err);background:var(--dsw-alias-interactive-bg-hover-danger);border-color:var(--dsw-alias-state-error-primary)}
.dsh-mcp-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin:0;padding:14px 20px;flex:none;border-top:1px solid var(--mcp-line);background:var(--mcp-bg-2);flex-wrap:wrap}
.dsh-mcp-advanced{margin-top:14px}.dsh-mcp-check{display:flex!important;align-items:center;gap:8px;margin:9px 0!important;color:var(--dsw-alias-label-primary)!important}.dsh-mcp-check input{width:auto!important}.dsh-mcp-number-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.dsh-mcp-number-grid .dsh-mcp-field{margin-bottom:0}.dsh-mcp-import-preview{font-size:12px;line-height:1.6;color:var(--mcp-mut);white-space:pre-wrap}.dsh-mcp-import-json{min-height:220px;resize:vertical;font-family:var(--mcp-mono)!important}
.dsh-mcp-check-list{display:flex;flex-direction:column;gap:3px;max-height:180px;overflow-y:auto;padding:3px;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-1)}
.dsh-mcp-check-row{display:flex;align-items:center;gap:8px;padding:5px 7px;border-radius:var(--mcp-r-sm);font-size:12px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dsh-mcp-check-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-check-row input{width:auto;flex:none;margin:0}
.dsh-mcp-check-name{font-weight:600;overflow-wrap:anywhere}
.dsh-mcp-check-meta{margin-left:auto;flex:none;font-size:12px;color:var(--mcp-mut)}
.dsh-mcp-check-toolbar{display:flex;align-items:center;gap:8px;margin:0 0 6px;font-size:12px;color:var(--mcp-mut)}
.dsh-mcp-copy-target{width:100%}
.dsh-mcp-copy-target .dsh-mcp-select-btn{width:100%;height:34px;font-size:12.5px}
.dsh-mcp-source-box{margin:0 0 14px;flex:none}.dsh-mcp-source-list{display:flex;flex-direction:column;gap:6px;max-height:186px;overflow-y:auto;margin-top:7px}.dsh-mcp-source-row{box-sizing:border-box;display:flex;flex-direction:column;gap:3px;width:100%;padding:8px 10px;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:1.45;text-align:left;cursor:pointer;transition:border-color .12s,background .12s}.dsh-mcp-source-row:hover:not(:disabled){border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-interactive-bg-hover)}.dsh-mcp-source-row.sel{border-color:var(--mcp-accent);background:var(--mcp-bg-2)}.dsh-mcp-source-row:disabled{cursor:default;opacity:.7}.dsh-mcp-source-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}.dsh-mcp-source-name{font-weight:600}.dsh-mcp-source-path{font-family:var(--mcp-mono);font-size:12px;color:var(--dsw-alias-brand-text);overflow-wrap:anywhere}.dsh-mcp-source-detail{font-size:12px;color:var(--mcp-mut);overflow-wrap:anywhere}.dsh-mcp-source-note{font-size:12px;color:var(--mcp-mut)}.dsh-mcp-source-warn{font-size:12px;color:var(--mcp-warn)}
.dsh-mcp-toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:var(--dsw-alias-toast-bg);backdrop-filter:blur(10px);border:0;color:var(--dsw-alias-label-primary);padding:10px 18px;border-radius:var(--mcp-r-lg);font-size:12.5px;z-index:300;box-shadow:var(--dsw-shadow-lv3);max-width:70vw;animation:mcpPop .16s ease-out}
.dsh-mcp-toast.err{border:1px solid var(--dsw-alias-state-error-primary)}
.dsh-mcp-toast.ok{border:1px solid var(--dsw-alias-state-success-primary)}
.dsh-mcp-toggle{position:relative;width:34px;height:19px;box-sizing:border-box;border-radius:999px;border:0;cursor:pointer;background:var(--dsw-alias-border-l3);transition:background .18s,border-color .18s;flex:none;box-shadow:none;corner-shape:round}
.dsh-mcp-toggle[aria-checked='true']{background:var(--mcp-accent);border-color:transparent}
.dsh-mcp-toggle:disabled{opacity:.65;cursor:not-allowed}
.dsh-mcp-toggle::after{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:var(--dsw-alias-switch-thumb);transition:left .18s,background .18s;box-shadow:none;corner-shape:round}
.dsh-mcp-toggle[aria-checked='true']::after{left:17px;background:var(--dsw-alias-label-primary-foreground)}
.dsh-mcp-d-err{font-size:12.5px;color:var(--mcp-err);margin-top:8px;white-space:pre-wrap}
/* 悬浮按钮：外框尺寸必须恰好是 JS 里 FAB_SIZE 的值（拖拽边界与默认位置按它算，
   client.js 的 clampFabPos/defaultFabPos）。border-box 让这个等式不受边框影响——
   之前是 1px 边框 + content-box，渲染出 52px 而 JS 按 50px 夹取，右/下边缘会差 2px；
   现在去掉边框（抬升表面改成 elevation 阴影）+ border-box，两边一致且不会再漂。 */
/* 浮动按钮：48px 圆角矩形，圆角跟随主题，hover 用 translateY(-2px) + elevation 加深，
   不再 scale(1.05)。原 50px 正圆 + scale 放大像「游戏按钮」，与面板气质不符。 */
.dsh-mcp-fab{position:fixed;right:22px;bottom:22px;box-sizing:border-box;width:48px;height:48px;border-radius:var(--mcp-r-lg);border:0;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-inverted);cursor:grab;user-select:none;display:flex;align-items:center;justify-content:center;box-shadow:var(--dsw-elevation-panel);z-index:190;touch-action:none;transition:transform .15s cubic-bezier(.2,0,0,1),background .15s,box-shadow .15s;pointer-events:auto}
.dsh-mcp-fab:hover{transform:translateY(-2px);background:var(--dsw-alias-button-primary-hover);box-shadow:var(--dsw-elevation-prominent)}
.dsh-mcp-fab:active{transform:translateY(0)}
.dsh-mcp-fab svg{width:20px;height:20px}
.dsh-mcp-panel-overlay{position:fixed;inset:0;background:var(--dsw-alias-bg-mask-1);display:flex;align-items:center;justify-content:center;z-index:180;padding:20px;pointer-events:auto;animation:mcpFade .14s ease-out}
.dsh-mcp-panel{box-sizing:border-box;width:min(1340px,95vw);height:min(900px,91vh);background:var(--tb-canvas);border:0;border-radius:var(--mcp-r-panel);box-shadow:var(--dsw-elevation-prominent);display:flex;flex-direction:column;overflow:hidden;animation:mcpPop .2s cubic-bezier(.2,0,0,1)}
.dsh-mcp-panel:focus{outline:none}
.dsh-mcp-modal:focus{outline:none}
.dsh-mcp-panel .dsh-mcp-wrap{height:100%;min-height:0;padding:0}
.dsh-mcp-filters{flex:none;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;align-items:center}
/* 控件收起、只剩一键动作时（项目作用域条目 ≤6）：单列 + 靠右，与有 select 时按钮的位置一致。 */
.dsh-mcp-filters.bare{grid-template-columns:auto;justify-content:end}
/* 「全部延迟」主按钮：放在过滤器行右侧（原本大片空白），必须是列表第一屏就可见的——
   曾经它在底栏，服务器一多就滚出视野，用户根本找不到这个功能。 */
.dsh-mcp-filters>.dsh-mcp-defer-all{grid-column:1 / -1;justify-self:end}
/* 「全部延迟」：**强调描边**而不是实心填色。
   它原来是实心品牌色，与顶栏「新增 MCP」、详情页「启用/停用」抢同一个主视觉权重——
   一屏里三个实心主按钮，读者反而不知道哪个是这一步该做的。操作没变，只是不再抢焦点；
   悬停时才填一层浅品牌底，点击反馈仍然明确。 */
.dsh-mcp-defer-all{display:inline-flex;align-items:center;gap:5px;padding:0 11px;height:32px;border-radius:var(--mcp-r-sm);border:1px solid var(--mcp-accent);background:transparent;color:var(--mcp-accent);font:inherit;font-size:12px;font-weight:600;white-space:nowrap;cursor:pointer;transition:background .12s,opacity .1s}
.dsh-mcp-defer-all:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-accent)}
.dsh-mcp-defer-all:disabled{opacity:.45;cursor:not-allowed}
.dsh-mcp-defer-all svg{width:12px;height:12px;flex:none}
.dsh-mcp-filters .dsh-mcp-select{width:100%}
.dsh-mcp-filters .dsh-mcp-select-btn{height:32px;padding:0 8px 0 10px;font-size:12px;border-radius:var(--mcp-r-md);background:var(--tb-surface-2);box-shadow:none}
.dsh-mcp-filters .dsh-mcp-select-btn:hover:not(:disabled){background:var(--tb-surface)}
.dsh-mcp-tool{flex-direction:column;padding:0;gap:0}
.dsh-mcp-tool-head{display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:var(--mcp-r-sm)}
.dsh-mcp-tool-head.interactive{cursor:pointer}
.dsh-mcp-tool-head.interactive:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-tool-head.interactive:focus-visible{outline:1px solid var(--mcp-accent);outline-offset:-1px}
.dsh-mcp-tool-body{padding:2px 9px 10px;display:flex;flex-direction:column;gap:8px}
.dsh-mcp-params{display:flex;flex-direction:column;gap:6px}
.dsh-mcp-param{border:1px solid var(--mcp-line);border-radius:var(--mcp-r-md);padding:7px 9px;background:var(--mcp-bg-1)}
.dsh-mcp-param-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.dsh-mcp-param-name{font-family:var(--mcp-mono);font-size:12px;color:var(--dsw-alias-brand-text);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.dsh-mcp-param-type{font-size:12px;color:var(--mcp-mut);border:1px solid var(--mcp-line);border-radius:var(--mcp-r-xs);padding:1px 5px;font-family:var(--mcp-mono);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60%}
.dsh-mcp-req{font-size:12px;color:var(--dsw-alias-state-warn-primary);border:1px solid var(--dsw-alias-state-warn-primary);border-radius:var(--mcp-r-xs);padding:1px 5px}
.dsh-mcp-opt{font-size:12px;color:var(--mcp-mut);border:1px solid var(--mcp-line);border-radius:var(--mcp-r-xs);padding:1px 5px}
.dsh-mcp-param-desc{font-size:12px;color:var(--mcp-mut);margin-top:4px;line-height:1.5;white-space:normal;word-break:break-word}
.dsh-mcp-param-enum{font-size:12px;color:var(--mcp-mut);margin-top:3px;font-family:var(--mcp-mono);word-break:break-all}
.dsh-mcp-tool-rawbtn{align-self:flex-start;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-sm);background:var(--dsw-alias-button-elevated-fill);color:var(--mcp-mut);font-size:12px;padding:4px 9px;cursor:pointer;transition:color .12s,border-color .12s}
.dsh-mcp-tool-rawbtn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l3)}
.dsh-mcp-json{font-family:var(--mcp-mono);font-size:12px;line-height:1.5;background:var(--mcp-bg-1);border:1px solid var(--mcp-line);border-radius:var(--mcp-r-lg);padding:9px;overflow:auto;white-space:pre;max-height:260px;color:var(--dsw-alias-label-primary);margin:0}
/* ── 发现市场（两个能力面共用的**内联**视图）─────────────────────────────
   曾经它是 .dsh-mcp-modal.dsh-mcp-market——一个 1080×820 的浮层；而技能面的市场是内联的。
   于是同一个「发现市场」在两个能力面里是两种形态：MCP 面按「市场」弹窗、技能面按「市场」换页。
   现在两边都是内联视图，共用下面这批原语（.dsh-mcp-chips / .dsh-mcp-grid / .dsh-mcp-mcard）。
   卡片类名故意**不叫** .dsh-mcp-card：那个名字已经被详情里的内容卡占了，而这里的一条
   display:flex 曾经把 .dsh-mcp-pane-off 压掉（三个页签同时显示，真机事故）。 */
.dsh-mcp-market-view{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding-right:2px}
/* 工具栏（来源切换 + 搜索 + 分类药丸）钉在滚动区顶部。
   为什么需要它：滚动盒是 .dsh-mcp-market-view 本身，而工具栏是它的子节点，所以默认会跟着滚走
   （纯 MCP 那版把滚动放在 .dsh-mcp-market-grid 上、工具栏留在外面，因此天然固定；改成内联市场
   视图 + 多 section 之后滚动盒上提了一层，工具栏就掉进了滚动区）。
   三个要点缺一不可：① 必须把「head + 两个来源各自的分类药丸行」**包成一个容器**再 sticky——
   分类药丸是 .dsh-mcp-market-head 的兄弟节点，只钉 head 的话药丸仍会从下面滑过去；
   ② 必须给不透明背景，否则卡片会从工具栏下面透出来；③ top:0 相对滚动容器的 padding 盒，
   本容器的 padding 只有右侧 2px，所以 0 就对。 */
.dsh-mcp-market-toolbar{position:sticky;top:0;z-index:2;flex:none;display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card)}
.dsh-mcp-market-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:none}
/* 右侧一组：搜索 + 「安装到」。原型是同一条横排（药丸 | 搜索 | 安装到），这里靠
   flex-wrap 实现——分类药丸会先占满一行，工具组整块换到下一行，窄屏也不会把选择器压扁。 */
.dsh-mcp-market-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:1 1 260px;min-width:0}
.dsh-mcp-market-tools .dsh-mcp-search{flex:1 1 auto;min-width:160px}
/* 「安装到」：市场模式下唯一的作用域入口。刻意做成带文字的标签 + 原生 select
   （而不是又一个图标按钮）——「装到哪」是**有后果**的选择，不能只用一个图标暗示。 */
.dsh-mcp-market-scope{display:inline-flex;align-items:center;gap:6px;flex:none;white-space:nowrap;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dsh-mcp-market-scope .dsh-mcp-select{max-width:220px}
.dsh-mcp-market-scope .dsh-mcp-select-btn{height:30px;padding:0 8px 0 10px;font-size:12px}
.dsh-mcp-market-head .dsh-mcp-search{flex:1 1 180px;min-width:0}
.dsh-mcp-market-section{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;flex:none}
.dsh-mcp-market-section b{font-size:13px;font-weight:650}
.dsh-mcp-market-section span{font-size:12px;color:var(--dsw-alias-label-tertiary)}
/* 分类药丸：**换行**，不横滚。
   横滚 + 隐藏滚动条 = 最后一个药丸被裁掉一半，而且没有任何线索说明它还能滚
   （真机上就是「文件与…」被切在右边缘，用户第一反应是「没处理好」——对）。
   三条药丸行各有各的出口，但都必须有一个可见的出口：详情页签换行、作用域条
   「横滚 + ⋯N 弹层」、分类药丸条目数固定且有限（十来个）所以直接换行。
   ⚠️ 别在这条上加 overflow-x:auto——那正是把出口藏起来的写法。 */
.dsh-mcp-chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-width:0;padding:1px 0}
/* 药丸行吃掉搜索框剩下的宽度；搜索框自身有 min-width，窄屏下会整块换到下一行。 */
.dsh-mcp-market-head .dsh-mcp-chips{flex:1 1 auto}
.dsh-mcp-chip{display:inline-flex;align-items:center;gap:5px;flex:none;padding:5px 11px;border-radius:999px;corner-shape:round;border:1px solid var(--mcp-line);background:var(--mcp-bg-1);color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.5;white-space:nowrap;cursor:pointer;transition:background .13s,border-color .13s,color .13s}
.dsh-mcp-chip:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}
/* 不可用的来源（宿主没提供那个接口）：明确变灰且不接受点击，而不是给一个点开就报错的入口。 */
.dsh-mcp-chip:disabled{opacity:.45;cursor:not-allowed;text-decoration:line-through}
.dsh-mcp-chip:disabled:hover{background:var(--mcp-bg-1);border-color:var(--mcp-line)}
.dsh-mcp-chip.sel{color:var(--dsw-alias-label-primary);border-color:var(--mcp-info);background:color-mix(in srgb,var(--mcp-info) 12%,transparent);font-weight:600}
.dsh-mcp-chip-count{font-size:12px;padding:0 5px;border-radius:999px;corner-shape:round;background:var(--mcp-line-soft);color:var(--mcp-mut);line-height:18px}
.dsh-mcp-chip.sel .dsh-mcp-chip-count{background:var(--dsw-alias-state-business-tertiary);color:var(--mcp-info)}
.dsh-mcp-market-filters{display:flex;align-items:center;gap:10px;flex-wrap:wrap;flex:none;font-size:12px;color:var(--mcp-mut)}
.dsh-mcp-market-filters .dsh-mcp-select-btn{height:28px;padding:0 8px 0 10px;font-size:12px}
.dsh-mcp-market-filters label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.dsh-mcp-market-sort{display:inline-flex;align-items:center;gap:6px;color:var(--tb-ink-2);font-size:12px}
.dsh-mcp-market-filters input[type='checkbox']{width:14px;height:14px;margin:0;accent-color:var(--mcp-accent);cursor:pointer}
/* grid-auto-rows:1fr 让所有隐式行等高，否则行高 = 该行最高那张卡，跨行看就是「大小不一」。
   必须与 .dsh-mcp-mcard-desc 的截断一起用：不截断时最矮的卡会留出大片空白。 */
.dsh-mcp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(290px,100%),1fr));gap:14px;align-content:start}
.dsh-mcp-mcard{min-width:0;flex:none;box-sizing:border-box;display:flex;flex-direction:column;gap:9px;padding:15px 16px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card);transition:border-color .16s,box-shadow .16s,transform .16s}
.dsh-mcp-mcard:hover{border-color:var(--tb-border-strong);box-shadow:var(--tb-shadow-card-hover);transform:translateY(-1px)}
.dsh-mcp-mcard.installed{border-color:color-mix(in srgb,var(--tb-ok) 55%,var(--tb-border))}
.dsh-mcp-mcard-top{display:flex;align-items:flex-start;gap:11px}
.dsh-mcp-mcard-icon{width:36px;height:36px;flex:none;border-radius:var(--mcp-r-md);background:var(--tb-surface-2);color:var(--tb-ink-2);display:flex;align-items:center;justify-content:center;border:1px solid var(--tb-border-soft);box-shadow:var(--tb-specular)}
.dsh-mcp-mcard-icon.tone-info{background:var(--tb-accent-soft);color:var(--tb-accent);border-color:var(--tb-accent-ring)}
.dsh-mcp-mcard-icon.tone-ok{background:var(--tb-ok-soft);color:var(--tb-ok);border-color:color-mix(in srgb,var(--tb-ok) 32%,transparent)}
.dsh-mcp-mcard-icon.tone-warn{background:var(--tb-warn-soft);color:var(--tb-warn);border-color:color-mix(in srgb,var(--tb-warn) 32%,transparent)}
.dsh-mcp-mcard-icon.tone-accent{background:var(--tb-accent-soft);color:var(--tb-accent);border-color:var(--tb-accent-ring)}
.dsh-mcp-mcard-icon.tone-violet{background:var(--tb-violet-soft);color:var(--tb-violet);border-color:color-mix(in srgb,var(--tb-violet) 32%,transparent)}
.dsh-mcp-mcard-icon.tone-neutral{background:var(--tb-surface-2);color:var(--tb-ink-2);border-color:var(--tb-border-soft)}
.dsh-mcp-mcard-main{flex:1;min-width:0}
.dsh-mcp-mcard-name{font-size:14px;font-weight:650;letter-spacing:-.01em;line-height:1.35;color:var(--tb-ink);overflow-wrap:anywhere}
.dsh-mcp-mcard-meta{font-size:12px;color:var(--dsw-alias-label-tertiary);margin-top:2px;display:flex;align-items:center;gap:5px;flex-wrap:wrap}
/* 截断到 3 行（上游 summary 长度不受控，几千像素高的行就是这么来的）。
   ⚠️ **这里不能用 -webkit-line-clamp**：本元素是 .dsh-mcp-mcard（display:flex）的 flex item，
   Chrome 会把 flex item 上的 display:-webkit-box 块化成 flow-root，line-clamp 随之完全失效
   ——真机实测：源码写着 display:-webkit-box / line-clamp:3，computed display 却是 flow-root，
   长描述仍是 148px 高、一行没截。所以改用不依赖 display 的「行高 × 行数」截法：
   line-height 1.55 与 font-size 12px 都写在同一规则上，故 1.55em 就是一行，×3 恰好三行。
   全文出口由调用点的 title 提供，不能只截不留路。
   ⚠️ 本段在 MCP_CSS 这个**模板字符串**里：注释里不得出现反引号（会直接把字符串截断，
   详见本文件上方那条同类记录），类名与属性一律不加引号。 */
.dsh-mcp-mcard-desc{font-size:12px;line-height:1.5;color:var(--mcp-mut);flex:0 0 auto;max-height:calc(1.5em * 2);overflow:hidden}
.dsh-mcp-mcard-tags{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.dsh-mcp-mcard-access{font-size:12px;color:var(--mcp-mut);line-height:1.45;max-height:calc(1.45em * 2);overflow:hidden;overflow-wrap:anywhere}
.dsh-mcp-mcard-note{font-size:12px;line-height:1.45;color:var(--mcp-warn);overflow-wrap:anywhere}
.dsh-mcp-mcard-vars{display:flex;flex-direction:column;gap:2px;font-size:12px;line-height:1.45;color:var(--dsw-alias-brand-text);overflow-wrap:anywhere}
.dsh-mcp-mcard-foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid var(--mcp-line-soft);padding-top:9px}
.dsh-mcp-mcard-stat{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.dsh-mcp-mcard-stat.err{color:var(--mcp-err)}
.dsh-mcp-mcard-actions{display:flex;gap:7px;align-items:center;flex:none}
.dsh-mcp-market-empty{grid-column:1 / -1;padding:40px 20px;text-align:center;color:var(--mcp-mut);font-size:13px}
@keyframes mcpPop{from{opacity:0;transform:scale(.98) translateY(4px)}to{opacity:1;transform:scale(1) translateY(0)}}
@keyframes mcpFade{from{opacity:0}to{opacity:1}}
.dsh-mcp-tabs-wrap{position:relative;flex:none;min-width:0}.dsh-mcp-tabs{display:flex;gap:6px;align-items:center;overflow-x:auto;scrollbar-width:none;padding:2px 0}.dsh-mcp-tabs::-webkit-scrollbar{display:none}.dsh-mcp-tab{display:inline-flex;align-items:center;gap:6px;padding:4px 11px;border-radius:999px;corner-shape:round;border:1px solid var(--mcp-line);background:var(--mcp-bg-1);color:var(--mcp-mut);font-size:12px;cursor:pointer;flex:none;white-space:nowrap;transition:background .13s,border-color .13s,color .13s;line-height:1.4}.dsh-mcp-tab:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}.dsh-mcp-tab.sel{color:var(--dsw-alias-label-primary);border-color:var(--mcp-info);background:color-mix(in srgb,var(--mcp-info) 12%,transparent);font-weight:600}.dsh-mcp-tab-count{font-size:12px;font-weight:500;padding:0 6px;border-radius:999px;background:var(--mcp-line);color:var(--mcp-mut);line-height:18px;corner-shape:round}.dsh-mcp-tab.more.open{color:var(--dsw-alias-label-primary);border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent)}.dsh-mcp-tab-pop{position:absolute;top:calc(100% + 5px);right:0;z-index:60;background:var(--mcp-bg-2);border:0;border-radius:var(--mcp-r-lg);box-shadow:var(--dsw-elevation-panel);padding:6px;display:flex;flex-direction:column;gap:2px;min-width:170px}
/* 弹层里的行复用 .dsh-mcp-tab，但它自带 padding+border 且是 content-box：width:100%
   会把内边距和边框再加一遍，整行比弹层宽出一圈而溢出（与下面 .dsh-mcp-entry-item 同一个坑）。 */
.dsh-mcp-tab-pop .dsh-mcp-tab{box-sizing:border-box;width:100%}.dsh-mcp-entry{position:relative;display:inline-flex}.dsh-mcp-entry-pop{left:auto;right:0;min-width:196px}
/* 菜单行不复用 .dsh-mcp-tab：那是标签 chip（content-box + 自带 padding/border），配上 width:100%
   会把内边距和边框再加一遍，整行比弹层宽出一圈而溢出。行自己的盒模型必须 border-box。 */
.dsh-mcp-entry-item{box-sizing:border-box;display:flex;align-items:center;width:100%;padding:7px 10px;border:1px solid transparent;border-radius:var(--mcp-r-sm);background:transparent;color:var(--mcp-mut);font-family:inherit;font-size:12px;line-height:1.4;text-align:left;white-space:nowrap;cursor:pointer;transition:background .13s,border-color .13s,color .13s}
.dsh-mcp-entry-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-entry-item.sel{border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary);font-weight:600}.dsh-mcp-ws-body{width:308px;min-width:256px;min-height:0;display:flex;flex-direction:column;gap:10px;overflow:hidden}.dsh-mcp-section{display:flex;flex-direction:column;gap:8px;min-height:0;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-lg);background:var(--mcp-surface);padding:12px;overflow:hidden}.dsh-mcp-section.local{flex:1 1 auto;min-height:124px;max-height:none;border-color:var(--mcp-line)}.dsh-mcp-section-actions{display:flex;justify-content:flex-end;gap:4px;flex:none}.dsh-mcp-global-list{flex:1;display:flex;flex-direction:column;gap:3px;overflow-y:auto;min-height:52px;margin:0 -4px;padding:0 4px}
.dsh-mcp-item.muted{opacity:.52}
.dsh-mcp-item.muted:hover{opacity:.85}
.dsh-mcp-global-search{position:relative;flex:none}
.dsh-mcp-global-search svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);opacity:.5}
.dsh-mcp-global-search input{width:100%;box-sizing:border-box;padding:7px 10px 7px 30px;border-radius:var(--mcp-r-sm);border:1px solid var(--mcp-line);background:var(--mcp-bg-1);color:var(--dsw-alias-label-primary);font-size:12px;outline:none;transition:border-color .15s}
.dsh-mcp-global-search input::placeholder{color:var(--mcp-mut)}
/* 项目 / 全局共享是来源导航，和右侧概览 / 工具页签使用同一条下划线语言。 */
.dsh-mcp-source-tabs{display:flex;gap:14px;flex:none;border-bottom:1px solid var(--mcp-line)}
.dsh-mcp-source-tabs button{display:flex;align-items:center;gap:6px;flex:1;justify-content:center;padding:6px 0 10px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;cursor:pointer}
.dsh-mcp-source-tabs button[aria-selected='true']{color:var(--dsw-alias-label-primary);font-weight:600;border-bottom-color:var(--mcp-info)}
.dsh-mcp-source-tabs button span{font-size:12px;color:var(--mcp-mut);font-variant-numeric:tabular-nums}
.dsh-mcp-source-tabs button:focus-visible{outline:1px solid var(--mcp-accent);outline-offset:-2px}
/* 折叠指示器：一个图标、一个方向。
   曾经三处各写一套（列表里的三角字符、组头的常驻三角 + CSS 旋转、诊断组头的感叹号），
   同一个「可展开」长得不一样不好认。收起态统一转 -90°。 */
.dsh-mcp-caret{display:inline-flex;align-items:center;justify-content:center;flex:none;width:14px;color:var(--mcp-mut);transition:transform .12s}
.dsh-mcp-caret.closed{transform:rotate(-90deg)}
.dsh-mcp-eye{box-sizing:border-box;width:30px;height:26px;flex:none;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--mcp-line);border-radius:var(--mcp-r-sm);background:var(--dsw-alias-button-elevated-fill);color:var(--mcp-mut);cursor:pointer;transition:color .12s,border-color .12s,background .12s}
.dsh-mcp-eye:hover{color:var(--dsw-alias-label-primary);border-color:var(--mcp-accent)}
.dsh-mcp-eye.off{color:var(--mcp-err);border-color:var(--mcp-err);background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-mcp-eye:disabled{opacity:.5;cursor:not-allowed}
/* ── 通知条（让位 / 降级 / 更新 / 读取失败）──────────────────────────────
   统一成一张三色卡片：中性（无色调）| warn | err | info。进 wrap 的纵向流、
   不挤头部，所以 Tab 行的位置不会因为「有没有通知」而上下跳。
   位置放在 head 之后、第二行之前：先说明状态，再给操作。 */
.dsh-mcp-notice{display:flex;align-items:flex-start;gap:10px;flex:none;padding:10px 12px;border-radius:var(--mcp-r-lg);border:1px solid var(--mcp-line);background:var(--mcp-bg-1);color:var(--dsw-alias-label-primary);font-family:var(--dsw-font-family,inherit);font-size:12px}
.dsh-mcp-notice>svg{flex:none;margin-top:1px}
.dsh-mcp-notice-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.dsh-mcp-notice-body b{font-size:12.5px}
.dsh-mcp-notice-body span{color:var(--mcp-mut);line-height:18px;overflow-wrap:anywhere}
.dsh-mcp-notice.warn{border-color:var(--mcp-warn);background:var(--dsw-alias-state-warn-tertiary)}
.dsh-mcp-notice.warn>svg{color:var(--mcp-warn)}
.dsh-mcp-notice.err{border-color:var(--mcp-err);background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-mcp-notice.err>svg{color:var(--mcp-err)}
.dsh-mcp-notice.info{border-color:var(--mcp-info);background:var(--dsw-alias-state-business-tertiary)}
.dsh-mcp-notice.info>svg{color:var(--mcp-info)}
.dsh-mcp-notice-actions{display:flex;gap:6px;flex:none;align-items:center}
/* 让位提示不在面板里（它渲染在入口被占的位置），所以要自带定位与抬升。 */
.dsh-mcp-notice-dock{max-width:520px;margin:14px;box-shadow:var(--dsw-elevation-panel)}
/* 一键升级按钮：与 .dsh-mcp-btn.primary 同令牌，但更小——它长在提示条里，不该抢面板主操作的视觉权重。 */
/* 左侧栏底部入口（sidebar.footer.action）：与 DSH 侧栏底部其它控件同规格——
   展开态是 42px 行（图标 + 文字），收起轨道是 36px 圆钮（仅图标）。 */
.dsh-mcp-footer-action{display:inline-flex;align-items:center;gap:8px;width:100%;height:42px;box-sizing:border-box;margin:0 -2px;padding:0 10px 0 8px;border:none;border-radius:var(--mcp-r-md);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;cursor:pointer;transition:background .15s}
.dsh-mcp-footer-action:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-footer-action:active{background:var(--dsw-alias-interactive-bg-active)}
.dsh-mcp-footer-action.rail{justify-content:center;gap:0;width:36px;height:36px;margin:0;padding:0;border-radius:50%;corner-shape:round}
.dsh-mcp-footer-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* 响应式覆盖必须位于全部基础规则之后：同特异性下后出现者胜出。 */
@media (max-width:760px){.dsh-mcp-panel-overlay{padding:10px}.dsh-mcp-panel{max-width:none;width:100%;height:calc(100dvh - 20px);border-radius:var(--mcp-r-panel)}.dsh-mcp-panel .dsh-mcp-wrap{padding:0}.dsh-mcp-stage{padding:12px;gap:10px}.dsh-mcp-head{margin:-12px -12px 0;padding:10px 12px;align-items:flex-start}.dsh-mcp-body{flex-direction:column;overflow-y:auto;overflow-x:hidden}.dsh-mcp-side,.dsh-mcp-ws-body{width:auto;min-width:0;max-height:none;flex:none}.dsh-mcp-side:not(.embedded) .dsh-mcp-list{max-height:38vh}.dsh-mcp-section.local{flex:none;min-height:0;max-height:none}.dsh-mcp-section.local .dsh-mcp-list{max-height:30vh}.dsh-mcp-global-list{max-height:30vh}.dsh-mcp-detail{padding:14px;flex:none;overflow:visible}.dsh-mcp-d-body{overflow:visible}.dsh-mcp-d-title{flex:none}.dsh-mcp-d-head{flex-direction:column}.dsh-mcp-kv-edit{grid-template-columns:minmax(90px,35%) minmax(0,1fr) auto}}
/* 窄屏（≤900px）：左侧导航导轨折叠回顶部水平条，保证主内容区得到全部宽度；关闭按钮永远留在右上角。 */
@media (max-width:900px){.dsh-mcp-wrap{flex-direction:column}.dsh-mcp-rail{width:auto;flex-direction:row;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border-right:0;border-bottom:1px solid var(--mcp-line)}.dsh-mcp-brand{padding:0}.dsh-mcp-rail-nav{flex:1 1 100%;order:3;overflow-x:auto;scrollbar-width:none}.dsh-mcp-rail-nav::-webkit-scrollbar{display:none}.dsh-mcp-rail-nav .dsh-mcp-seg{flex-direction:row;width:max-content;min-width:100%;flex-wrap:nowrap;gap:4px}.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn{width:auto;height:30px;padding:0 10px;font-size:12px}.dsh-mcp-rail-nav .dsh-mcp-seg .dsh-mcp-btn.sel::before{display:none}.dsh-mcp-rail-foot{margin-left:auto;padding-top:0;border-top:0;order:2}.dsh-mcp-rail-foot .dsh-mcp-entry{width:auto}.dsh-mcp-rail-foot .dsh-mcp-entry-pop{top:calc(100% + 4px);bottom:auto;left:auto;right:0;z-index:80}.dsh-mcp-head{grid-template-columns:minmax(0,1fr) auto;padding-bottom:8px;gap:8px}.dsh-mcp-stage-title{grid-row:1;grid-column:1}.dsh-mcp-head>.dsh-mcp-btn{grid-row:1;grid-column:2}.dsh-mcp-head-actions{grid-row:2;grid-column:1 / -1;justify-content:flex-start}.dsh-mcp-sub{height:auto;min-height:32px;grid-template-columns:minmax(0,1fr)}.dsh-mcp-sub-scope{grid-row:2}.dsh-mcp-runtime{grid-row:3}.dsh-mcp-market-scope{max-width:100%}.dsh-mcp-market-scope .dsh-mcp-select{min-width:0;max-width:100%;flex:1}.dsh-mcp-market-tools .dsh-mcp-search{min-width:0}}
@media (max-width:480px){.dsh-mcp-head{grid-template-columns:minmax(0,1fr) auto}.dsh-mcp-stage-title{grid-row:1;grid-column:1}.dsh-mcp-head>.dsh-mcp-btn{grid-row:1;grid-column:2}.dsh-mcp-head-actions{grid-row:2;grid-column:1 / -1;width:100%;justify-content:flex-start}.dsh-mcp-btn{padding:7px 9px}.dsh-mcp-radio-row,.dsh-mcp-number-grid{grid-template-columns:1fr}.dsh-mcp-modal{max-width:none;width:100%;padding:0}.dsh-mcp-modal-head{padding:16px}.dsh-mcp-modal-body{padding:0 16px 16px}.dsh-mcp-modal-actions{padding:12px 16px}.dsh-mcp-kv{grid-template-columns:1fr;gap:4px}.dsh-mcp-kv>b{margin-top:4px}.dsh-mcp-secret-row{grid-template-columns:1fr;gap:4px}.dsh-mcp-secret{width:100%}.dsh-mcp-kv-edit{grid-template-columns:1fr auto}.dsh-mcp-kv-edit input:first-child{grid-column:1 / -1}.dsh-mcp-tool{flex-direction:column}.dsh-mcp-tool-name{max-width:100%}.dsh-mcp-tool-desc{white-space:normal}.dsh-mcp-tool-head{grid-template-columns:minmax(0,1fr) auto}.dsh-mcp-tool-head .dsh-mcp-select{grid-column:1 / -1;width:100%}}
/* 动效约定：宿主官方客户端包普遍在 prefers-reduced-motion 下关掉过渡与弹入动画
   （ui-* 包 46 处 @media，另有若干 JS 侧 matchMedia 判定）。这里关掉缩放弹入与过渡；
   .dsh-mcp-dot.loading 的呼吸只改透明度、且是「正在连接」的状态线索，故保留。
   ⚠️ 本注释在模板字符串内部：不得出现反引号。 */
@media (prefers-reduced-motion:reduce){.dsh-mcp-panel,.dsh-mcp-whatsnew,.dsh-mcp-modal,.dsh-mcp-toast,.dsh-mcp-fab,.dsh-mcp-select-pop,.dsh-mcp-dd-pop{animation:none}.dsh-mcp-wrap *,.dsh-mcp-panel-overlay *,.dsh-mcp-overlay *,.dsh-mcp-fab,.dsh-mcp-toggle::after{transition:none}}
/* ── 上下文观测面 ───────────────────────────────────────────────────────────
   这一面是**读图表**，不是读表格。元素多，所以按三个问题分层排：
     ① 有多大 / 还剩多少 / 值不值（hero：总量 + 缓存 + 工具三条 KPI）
     ② 被谁占着、具体是谁（duo：左图右表，同一件事的两种视图，图例互相联动）
     ③ 过程与趋势（insights：每轮规模 + 搜索记录）
   每层一张卡，层级靠**留白与字号**区分，不靠多层边框——卡片套卡片会让整页发闷。
   滚动由容器负责，子块不许收缩。 */
.dsh-mcp-ctx{display:flex;flex:1;flex-direction:column;gap:12px;min-height:0;overflow-y:auto;overflow-x:hidden;padding-right:2px}
/* ⚠️ 每个直接子块都必须 flex:none。整面是纵向 flex + overflow-y:auto，子块默认 flex:0 1 auto
   会因为"装不下"被压扁到 0 高，而内容仍然溢出可见——真机上看到的正是**几段文字叠在一起**。
   滚动由容器负责，子块不许收缩。 */
.dsh-mcp-ctx>*{flex:none}

/* ── ① 顶部信息条：会话（左）+ 模型/轮次/新鲜度（右）───────────────────
   原来这两件事分在页面首尾（会话条在上、脚注在下），读一组数字要在屏幕上跳一次。
   合并成一行之后，"这组数字是谁的、什么时候的"在同一个视线里。 */
.dsh-mcp-ctx-top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;flex-wrap:wrap}
.dsh-mcp-ctx-top-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto}
.dsh-mcp-ctx-top-meta{display:inline-flex;align-items:center;gap:10px;min-width:0;flex:none;flex-wrap:wrap;justify-content:flex-end}

/* ── ② hero：总量 / 缓存 / 工具 三列并排 ──────────────────────────────────
   三列而不是竖排：这三条回答的是同一层的三个问题（多大、贵不贵、工具占多少），
   并排之后一屏就能比出"该关注哪个"，不用滚。 */
.dsh-mcp-ctx-hero{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);gap:10px;align-items:start;min-width:0}
.dsh-mcp-ctx-overview{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:10px;min-width:0}
/* ── ③ duo：左图右表，图例联动 ────────────────────────────────────────────
   图与表是同一件事的两种视图（"谁占着"×"具体是谁"），并排才读得通；
   之前中间插了一张工具卡，等于把一句话拆成两半。 */
.dsh-mcp-ctx-duo{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:10px;align-items:start;min-width:0}
.dsh-mcp-ctx-insights{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:start;min-width:0}
/* 网格/弹性子项要能收缩：不写 min-width:0 时，长工具名会把两栏里的那一栏撑破。
   这两个修饰类除了这一条没有别的职责，所以是"结构补丁"，不是装饰。 */
.dsh-mcp-ctx-composition,.dsh-mcp-ctx-trend,.dsh-mcp-ctx-ranking{min-width:0}

.dsh-mcp-ctx-empty{display:flex;align-items:center;justify-content:center;min-height:88px;padding:14px;border:.5px dashed var(--mcp-line);border-radius:var(--mcp-r-lg);color:var(--mcp-mut);font-size:12px}
.dsh-mcp-ctx-blank{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;width:100%;max-width:540px;margin:auto;padding:36px 28px;border:.5px dashed var(--mcp-line);border-radius:var(--mcp-r-lg);background:color-mix(in srgb,var(--mcp-bg-2) 55%,transparent);text-align:center}
.dsh-mcp-ctx-blank-title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:600;line-height:1.5}
.dsh-mcp-ctx-blank-note{max-width:38em;color:var(--mcp-mut);font-size:12px;line-height:1.65}
/* 多会话总览：一行一个会话，用量条放在中间，谁快满了/谁在生成一眼可见。 */
.dsh-mcp-ctx-all-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;min-width:0}
.dsh-mcp-ctx-all-title{color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:650;line-height:1.4}
.dsh-mcp-ctx-all{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr));gap:8px;min-width:0}
.dsh-mcp-ctx-allrow{display:flex;flex-direction:column;gap:7px;min-width:0;padding:12px 14px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-lg);background:var(--mcp-bg-1);color:inherit;font:inherit;text-align:left;cursor:pointer;transition:border-color .12s,background .12s}
.dsh-mcp-ctx-allrow:hover{border-color:var(--dsw-alias-border-l3);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-ctx-allrow.running{border-color:color-mix(in srgb,var(--mcp-ok) 42%,var(--mcp-line))}
.dsh-mcp-ctx-allrow-top{display:flex;align-items:center;gap:8px;min-width:0}
.dsh-mcp-ctx-allrow-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600;line-height:1.45}
.dsh-mcp-ctx-allrow-live{flex:none;padding:0 7px;border-radius:999px;corner-shape:round;background:color-mix(in srgb,var(--mcp-ok) 16%,transparent);color:var(--mcp-ok);font-size:12px;font-weight:600;line-height:18px}
.dsh-mcp-ctx-allrow-meta{color:var(--mcp-mut);font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}
.dsh-mcp-ctx-back{flex:none;padding:4px 10px;border:.5px solid var(--mcp-line);border-radius:999px;corner-shape:round;background:var(--mcp-bg-1);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1.4;cursor:pointer;white-space:nowrap;transition:border-color .12s,color .12s}
.dsh-mcp-ctx-back:hover{border-color:var(--dsw-alias-border-l3);color:var(--dsw-alias-label-primary)}

/* ── 会话选择器：工作区 + 标题，两级信息 ── */
.dsh-mcp-ctx-sessions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.dsh-mcp-ctx-sessions-label{flex:none;color:var(--mcp-mut);font-size:12px;letter-spacing:.02em}
.dsh-mcp-ctx-session{display:inline-flex;align-items:center;gap:6px;max-width:230px;overflow:hidden;padding:4px 10px;border:.5px solid var(--mcp-line);border-radius:999px;corner-shape:round;background:var(--mcp-bg-1);color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.35}
.dsh-mcp-ctx-session-ws{flex:none;padding:0 5px;border-radius:4px;background:color-mix(in srgb,var(--mcp-accent) 14%,transparent);color:var(--dsw-alias-brand-text);font-size:12px;font-weight:600;line-height:18px;max-width:92px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-ctx-session-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* ── 顶部两张卡：总量与缓存 ── */
.dsh-mcp-ctx-overview{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:10px}
.dsh-mcp-ctx-card{display:flex;flex-direction:column;gap:6px;min-width:0;padding:16px 18px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card)}
.dsh-mcp-ctx-card-label{display:flex;align-items:center;gap:8px;color:var(--mcp-mut);font-size:12px;line-height:1.4}
.dsh-mcp-ctx-card-value{display:flex;align-items:baseline;gap:5px;color:var(--dsw-alias-label-primary);font-size:28px;font-weight:640;line-height:1.1;letter-spacing:-.015em;font-variant-numeric:tabular-nums}
/* 次要大数（缓存命中率）比主数小一档：它回答"贵不贵"，不是"还剩多少"。 */
.dsh-mcp-ctx-card-value.sm{font-size:19px}
.dsh-mcp-ctx-card-value b{font-weight:680}
.dsh-mcp-ctx-card-sep{color:var(--mcp-mut);font-weight:400}
.dsh-mcp-ctx-card-cap{color:var(--dsw-alias-label-secondary);font-weight:560}
.dsh-mcp-ctx-card-unit{color:var(--mcp-mut);font-size:12px;font-weight:500;white-space:nowrap}
.dsh-mcp-ctx-card-note{color:var(--mcp-mut);font-size:12px;line-height:1.5}
.dsh-mcp-ctx-badge{padding:1.5px 8px;border-radius:999px;corner-shape:round;background:var(--mcp-line);color:var(--mcp-mut);font-size:12px;font-weight:600;line-height:18px;letter-spacing:.02em}
.dsh-mcp-ctx-badge.ok{background:color-mix(in srgb,var(--mcp-ok) 16%,transparent);color:var(--mcp-ok)}
.dsh-mcp-ctx-badge.warn{background:color-mix(in srgb,var(--mcp-warn) 18%,transparent);color:var(--mcp-warn)}
.dsh-mcp-ctx-badge.err{background:color-mix(in srgb,var(--mcp-err) 18%,transparent);color:var(--mcp-err)}
.dsh-mcp-ctx-meter{position:relative;height:7px;margin-top:2px;border-radius:999px;corner-shape:round;background:var(--mcp-well);overflow:hidden}
.dsh-mcp-ctx-meter.thin{height:4px;margin-top:1px}
.dsh-mcp-ctx-meter-fill{display:block;height:100%;border-radius:999px;corner-shape:round;background:var(--mcp-accent);transition:width .3s cubic-bezier(.2,0,0,1)}
.dsh-mcp-ctx-meter-fill.ok{background:linear-gradient(90deg,color-mix(in srgb,var(--mcp-ok) 78%,transparent),var(--mcp-ok))}
.dsh-mcp-ctx-meter-fill.warn{background:linear-gradient(90deg,color-mix(in srgb,var(--mcp-warn) 78%,transparent),var(--mcp-warn))}
.dsh-mcp-ctx-meter-fill.err{background:linear-gradient(90deg,color-mix(in srgb,var(--mcp-err) 78%,transparent),var(--mcp-err))}

/* ── 分区（构成 / 工具 / 内容 / 轮次 / 搜索）── */
.dsh-mcp-ctx-section{display:flex;flex-direction:column;gap:10px;min-width:0;padding:16px 18px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card)}
.dsh-mcp-ctx-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsh-mcp-ctx-section-title{margin:0;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:650;line-height:1.4;letter-spacing:.01em}
.dsh-mcp-ctx-section-tools{display:inline-flex;align-items:center;gap:10px;min-width:0}
.dsh-mcp-ctx-section-hint{color:var(--mcp-mut);font-size:12px;line-height:1.4;font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-ctx-viewswitch{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:999px;corner-shape:round;background:var(--mcp-bg-2);border:.5px solid var(--mcp-line)}
.dsh-mcp-ctx-viewswitch button{padding:3px 10px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.5;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s}
.dsh-mcp-ctx-viewswitch button:hover{color:var(--dsw-alias-label-primary)}
.dsh-mcp-ctx-viewswitch button.sel{background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary);font-weight:600}

/* ── 块图（treemap）── */
.dsh-mcp-ctx-map{position:relative;width:100%;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:color-mix(in srgb,var(--mcp-bg-2) 70%,transparent);overflow:hidden}
.dsh-mcp-ctx-cell{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;gap:2px;padding:6px 8px;border:1px solid color-mix(in srgb,var(--mcp-bg-1) 60%,transparent);border-radius:4px;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--mcp-bg-2);transition:filter .12s,transform .12s}
.dsh-mcp-ctx-cell:hover{filter:brightness(1.14);z-index:2}
.dsh-mcp-ctx-cell.kind-system{background:color-mix(in srgb,var(--mcp-kind-system) 22%,var(--mcp-bg-2))}
.dsh-mcp-ctx-cell.kind-tools{background:color-mix(in srgb,var(--mcp-info) 30%,var(--mcp-bg-2))}
.dsh-mcp-ctx-cell.kind-tool-result{background:color-mix(in srgb,var(--mcp-warn) 24%,var(--mcp-bg-2))}
.dsh-mcp-ctx-cell.kind-attachment{background:color-mix(in srgb,var(--mcp-kind-attachment) 26%,var(--mcp-bg-2))}
.dsh-mcp-ctx-cell.kind-conversation{background:color-mix(in srgb,var(--mcp-ok) 22%,var(--mcp-bg-2))}
.dsh-mcp-ctx-cell-label{min-width:0;overflow:hidden;font-size:12px;font-weight:600;line-height:1.3;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-ctx-cell-size{flex:none;color:var(--dsw-alias-label-primary);opacity:.72;font-size:12px;line-height:1.3;font-variant-numeric:tabular-nums;white-space:nowrap}
.dsh-mcp-ctx-cell-size.only{opacity:.82}

/* ── 网格视图：每格固定量，空格子看得见"还剩多少" ── */
.dsh-mcp-ctx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(14px,1fr));gap:3px;width:100%;padding:2px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:color-mix(in srgb,var(--mcp-bg-2) 70%,transparent)}
.dsh-mcp-ctx-grid-cell{display:block;aspect-ratio:1;border-radius:2px;background:var(--mcp-bg-3);opacity:.85;transition:transform .1s,opacity .1s}
.dsh-mcp-ctx-grid-cell:hover{opacity:1;transform:scale(1.18);z-index:2}
.dsh-mcp-ctx-grid-cell.kind-system{background:var(--mcp-kind-system)}
.dsh-mcp-ctx-grid-cell.kind-tools{background:var(--mcp-info)}
.dsh-mcp-ctx-grid-cell.kind-tool-result{background:var(--mcp-warn)}
.dsh-mcp-ctx-grid-cell.kind-attachment{background:var(--mcp-kind-attachment)}
.dsh-mcp-ctx-grid-cell.kind-conversation{background:var(--mcp-ok)}
.dsh-mcp-ctx-grid-cell.kind-free{background:var(--mcp-bg-3);opacity:.5}

/* ── 图例 ──
   两列网格而不是单行流式：一台服务器上通常 3–5 类，单行流式在 540px 的左栏里正好挤出
   「3 项 + 剩余空间单独一行」的孤儿行，看起来像没排完。两列是**确定的**排布：
   分类按固定顺序填，剩余空间永远在最后一格（右下）。
   它同时是「图 → 表」的入口：每一项都可点（见 .pick）。 */
.dsh-mcp-ctx-legend{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;min-width:0}
.dsh-mcp-ctx-legend-item{display:inline-flex;align-items:center;gap:5px;min-width:0;color:var(--mcp-mut);font-size:12px;line-height:1.5}
.dsh-mcp-ctx-legend-item.free{opacity:.85}
.dsh-mcp-ctx-dot{width:8px;height:8px;flex:none;border-radius:2px;background:var(--mcp-mut)}
.dsh-mcp-ctx-dot.kind-system{background:var(--mcp-kind-system)}
.dsh-mcp-ctx-dot.kind-tools{background:var(--mcp-info)}
.dsh-mcp-ctx-dot.kind-tool-result{background:var(--mcp-warn)}
.dsh-mcp-ctx-dot.kind-attachment{background:var(--mcp-kind-attachment)}
.dsh-mcp-ctx-dot.kind-conversation{background:var(--mcp-ok)}
.dsh-mcp-ctx-dot.kind-free{background:var(--mcp-bg-3);border:.5px solid var(--mcp-line)}
.dsh-mcp-ctx-legend-label{color:var(--dsw-alias-label-primary);font-weight:500}
.dsh-mcp-ctx-legend-size{font-variant-numeric:tabular-nums}

/* ── 工具卡：四格统计 + 一条占比 ── */
.dsh-mcp-ctx-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dsh-mcp-ctx-stat{display:flex;flex-direction:column;gap:4px;min-width:0;padding:12px 14px;border:1px solid var(--tb-border-soft);border-radius:var(--mcp-r-md);background:var(--tb-surface-2)}
.dsh-mcp-ctx-stat-value{color:var(--dsw-alias-label-primary);font-size:16px;font-weight:660;line-height:1.2;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.dsh-mcp-ctx-stat-label{color:var(--mcp-mut);font-size:12px;line-height:1.4}
.dsh-mcp-ctx-stat-note{color:var(--mcp-mut);font-size:12px;line-height:1.4;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* 目录状态一行（原「目录体检」）：一行说完"哪些工具按需、目录多大、有没有被截"。 */
.dsh-mcp-ctx-catalog{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0;padding-top:8px;border-top:.5px solid var(--mcp-line)}
.dsh-mcp-ctx-catalog-label{flex:none;color:var(--mcp-mut);font-size:12px;font-weight:600;line-height:1.5}
.dsh-mcp-ctx-catalog-text{min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5;overflow-wrap:anywhere}
.dsh-mcp-ctx-catalog.warn .dsh-mcp-ctx-catalog-text{color:var(--mcp-warn)}
.dsh-mcp-ctx-catalog-hint{flex-basis:100%;color:var(--mcp-mut);font-size:12px;line-height:1.5}

/* ── 明细与搜索 ── */
.dsh-mcp-ctx-filter{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:999px;corner-shape:round;background:var(--mcp-bg-2);border:.5px solid var(--mcp-line)}
.dsh-mcp-ctx-filter button{padding:3px 9px;border:0;border-radius:999px;corner-shape:round;background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.5;cursor:pointer;white-space:nowrap;transition:background .12s,color .12s}
.dsh-mcp-ctx-filter button:hover{color:var(--dsw-alias-label-primary)}
.dsh-mcp-ctx-filter button.sel{background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary);font-weight:600}
.dsh-mcp-ctx-rows{display:flex;flex-direction:column;gap:1px}
.dsh-mcp-ctx-row{display:flex;align-items:center;gap:8px;min-width:0;padding:4px 3px;border-radius:var(--mcp-r-xs);transition:background .1s}
.dsh-mcp-ctx-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-mcp-ctx-row-label{flex:0 1 auto;min-width:0;max-width:38%;overflow:hidden;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.45;text-overflow:ellipsis;white-space:nowrap}
.dsh-mcp-ctx-row.search .dsh-mcp-ctx-row-label{flex:1 1 auto;max-width:none;font-family:var(--mcp-mono);font-size:12px;color:var(--dsw-alias-brand-text)}
/* ⚠️ 副标题必须**限宽 + 省略**：系统提示词那一条的副标题是提示词首行（最长 96 字），不给上限
   它会把 flex:none 撑到几百像素，把同一行里的标签挤成 0 宽、把大小推出卡片外——真机预览里
   首行只剩一句英文、标签「系统提示词」整条消失。 */
.dsh-mcp-ctx-row-sub{flex:0 1 auto;min-width:0;max-width:42%;overflow:hidden;text-overflow:ellipsis;color:var(--mcp-mut);font-size:12px;line-height:1.45;white-space:nowrap}
/* 「其余 N 项」：明细被截断时的那一行。它是**说明这一行不是条目**，所以不画条、不上色。 */
.dsh-mcp-ctx-more{padding:4px 3px;color:var(--mcp-mut);font-size:12px;line-height:1.45}
.dsh-mcp-ctx-row-bar{flex:1 1 auto;min-width:40px;height:6px;border-radius:999px;corner-shape:round;background:var(--mcp-well);overflow:hidden}
.dsh-mcp-ctx-row-fill{display:block;height:100%;border-radius:999px;corner-shape:round;background:var(--mcp-accent);transition:width .2s}
.dsh-mcp-ctx-row-fill.kind-system{background:var(--mcp-kind-system)}
.dsh-mcp-ctx-row-fill.kind-tools{background:var(--mcp-info)}
.dsh-mcp-ctx-row-fill.kind-tool-result{background:var(--mcp-warn)}
.dsh-mcp-ctx-row-fill.kind-attachment{background:var(--mcp-kind-attachment)}
.dsh-mcp-ctx-row-fill.kind-conversation{background:var(--mcp-ok)}
.dsh-mcp-ctx-row-size{flex:none;min-width:52px;text-align:right;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.45;font-variant-numeric:tabular-nums;white-space:nowrap}
.dsh-mcp-ctx-chip{flex:none;padding:0 7px;border-radius:999px;corner-shape:round;border:.5px solid var(--mcp-line);background:var(--mcp-bg-2);color:var(--mcp-mut);font-size:12px;line-height:18px;white-space:nowrap}
.dsh-mcp-ctx-chip.exact{border-color:color-mix(in srgb,var(--mcp-accent) 50%,var(--mcp-line));color:var(--dsw-alias-brand-text)}

/* ── 轮次柱 ── */
.dsh-mcp-ctx-turn-bars{display:flex;align-items:flex-end;gap:3px;height:68px;padding:2px 0 0;border-bottom:.5px solid var(--mcp-line)}
.dsh-mcp-ctx-turn-bar{position:relative;display:flex;align-items:flex-end;flex:1 1 0;min-width:3px;max-width:30px;height:100%}
.dsh-mcp-ctx-turn-fill{display:block;width:100%;border-radius:2px 2px 0 0;background:linear-gradient(180deg,var(--mcp-info),color-mix(in srgb,var(--mcp-info) 45%,transparent));transition:filter .12s}
.dsh-mcp-ctx-turn-bar:hover .dsh-mcp-ctx-turn-fill{filter:brightness(1.2)}

/* ── 脚注 ── */
/* ── 元信息小字：模型 / 轮次 / 新鲜度 / 读取状态 ─────────────────────────────
   它们同时出现在**顶部信息条**与**多会话总览的标题行**，所以命名按"是什么"（元信息）
   而不是"在哪"（原来叫 -foot，可它已经搬到顶部了，名字会骗人）。
   三项都用**单一类名**：早先写成 .n.dsh-mcp-ctx-foot-fresh.busy，那个 .n 是编辑时
   留下的残渣——选择器永远不匹配，于是「本轮还在生成」的警示色和「更新中」的绿色全都静默失效。 */
.dsh-mcp-ctx-top-model{min-width:0;color:var(--dsw-alias-brand-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
.dsh-mcp-ctx-top-fresh{color:var(--mcp-mut)}
.dsh-mcp-ctx-top-fresh.busy{color:var(--mcp-warn)}
.dsh-mcp-ctx-top-live{color:var(--mcp-ok)}
.dsh-mcp-ctx-top-err{color:var(--mcp-warn)}
.dsh-mcp-ctx-top-meta-num{color:var(--mcp-mut);font-variant-numeric:tabular-nums;white-space:nowrap}

/* ── 比例总览条：一条 10px 高的堆叠条，把"谁占着"在一行里说完 ──────────────
   块图给大小关系，这一条给精确比例；两处用的是同一份 segments（同一个尺度）。
   段与段之间留 1px 底色缝（gap），深浅主题下都能看出边界。 */
.dsh-mcp-ctx-strip{display:flex;gap:1px;width:100%;height:10px;border-radius:999px;corner-shape:round;overflow:hidden;background:var(--mcp-well)}
.dsh-mcp-ctx-strip-seg{display:block;height:100%;min-width:2px}
.dsh-mcp-ctx-strip-seg.kind-system{background:var(--mcp-kind-system)}
.dsh-mcp-ctx-strip-seg.kind-tools{background:var(--mcp-info)}
.dsh-mcp-ctx-strip-seg.kind-tool-result{background:var(--mcp-warn)}
.dsh-mcp-ctx-strip-seg.kind-attachment{background:var(--mcp-kind-attachment)}
.dsh-mcp-ctx-strip-seg.kind-conversation{background:var(--mcp-ok)}

/* ── 图例：可点（点一下筛到这一类），占比跟在数值后面 ──────────────────────
   它是「图 → 表」联动的入口：图例已经写着每类的名字与数值，读者不必先在窄列里
   点中小色块再去别处找筛选。button 的外形按图例项重置，不引入第二个按钮语言。 */
.dsh-mcp-ctx-legend-item.pick{appearance:none;-webkit-appearance:none;padding:2px 6px;margin:0;border:1px solid transparent;border-radius:999px;corner-shape:round;background:transparent;color:var(--mcp-mut);font:inherit;font-size:12px;line-height:1.5;cursor:pointer;transition:background .12s,border-color .12s,color .12s;justify-self:start;max-width:100%;min-width:0}
.dsh-mcp-ctx-legend-item.pick:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-mcp-ctx-legend-item.pick:focus-visible{outline:1px solid var(--mcp-accent);outline-offset:1px}
.dsh-mcp-ctx-legend-item.pick.sel{border-color:var(--mcp-accent);background:var(--dsw-alias-interactive-bg-hover-accent);color:var(--dsw-alias-label-primary)}
/* 选中态同时靠**文字权重**表达（不只靠颜色）：色觉差异下也要能读出"正在看哪一类"。 */
.dsh-mcp-ctx-legend-item.pick.sel .dsh-mcp-ctx-legend-label{font-weight:650}

/* ── 多会话总览：占比单独一段，好一眼比出"谁快满了" ──────────────────────
   使用量拆成「绝对值 · 占比」两段（文字连起来仍是「472K / 1.0M · 47%」）：
   占比是给人**比大小**的那个数，所以它单独成段、加粗、按健康度上色；
   绝对量退成次要字重。 */
.dsh-mcp-ctx-allrow-usage{color:var(--mcp-mut);font-size:12px;font-variant-numeric:tabular-nums}
.dsh-mcp-ctx-allrow-sep{margin:0 4px;color:var(--mcp-mut);font-size:12px}
.dsh-mcp-ctx-allrow-pct{font-size:12px;font-weight:660;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}
.dsh-mcp-ctx-allrow-pct.ok{color:var(--mcp-ok)}
.dsh-mcp-ctx-allrow-pct.warn{color:var(--mcp-warn)}
.dsh-mcp-ctx-allrow-pct.err{color:var(--mcp-err)}

/* ── 每轮趋势：柱分两层（底部缓存读、顶部新付），首尾标轮次 ─────────────── */
.dsh-mcp-ctx-turn-fill{position:relative;overflow:hidden}
/* 新付的那一层用**警告色**，不用品牌色：暗色主题下品牌色偏灰蓝，正好把底下的蓝盖成一片灰，
   实机上看起来像"柱子没上色"。语义上也更对——顶部这一截是**你要为之付费的**新增，
   底部才是缓存读到的。两层颜色不同，且 title 里同时写着总量与命中率（不靠颜色单独表意）。 */
.dsh-mcp-ctx-turn-fresh{position:absolute;top:0;left:0;right:0;display:block;background:var(--mcp-warn);border-radius:2px 2px 0 0;opacity:.95}
.dsh-mcp-ctx-turn-axis{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--mcp-mut);font-size:12px;line-height:1.5;font-variant-numeric:tabular-nums}

/* ── 右栏（占用排行）自己滚：图的高度不被 20 行明细拉长 ────────────────────
   两栏并排时"左边图固定高、右边表无限长"会把整页撑长，读者滚动时图就滑走了。
   让表在自己栏内滚，图始终在视线里——这也是并排布局能成立的前提。 */
.dsh-mcp-ctx-ranking .dsh-mcp-ctx-rows{max-height:340px;overflow-y:auto;padding-right:4px}

/* ── 字阶收敛：辅助信息不再掉到 12px 以下 ─────────────────────────────────
   这一面原来用了 11 档字号，其中 9.5–11px 那几档是"看得见但读不清"的地带。
   收成三档：辅助 12px、正文 12.5–13px、标题 13–14px、大数 19–28px。
   （具体声明改在各自原本的规则里，这里不写覆盖——同一个属性两处声明就是两个真相源。） */

@media (max-width:900px){
  .dsh-mcp-ctx-hero{grid-template-columns:minmax(0,1fr)}
  .dsh-mcp-ctx-duo{grid-template-columns:minmax(0,1fr)}
  .dsh-mcp-ctx-insights{grid-template-columns:minmax(0,1fr)}
  .dsh-mcp-ctx-ranking .dsh-mcp-ctx-rows{max-height:none;overflow:visible}
  .dsh-mcp-ctx-overview{grid-template-columns:minmax(0,1fr)}
  .dsh-mcp-ctx-stats{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media (max-width:760px){
  .dsh-mcp-ctx-card-value{font-size:24px}
  .dsh-mcp-ctx-row-label{max-width:46%}
  .dsh-mcp-ctx-turn-bars{height:52px}
  .dsh-mcp-ctx-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dsh-mcp-ctx-top{align-items:flex-start}
  .dsh-mcp-ctx-top-meta{justify-content:flex-start}
}

/* ── 输出精简面（「精简」能力层）──────────────────────────────────────────── */
.dsh-mcp-compactor{display:flex;flex-direction:column;gap:12px;flex:1;min-height:0;overflow-y:auto;padding-right:4px}
.dsh-mcp-compactor-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:2px 0}
.dsh-mcp-compactor-title-wrap{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 280px}
.dsh-mcp-compactor-title{display:inline-flex;align-items:center;gap:2px;font-size:14px;font-weight:650;line-height:1.35;color:var(--tb-ink)}
.dsh-mcp-compactor-head-right{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap}
.dsh-mcp-compactor-card{display:flex;flex-direction:column;gap:12px;padding:16px 20px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-lg);background:var(--tb-surface);box-shadow:var(--tb-shadow-card)}
.dsh-mcp-compactor-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsh-mcp-compactor-card-title{display:inline-flex;align-items:center;gap:2px;font-size:13.5px;font-weight:700;letter-spacing:-.01em;line-height:1.4;color:var(--tb-ink)}
.dsh-mcp-compactor-card-meta{font-size:12px;line-height:1.4;color:var(--tb-ink-2)}
.dsh-mcp-compactor-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.dsh-mcp-compactor-mode{box-sizing:border-box;display:flex;flex-direction:column;align-items:flex-start;gap:5px;width:100%;padding:13px 15px;border:1px solid var(--tb-border);border-radius:var(--mcp-r-md);background:var(--tb-surface-2);color:var(--tb-ink);font:inherit;text-align:left;cursor:pointer;transition:border-color .14s,background .14s,box-shadow .14s}
.dsh-mcp-compactor-mode:hover:not(:disabled){border-color:var(--tb-border-strong);background:var(--tb-surface-hover)}
.dsh-mcp-compactor-mode:disabled{opacity:.55;cursor:not-allowed}
.dsh-mcp-compactor-mode.sel{border-color:var(--tb-accent);background:var(--tb-accent-soft);box-shadow:0 0 0 1px var(--tb-accent-ring)}
.dsh-mcp-compactor-mode-name{font-size:12.5px;font-weight:650;line-height:1.35;color:var(--dsw-alias-label-primary)}
.dsh-mcp-compactor-mode-desc{font-size:12px;line-height:1.45;color:var(--mcp-mut)}
.dsh-mcp-compactor-note{font-size:12px;line-height:1.5;color:var(--mcp-mut)}
.dsh-mcp-compactor-stats-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dsh-mcp-compactor-chart{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-1)}
.dsh-mcp-compactor-chart-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.dsh-mcp-compactor-chart-title-wrap{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dsh-mcp-compactor-chart-title{font-size:12px;font-weight:650;color:var(--dsw-alias-label-primary)}
.dsh-mcp-compactor-chart-legend{display:inline-flex;align-items:center;gap:8px;font-size:12px;color:var(--mcp-mut)}
.dsh-mcp-compactor-legend-item{display:inline-flex;align-items:center;gap:4px}
.dsh-mcp-compactor-legend-dot{width:7px;height:7px;border-radius:2px;display:inline-block}
.dsh-mcp-compactor-legend-dot.is-active{background:var(--mcp-ok)}
.dsh-mcp-compactor-legend-dot.is-shadow{background:var(--mcp-warn)}
.dsh-mcp-compactor-chart-bars{display:flex;align-items:flex-end;gap:4px;height:80px;padding:4px 0 0;border-bottom:.5px solid var(--mcp-line)}
.dsh-mcp-compactor-chart-bars.is-empty{height:28px}
.dsh-mcp-compactor-bar-slot{position:relative;display:flex;align-items:flex-end;flex:1 1 0;min-width:6px;height:100%}
.dsh-mcp-compactor-bar-fill{display:block;width:100%;border-radius:3px 3px 0 0;background:linear-gradient(180deg,var(--mcp-ok),color-mix(in srgb,var(--mcp-ok) 45%,transparent));transition:filter .12s,height .18s}
.dsh-mcp-compactor-bar-fill.is-shadow{background:linear-gradient(180deg,var(--mcp-warn),color-mix(in srgb,var(--mcp-warn) 42%,transparent))}
.dsh-mcp-compactor-bar-slot:hover .dsh-mcp-compactor-bar-fill{filter:brightness(1.18)}
.dsh-mcp-compactor-bar-empty{display:block;width:100%;height:2px;border-radius:1px;background:color-mix(in srgb,var(--mcp-line) 75%,transparent)}
.dsh-mcp-compactor-chart-axis{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;line-height:1.4;color:var(--mcp-mut);font-variant-numeric:tabular-nums}
.dsh-mcp-compactor-filter-info{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}
.dsh-mcp-compactor-sidecar-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:.5px solid var(--mcp-line);border-radius:var(--mcp-r-md);background:var(--mcp-bg-1)}
.dsh-mcp-compactor-sidecar-meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
@media (max-width:560px){.dsh-mcp-compactor-stats-strip{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:760px){.dsh-mcp-compactor-modes{grid-template-columns:minmax(0,1fr)}}
`;

// ── Skills（能力层第二面）样式 ────────────────────────────────────────────────
//
// ⚠️ 本常量**不得**声明 --mcp-* 别名：别名层的唯一宿主是 MCP_CSS 里那个 body 规则。
// 自定义属性在**声明处**完成替换，所以第二处 body 声明会整体覆盖前一处（顺序靠后者胜），
// 一半界面会取到空值。这里只**消费**已声明的别名（有测试守着）。
//
// ⚠️ 注入必须与 MCP_CSS **合并成一次** __injectCss 调用：那个函数的 id 与 data-plugin-css
// 是写死的 'dsh-toolbox-ui/mcp.css'，以同一 id 二次调用会复用同一个 <style> 并覆写
// textContent——skills 样式会把 MCP 面板样式静默冲掉（不报错，只是面板变形）。
//
// 类名统一 dsh-skills-* 前缀：与 dsh-mcp-* 分开，两者各自的扫描器（theme-contract 的
// 「每个渲染出来的类都要有样式」）才不会互相误判，也便于一眼看出哪块属于哪个能力面。
const SKILLS_CSS = `.dsh-skills-root{display:flex;flex-direction:column;min-height:0;flex:1;gap:0}
.dsh-skills-sec{font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary);margin:14px 0 6px}
.dsh-skills-meta{display:grid;grid-template-columns:96px minmax(0,1fr);gap:4px 10px;font-size:12px;line-height:18px}
.dsh-skills-meta dt{color:var(--mcp-mut);margin:0}
.dsh-skills-meta dd{margin:0;color:var(--dsw-alias-label-primary);word-break:break-all}
.dsh-skills-pre{flex:none;margin:0;padding:14px;border-radius:var(--mcp-r-sm);background:var(--mcp-bg-1);border:.5px solid var(--mcp-line);font-family:var(--mcp-mono);font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);overflow:visible;white-space:pre-wrap;word-break:break-word}
/* 作用域组头：占满列表整行，所以路径放得下（这正是它取代筛选下拉的理由）。
   超长走 ellipsis，完整根路径在 title 里兜底。 */
.dsh-skills-group{display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box;margin:8px 0 3px;padding:5px 6px;border:0;border-radius:var(--mcp-r-sm);background:transparent;color:var(--mcp-mut);font-family:inherit;font-size:12px;font-weight:600;letter-spacing:.1px;text-align:left;cursor:pointer}
.dsh-skills-group:first-child{margin-top:0}
.dsh-skills-group:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-skills-group.static{cursor:default}
.dsh-skills-group.static:hover{background:transparent;color:var(--mcp-mut)}
/* 组头只定宽度；收起态的旋转由 .dsh-mcp-caret.closed 一处负责（别再写第二条旋转规则）。 */
.dsh-skills-group-caret{flex:none;width:12px}
.dsh-skills-group-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-skills-group-count{flex:none;padding:0 6px;border-radius:999px;corner-shape:round;background:var(--mcp-line);color:var(--mcp-mut);line-height:18px;font-size:12px}
.dsh-skills-risk{border-radius:var(--mcp-r-lg);border:.5px solid var(--mcp-line);background:var(--mcp-bg-2);padding:10px;margin:10px 0}
.dsh-skills-risk-h{display:flex;align-items:center;gap:8px;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary);margin-bottom:8px}
.dsh-skills-risk-row{display:flex;gap:10px;font-size:12px;line-height:18px;padding:3px 0;align-items:flex-start}
.dsh-skills-risk-row .k{flex:none;width:104px;color:var(--mcp-mut)}
/* 风险行左列有时带一个图标（如「声明不一致」的警示）。图标是行内 svg，靠 baseline 对齐会偏低。 */
.dsh-skills-risk-row .k svg{vertical-align:-2px;margin-right:3px}
.dsh-skills-risk-row .v{flex:1;min-width:0;color:var(--dsw-alias-label-primary)}
/* 红绿灯的文字承载：颜色不能是唯一载体（无障碍 + 「这点点是咋回事」的直接答案）。
   每个风险档一条自己的文字规则，卡片底栏按档位挑一条用。 */
.dsh-skills-blocked{color:var(--mcp-err);font-weight:600}
.dsh-skills-warn{color:var(--mcp-warn)}
/* 「安装时创建」：紧跟在路径后面，**不许在词组中间折行**（真机上被折成「安装时创/建」）。
   它自己占一行是可以的（选项窄的时候），所以只禁词内折行、不禁换行。 */
.dsh-skills-pending{color:var(--mcp-warn);font-weight:600;white-space:nowrap}
.dsh-skills-ack{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:18px;padding:8px 0;color:var(--dsw-alias-label-primary);cursor:pointer}
.dsh-skills-ack input{margin:2px 0 0;flex:none;accent-color:var(--mcp-accent)}
.dsh-skills-note{padding:10px 12px;font-size:12px;line-height:18px;color:var(--mcp-mut);border-top:.5px solid var(--mcp-line);flex:none}
/* 市场翻页区：按钮居中。滚动到底的自动加载挂在 .dsh-mcp-market-view 的 onScroll 上。 */
.dsh-skills-hub-more{display:flex;justify-content:center;padding:4px 0 10px;flex:none}
/* 外部源的「上游页面」链接：与插件其余链接同一套（品牌色 + hover 下划线），
   不在弹窗里引入第二种链接样式。 */
.dsh-skills-link{color:var(--mcp-accent);text-decoration:none;word-break:break-all}
.dsh-skills-link:hover{text-decoration:underline}
.dsh-skills-empty{display:flex;flex:1;align-items:center;justify-content:center;padding:32px 16px;font-size:12px;line-height:18px;color:var(--mcp-mut);text-align:center}

/* ⚠️ 拼表顺序是契约的一部分：将来要加规则前先读这段。
   这两张样式表按 MCP_CSS → SKILLS_CSS 的顺序**拼成一张**（apply 里那一次 __injectCss），
   所以同特异性下 SKILLS_CSS 天然压过 MCP_CSS——而这件事在源码里完全看不出来。
   两次真机事故都出自这里：
     · .dsh-mcp-pane-off 被后面那条 .dsh-mcp-card{display:flex} 压掉 → 三个页签同时显示；
     · 外壳对齐块接在 MCP_CSS 末尾 → 圆角与选中背景根本没生效。
   现在的做法是**不留跨表覆盖块**：所有原语都在自己那张表的定义处一次写对
   （.dsh-mcp-tab 的药丸、.dsh-mcp-d-empty 的成块、分段控件都回了 MCP_CSS）。
   将来若确实需要覆盖 MCP_CSS，覆盖块只能放在**本常量最末尾**，并在这里写明为什么。
   另：整张样式表是模板字符串，注释里不得出现反引号。 */
`;

const h = React2.createElement;
// Russian namespace dictionary for dsh-client-locale. Generated from the validated RU evidence batch.
const RU_DICT = {
  // 内置工具别名：API 名保持不变，仅翻译展示名。
  "切换工作目录": "Сменить рабочий каталог",
  "读取文件": "Прочитать файл",
  "写入文件": "Записать файл",
  "编辑文件": "Изменить файл",
  "查看图片": "Посмотреть изображение",
  "应用补丁": "Применить патч",
  "结构化编辑": "Структурное редактирование",
  "查找文件": "Найти файлы",
  "搜索文件内容": "Поиск в файлах",
  "转换文档": "Преобразовать документ",
  "重算表格": "Пересчитать таблицу",
  "渲染文档": "Визуализировать документ",
  "运行命令": "Выполнить команду",
  "打开终端": "Открыть терминал",
  "向终端发送": "Отправить в терминал",
  "读取终端": "Прочитать терминал",
  "发送终端信号": "Послать сигнал терминалу",
  "关闭终端": "Закрыть терминал",
  "列出终端": "Список терминалов",
  "列出用户终端": "Список терминалов пользователя",
  "读取用户终端": "Прочитать терминал пользователя",
  "网页搜索": "Поиск в интернете",
  "抓取网页": "Получить веб-страницу",
  "浏览器操作": "Действие в браузере",
  "提取网页数据": "Извлечь данные страницы",
  "打开网页": "Открыть страницу",
  "观察页面": "Изучить страницу",
  "网页截图": "Снимок страницы",
  "管理标签页": "Управлять вкладками",
  "列出 MCP 资源": "Список ресурсов MCP",
  "列出资源模板": "Список шаблонов ресурсов",
  "读取 MCP 资源": "Прочитать ресурс MCP",
  "待办清单": "Список задач",
  "查看当前目标": "Посмотреть текущую цель",
  "创建持续目标": "Создать долгосрочную цель",
  "更新目标": "Обновить цель",
  "退出计划模式": "Выйти из режима планирования",
  "列出后台任务": "Список фоновых задач",
  "读取任务输出": "Прочитать вывод задачи",
  "停止后台任务": "Остановить фоновую задачу",
  "委派子任务": "Делегировать подзадачу",
  "带上下文委派": "Делегировать с контекстом",
  "列出子代理模型": "Список моделей субагентов",
  "给子代理发消息": "Написать субагенту",
  "列出子代理": "Список субагентов",
  "中断子代理": "Прервать субагента",
  "等待子代理": "Ожидать субагента",
  "编排多代理": "Оркестрация агентов",
  "创建团队任务": "Создать командную задачу",
  "查看团队任务": "Посмотреть командную задачу",
  "列出团队任务": "Список командных задач",
  "更新团队任务": "Обновить командную задачу",
  "按别名委派": "Делегировать по псевдониму",
  "加载技能": "Загрузить навык",
  "向用户提问": "Задать вопрос пользователю",
  "交付文件": "Передать файлы",
  "提议操作": "Предложить действие",
  "创建定时任务": "Создать задачу по расписанию",
  "列出定时任务": "Список задач по расписанию",
  "查看定时任务": "Посмотреть задачу по расписанию",
  "编辑定时任务": "Изменить задачу по расписанию",
  "代码导航": "Навигация по коду",
  "创建工作树": "Создать рабочее дерево",
  "进入工作树": "Войти в рабочее дерево",
  "退出工作树": "Выйти из рабочего дерева",
  "加载工作区依赖": "Загрузить зависимости рабочего пространства",
  "列出工作区": "Список рабочих пространств",
  "管理插件": "Управлять плагинами",
  "插件市场": "Каталог плагинов",
  "列出 Cordis 条目": "Список записей Cordis",
  "查询 Cordis 条目": "Запросить запись Cordis",
  "检查 Cordis 接口": "Проверить интерфейсы Cordis",
  "运行代码": "Выполнить код",
  "列出会话": "Список сессий",
  "搜索会话": "Поиск сессий",
  "追踪会话": "Проследить сессию",
  "读取会话事件": "Прочитать событие сессии",
  "搜索会话事件": "Поиск событий сессии",
  "追踪会话事件": "Проследить событие сессии",
  "循环任务": "Циклическая задача",
  "回读原文": "Прочитать исходный вывод",
  "工具发现": "Поиск инструментов",
  "操作桌面": "Управлять рабочим столом",
  "运行桌面脚本": "Запустить скрипт рабочего стола",
  "切换执行主机": "Сменить хост выполнения",
  "列出执行主机": "Список хостов выполнения",
  "发送会话消息": "Отправить сообщение сессии",
  "查看聊天记录": "Просмотреть историю чата",
  "查看成员": "Список участников",
  "读取消息": "Прочитать сообщение",
  "读取消息文件": "Прочитать файл сообщения",
  "查看消息图片": "Посмотреть изображение из сообщения",
  "回复消息": "Ответить на сообщение",
  "发送消息": "Отправить сообщение",
  "发送文件": "Отправить файл",
  "创建或选择任务树": "Создать или выбрать дерево задач",
  "更新任务": "Обновить задачу",
  "查看待处理任务": "Посмотреть ожидающие задачи",
  "读取计划与报告": "Прочитать план и отчёт",
  "回复任务讨论": "Ответить в обсуждении задачи",
  "项目 · .dsh/skills": "Проект · .dsh/skills",
  "项目 · .agents/skills": "Проект · .agents/skills",
  "自定义目录": "Пользовательский каталог",
  "全局 · .dsh/skills": "Глобально · .dsh/skills",
  "全局 · .agents/skills": "Глобально · .agents/skills",
  "内置（只读）": "Встроенные (только чтение)",
  "项目": "Проект",
  "项目 {name}": "Проект {name}",
  "全部": "Все",
  "全部作用域（{count}）": "Все области ({count})",
  "••••••（保留原值）": "•••••• (оставить текущее значение)",
  "取消": "Отмена",
  "关闭": "Закрыть",
  "保存": "Сохранить",
  "保存中…": "Сохранение…",
  "添加": "Добавить",
  "编辑": "Изменить",
  "移除": "Удалить",
  "启用": "Включить",
  "停用": "Отключить",
  "重试": "Повторить",
  "重试中…": "Повторная попытка…",
  "刷新": "Обновить",
  "刷新中…": "Обновление…",
  "加载中…": "Загрузка…",
  "安装": "Установить",
  "安装中…": "Установка…",
  "复制": "Копировать",
  "复制 JSON": "Копировать JSON",
  "复制失败": "Не удалось скопировать",
  "已复制到剪贴板": "Скопировано в буфер обмена",
  "已复制 JSON 到剪贴板": "JSON скопирован в буфер обмена",
  "复制失败，请手动全选复制": "Не удалось скопировать — выделите всё и скопируйте вручную",
  "下载文件": "Скачать файл",
  "排序": "Сортировка",
  "默认顺序": "По умолчанию",
  "按名称": "По имени",
  "名称": "Имя",
  "按状态": "По статусу",
  "状态": "Статус",
  "位置": "Расположение",
  "来源": "Источник",
  "许可": "Лицензия",
  "文档": "Документация",
  "页面": "Страница",
  "概览": "Обзор",
  "诊断": "Диагностика",
  "技能正文": "Содержимое навыка",
  "详情分区": "Разделы подробностей",
  "必填": "Обязательно",
  "可选": "Необязательно",
  "可选值：{values}": "Допустимые значения: {values}",
  "默认值：{value}": "Значение по умолчанию: {value}",
  "收起参数": "Скрыть аргументы",
  "查看参数": "Показать аргументы",
  "收起原始 JSON": "Скрыть исходный JSON",
  "查看原始 JSON": "Показать исходный JSON",
  "扩展中心": "Центр расширений",
  "工具箱": "Инструменты",
  "工具箱面板": "Панель инструментов",
  "工具箱面板（可拖拽移动）": "Панель инструментов (можно перемещать)",
  "打开工具箱面板": "Открыть панель инструментов",
  "能力层": "Слой возможностей",
  "模式": "Режим",
  "入口": "Точки входа",
  "入口显示：{mode}": "Отображение точек входа: {mode}",
  "悬浮按钮 + 侧栏入口": "Плавающая кнопка + вход в боковой панели",
  "仅悬浮按钮": "Только плавающая кнопка",
  "仅侧栏入口": "Только вход в боковой панели",
  "技能": "Навыки",
  "已安装": "Установлено",
  "发现市场": "Маркетплейс",
  "挂载失败": "Ошибка монтирования",
  "作用域隔离失败": "Ошибка изоляции области видимости",
  "作用域故障": "Сбой области видимости",
  "已禁用": "Отключено",
  "状态未知": "Статус неизвестен",
  "连接中…": "Подключение…",
  "连接失败": "Ошибка подключения",
  "尚未建立连接（新会话自动挂载）": "Соединение ещё не установлено (автоматически монтируется в новом сеансе)",
  "已连接": "Подключено",
  "已停止": "Остановлено",
  "失败": "Ошибка",
  "已连接 · {refs} 个会话在用{tools}": "Подключено · используется в сессиях: {refs}{tools}",
  "已连接 · 当前无会话使用（连接保留，下次直接用）{tools}": "Подключено · сейчас не используется сессиями (соединение сохраняется для следующего раза){tools}",
  " · {count} 工具": " · Инструментов: {count}",
  "{count} 工具": "Инструментов: {count}",
  "{count} 个工具": "Инструментов: {count}",
  "{count} 个会话共用": "Совместно используется сессиями: {count}",
  "（宿主没有给出原因）": "(Хост не указал причину)",
  "宿主 MCP 读取失败": "Не удалось прочитать MCP хоста",
  "skills 服务未就绪": "Сервис skills не готов",
  "宿主 skills 服务未就绪，技能面已降级": "Сервис skills хоста не готов, панель навыков работает в ограниченном режиме",
  "未取到 remote.skillsManager（{reason}）。技能面不可用，MCP 面不受影响。": "Не удалось получить remote.skillsManager ({reason}). Панель навыков недоступна, панель MCP не затронута.",
  "原因未知": "Причина неизвестна",
  "排查": "Диагностика",
  "检查宿主是否挂载并启用了 @deepseek-ai/dsh-skill": "Проверьте, что хост смонтировал и включил @deepseek-ai/dsh-skill",
  "MCP 配置读取失败": "Не удалось прочитать конфигурацию MCP",
  "加载失败": "Ошибка загрузки",
  "全局": "Глобально",
  "全局（当前 profile）": "Глобально (текущий профиль)",
  "全局配置": "Глобальная конфигурация",
  "宿主管辖": "Под управлением хоста",
  "由 DSH 的 MCP 管理器管辖": "Управляется менеджером MCP DSH",
  "宿主管辖，只读": "Под управлением хоста, только чтение",
  "宿主管辖 · 只读": "Под управлением хоста · только чтение",
  "宿主的 MCP 管理器（只读）": "Менеджер MCP хоста (только чтение)",
  "宿主配置": "Конфигурация хоста",
  "同名宿主管辖": "Также под управлением хоста",
  "另有一个同名的宿主管辖 MCP 服务器，由 DSH 的 MCP 管理器挂载。本面板这一行可正常编辑；要改宿主管辖的那条，请到宿主侧（profile / 其它插件 / 设置页）。": "Есть ещё один MCP-сервер с тем же именем под управлением хоста, смонтированный менеджером MCP DSH. Эту строку панели можно редактировать как обычно; чтобы изменить сервер под управлением хоста, используйте сторону хоста (профиль / другой плагин / настройки).",
  "已移除但释放失败": "Удалён, но освобождение не удалось",
  "此服务器已从宿主配置中移除，但宿主未能确认清理完成；它只是残留记录，会在宿主完成清理或重启后消失。": "Этот сервер был удалён из конфигурации хоста, но хост не смог подтвердить очистку. Это лишь остаточная запись; она исчезнет после завершения очистки или перезапуска хоста.",
  "读取宿主管辖的 MCP 清单失败": "Не удалось прочитать список MCP под управлением хоста",
  "宿主 mcpManager.list() 返回了无效结果": "Хост mcpManager.list() вернул некорректный результат",
  "该服务器由宿主的 MCP 管理器管辖，本面板只读，不读取它的工具定义": "Этот сервер управляется менеджером MCP хоста; эта панель только для чтения и не читает определения его инструментов",
  "缺少凭据": "Нет учётных данных",
  "MCP 重连次数用尽，连接已放弃": "Попытки переподключения MCP исчерпаны, соединение закрыто",
  "连接已断开（未启用自动重连）": "Соединение разорвано (автопереподключение отключено)",
  "上一代连接未确认关闭，已阻止替换": "Закрытие предыдущего поколения соединения не подтверждено; замена заблокирована",
  "插件激活失败": "Не удалось активировать плагин",
  "关闭未确认或本地清理失败": "Закрытие не подтверждено или локальная очистка не удалась",
  "宿主侧配置（本面板不可见）": "Настроено на стороне хоста (здесь не видно)",
  "宿主侧决定": "Определяется хостом",
  "由 DSH 的 MCP 管理器管辖，本面板只读": "Управляется менеджером MCP DSH; эта панель только для чтения",
  "此 MCP 由 DSH 的 MCP 管理器管辖（profile / 其它插件 / 设置页）。本面板只读：连接、启停与配置请在宿主侧修改；这里只显示它的状态与工具数。": "Этот сервер MCP управляется менеджером MCP DSH (профиль / другой плагин / настройки). Эта панель только для чтения: подключение, включение и конфигурацию меняйте на стороне хоста; здесь показаны только состояние и число инструментов.",
  "项目配置": "Конфигурация проекта",
  "选择左侧的一个 MCP": "Выберите MCP слева",
  "这里会显示它的连接配置、已注册的工具，以及连接失败时的诊断。": "Здесь отображаются параметры подключения, зарегистрированные инструменты и диагностика ошибок подключения.",
  "选择左侧的一个技能": "Выберите навык слева",
  "这里会显示它的位置与调用权限、SKILL.md 正文，以及遮蔽或校验失败时的诊断。": "Здесь отображаются расположение и права на вызов, текст SKILL.md, а также диагностика затенения или ошибок проверки.",
  "没有匹配的 MCP": "Нет подходящих MCP",
  "没有全局 MCP": "Нет глобальных MCP",
  "没有匹配的全局 MCP": "Нет подходящих глобальных MCP",
  "没有发现技能。检查宿主是否挂载了 dsh-skill 内置插件。": "Навыки не найдены. Проверьте, подключён ли на хосте встроенный плагин dsh-skill.",
  "没有匹配的技能": "Нет подходящих навыков",
  "搜索 MCP…": "Поиск MCP…",
  "搜索全局 MCP…": "Поиск глобальных MCP…",
  "搜索技能…": "Поиск навыков…",
  "搜索服务、用途或提供方…": "Поиск по сервисам, назначению или поставщикам…",
  "搜索 skillhub.cn（回车）": "Поиск на skillhub.cn (Enter)",
  "搜索 MCP 服务": "Поиск сервисов MCP",
  "搜索技能": "Поиск навыков",
  "按分类浏览": "Просмотр по категориям",
  "按传输过滤": "Фильтр по транспорту",
  "按状态过滤": "Фильтр по статусу",
  "排序方式": "Порядок сортировки",
  "全部传输": "Все транспорты",
  "全部状态": "Все статусы",
  "添加 MCP": "Добавить MCP",
  "添加项目 MCP": "Добавить MCP проекта",
  "编辑 MCP": "Изменить MCP",
  "导入 MCP": "Импорт MCP",
  "导入 MCP（{scope}）": "Импорт MCP ({scope})",
  "导出项目 MCP": "Экспорт MCP проекта",
  "{chars} 字符": "Символов: {chars}",
  "重新读取最近日志": "Перечитать последние логи",
  "查看最近日志": "Показать последние логи",
  "没有采集到日志": "Логи не обнаружены",
  "最新的在最前（宿主只保留最近 12 条）": "Сначала новые (хост хранит последние 12 записей)",
  "读取日志失败": "Не удалось прочитать логи",
  "没有可写入的技能位置": "Нет доступной для записи папки навыков",
  "从本机选择技能文件（.md 或压缩包）导入到当前落点": "Выберите файл навыка (.md или архив) на этом компьютере и импортируйте его в текущее назначение",
  "选择要导入的技能文件": "Выберите файл навыка для импорта",
  "导入本机技能": "Импорт локального навыка",
  "引用未归还：refs {refs} > 会话 {sessions}": "Ссылки не возвращены: refs {refs} > сеансы {sessions}",
  "连接是旧配置建的（写盘后重载未完成）": "Соединение создано по старой конфигурации (перезагрузка после записи не завершена)",
  "读不出当前配置：{reason}": "Не удаётся прочитать текущую конфигурацию: {reason}",
  "作用域故障：{reason}": "Сбой области: {reason}",
  "同名条目多条：{names}": "Несколько записей с одинаковым именем: {names}",
  "{name}  refs {refs} / 会话 {sessions}": "{name}  refs {refs} / сеансы {sessions}",
  "读取连接诊断失败": "Не удалось прочитать диагностику соединения",
  "每条项目共享连接的引用与配置状态（排障用）": "Ссылки и состояние конфигурации для каждого общего соединения проекта (для диагностики)",
  "收起连接诊断": "Свернуть диагностику соединений",
  "没有活动的项目连接": "Нет активных соединений проекта",
  "连接诊断": "Диагностика соединений",
  "导出全局 MCP": "Экспорт глобального MCP",
  "导出全局": "Экспортировать глобальные",
  "导出全局层的 MCP 配置（JSON，可备份或迁移）。注意：面板添加过的条目已是实际值，可能含明文凭据": "Экспорт конфигурации MCP глобального уровня (JSON, для резервной копии или переноса). Внимание: записи, добавленные через панель, уже содержат реальные значения и могут включать учётные данные в открытом виде",
  "这是全局层的完整配置。⚠️ 字面写入的凭据会原样出现在这里，请按密钥对待。!!js 表达式保留源码；展示和导出不会把它求值为实际值。": "Это полная конфигурация глобального уровня. ⚠️ Буквально записанные учётные данные отображаются здесь как есть — обращайтесь с ними как с секретом. Выражения !!js сохраняют исходный код; при отображении и экспорте они не вычисляются.",
  "格式与 .dsh/mcp.json 一致：可以放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴到全局层就是同名更新）。全局层没有 exclude（那是项目屏蔽全局 MCP 的字段）。": "Формат совпадает с форматом .dsh/mcp.json. Файл можно поместить в .dsh/mcp.json целевого рабочего пространства или импортировать через «Импорт MCP» (импорт в глобальную конфигурацию обновит записи с теми же именами). В глобальной конфигурации нет поля exclude: оно позволяет проекту скрывать глобальные MCP.",
  "复制项目 MCP": "Копировать MCP проекта",
  "复制项目 MCP 到另一个工作区": "Копировать MCP проекта в другое рабочее пространство",
  "导出": "Экспорт",
  "复制到…": "Копировать в…",
  "排序 MCP": "Сортировать MCP",
  "排序技能": "Сортировать навыки",
  "更多操作": "Другие действия",
  "刷新列表": "Обновить список",
  "重连": "Переподключить",
  "重连本项目共享连接（拆掉旧连接并按当前配置重建，不影响其他会话）": "Переподключить общее подключение этого проекта (разорвать старое соединение и пересоздать по текущей конфигурации; другие сеансы не затрагиваются)",
  "导出本项目的 MCP 配置（JSON，可备份、跨机器迁移或分享）": "Экспортировать MCP-конфигурацию этого проекта (JSON — для резервного копирования, переноса на другую машину или обмена)",
  "把本项目的 MCP 复制到另一个已注册的工作区": "Копировать MCP этого проекта в другое зарегистрированное рабочее пространство",
  "npx 或 C:\\path\\to\\bin.exe": "npx или C:\\path\\to\\bin.exe",
  ".dsh/skills": ".dsh/skills",
  ".agents/skills": ".agents/skills",
  "项目 {name} · {detail}": "Проект {name} · {detail}",
  "Filesystem · 本地文件读写": "Filesystem · Локальное чтение и запись файлов",
  "Memory · 知识图谱记忆": "Memory · Память в виде графа знаний",
  "Sequential Thinking · 分步推理": "Sequential Thinking · Пошаговые рассуждения",
  "Time · 时区时间工具（需 uvx）": "Time · Инструменты времени и часовых поясов (требуется uvx)",
  "Git · 版本控制（需 uvx）": "Git · Контроль версий (требуется uvx)",
  "目标工作区当前有 {count} 个 MCP": "В целевом рабочем пространстве серверов MCP: {count}",
  "新增：{names}": "Добавлено: {names}",
  "、": ", ",
  "：": ": ",
  "覆盖同名：{names}": "Перезаписать одноимённые: {names}",
  "跳过同名（保留目标原配置）：{names}": "Пропустить одноимённые (сохранить исходную конфигурацию цели): {names}",
  "没有要写入的条目": "Нет элементов для записи",
  "{total} 个服务 · {on} 启用{suffix}": "Серверов: {total} · включено: {on}{suffix}",
  " · {count} 失败": " · сбоев: {count}",
  "{total} 个技能 · {on} 已启用{suffix}": "Навыков: {total} · включено: {on}{suffix}",
  " · {count} 已停用": " · отключено: {count}",
  "：已启用": ": включено",
  "：已禁用": ": Отключено",
  "禁用": "Отключить",
  "来自其他配置层，只读": "Из другого слоя конфигурации, только для чтения",
  "已屏蔽：": "Заблокировано: ",
  "可见：": "Видно: ",
  "已在此项目屏蔽，点击恢复可见": "Заблокировано в этом проекте, нажмите, чтобы снова показать",
  "在此项目可见，点击屏蔽": "Видно в этом проекте, нажмите, чтобы заблокировать",
  "已屏蔽": "Заблокировано",
  "复制 {label}": "Копировать {label}",
  "隐藏 {label}": "Скрыть {label}",
  "显示 {label}": "Показать {label}",
  "显示/隐藏 {label}": "Показать/скрыть {label}",
  "此 MCP 由全局配置提供。要改它的连接配置，请切到「全局」标签页；在这里只能决定它对本项目是否可见。": "Этот MCP предоставлен глобальной конфигурацией. Чтобы изменить параметры подключения, перейдите на вкладку «Глобальные»; здесь можно только определить, виден ли он этому проекту.",
  "以下项目也定义了同名 serverName：{names}。DSH 0.1.5 起各注册作用域可独立使用同名；更早的版本按全进程唯一判定，同名会导致其中一份启动失败。": "Следующие проекты также определяют serverName: {names}. Начиная с DSH 0.1.5 каждое пространство регистрации может независимо использовать одно и то же имя; в более ранних версиях требовалась уникальность в пределах всего процесса, поэтому при совпадении имён один из них не запускался.",
  "工具命名与其他 serverName 前缀重叠，无法可靠判断归属；请避免在 serverName 中使用双下划线。": "Имена инструментов пересекаются с префиксами других serverName, поэтому принадлежность нельзя определить надёжно; избегайте двойных подчёркиваний в serverName.",
  "serverName 同名冲突": "Конфликт одинаковых serverName",
  "已在此项目屏蔽": "Заблокирован в этом проекте",
  "在此项目可见": "Виден в этом проекте",
  "来自 mcp-client 最近日志": "Из последних журналов mcp-client",
  "连接信息": "Сведения о подключении",
  "传输": "Транспорт",
  "命令": "Команда",
  "参数": "Аргументы",
  "工作目录": "Рабочий каталог",
  "是": "Да",
  "配置来源": "Источник конфигурации",
  "{base}，另有 {count} 条同名条目由其他配置层提供（{ids}）": "{base}, плюс записи с тем же именем из другого слоя конфигурации — {count} ({ids})",
  "同一 serverName 在 loader 里还有 {count} 条条目，由其他配置层提供（{items}）。mcp-client 在连接期按作用域判重，同名条目里只有一条能连上；本面板只能编辑/移除属于当前 profile 的那条。": "В loader для того же serverName есть дополнительные записи из других слоёв конфигурации: {count} ({items}). При подключении mcp-client отбрасывает дубликаты в одной области регистрации, поэтому подключиться может только одна запись с таким именем. На этой панели можно изменять и удалять только запись текущего профиля.",
  "（已禁用）": " (отключено)",
  "项目配置 .dsh/mcp.json（可编辑，本项目会话共享一份连接）": "Конфигурация проекта .dsh/mcp.json (редактируемая; сеансы в этом проекте совместно используют одно подключение)",
  "当前 Web profile（可编辑）": "Текущий веб-профиль (редактируемый)",
  "其他 bundle / Agent（只读）": "Другие бандлы / агенты (только для чтения)",
  "调用超时": "Тайм-аут вызова",
  "启动失败策略": "Стратегия при сбое запуска",
  "阻止插件启动": "Блокировать запуск плагина",
  "记录错误并继续": "Записать ошибку и продолжить",
  "自动重连": "Автопереподключение",
  "{min}–{max} ms，最多 {attempts} 次": "от {min} до {max} мс, не более {attempts} раз",
  "环境变量": "Переменные среды",
  "环境变量 {name}": "Переменная среды {name}",
  "请求头": "Заголовки",
  "请求头 {name}": "Заголовок {name}",
  "工具（{count}）": "Инструменты ({count})",
  "工具归属存在命名歧义": "Принадлежность инструмента неоднозначна",
  "尚无会话持有该项目连接，或连接尚未就绪": "Ни одна сессия пока не удерживает подключение для этого проекта, или подключение не готово",
  "暂无工具": "Пока нет инструментов",
  "未检测到配置层冲突或工具归属歧义。": "Конфликты слоёв конфигурации или неоднозначность принадлежности инструментов не обнаружены.",
  "请填写 MCP 名称": "Укажите имя MCP",
  "隐藏原值：": "Скрыть исходное значение: ",
  "显示原值：": "Показать исходное значение: ",
  "从预设模板快速填充（可选，命令需本机 npx/uvx）": "Быстрое заполнение по предустановленному шаблону (необязательно; для команды нужны локальные npx/uvx)",
  "选择预设模板": "Выберите предустановленный шаблон",
  "— 选择预设 —": "— Выберите пресет —",
  "MCP 名称（唯一标识，不可改）": "Имя MCP (уникальный идентификатор, нельзя изменить)",
  "传输类型": "Тип транспорта",
  "HTTP（远程）": "HTTP (удалённый)",
  "stdio（本地进程）": "stdio (локальный процесс)",
  "参数（每行一个，原样传给进程）": "Аргументы (по одному в строке, передаются процессу как есть)",
  "工作目录 cwd（可选）": "Рабочий каталог cwd (необязательно)",
  "请求头（可选）": "Заголовки (необязательно)",
  "环境变量（可选，值写 !!js process.env.KEY 引用密钥）": "Переменные окружения (необязательно; чтобы сослаться на секрет, укажите в значении !!js process.env.KEY)",
  "Bearer … 或 !!js process.env.KEY": "Bearer … или !!js process.env.KEY",
  "删除此项": "Удалить эту запись",
  "删除 {name}": "Удалить {name}",
  "配置项": "Записи конфигурации",
  "+ 添加": "+ Добавить",
  "运行策略": "Политика выполнения",
  "工具调用超时（毫秒）": "Тайм-аут вызова инструмента (мс)",
  "首次连接失败时阻止插件启动": "Блокировать запуск плагина при сбое первого подключения",
  "不支持的配置值": "Неподдерживаемое значение конфигурации",
  "全局配置（在此只读）": "Глобальная конфигурация (здесь только для чтения)",
  "项目配置 .dsh/mcp.json（当前面板只读）": "Конфигурация проекта .dsh/mcp.json (в этой панели только для чтения)",
  "当前 Web profile（当前面板只读）": "Текущий Web profile (в этой панели только чтение)",
  "请选择新的布尔值": "Выберите новое логическое значение",
  "请为字段 {field} 提供新值，或恢复保留原值": "Укажите новое значение для поля {field} или оставьте исходное значение",
  "数字字段必须填写有效数字": "Для числовых полей требуется допустимое число",
  "表达式（原值已隐藏）": "Выражение (исходное значение скрыто)",
  "表达式配置（未求值）": "Конфигурация выражения (не вычислена)",
  "此配置只读，不能在这里保存": "Эта конфигурация доступна только для чтения, сохранить её здесь нельзя",
  "无法识别传输类型，不能安全编辑": "Тип транспорта не распознан, редактирование небезопасно",
  "部分配置值不受当前面板支持，请在源配置中修正": "Некоторые значения конфигурации не поддерживаются этой панелью; исправьте их в исходной конфигурации",
  "配置值缺少可编辑的类型信息，请刷新后重试": "В значениях конфигурации отсутствует информация о редактируемом типе; обновите страницу и повторите попытку",
  "字段 {field} 使用表达式，展示时不求值；保留时不改原文": "Поле {field} использует выражение: при отображении оно не вычисляется, а при сохранении исходный текст остаётся без изменений",
  "字段 {field} 的值不受当前面板支持": "Значение поля {field} не поддерживается этой панелью",
  "保留现有表达式：{field}": "Сохранить текущее выражение: {field}",
  "此字段保留原值；取消保留后按下方新值替换": "Поле сохраняет исходное значение; снимите флажок, чтобы заменить его новым значением ниже",
  "否": "Нет",
  "全部延迟": "Отложить все",
  "取消全部延迟": "Отменить отложение всех",
  "延迟": "Отложено",
  "全量": "Постоянно загружен",
  "该服务器不属于本插件的配置，延迟开关要回到它自己的作用域里改": "Этот сервер не настраивается этим плагином; отложение нужно менять там, где он задан",
  "整台默认按需：模型通过工具搜索按需加载。点击把整台设为全量常驻。": "Весь сервер по умолчанию загружается по требованию через поиск по инструментам. Нажмите, чтобы сделать весь сервер постоянно загруженным.",
  "整台默认常驻：工具每轮都在上下文里。点击把整台切到按需加载。": "Весь сервер по умолчанию постоянно загружен: инструменты на каждом ходу присутствуют в контексте. Нажмите, чтобы переключить весь сервер на загрузку по требованию.",
  "（另有 {count} 个工具在「工具」页单独设置，仍按那里生效）": "Настройки инструментов на странице «Инструменты»: {count}; они продолжают действовать",
  "{count} 个工具在「工具」页被单独设置，仍按那里生效": "Инструменты с отдельными настройками: {count}; эти настройки по-прежнему действуют",
  "{count} 单独设置": "Отдельно настроено: {count}",
  "ToolSearch 总开关生效中（所有工具常驻），服务器级开关不生效": "Действует главный переключатель ToolSearch (все инструменты загружены постоянно); переключатель уровня сервера не действует",
  "ToolSearch 总开关（DSH_MCP_TOOL_SEARCH=off）生效中：所有工具常驻，本页设置暂不生效；关掉开关后设置会恢复。": "Действует главный переключатель ToolSearch (DSH_MCP_TOOL_SEARCH=off): все инструменты загружены постоянно, настройки на этой странице пока не действуют; после отключения переключателя настройки восстановятся.",
  "当前整体方案为「全部常驻」（配置里写的），服务器级开关不生效": "Текущая общая схема — «все постоянно» (задано в конфигурации); переключатель уровня сервера не действует",
  "已把 {name} 的默认加载方式设为延迟": "Для {name} установлен способ загрузки по умолчанию «по запросу»",
  "已把 {name} 的默认加载方式设为全量": "Для {name} установлен способ загрузки по умолчанию «полная загрузка»",
  "已把全部 MCP 的默认加载方式设为延迟": "Все MCP-серверы теперь по умолчанию загружаются по требованию",
  "已把全部 MCP 的默认加载方式设为全量": "Все MCP-серверы теперь по умолчанию полностью резидентны",
  "加载方式": "Режим загрузки",
  "按需加载（{count} 个工具可通过工具搜索加载）": "По требованию · инструментов: {count} · доступны через поиск по инструментам",
  "全量常驻（{count} 个工具每轮都在上下文里）": "Постоянно в контексте · инструментов: {count}",
  "混合（{total} 个中 {resident} 个常驻 / {deferred} 个按需）{extra}": "Смешанный ({resident} постоянно / {deferred} по запросу из {total}){extra}",
  "；{count} 个工具在「工具」页单独设置": "Отдельные настройки на странице «Инструменты»: {count}",
  "整台设为延迟（尚无工具）": "Сервер по умолчанию — по запросу (инструментов пока нет)",
  "整台设为全量（尚无工具）": "Сервер по умолчанию — постоянно (инструментов пока нет)",
  "加载方式（延迟 / 全量）在服务器列表的芯片与「工具」页里改；这里只管连接与超时。": "Режим загрузки (по запросу / постоянно) меняется в чипе списка серверов и на странице «Инструменты»; здесь — только подключение и тайм-ауты.",
  "把当前 Web profile 的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效": "Загрузить серверы MCP текущего веб-профиля по требованию. Количество: {count}; модель загружает их через поиск по инструментам. Индивидуальные настройки на странице «Инструменты» остаются в силе",
  "把当前 Web profile 的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效": "Сделать серверы MCP текущего веб-профиля постоянно загруженными. Количество: {count}; индивидуальные настройки на странице «Инструменты» остаются в силе",
  "把该项目的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效": "Загрузить серверы MCP этого проекта по требованию. Количество: {count}; модель загружает их через поиск по инструментам. Индивидуальные настройки на странице «Инструменты» остаются в силе",
  "把该项目的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效": "Сделать серверы MCP этого проекта постоянно загруженными. Количество: {count}; индивидуальные настройки на странице «Инструменты» остаются в силе",
  "跟随服务器": "Как на сервере",
  "跟随全局": "Как глобально",
  "宿主默认": "По умолчанию хоста",
  "（未单独设置）": " (не задано отдельно)",
  "整台：{value}{follow}": "По умолчанию для сервера: {value}{follow}",
  "整台默认在 MCP 列表的芯片上改；这里只显示结果": "Значение по умолчанию для сервера меняется в чипе списка MCP; здесь отображается только результат",
  "整体方案为「全部常驻」（配置里写的）：本页的逐工具设置会保留，但此刻不生效。": "Общий режим — «Все постоянно активны» (задано в конфигурации): настройки отдельных инструментов на этой странице сохранены, но сейчас не действуют.",
  "{source}（{value}）": "Источник: {source}; значение: {value}",
  "不单独设置这个工具：使用上一级的决定（当前：{value}）": "Не задавать для этого инструмента отдельно: использовать решение верхнего уровня (сейчас: {value})",
  "不跟随上一级设置": "Не следовать настройке верхнего уровня",
  "单独设置": "Переопределено",
  "有覆盖": "Переопределено",
  "我的分组": "Мои группы",
  "未分组": "Без группы",
  "+ 新建分组": "+ Новая группа",
  "新建分组": "Новая группа",
  "重命名分组": "Переименовать группу",
  "重命名": "Переименовать",
  "删除分组": "Удалить группу",
  "删除": "Удалить",
  "确定": "ОК",
  "分组名称": "Название группы",
  "例如：表格工具": "Например: инструменты для таблиц",
  "组名不能为空": "Название группы не может быть пустым",
  "组名已存在": "Такое название группы уже существует",
  "分组是全局的；切到「全局」作用域里改": "Группы глобальные; чтобы изменить их, переключитесь на область «Глобально»",
  "分组操作": "Действия с группой",
  "整组加载方式": "Режим загрузки группы",
  "跟随宿主默认": "Как у хоста по умолчанию",
  "跟随": "Следовать",
  "跟随分组「{name}」": "Следовать группе «{name}»",
  "不单独设置这个分组：成员跟随宿主默认": "Не задавать эту группу отдельно: участники следуют значению по умолчанию хоста",
  "把选中的 {count} 个加进来": "Добавить выбранные элементы: {count}",
  "加入选中的 {count} 个": "Добавить выбранные элементы: {count}",
  "还没有工具：勾选上面的工具后点「加入分组」": "Инструментов пока нет: отметьте инструменты выше и нажмите «Добавить в группу»",
  "{count} 个在自定义分组里": "В пользовательских группах: {count}",
  "这些工具已归入自定义分组，去「我的分组」里管理": "Эти инструменты входят в пользовательские группы — управляйте ими в разделе «Мои группы»",
  "{count} 个工具将回到「未分组」并跟随宿主默认；它们自己的逐工具设置不受影响。": "Инструменты вернутся в «Без группы» и будут следовать настройке хоста по умолчанию. Количество: {count}; индивидуальные настройки не изменятся.",
  "批量设置": "Массовые настройки",
  "匹配 {count} 个": "Совпадений: {count}",
  "已选 {count} 个 · 共匹配 {total} 个": "Выбрано: {count} · совпадений: {total}",
  "设为常驻": "Сделать резидентным",
  "设为按需": "Сделать по требованию",
  "存为分组": "Сохранить как группу",
  "撤销这一步": "Отменить этот шаг",
  "清空选择": "Очистить выбор",
  "加入分组": "Добавить в группу",
  "加入分组…": "Добавить в группу…",
  "新建分组…": "Новая группа…",
  "选择 {name}": "Выбрать {name}",
  "选择这一组的全部工具": "Выбрать все инструменты этой группы",
  "没有可设置的工具。": "Нет инструментов для настройки.",
  "没有匹配的工具": "Нет подходящих инструментов",
  "其他工具": "Другие инструменты",
  "只看 {name}": "Только {name}",
  "只看这台": "Только этот сервер",
  "显示全部": "Показать все",
  "未归属": "Не назначено",
  "全部常驻": "Все постоянные",
  "全部按需": "Все по требованию",
  "{resident} 常驻 / {deferred} 按需": "{resident} постоянных / {deferred} по требованию",
  "{policy} · {count} 个单独设置": "{policy} · отдельных настроек: {count}",
  "搜索设置": "Поиск настроек",
  "搜索设置是全局配置；切到「全局」作用域里改。": "Настройки поиска глобальны; чтобы изменить их, переключитесь на область «Глобально».",
  "作用域": "Область",
  "更多作用域（{count}）": "Других областей: {count}",
  "类型": "Тип",
  "按类型筛选": "Фильтр по типу",
  "内置": "Встроенные",
  "其他": "Другие",
  "MCP 服务器": "MCP-серверы",
  "内置工具（按用途）": "Встроенные инструменты (по назначению)",
  "工具箱插件": "Плагин Toolbox",
  "本插件": "Этот плагин",
  "其他插件与未识别": "Другие плагины и нераспознанные",
  "文件": "Файлы",
  "命令与终端": "Команды и терминалы",
  "桌面操作": "Управление рабочим столом",
  "网络": "Веб",
  "MCP 资源": "Ресурсы MCP",
  "任务与后台": "Задачи и фоновые задания",
  "子代理与团队": "Субагенты и команды",
  "消息": "Сообщения",
  "技能与交互": "Навыки и взаимодействие",
  "定时": "Расписания",
  "代码与工作区": "Код и рабочая область",
  "宿主与插件": "Хост и плагины",
  "其他内置": "Другие встроенные",
  "按宿主已知工具名归类，实际来源以当前部署为准。": "Встроенные инструменты сгруппированы по известным именам инструментов хоста; фактический источник зависит от текущего развёртывания.",
  "按服务器 / 用途分组": "Сгруппировано по серверу / назначению",
  "在工具页管理": "Управление на странице инструментов",
  "加载方式（整台默认与逐工具）在「工具」页按服务器分组管理；这里显示已注册的工具与参数。": "Способ загрузки (по умолчанию для сервера и для каждого инструмента) управляется группами серверов на странице «Инструменты»; здесь показаны зарегистрированные инструменты и их параметры.",
  "工具": "Инструменты",
  "放弃修改": "Отменить изменения",
  "保存已完成，但重新读取失败：{error}": "Сохранено, но не удалось перезагрузить: {error}",
  "已保存工具加载策略": "Политика загрузки инструментов сохранена",
  "目录上限": "Лимит каталога",
  "目录上限需要一个正整数": "Для лимита каталога требуется положительное целое число.",
  "工具加载": "Загрузка инструментов",
  "可设置": "Настраиваемый",
  "常驻": "Постоянный",
  "按需": "По запросу",
  "每轮都在上下文里": "В контексте на каждом ходу",
  "搜索命中后加载": "Загружается после совпадения в поиске",
  "受保护": "Защищено",
  "已改 {count} 项": "Изменено элементов: {count}",
  "已改 {count} 项 + 参数": "Изменено элементов: {count} + настройки",
  "参数已修改": "Настройки изменены",
  "未保存，保存后下一次请求生效": "Не сохранено; применится к следующему запросу после сохранения",
  "目录默认全部列出，只有工具特别多时才需要设上限。": "По умолчанию каталог показывает все инструменты; ограничение нужно только при очень большом их количестве.",
  "参数已保存": "Настройки сохранены",
  "最多字符数": "Максимальное количество символов",
  "按名称或用途搜索": "Поиск по названию или назначению",
  "按加载策略筛选": "Фильтр по политике загрузки",
  "没有匹配的工具。": "Подходящие инструменты не найдены.",
  "正在读取…": "Загрузка…",
  "默认": "По умолчанию",
  "断开后自动重连": "Автопереподключение после разрыва соединения",
  "首次延迟 ms": "Начальная задержка, мс",
  "最大延迟 ms": "Максимальная задержка, мс",
  "最大尝试次数": "Максимальное число попыток",
  "读取 MCP 目录失败": "Не удалось прочитать каталог MCP",
  "移除失败：{name}": "Не удалось удалить: {name}",
  "已移除 {names}": "Удалено: {names}",
  "安装 MCP 失败": "Не удалось установить MCP",
  "已配置": "Настроено",
  "需密钥": "Требуется секрет",
  "需连接信息": "Требуются данные подключения",
  "免密钥": "Секрет не требуется",
  "全局已装": "Установлено глобально",
  "需填参数": "Требуются аргументы",
  "安装后需编辑，替换 {names}": "Изменить после установки, заменив {names}",
  "密钥：{names}": "Секреты: {names}",
  "连接：{names}": "Подключения: {names}",
  "已写入{scope}": "Записано в {scope}",
  "本项目配置": "Конфигурация этого проекта",
  "需先填参数": "Сначала укажите параметры",
  "全局已装 · 可加一份项目副本": "Установлено глобально · можно добавить копию в проект",
  "可直接安装": "Готово к установке",
  "打开官方文档": "Открыть официальную документацию",
  "MCP 发现市场": "Маркетплейс обнаружения MCP",
  "安装到": "Установить в",
  "安装到哪个作用域": "В какую область установить",
  "内置 MCP 目录": "Встроенный каталог MCP",
  "正在读取目录…": "Чтение каталога…",
  "{total} 个服务 · 已配置 {installed} 个 · 装入{scope}": "{total} сервисов · настроено {installed} · установка в {scope}",
  "本项目 {name}": "Этот проект {name}",
  "未配置优先": "Сначала ненастроенные",
  "只要免密钥": "Только без ключа",
  "显示 {visible} / {total}": "Показано {visible} / {total}",
  "读取目录失败": "Не удалось прочитать каталог",
  "移除失败": "Не удалось удалить",
  "安装失败": "Не удалось установить",
  "没有匹配的服务，换个关键词或分类试试": "Подходящих сервисов нет — попробуйте другой запрос или категорию",
  "目录是空的": "Каталог пуст",
  "收录 ≠ 背书。": "Публикация ≠ одобрение.",
  "内置目录只保证「命令与协议形态已核对」，不审查服务端行为。装上之前请确认来源可信——尤其是需要密钥或连接信息的那些。": "Встроенный каталог подтверждает только то, что команда и формат протокола проверены; поведение сервера он не проверяет. Перед установкой убедитесь, что источнику можно доверять — особенно если сервису нужны секреты или параметры подключения.",
  "读取本机客户端配置失败": "Не удалось прочитать локальную конфигурацию клиента",
  "这条配置里没有可导入的 MCP": "В этой конфигурации нет MCP, доступных для импорта",
  "预览失败": "Не удалось создать предпросмотр",
  "JSON 解析失败": "Не удалось разобрать JSON",
  "导入失败": "Не удалось выполнить импорт",
  "替换会删除{scope}": "Замена удалит {scope}",
  "该项目": "этот проект",
  "当前 Web profile": "Текущий Web profile",
  "{warning}中未出现在 JSON 里的 MCP。确认继续？": "MCP из {warning}, которых нет в JSON. Все равно продолжить?",
  "{warning}中未出现在这份来源里的 MCP。确认继续？": "MCP из {warning}, которых нет в этом источнике. Продолжить?",
  "无": "Нет",
  "更新：{names}": "Обновление: {names}",
  "移除：{names}": "Удаление: {names}",
  "提示：{warning}": "Примечание: {warning}",
  "项目级": "Уровень проекта",
  "没检测到这个项目的项目级 MCP 配置（.mcp.json / .codex/config.toml / .pi/mcp.json / opencode.json 等），可在下面手动粘贴": "Конфигурация MCP уровня проекта для этого проекта не обнаружена (.mcp.json / .codex/config.toml / .pi/mcp.json / opencode.json и т.д.) — можно вставить вручную ниже",
  "没检测到本机客户端的全局 MCP 配置（~/.claude.json / ~/.codex/config.toml / ~/.config/opencode/opencode.json 等），可在下面手动粘贴": "Глобальная конфигурация MCP локальных клиентов не обнаружена (~/.claude.json / ~/.codex/config.toml / ~/.config/opencode/opencode.json и т.д.) — можно вставить вручную ниже",
  "导入 MCP{scope}": "Импорт MCP {scope}",
  "（{name}）": " — область {name}",
  "从本机客户端导入{layer}配置（只读，不修改它们的文件）": "Импорт конфигурации {layer} из локальных клиентов (только чтение, их файлы не изменяются)",
  "正在扫描本机客户端配置…": "Сканирование конфигураций локальных клиентов…",
  "{count} 个 MCP：{names}": "Число серверов MCP: {count}; имена: {names}",
  "没有可导入的 MCP": "Нет MCP для импорта",
  "含需掩码字段：{names}（导入后在详情页可用眼睛查看）": "Содержит поля для маскировки: {names} (после импорта их можно посмотреть на странице деталей по значку глаза)",
  "环境变量未设置：{names}（导入后该处会得到空值）": "Переменные окружения не заданы: {names} (после импорта они будут пустыми)",
  "{count} 条提示，导入时逐条列出": "Замечаний: {count}; при импорте они перечисляются по одному",
  "或粘贴 JSON：支持 Claude/Cursor/Cline/Roo 的 mcpServers、VS Code 的 servers，以及单个 MCP 对象": "Или вставьте JSON: поддерживаются mcpServers из Claude/Cursor/Cline/Roo, servers из VS Code и одиночный объект MCP",
  "合并（同名更新）": "Объединить (обновление по имени)",
  "替换该项目": "Заменить этот проект",
  "替换当前 Profile": "Заменить текущий профиль",
  "取消选择来源": "Очистить выбранный источник",
  "导入中…": "Импорт…",
  "确认从来源导入": "Подтвердить импорт из источника",
  "解析中…": "Разбор…",
  "预览": "Предпросмотр",
  "确认导入": "Подтвердить импорт",
  "解析并预览": "Разобрать и показать предпросмотр",
  "导出失败": "Ошибка экспорта",
  "已开始下载 {filename}": "Загрузка началась: {filename}",
  "下载失败：{error}（可改用「复制 JSON」）": "Не удалось загрузить: {error} (можно использовать «Копировать JSON»)",
  "导出项目 MCP{scope}": "Экспорт MCP проекта{scope}",
  "正在读取项目配置…": "Чтение конфигурации проекта…",
  "共 {count} 个 MCP{suffix}": "Всего серверов MCP: {count}{suffix}",
  "，含 exclude（{names}）": ", включая exclude ({names})",
  "这是完整配置：字面写死的凭据（URL 里的 token、字面 header / env 值）会原样出现在这里，请按密钥对待。用 ${VAR} 引用的位置保持引用写法，不会被解析成明文。": "Это полная конфигурация: жёстко прописанные учётные данные (токены в URL, буквальные значения header / env) отображаются здесь как есть — обращайтесь с ними как с секретами. Ссылки вида ${VAR} сохраняются в виде ссылок и не подставляются открытым текстом.",
  "格式与 .dsh/mcp.json 一致：可以直接放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴只读取 mcpServers，exclude 需要手动设）。": "Формат совпадает с .dsh/mcp.json: можно вставить напрямую в .dsh/mcp.json целевого рабочего пространства или вставить обратно через «Импорт MCP» (при вставке читается только mcpServers; exclude нужно задать вручную).",
  "无法预览目标工作区": "Не удалось открыть предпросмотр целевого рабочего пространства",
  "源：{source}。复制在宿主内完成，配置与凭据不会经过浏览器。": "Источник: {source}. Копирование выполняется внутри хоста; конфигурация и учётные данные не проходят через браузер.",
  "目标工作区": "Целевое рабочее пространство",
  "选择目标工作区…": "Выберите целевое рабочее пространство…",
  "{name}（{count} 个 MCP）{suffix}": "Сервер {name}: MCP: {count}{suffix}",
  " · 配置无效": " · некорректная конфигурация",
  "没有其他已注册的工作区：先在 DSH 里打开另一个项目，它会出现在顶部标签页里。": "Других зарегистрированных рабочих пространств нет: сначала откройте другой проект в DSH, и он появится на верхней панели вкладок.",
  "要复制的 MCP（{selected}/{total}）": "MCP для копирования ({selected}/{total})",
  "全不选": "Снять все",
  "全选": "Выбрать все",
  "目标已有同名条目时按下方选择处理": "Если в цели уже есть элемент с тем же именем, применить выбранный ниже вариант",
  "跳过目标同名": "Пропускать одноимённые в цели",
  "覆盖目标同名": "Перезаписывать одноимённые в цели",
  "写入结果预览": "Предпросмотр результата записи",
  "正在读取目标工作区配置…": "Чтение конфигурации целевого рабочего пространства…",
  "选择已变化，正在按当前选择重算…": "Выбор изменён, выполняется пересчёт для текущего выбора…",
  "等预览算出当前选择的结果": "Дождитесь расчёта предпросмотра для текущего выбора",
  "复制中…": "Копирование…",
  "已刷新项目 MCP，共 {count} 个": "MCP проекта обновлены. Всего: {count}",
  "已刷新，共 {count} 个 MCP": "Обновлено MCP: {count}",
  "{method} 成功": "{method} выполнено успешно",
  "{method} 失败": "{method} не удалось",
  "已启用 ": "Включено ",
  "已禁用 ": "Отключено ",
  "已重连 {name}": "Повторно подключено {name}",
  "已请求重连 {name}": "Запрошено переподключение {name}",
  "确认移除 MCP「{name}」？将从{scope}中删除。": "Удалить MCP «{name}»? Он будет удалён из {scope}.",
  "当前 Web profile 配置": "Текущая конфигурация веб-профиля",
  "已屏蔽 {name}，对运行中的会话立即生效": "{name} заблокирован, изменения сразу действуют для запущенных сессий",
  "已取消屏蔽 {name}，对运行中的会话立即生效": "{name} разблокирован, изменения сразу действуют для запущенных сессий",
  "该 MCP 来自其他配置层，配置只读，无法查看具体值": "Этот MCP из другого слоя конфигурации; конфигурация доступна только для чтения, просмотреть конкретные значения нельзя",
  "读取配置失败": "Не удалось прочитать конфигурацию",
  "已保存 {name}": "{name} сохранён",
  "已添加 {name}": "Добавлено: {name}",
  "保存失败": "Не удалось сохранить",
  "添加失败": "Не удалось добавить",
  "已导入 MCP": "MCP импортирован",
  "已安装所选 MCP": "Выбранный MCP установлен",
  "已复制": "Скопировано",
  "调用失败": "Ошибка вызова",
  "（配置无效：{error}）": "(Недопустимая конфигурация: {error})",
  "技能服务未连接": "Сервис навыков не подключён",
  "{count} 个项目 MCP 未能挂载到会话": "Не удалось подключить к сессии проектные MCP. Количество: {count}",
  "。首个原因：{reason}　点开对应条目查看每一条的具体错误。": ". Первая причина: {reason} Откройте соответствующий пункт, чтобы увидеть конкретную ошибку по каждой из них.",
  "　本项目当前有 {count} 个会话在运行。": "В этом проекте сейчас есть запущенные сессии. Количество: {count}.",
  "{count} 个项目 MCP 的工具无法隔离（会出现在所有项目的会话里）": "Инструменты проектных MCP невозможно изолировать. Количество: {count}; они будут видны в сессиях всех проектов.",
  "屏蔽未能写入会话作用域": "Не удалось записать блокировку в область действия сессии",
  "正在升级到 v{version}…": "Обновление до v{version}…",
  "已升级到 v{version}，重启宿主后生效": "Обновлено до v{version}; вступит в силу после перезапуска хоста",
  "升级失败：{text}": "Не удалось обновить: {text}",
  "本地链接安装，无法一键升级{suffix}": "Установка по локальной ссылке, обновление в один клик недоступно{suffix}",
  "（当前 v{version}）": "(текущая v{version})",
  "新版本 v{version} 可用": "Доступна новая версия v{version}",
  "宿主代码在进程内执行，不重启等于没升级。": "Код хоста выполняется внутри процесса: без перезапуска обновление не вступит в силу.",
  "升级由官方 pluginManager 执行，装完需要重启宿主。": "Обновление выполняется официальным pluginManager; после установки требуется перезапуск хоста.",
  "升级由官方 pluginManager 执行，装完需要重启宿主": "Обновление выполняется официальным pluginManager; после установки требуется перезапуск хоста",
  "升级": "Обновить",
  "看这次改了什么": "Посмотреть изменения",
  "查看更新方式": "Посмотреть способ обновления",
  "本版本内不再提示": "Больше не показывать в этой версии",
  "写入当前 Web profile 的 MCP 配置，所有项目共享": "Запись конфигурации MCP в текущий Web-профиль, общая для всех проектов",
  "{path}（.dsh/mcp.json，只对该项目的会话生效）": "{path} (.dsh/mcp.json, действует только для сессий этого проекта)",
  "还没有项目 MCP。点上方「添加项目 MCP」，或去「发现市场」安装。": "Проектных MCP пока нет. Нажмите «Добавить проектный MCP» выше или установите в «Обзоре маркетплейса».",
  "共享的全局 MCP": "Общий глобальный MCP",
  "项目 MCP": "MCP проекта",
  "此项目还没有 MCP": "В этом проекте пока нет MCP",
  "MCP 来源": "Источник MCP",
  "全局共享": "Общий глобальный",
  "搜索参数需要正整数": "Параметры поиска должны быть целыми положительными числами",
  "已显示 {shown} / 共 {total} 条": "Показано {shown} из {total}",
  "正在连接 skills 服务…": "Подключение к службе skills…",
  "{visible}/{total} 可见": "Видно {visible}/{total}",
  "新版本与当前 DSH 不兼容，未升级。": "Новая версия несовместима с текущим DSH; обновление не выполнено.",
  "该包没有声明组合包，不能作为插件安装。": "Этот пакет не объявляет пакет-набор, поэтому не может быть установлен как плагин.",
  "版本号不合法，未升级。": "Недопустимый номер версии; обновление не выполнено.",
  "无法确定要升级哪个包，未升级。": "Не удалось определить, какой пакет обновлять; обновление не выполнено.",
  "在 profile 里找不到这个插件，未升级。": "Плагин не найден в профиле; обновление не выполнено.",
  "宿主正在停止，未升级；请重启后再试。": "Хост останавливается; обновление не выполнено. Перезапустите и попробуйте снова.",
  "该包正在被使用，未升级。": "Пакет используется; обновление не выполнено.",
  "构建授权已过期，未升级；请重试。": "Срок действия авторизации сборки истёк; обновление не выполнено. Повторите попытку.",
  "当前 profile 由应用托管，不允许在这里改动。": "Текущий профиль управляется приложением и не может быть изменён здесь.",
  "这一项无法被单独改动（随 DSH 提供）。": "Этот элемент нельзя изменить отдельно (поставляется вместе с DSH).",
  "错误码 {code}": "Код ошибки {code}",
  "pnpm 退出码 {code}": "Код выхода pnpm: {code}",
  "升级失败（{bits}）：": "Не удалось выполнить обновление ({bits}):",
  "，": ", ",
  "升级失败：": "Не удалось выполнить обновление:",
  "升级失败（{bits}）。": "Не удалось выполнить обновление ({bits}).",
  "升级失败。": "Не удалось обновить.",
  "本次更新内容": "Что нового в этом обновлении",
  "v{version} 的更新": "Что нового в версии {version}",
  "这些变化你可能想知道": "Эти изменения могут вас заинтересовать",
  "知道了": "Понятно",
  "已让位给另一个 MCP 管理插件": "Уступил место другому плагину управления MCP",
  "检测到 {name} 已挂载，本面板不再注册入口，以免两个面板互相遮挡、同时改写同一份配置。": "Обнаружено, что {name} уже подключён, поэтому эта панель больше не регистрирует точку входа, чтобы панели не перекрывали друг друга и не изменяли одну и ту же конфигурацию.",
  "另一个 MCP 管理插件": "Другой плагин управления MCP",
  "卸载其中一个后重启 DSH 即可恢复。": "Удалите один из них и перезапустите DSH, чтобы восстановить работу.",
  "旧机制停用": "Устаревший механизм отключён",
  "已停用": "Отключено",
  "模型不会自动调用它": "Модель не будет вызывать его автоматически",
  "模型不用": "Не вызывается моделью",
  "你不能用 /名字 手动调用它": "Вы не можете вызвать его вручную с помощью /имя",
  "不可手调": "Недоступно для ручного вызова",
  "模型只会收到「{scope}」那一份": "Модель получит только копию «{scope}»",
  "被遮蔽": "Затенён",
  "另有 {names}": "Плюс {names}",
  "同名 {count} 份": "Одинаковых имён: {count}",
  "：已停用": ": отключено",
  "内置技能只读": "Встроенные навыки доступны только для чтения",
  "面板没能定位这条技能的目录（技能目录可能是符号链接），因此读不到它的调用权限——文件本身可能是好的": "Панели не удалось найти каталог этого навыка (возможно, это символическая ссылка), поэтому права вызова прочитать не удалось — сам файл может быть в порядке",
  "SKILL.md 的 frontmatter 读不出来（宿主会跳过这条技能），无法判断它的调用权限": "Не удалось прочитать frontmatter SKILL.md (хост пропустит этот навык), поэтому права вызова определить невозможно",
  "（加载中…）": "(Загрузка…)",
  "读取失败": "Ошибка чтения",
  "宿主未返回原因": "Хост не вернул причину",
  "（无正文）": "(Нет текста)",
  "内置只读": "Встроенный, только для чтения",
  "已启用": "Включено",
  "模型可调用": "Вызывается моделью",
  "模型不可调用": "Недоступно для вызова моделью",
  "调用权限未知": "Права на вызов неизвестны",
  "用户不可调用": "Недоступно для вызова пользователем",
  "这是旧版启停机制（改名成 .disabled）留下的条目；恢复后请用新的停用方式": "Эта запись осталась от старого механизма включения/отключения (переименования в .disabled); после восстановления используйте новый способ отключения",
  "旧机制残留": "Остаток старого механизма",
  "删除技能": "Удалить навык",
  "技能属性": "Свойства навыка",
  "（未报告）": "(Не сообщается)",
  "旧机制停用（SKILL.md.disabled）——点「启用」把它改回来": "Отключено старым механизмом (SKILL.md.disabled) — нажмите «Включить», чтобы вернуть обратно",
  "已停用（disable-model-invocation: true + user-invocable: false）": "Отключено (disable-model-invocation: true + user-invocable: false)",
  "未知（读不到这个文件）": "Неизвестно (не удаётся прочитать этот файл)",
  "模型自动调用": "Автовызов модели",
  "{name}：允许模型自动调用": "{name}: разрешить автовызов модели",
  "写入 SKILL.md 的 disable-model-invocation。宿主用文件监听盯技能根，改动约 0.25 秒就生效（实测中位数 246ms），不必重启": "Записывает disable-model-invocation в SKILL.md. Хост отслеживает корень навыков через file watcher, изменения вступают в силу примерно за 0,25 секунды (медиана по замерам — 246 мс), перезапуск не нужен",
  "允许": "Разрешить",
  "禁止": "Запрещено",
  "未知": "Неизвестно",
  "用户可调用": "Доступно для вызова пользователем",
  "{name}：允许用户手动调用": "{name}: разрешить ручной вызов пользователем",
  "写入 SKILL.md 的 user-invocable：关掉后你就不能用 /名字 手动调用它（模型仍可自动调用）。与上面那个一起关掉就是「已停用」": "Записывает user-invocable в SKILL.md: после отключения вы больше не сможете вызывать его вручную через /имя (модель по-прежнему может вызывать его автоматически). Отключение вместе с параметром выше означает статус «Отключено».",
  "同名遮蔽": "Затенение одинаковых имён",
  "实际生效": "Фактически действует",
  "来自 {scope}，模型只会收到那一份；本行是另一个作用域里的副本。": "Поступает из {scope}; модель получит только эту копию. Данная строка — копия в другой области видимости.",
  "未检测到跨作用域同名遮蔽，本份已进入模型目录。": "Затенение одинаковых имён между областями видимости не обнаружено; эта копия включена в каталог модели.",
  "安装 {name}": "Установить {name}",
  "上游未提供许可信息": "Исходный проект не предоставил информацию о лицензии",
  "上游页面": "Страница исходного проекта",
  "外部源（skillhub.cn）": "Внешний источник (skillhub.cn)",
  "本插件未核验": "Не проверено этим плагином",
  "只做来源披露，不做许可判定、不做安全审查": "Только указание источника: без определения лицензии и без проверки безопасности",
  "发布方": "Издатель",
  "已认证{suffix}": "Проверено{suffix}",
  "：{name}": "Издатель: {name}",
  "未提供认证信息": "Данные верификации не предоставлены",
  "安全扫描": "Проверка безопасности",
  "上游未提供扫描结论": "Источник не предоставил результатов сканирования",
  "运行前提": "Требования",
  "需要 API Key": "Требуется API-ключ",
  "不需要 API Key": "API-ключ не требуется",
  "它会带来什么": "Что это даёт",
  "进入模型上下文": "Входит в контекст модели",
  "技能正文会作为指令注入会话": "Текст навыка внедряется в сессию как инструкции",
  "可执行片段": "Исполняемое содержимое",
  "上游未提供清单，本插件未核验：正文可能引用 scripts/ 等可执行文件": "Источник не предоставил манифест, плагин его не проверял: текст может ссылаться на исполняемые файлы, например scripts/",
  "含 scripts/ 目录": "Содержит каталог scripts/",
  "无 scripts/ 目录": "Нет каталога scripts/",
  "工具权限": "Разрешения инструментов",
  "上游未提供，本插件未核验": "Не предоставлено исходным проектом, не проверено этим плагином",
  "未声明": "Не указано",
  "　安装时创建": " Создаётся при установке",
  "没有可写入的技能目录": "Нет доступного для записи каталога навыков",
  "宿主报告的作用域都是只读的（例如只有内置技能）。装不了任何位置——先确认 DSH 的用户级技能目录存在且可写。": "Все области, сообщённые хостом, доступны только для чтения (например, только встроенные навыки). Установить ничего никуда нельзя — сначала убедитесь, что пользовательский каталог навыков DSH существует и доступен для записи.",
  "我知道这是外部来源、本插件未做核验，愿意自行承担安装后的风险。": "Я понимаю, что это внешний источник, не проверенный данным плагином, и принимаю на себя риск установки.",
  "先勾选上面的确认": "Сначала установите флажок подтверждения выше",
  "确认并安装": "Подтвердить и установить",
  "未知发布者": "Неизвестный издатель",
  "下载 {count}": "Загрузок: {count}",
  "（上游未提供说明）": "(Описание не предоставлено разработчиком)",
  "已认证": "Проверено",
  "需 API Key": "Требуется API-ключ",
  "本地已有同名技能": "Навык с таким именем уже существует локально",
  "来自 skillhub.cn": "С skillhub.cn",
  "在 skillhub.cn 上查看": "Открыть на skillhub.cn",
  "搜索失败": "Ошибка поиска",
  "确认删除技能「{name}」？{target}会从磁盘移除，不可撤销。": "Удалить навык «{name}»? {target} будет удалён с диска, это действие нельзя отменить.",
  "整个目录（含 scripts/references）": "Весь каталог (включая scripts/references)",
  "该文件": "Этот файл",
  "技能面板": "Панель навыков",
  "技能发现市场": "Маркетплейс для поиска навыков",
  "skillhub.cn（外部源）": "skillhub.cn (внешний источник)",
  "正在搜索…": "Поиск…",
  "已显示 {shown} / 共 {total} 条 · 装入{scope}": "Показано {shown} из {total} · Установить в {scope}",
  "当前宿主进程还没有外部源接口": "В текущем хост-процессе пока нет интерфейса внешних источников",
  "面板已更新，但这个正在运行的宿主进程是在更新之前启动的，所以它不认识 skillHubSearch。重启宿主（dsh 进程）后即可使用。": "Панель обновлена, но этот запущенный хост-процесс был запущен до обновления и не распознаёт skillHubSearch. Перезапустите хост (процесс dsh), чтобы использовать его.",
  "连接 skillhub.cn 失败": "Не удалось подключиться к skillhub.cn",
  "没有匹配的外部技能。": "Подходящие внешние навыки не найдены.",
  "加载更多失败": "Не удалось загрузить ещё",
  "加载更多": "Загрузить ещё",
  "外部源，本插件未核验。": "Внешний источник, не проверен этим плагином.",
  "skillhub.cn 上的技能由任何人发布，条目里没有许可信息；安装前会把上游给的发布方认证与安全扫描结论摆出来，但那不等于本插件的审查结论。收录 ≠ 背书。": "Навыки на skillhub.cn может публиковать кто угодно, и в записях нет сведений о лицензии; перед установкой показываются результаты проверки издателя и сканирования безопасности, полученные от источника, но это не выводы проверки самого плагина. Включение в каталог ≠ одобрение.",
  "MCP 市场服务未连接（面板仍可用）": "Сервис магазина MCP не подключён (панель по-прежнему работает)",
  "技能服务未连接（需要宿主挂载 dsh-skill）": "Сервис навыков не подключён (требуется монтирование dsh-skill в хосте)",
  "上下文": "Контекст",
  "上下文读取失败": "Не удалось прочитать контекст",
  "已用上下文": "Использовано контекста",
  "提示词缓存": "Кэш промптов",
  "新增 {fresh}": "Добавлено: {fresh}",
  "工具结果": "Результаты инструментов",
  "工具定义": "Определения инструментов",
  "会话内容": "Содержание диалога",
  "附件": "Вложения",
  "构成视图": "Вид композиции",
  "块图": "Блоки",
  "网格": "Сетка",
  "没有可画的内容": "Нечего рисовать",
  "最近的工具搜索": "Недавние поиски инструментов",
  "关键词": "Ключевое слово",
  "剩余空间": "Свободное место",
  "系统提示词": "Системный промпт",
  "接近上限": "Близко к лимиту",
  "偏高": "Повышенный",
  "健康": "В норме",
  "正在读取上下文…": "Чтение контекста…",
  "还没有可排布的上下文内容": "Пока нет содержимого контекста для размещения",
  "这一类还没有内容": "В этой категории пока ничего нет",
  "未知会话": "Неизвестная сессия",
  "会话": "Сессия",
  "命中": "Из кэша",
  "整场 {percent}": "За всю сессию {percent}",
  "{label}：{size} {unit}": "Значение для {label}: {size} {unit}",
  "第 {turn} 轮：{size} token（缓存命中 {cache}）": "Ход {turn}: токены — {size} (из кэша: {cache})",
  "第 {turn} 轮": "Ход {turn}",
  "字符": "символы",
  "已用上下文 {percent}": "Использовано контекста {percent}",
  "目录": "Каталог",
  "{names} 的工具按需搜索": "Инструменты от {names} ищутся по мере необходимости",
  " 等 {count} 台": " и всего: {count}",
  "{chars} 字符／轮": "{chars} символов / ход",
  "截掉 {count} 个": "Обрезано элементов: {count}",
  "截掉的只能靠关键词碰运气；到「工具」页把「目录上限」调大就能全部列出。": "Обрезанные можно наугад найти только по ключевым словам; увеличьте «Лимит каталога» на вкладке «Инструменты», чтобы вывести их все.",
  "系统": "Система",
  "剩余": "Свободно",
  "现在没有会话在运行": "Сейчас нет запущенных сеансов",
  "还没有会话发出过请求": "Ни один сеанс ещё не отправлял запросов",
  "跑起来之后，这里会显示每个会话占用了多少上下文。": "После запуска здесь будет показано, сколько контекста использует каждый сеанс.",
  "{count} 个会话正在运行": "Активных сессий: {count}",
  "← 全部会话": "← Все сеансы",
  "生成中": "Генерация",
  "还没有数据": "Данных пока нет",
  " · {count} 次请求": "Запросов: {count}",
  "已用 {percent} · 还剩 {free}": "Использовано {percent} · осталось {free}",
  " · 大约还能发 {count} 条": "Примерная ёмкость в сообщениях: {count}",
  "上下文被谁占着": "Что занимает контекст",
  "每格 {size}，共 {count} 格": "Размер ячейки: {size}; всего ячеек: {count}",
  "工具数": "Кол-во инструментов",
  "占上下文": "Доля контекста",
  "搜索次数": "Поиски",
  "按名 {byName} · 关键词 {byKeyword}": "{byName} по имени · {byKeyword} по ключевому слову",
  "其余 {count} 项": "Ещё {count}",
  "未知工具": "Неизвестный инструмент",
  "{count} 条消息": "Сообщений: {count}",
  "{count} 轮": "Раундов: {count}",
  "{count} 个工具的 schema": "Схем инструментов: {count}",
  "读取失败，正在重试": "Не удалось прочитать, повторная попытка",
  "明细": "Подробности",
  "按分类筛选": "Фильтр по категории",
  "每轮用掉多少": "Расход за ход",
  "峰值 {peak} · 最新 {latest}": "Пик {peak} · последний {latest}",
  "按名": "По имени",
  "（空）": "(пусто)",
  "这是上一轮的读数，本轮还在生成": "Показатели предыдущего хода; текущий ещё генерируется",
  "这是最近一轮的读数": "Показатели последнего хода",
  "{turns} 轮": "Ходов: {turns}",
  "更新中": "обновление",
  "单次返回数": "Результатов за поиск",
  "模型搜一次最多拿回几个工具。调小可能漏掉要用的那个，调大每次多占一点上下文。默认 10。": "Сколько инструментов возвращает один поиск. Меньше — можно пропустить нужный; больше — каждый раз занимает чуть больше контекста. По умолчанию 10.",
  "基础保留": "Базовый резерв",
  "平时保留的已发现工具数量。": "Сколько найденных инструментов обычно остаётся доступными.",
  "额外保护": "Дополнительная защита",
  "额外保护已关闭。": "Дополнительная защита отключена.",
  "设为 0 可关闭额外保护。": "Укажите 0, чтобы отключить дополнительную защиту.",
  "需要时最多保留 {total} 个工具，会多占上下文。设为 0 可关闭额外保护。": "При необходимости сохраняется до {total} инструментов; это занимает больше контекста. Укажите 0, чтобы отключить дополнительную защиту.",
  "额外保护需要 0 到 4 的整数": "Для дополнительной защиты требуется целое число от 0 до 4",
  "精简": "Сжатие",
  "输出精简": "Сжатие вывода",
  "输出精简服务未连接": "Сервис сжатия вывода не подключён",
  "读取输出精简状态失败": "Не удалось прочитать статус сжатия вывода",
  "读取输出精简配置失败": "Не удалось прочитать настройки сжатия вывода",
  "读取输出精简统计失败": "Не удалось прочитать статистику сжатия вывода",
  "已刷新输出精简状态": "Статус сжатия вывода обновлён",
  "保存输出精简配置失败": "Не удалось сохранить настройки сжатия вывода",
  "{message} · 提示：{detail}": "{message} · Примечание: {detail}",
  "已切换为「{mode}」": "Переключено на «{mode}»",
  "每日节省 Token（近 {days} 天）": "Экономия токенов по дням (за {days} дн.)",
  "实际节省": "Фактически",
  "今日 {today} · 峰值 {peak}": "Сегодня {today} · Пик {peak}",
  "近 {days} 天每日节省 Token 柱状图": "График экономии токенов по дням за последние {days} дн.",
  "{date}：节省 {tokens} token（精简 {replaced} 次 · {bytes}）": "{date}: сэкономлено {tokens} токенов (сжатий: {replaced} · {bytes})",
  "{date}：0 token": "{date}: 0 токенов",
  "今天 ({date})": "Сегодня ({date})",
  "输出精简状态不可用": "Статус сжатия вывода недоступен",
  "运行模式": "Режим работы",
  "共观察 {count} 次调用": "Наблюдалось вызовов: {count}",
  "数据未知": "Данные неизвестны",
  "{date}：未采样": "{date}: нет данных",
  "运行状态与保存设置不一致": "Рабочие и сохранённые настройки различаются",
  "当前实例仍按「{live}」执行，已保存设置为「{saved}」。请显式停用当前运行或同步已保存设置。": "Текущий экземпляр всё ещё работает в режиме «{live}», а сохранённая настройка — «{saved}». Явно отключите текущий режим или синхронизируйте сохранённые настройки.",
  "停用当前运行": "Отключить текущий режим",
  "同步已保存设置": "Синхронизировать сохранённые настройки",
  "同步已保存设置失败": "Не удалось синхронизировать сохранённые настройки",
  "已同步运行设置": "Рабочие настройки синхронизированы",
  "未知": "Неизвестно",
  "正在读取输出精简状态…": "Чтение статуса сжатия вывода…",
  "项目列表读取失败": "Не удалось загрузить проекты",
  "无法读取宿主工作区列表，项目级 MCP 和技能暂时不可用；全局配置仍可使用。请重试。": "Не удалось прочитать список рабочих пространств хоста; проектные MCP и навыки временно недоступны. Глобальные настройки продолжают работать. Повторите попытку.",
  "尚未登记项目": "Рабочие пространства ещё не зарегистрированы",
  "先在 DSH 中打开项目，再点刷新；已登记项目会显示在这里。": "Откройте проект в DSH, затем обновите список — зарегистрированные проекты появятся здесь.",
  "所选项目已不可用": "Выбранный проект недоступен",
  "所选项目不在当前已登记列表中。操作仍锁定在该项目，不会改投全局；请刷新或切回全局。": "Выбранный проект больше не зарегистрирован. Действия остаются привязаны к нему и не будут перенаправлены в глобальную область; обновите список или переключитесь на глобальную область.",
  "所选安装目标已不可用": "Выбранная цель установки недоступна",
  "所选项目已不在已登记列表中。不会自动改为全局，请重新选择安装目标。": "Выбранный проект больше не зарегистрирован. Автоматического переключения на глобальную область не будет; выберите другую цель установки.",
  "（共享配置）": " (общая конфигурация)",
  "与其他项目标题共享同一配置目录": " использует тот же каталог конфигурации, что и другой заголовок проекта",
  "多个项目标题共享同一配置目录": "Несколько заголовков проектов используют один каталог конфигурации",
  "切换这些标题会读写同一份项目 MCP 和技能配置；复制目标已排除共享根。": "Переключение между этими заголовками читает и изменяет одну и ту же проектную конфигурацию MCP и навыков; общий корень исключён из целей копирования.",
  "无法确认当前设置快照，请刷新后重试": "Не удалось подтвердить текущий снимок настроек. Обновите страницу и повторите попытку.",
  "输出精简设置已在其他窗口更新，请刷新后同步或切换": "Настройки сжатия вывода изменены в другом окне. Обновите страницу, затем явно синхронизируйте или переключите режим.",
  "保持原始输出": "Сохранять исходный вывод",
  "不处理工具输出，也不改写任何内容。": "Не трогает вывод инструментов и ничего не изменяет.",
  "只观察": "Только наблюдать",
  "看看能省多少": "Узнать, сколько можно сэкономить",
  "不改模型看到的输出，只记录预计能节省多少。": "Не меняет вывод для модели, а только фиксирует, сколько можно сэкономить.",
  "开启精简": "Включить сжатие",
  "自动精简并保留原文": "Сжимать автоматически, сохраняя оригинал",
  "自动精简已支持的输出；需要时可按范围回读原文。": "Автоматически сжимает поддерживаемый вывод; оригинал можно запросить по диапазону.",
  "在工具执行后精简输出，原始内容会保留，需要时可以按需回读。不改写命令，也不需要安装外部工具。": "Сжимает вывод инструментов после выполнения. Исходный текст сохраняется и доступен для чтения при необходимости. Команды не изменяются, внешние инструменты не нужны.",
  "当前实例的运行设置与已保存设置不同。请显式同步已保存设置。": "Текущие рабочие настройки экземпляра отличаются от сохранённых. Явно синхронизируйте сохранённые настройки.",
  "暂时无法精简": "Сжатие временно недоступно",
  "输出会保持原样，工具仍可正常使用。": "Вывод останется без изменений, инструменты продолжат работать.",
  "部分统计可能不准确": "Часть статистики может быть неточной",
  "有 {count} 次统计记录写入失败，保存的记录可能不完整。": "Не удалось записать {count} записей статистики; сохранённые данные могут быть неполными.",
  "保存后立即生效": "Применяется сразу после сохранения",
  "开启后会自动识别并精简受支持的命令、测试与构建输出，无需手动配置。": "После включения поддерживаемый вывод команд, тестов и сборки определяется и сжимается автоматически — ручная настройка не нужна.",
  "预计节省": "Ожидаемая экономия",
  "预计可减少": "Можно уменьшить",
  "约可缩减 {rate} · 命中 {count} 次": "Примерно на {rate} меньше · совпадений: {count}",
  "命中 {count} 次": "Совпадений: {count}",
  "预计节省 Token": "Ожидаемая экономия токенов",
  "按输出文本估算": "Оценка по тексту вывода",
  "预计精简次数": "Ожидаемо сжатых вызовов",
  "未改动模型看到的输出": "Вывод для модели не изменён",
  "实际减少": "Сэкономлено байт",
  "缩减 {rate} · 精简 {count} 次": "Меньше на {rate} · сжато: {count}",
  "已精简 {count} 次": "Сжато вызовов: {count}",
  "还没有精简过输出": "Вывод ещё не сжимался",
  "节省 Token": "Сэкономлено токенов",
  "回读后净节省": "Чистая экономия с учётом возвратов",
  "回读后多用": "После возвратов использовано больше",
  "回读 {count} 次 · 回读 {bytes}": "Возвратов: {count} · прочитано {bytes}",
  "回读 {count} 次": "Возвратов: {count}",
  "未回读原文": "Оригиналы не запрашивались",
  "还没有可显示的每日趋势": "Пока нет данных для графика по дням",
  "每日预计节省 Token（近 {days} 天）": "Ожидаемая экономия токенов по дням (за {days} дн.)",
  "今日预计 {today} · 峰值 {peak}": "Сегодня ожидается {today} · Пик {peak}",
  "近 {days} 天每日预计节省 Token 柱状图": "Диаграмма ожидаемой экономии токенов по дням за {days} дн.",
  "{date}：预计可省 {tokens} token（命中 {shadow} 次）": "{date}: можно сэкономить около {tokens} токенов (совпадений: {shadow})",
  "原文回读": "Возврат к оригиналу",
  "已保留 {count} 条 · {bytes}": "Сохранено {count} · {bytes}",
  "已保留 {count} 条": "Сохранено: {count}",
  "占用空间 {bytes}": "Занято {bytes}",
  "清理中…": "Очистка…",
  "清理缓存": "Очистить кэш",
  "清理原文缓存失败": "Не удалось очистить кэш оригиналов",
  "已清理 {count} 条原文缓存": "Очищено сохранённых оригиналов: {count}",
}
// ── 文案层（locale） ────────────────────────────────────────────────────
//
// 面板的每一句用户可见文案都走这里的 t()。两种语言：源码里的中文字面量是**基准**
// （zh），英文表是它的镜像（en）。
//
// 为什么用「中文字面量当 key」而不是另起一套符号键（'mcp.add.title' 之类）：
//   1. 改动面最小——650 处调用点不需要为取名字再想一遍，替换的是 t('中文') 而不是
//      t(KEY)，键与文案永远不可能对不上（符号键最容易出的错就是改文案忘了改键）。
//   2. 不会漏——哪天新增一句没进英文表，界面上直接显示中文原文，是**看得见的**缺口；
//      符号键漏了则显示 'mcp.some.key'，同样看得见，但中文原文至少还是可读的。
//   3. 拼接句（'已连接 · ' + refs + ' 个会话在用'）在中文里语序固定，英文里未必；
//      所以带参数的句子用 {n} 占位符写成**一条**键，而不是把碎片拼起来。
//
// ctx.locale 不在时会退化成恒等函数（语言包插件缺失、或宿主没挂 dsh-client-locale），
// 面板照常显示中文——**绝不因为翻译层缺席而白屏**。
const LOCALE_NS = 'dsh-toolbox-ui';

/** 英文词典：键是源码里的中文字面量（含 {占位符}），值是英文。 */
const EN_DICT = {
  // 内置工具别名：API 名保持不变，表里存中文原文，渲染时经 t() 求值。
  '切换工作目录': 'Change working directory',
  '读取文件': 'Read file',
  '写入文件': 'Write file',
  '编辑文件': 'Edit file',
  '查看图片': 'View image',
  '应用补丁': 'Apply patch',
  '结构化编辑': 'Structured editing',
  '查找文件': 'Find files',
  '搜索文件内容': 'Search file contents',
  '转换文档': 'Convert document',
  '重算表格': 'Recalculate spreadsheet',
  '渲染文档': 'Render document',
  '运行命令': 'Run command',
  '打开终端': 'Open terminal',
  '向终端发送': 'Send to terminal',
  '读取终端': 'Read terminal',
  '发送终端信号': 'Signal terminal',
  '关闭终端': 'Close terminal',
  '列出终端': 'List terminals',
  '列出用户终端': 'List user terminals',
  '读取用户终端': 'Read user terminal',
  '网页搜索': 'Search web',
  '抓取网页': 'Fetch webpage',
  '浏览器操作': 'Browser action',
  '提取网页数据': 'Extract webpage data',
  '打开网页': 'Open webpage',
  '观察页面': 'Observe page',
  '网页截图': 'Screenshot webpage',
  '管理标签页': 'Manage tabs',
  '列出 MCP 资源': 'List MCP resources',
  '列出资源模板': 'List resource templates',
  '读取 MCP 资源': 'Read MCP resource',
  '待办清单': 'Todo list',
  '查看当前目标': 'View current goal',
  '创建持续目标': 'Create persistent goal',
  '更新目标': 'Update goal',
  '退出计划模式': 'Exit plan mode',
  '列出后台任务': 'List background jobs',
  '读取任务输出': 'Read job output',
  '停止后台任务': 'Stop background job',
  '委派子任务': 'Delegate subtask',
  '带上下文委派': 'Delegate with context',
  '列出子代理模型': 'List subagent models',
  '给子代理发消息': 'Message subagent',
  '列出子代理': 'List subagents',
  '中断子代理': 'Interrupt subagent',
  '等待子代理': 'Wait for subagent',
  '编排多代理': 'Orchestrate agents',
  '创建团队任务': 'Create team task',
  '查看团队任务': 'View team task',
  '列出团队任务': 'List team tasks',
  '更新团队任务': 'Update team task',
  '按别名委派': 'Delegate by alias',
  '加载技能': 'Load skill',
  '向用户提问': 'Ask user',
  '交付文件': 'Deliver files',
  '提议操作': 'Propose action',
  '创建定时任务': 'Create scheduled task',
  '列出定时任务': 'List scheduled tasks',
  '查看定时任务': 'View scheduled task',
  '编辑定时任务': 'Edit scheduled task',
  '代码导航': 'Navigate code',
  '创建工作树': 'Create worktree',
  '进入工作树': 'Enter worktree',
  '退出工作树': 'Exit worktree',
  '加载工作区依赖': 'Load workspace dependencies',
  '列出工作区': 'List workspaces',
  '管理插件': 'Manage plugins',
  '插件市场': 'Plugin market',
  '列出 Cordis 条目': 'List Cordis entries',
  '查询 Cordis 条目': 'Query Cordis entries',
  '检查 Cordis 接口': 'Inspect Cordis interfaces',
  '运行代码': 'Run code',
  '列出会话': 'List sessions',
  '搜索会话': 'Search sessions',
  '追踪会话': 'Trace session',
  '读取会话事件': 'Read session event',
  '搜索会话事件': 'Search session events',
  '追踪会话事件': 'Trace session event',
  '循环任务': 'Recurring task',
  '回读原文': 'Read original output',
  '工具发现': 'Tool discovery',
  '操作桌面': 'Operate desktop',
  '运行桌面脚本': 'Run desktop script',
  '切换执行主机': 'Switch execution host',
  '列出执行主机': 'List execution hosts',
  '发送会话消息': 'Send session message',
  '查看聊天记录': 'View chat history',
  '查看成员': 'View members',
  '读取消息': 'Read message',
  '读取消息文件': 'Read message file',
  '查看消息图片': 'View message image',
  '回复消息': 'Reply to message',
  '发送消息': 'Send message',
  '发送文件': 'Send file',
  '创建或选择任务树': 'Create or select task tree',
  '更新任务': 'Update task',
  '查看待处理任务': 'View pending tasks',
  '读取计划与报告': 'Read plan and report',
  '回复任务讨论': 'Reply to task discussion',
  // —— 作用域与来源标签 ——
  '项目 · .dsh/skills': 'Project · .dsh/skills',
  '项目 · .agents/skills': 'Project · .agents/skills',
  '自定义目录': 'Custom directory',
  '全局 · .dsh/skills': 'Global · .dsh/skills',
  '全局 · .agents/skills': 'Global · .agents/skills',
  '内置（只读）': 'Built-in (read-only)',
  '项目': 'Project',
  '项目 {name}': 'Project {name}',
  // —— 通用 ——
  '全部': 'All',
  '全部作用域（{count}）': 'All scopes ({count})',
  '••••••（保留原值）': '•••••• (keep existing value)',
  '取消': 'Cancel',
  '关闭': 'Close',
  '保存': 'Save',
  '保存中…': 'Saving…',
  '添加': 'Add',
  '编辑': 'Edit',
  '移除': 'Remove',
  '启用': 'Enable',
  '停用': 'Disable',
  '重试': 'Retry',
  '重试中…': 'Retrying…',
  '刷新': 'Refresh',
  '刷新中…': 'Refreshing…',
  '加载中…': 'Loading…',
  '安装': 'Install',
  '安装中…': 'Installing…',
  '复制': 'Copy',
  '复制 JSON': 'Copy JSON',
  '复制失败': 'Copy failed',
  '已复制到剪贴板': 'Copied to clipboard',
  '已复制 JSON 到剪贴板': 'JSON copied to clipboard',
  '复制失败，请手动全选复制': 'Copy failed — select all and copy manually',
  '下载文件': 'Download file',
  '排序': 'Sort',
  '默认顺序': 'Default order',
  '按名称': 'By name',
  '名称': 'Name',
  '按状态': 'By status',
  '状态': 'Status',
  '位置': 'Location',
  '来源': 'Source',
  '许可': 'License',
  '文档': 'Docs',
  '页面': 'Page',
  '概览': 'Overview',
  '诊断': 'Diagnostics',
  '技能正文': 'Skill body',
  '详情分区': 'Detail sections',
  '必填': 'Required',
  '可选': 'Optional',
  '可选值：{values}': 'Allowed values: {values}',
  '默认值：{value}': 'Default: {value}',
  '收起参数': 'Hide arguments',
  '查看参数': 'Show arguments',
  '收起原始 JSON': 'Hide raw JSON',
  '查看原始 JSON': 'Show raw JSON',
  // —— 页面骨架 ——
  '扩展中心': 'Extension Center',
  '工具箱': 'Toolbox',
  '工具箱面板': 'Toolbox panel',
  '工具箱面板（可拖拽移动）': 'Toolbox panel (drag to move)',
  '打开工具箱面板': 'Open the Toolbox panel',
  '能力层': 'Ability layer',
  '模式': 'Mode',
  '入口': 'Entry points',
  '入口显示：{mode}': 'Entry points: {mode}',
  '悬浮按钮 + 侧栏入口': 'Floating button + sidebar entry',
  '仅悬浮按钮': 'Floating button only',
  '仅侧栏入口': 'Sidebar entry only',
  '技能': 'Skills',
  '已安装': 'Installed',
  '发现市场': 'Market',
  // —— 连接与运行状态 ——
  '挂载失败': 'Mount failed',
  '作用域隔离失败': 'Scope isolation failed',
  '作用域故障': 'Scope fault',
  '已禁用': 'Disabled',
  '状态未知': 'Status unknown',
  '连接中…': 'Connecting…',
  '连接失败': 'Connection failed',
  '尚未建立连接（新会话自动挂载）': 'Not connected yet (mounted automatically by a new session)',
  '已连接': 'Connected',
  '已停止': 'Stopped',
  '失败': 'Failed',
  '已连接 · {refs} 个会话在用{tools}': 'Connected · in use by {refs} session(s){tools}',
  '已连接 · 当前无会话使用（连接保留，下次直接用）{tools}': 'Connected · no session using it (connection kept for next time){tools}',
  ' · {count} 工具': ' · {count} tool(s)',
  '{count} 工具': '{count} tool(s)',
  '{count} 个工具': '{count} tool(s)',
  '{count} 个会话共用': 'shared by {count} session(s)',
  '（宿主没有给出原因）': '(the Host gave no reason)',
  '宿主 MCP 读取失败': 'Could not read MCP from the Host',
  'skills 服务未就绪': 'skills service not ready',
  '宿主 skills 服务未就绪，技能面已降级': 'The Host skills service is not ready; the skills pane is degraded',
  '未取到 remote.skillsManager（{reason}）。技能面不可用，MCP 面不受影响。':
    'remote.skillsManager is unavailable ({reason}). The skills pane is unusable; the MCP pane is unaffected.',
  '原因未知': 'reason unknown',
  '排查': 'Troubleshoot',
  '检查宿主是否挂载并启用了 @deepseek-ai/dsh-skill': 'Check that the Host mounts and enables @deepseek-ai/dsh-skill',
  'MCP 配置读取失败': 'Could not read the MCP configuration',
  '加载失败': 'Loading failed',
  // —— 作用域与项目 ——
  '全局': 'Global',
  '全局（当前 profile）': 'Global (current profile)',
  '全局配置': 'Global configuration',
  '宿主管辖 · 只读': 'Host-managed · read-only',
  '宿主的 MCP 管理器（只读）': 'The host MCP manager (read-only)',
  '宿主侧决定': 'Decided by the host',
  '宿主管辖': 'Host-managed',
  '由 DSH 的 MCP 管理器管辖': 'Managed by the DSH MCP manager',
  '此 MCP 由 DSH 的 MCP 管理器管辖（profile / 其它插件 / 设置页）。本面板只读：连接、启停与配置请在宿主侧修改；这里只显示它的状态与工具数。': 'This MCP server is managed by the DSH MCP manager (profile / another plugin / Settings). This panel is read-only: change its connection, enablement, and configuration on the host side; only its status and tool count are shown here.',
  '宿主侧配置（本面板不可见）': 'Configured on the host side (not visible here)',
  '宿主管辖，只读': 'Host-managed, read-only',
  '由 DSH 的 MCP 管理器管辖，本面板只读': 'Managed by the DSH MCP manager; this panel is read-only',
  '宿主配置': 'Host configuration',
  // —— 宿主管辖 MCP 的结构化 code / 状态文案（host-mcp-servers.js 只传 code + 原始 detail）——
  '同名宿主管辖': 'Also host-managed',
  '另有一个同名的宿主管辖 MCP 服务器，由 DSH 的 MCP 管理器挂载。本面板这一行可正常编辑；要改宿主管辖的那条，请到宿主侧（profile / 其它插件 / 设置页）。': 'There is also a host-managed MCP server with the same name, mounted by the DSH MCP manager. This panel can edit your row normally; to change the host-managed one, use the host side (profile / another plugin / Settings).',
  '已移除但释放失败': 'Removed but release failed',
  '此服务器已从宿主配置中移除，但宿主未能确认清理完成；它只是残留记录，会在宿主完成清理或重启后消失。': 'This server was removed from the host configuration, but the host could not confirm cleanup. It is only a leftover record and will disappear after the host completes cleanup or restarts.',
  '读取宿主管辖的 MCP 清单失败': 'Could not read the host-managed MCP list',
  '宿主 mcpManager.list() 返回了无效结果': 'The host mcpManager.list() returned an invalid result',
  '该服务器由宿主的 MCP 管理器管辖，本面板只读，不读取它的工具定义': 'This server is managed by the host MCP manager; this panel is read-only and does not read its tool definitions',
  '缺少凭据': 'Missing credentials',
  'MCP 重连次数用尽，连接已放弃': 'MCP reconnect attempts exhausted; connection abandoned',
  '连接已断开（未启用自动重连）': 'Connection closed (automatic reconnect is disabled)',
  '上一代连接未确认关闭，已阻止替换': 'The previous connection generation was not confirmed closed; replacement was blocked',
  '插件激活失败': 'Plugin activation failed',
  '关闭未确认或本地清理失败': 'Close not confirmed or local cleanup failed',
  '项目配置': 'Project configuration',
  '选择左侧的一个 MCP': 'Select an MCP on the left',
  '这里会显示它的连接配置、已注册的工具，以及连接失败时的诊断。':
    'Its connection settings, registered tools, and connection-failure diagnostics appear here.',
  '选择左侧的一个技能': 'Select a skill on the left',
  '这里会显示它的位置与调用权限、SKILL.md 正文，以及遮蔽或校验失败时的诊断。':
    'Its location, invocation permissions, SKILL.md body, and any shadowing or validation diagnostics appear here.',
  '没有匹配的 MCP': 'No matching MCP',
  '没有全局 MCP': 'No global MCP',
  '没有匹配的全局 MCP': 'No matching global MCP',
  '没有发现技能。检查宿主是否挂载了 dsh-skill 内置插件。':
    'No skills found. Check that the Host mounts the dsh-skill built-in plugin.',
  '没有匹配的技能': 'No matching skills',
  '搜索 MCP…': 'Search MCP…',
  '搜索全局 MCP…': 'Search global MCP…',
  '搜索技能…': 'Search skills…',
  '搜索服务、用途或提供方…': 'Search services, purposes, or providers…',
  '搜索 skillhub.cn（回车）': 'Search skillhub.cn (press Enter)',
  '搜索 MCP 服务': 'Search MCP services',
  '搜索技能': 'Search skills',
  '按分类浏览': 'Browse by category',
  '按传输过滤': 'Filter by transport',
  '按状态过滤': 'Filter by status',
  '排序方式': 'Sort order',
  '全部传输': 'All transports',
  '全部状态': 'All statuses',
  // —— MCP 列表操作 ——
  '添加 MCP': 'Add MCP',
  '添加项目 MCP': 'Add project MCP',
  '编辑 MCP': 'Edit MCP',
  '导入 MCP': 'Import MCP',
  '导入 MCP（{scope}）': 'Import MCP ({scope})',
  '导出项目 MCP': 'Export project MCP',
  '{chars} 字符': '{chars} chars',
  '重新读取最近日志': 'Reload recent logs',
  '查看最近日志': 'Show recent logs',
  '没有采集到日志': 'No log records captured',
  '最新的在最前（宿主只保留最近 12 条）': 'Newest first (the host keeps the last 12 records)',
  '读取日志失败': 'Failed to read logs',
  '没有可写入的技能位置': 'No writable skill location',
  '从本机选择技能文件（.md 或压缩包）导入到当前落点': 'Pick a skill file (.md or an archive) from this machine and import it into the current destination',
  '选择要导入的技能文件': 'Choose a skill file to import',
  '导入本机技能': 'Import local skill',
  '引用未归还：refs {refs} > 会话 {sessions}': 'Reference leaked: refs {refs} > sessions {sessions}',
  '连接是旧配置建的（写盘后重载未完成）': 'Connection was created from an older config (reload after write has not finished)',
  '读不出当前配置：{reason}': 'Cannot read the current config: {reason}',
  '作用域故障：{reason}': 'Scope failure: {reason}',
  '同名条目多条：{names}': 'Multiple entries share the same name: {names}',
  '{name}  refs {refs} / 会话 {sessions}': '{name}  refs {refs} / sessions {sessions}',
  '读取连接诊断失败': 'Failed to read connection diagnostics',
  '每条项目共享连接的引用与配置状态（排障用）': 'Refs and config state of each project shared connection (for troubleshooting)',
  '收起连接诊断': 'Hide connection diagnostics',
  '没有活动的项目连接': 'No active project connections',
  '连接诊断': 'Connection diagnostics',
  '导出全局 MCP': 'Export global MCP',
  '导出全局': 'Export global',
  '导出全局层的 MCP 配置（JSON，可备份或迁移）。注意：面板添加过的条目已是实际值，可能含明文凭据': 'Export the global-layer MCP config (JSON, for backup or migration). Note: entries added through the panel are already resolved values, so they may contain plaintext credentials',
  '这是全局层的完整配置。⚠️ 字面写入的凭据会原样出现在这里，请按密钥对待。!!js 表达式保留源码；展示和导出不会把它求值为实际值。': 'This is the full global configuration. ⚠️ Literal credentials appear here verbatim; treat this as a secret. !!js expressions retain their source, and display/export does not evaluate them.',
  '格式与 .dsh/mcp.json 一致：可以放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴到全局层就是同名更新）。全局层没有 exclude（那是项目屏蔽全局 MCP 的字段）。': 'Same format as .dsh/mcp.json: drop it into a target workspace\'s .dsh/mcp.json, or paste it back through "Import MCP" (pasting into the global layer updates by name). The global layer has no exclude (that field means "this project hides these global MCPs").',
  '复制项目 MCP': 'Copy project MCP',
  '复制项目 MCP 到另一个工作区': 'Copy project MCP to another workspace',
  '导出': 'Export',
  '复制到…': 'Copy to…',
  '排序 MCP': 'Sort MCP',
  '排序技能': 'Sort skills',
  '更多操作': 'More actions',
  '刷新列表': 'Refresh list',
  '重连': 'Reconnect',
  '重连本项目共享连接（拆掉旧连接并按当前配置重建，不影响其他会话）':
    'Reconnect this project’s shared connection (tear down the old one and rebuild from the current config; other sessions are unaffected)',
  '导出本项目的 MCP 配置（JSON，可备份、跨机器迁移或分享）':
    'Export this project’s MCP configuration (JSON — back up, migrate across machines, or share)',
  '把本项目的 MCP 复制到另一个已注册的工作区':
    'Copy this project’s MCP into another registered workspace',

  // —— 第二批：由面板其余文案补全（见 README 的开发说明）——
  'npx 或 C:\\path\\to\\bin.exe': "npx or C:\\path\\to\\bin.exe",
  '.dsh/skills': ".dsh/skills",
  '.agents/skills': ".agents/skills",
  '项目 {name} · {detail}': "Project {name} · {detail}",
  'Filesystem · 本地文件读写': "Filesystem · Local file read/write",
  'Memory · 知识图谱记忆': "Memory · Knowledge graph memory",
  'Sequential Thinking · 分步推理': "Sequential Thinking · Step-by-step reasoning",
  'Time · 时区时间工具（需 uvx）': "Time · Time zone & time tools (requires uvx)",
  'Git · 版本控制（需 uvx）': "Git · Version control (requires uvx)",
  '目标工作区当前有 {count} 个 MCP': "Target workspace currently has {count} MCP servers",
  '新增：{names}': "Added: {names}",
  '、': ", ",
  // 裸拼接的中文标点也走词典：英文排版用 ASCII（': ' 带尾随空格；括号走 '（{name}）' 整句）。
  '：': ": ",
  '覆盖同名：{names}': "Overwrite same name: {names}",
  '跳过同名（保留目标原配置）：{names}': "Skip same name (keep target config): {names}",
  '没有要写入的条目': "No entries to write",
  '{total} 个服务 · {on} 启用{suffix}': "{total} servers · {on} enabled{suffix}",
  ' · {count} 失败': " · {count} failed",
  '{total} 个技能 · {on} 已启用{suffix}': "{total} skills · {on} enabled{suffix}",
  ' · {count} 已停用': " · {count} disabled",
  '：已启用': ": Enabled",
  '：已禁用': ": Disabled",
  '禁用': "Disable",
  '来自其他配置层，只读': "From another config layer, read-only",
  '已屏蔽：': "Blocked: ",
  '可见：': "Visible: ",
  '已在此项目屏蔽，点击恢复可见': "Blocked in this project, click to restore visibility",
  '在此项目可见，点击屏蔽': "Visible in this project, click to block",
  '已屏蔽': "Blocked",
  '复制 {label}': "Copy {label}",
  '隐藏 {label}': "Hide {label}",
  '显示 {label}': "Show {label}",
  '显示/隐藏 {label}': "Show/hide {label}",
  '此 MCP 由全局配置提供。要改它的连接配置，请切到「全局」标签页；在这里只能决定它对本项目是否可见。': "This MCP is provided by the global config. To change its connection settings, switch to the \"Global\" tab; here you can only decide whether it is visible to this project.",
  '以下项目也定义了同名 serverName：{names}。DSH 0.1.5 起各注册作用域可独立使用同名；更早的版本按全进程唯一判定，同名会导致其中一份启动失败。': "The following projects also define an MCP with the same serverName: {names}. Since DSH 0.1.5, each registration scope can use the same name independently; earlier versions required process-wide uniqueness, so a duplicate name caused one of them to fail to start.",
  '工具命名与其他 serverName 前缀重叠，无法可靠判断归属；请避免在 serverName 中使用双下划线。': "Tool names overlap with the prefixes of other serverNames, so ownership cannot be determined reliably; avoid using double underscores in serverName.",
  'serverName 同名冲突': "Duplicate serverName",
  '已在此项目屏蔽': "Blocked in this project",
  '在此项目可见': "Visible in this project",
  '来自 mcp-client 最近日志': "From recent mcp-client logs",
  '连接信息': "Connection info",
  '传输': "Transport",
  '命令': "Command",
  '参数': "Args",
  '工作目录': "Working directory",
  '是': "Yes",
  '配置来源': "Config source",
  '{base}，另有 {count} 条同名条目由其他配置层提供（{ids}）': "{base}, plus {count} other same-named entries from another config layer ({ids})",
  '同一 serverName 在 loader 里还有 {count} 条条目，由其他配置层提供（{items}）。mcp-client 在连接期按作用域判重，同名条目里只有一条能连上；本面板只能编辑/移除属于当前 profile 的那条。': "The same serverName also exists as {count} more loader entries owned by other config layers ({items}). mcp-client rejects duplicates per registration scope at connect time, so only one of them can connect; this panel can only edit/remove the entry owned by the current profile.",
  '（已禁用）': " (disabled)",
  '项目配置 .dsh/mcp.json（可编辑，本项目会话共享一份连接）': "Project config .dsh/mcp.json (editable, sessions in this project share one connection)",
  '当前 Web profile（可编辑）': "Current Web profile (editable)",
  '其他 bundle / Agent（只读）': "Other bundles / Agents (read-only)",
  '调用超时': "Invocation timeout",
  '启动失败策略': "Startup failure policy",
  '阻止插件启动': "Block plugin startup",
  '记录错误并继续': "Log error and continue",
  '自动重连': "Auto-reconnect",
  '{min}–{max} ms，最多 {attempts} 次': "{min}–{max} ms, up to {attempts} attempts",
  '环境变量': "Env vars",
  '环境变量 {name}': "Env var {name}",
  '请求头': "Headers",
  '请求头 {name}': "Header {name}",
  '工具（{count}）': "Tools ({count})",
  '工具归属存在命名歧义': "Tool ownership is ambiguous",
  '尚无会话持有该项目连接，或连接尚未就绪': "No session holds a connection for this project yet, or the connection is not ready",
  '暂无工具': "No tools yet",
  '未检测到配置层冲突或工具归属歧义。': "No config layer conflicts or tool ownership ambiguity detected.",
  '请填写 MCP 名称': "Please enter an MCP name",
  '隐藏原值：': "Hide original value: ",
  '显示原值：': "Show original value: ",
  '从预设模板快速填充（可选，命令需本机 npx/uvx）': "Quick-fill from a preset template (optional, command requires local npx/uvx)",
  '选择预设模板': "Select preset template",
  '— 选择预设 —': "— Select preset —",
  'MCP 名称（唯一标识，不可改）': "MCP name (unique ID, cannot be changed)",
  '传输类型': "Transport type",
  'HTTP（远程）': "HTTP (remote)",
  'stdio（本地进程）': "stdio (local process)",
  '参数（每行一个，原样传给进程）': "Args (one per line, passed to the process as-is)",
  '工作目录 cwd（可选）': "Working directory cwd (optional)",
  '请求头（可选）': "Headers (optional)",
  '环境变量（可选，值写 !!js process.env.KEY 引用密钥）': "Env vars (optional, use !!js process.env.KEY as the value to reference a secret)",
  'Bearer … 或 !!js process.env.KEY': "Bearer … or !!js process.env.KEY",
  '删除此项': "Delete this entry",
  '删除 {name}': "Delete {name}",
  '配置项': "Config entries",
  '+ 添加': "+ Add",
  '运行策略': "Runtime policy",
  '工具调用超时（毫秒）': "Tool invocation timeout (ms)",
  '首次连接失败时阻止插件启动': "Block plugin startup on initial connection failure",
  '不支持的配置值': "Unsupported configuration value",
  '全局配置（在此只读）': "Global configuration (read-only here)",
  '项目配置 .dsh/mcp.json（当前面板只读）': "Project .dsh/mcp.json (read-only in this panel)",
  '当前 Web profile（当前面板只读）': "Current Web profile (read-only in this panel)",
  '请选择新的布尔值': "Choose the new boolean value",
  '请为字段 {field} 提供新值，或恢复保留原值': "Provide a new value for {field}, or preserve the original value again",
  '数字字段必须填写有效数字': "Numeric fields require valid numbers",
  '表达式（原值已隐藏）': "Expression (original value hidden)",
  '表达式配置（未求值）': "Expression configuration (not evaluated)",
  '此配置只读，不能在这里保存': "This configuration is read-only and cannot be saved here",
  '无法识别传输类型，不能安全编辑': "The transport type is not recognized; editing is unsafe",
  '部分配置值不受当前面板支持，请在源配置中修正': "Some values are unsupported by this panel; correct them in the source configuration",
  '配置值缺少可编辑的类型信息，请刷新后重试': "Configuration values lack editable type information; refresh and try again",
  '字段 {field} 使用表达式，展示时不求值；保留时不改原文': "Field {field} uses an expression; displaying does not evaluate it, and preserving keeps its source unchanged",
  '字段 {field} 的值不受当前面板支持': "The value of field {field} is unsupported by this panel",
  '保留现有表达式：{field}': "Preserve the existing expression: {field}",
  '此字段保留原值；取消保留后按下方新值替换': "This field preserves its original value; uncheck to replace it with the new value below",
  '否': "No",
  // —— ToolSearch 延迟加载 ——
  // 主按钮（过滤器行那一颗）：ToolSearch 上线时只加了中文——英文界面下**主按钮显示中文**，
  // 而当时 parity 只覆盖表驱动标签，调用点上的字面量没人核对。新增词条必须同时过
  // test/client-i18n.test.mjs 的"调用点 parity"（它同时守缺英文与死词条两个方向）。
  '全部延迟': "Defer all",
  '取消全部延迟': "Undefer all",
  '延迟': "Deferred",
  // 行内单台开关（组级默认，两种状态都渲染、都可点）
  '全量': "Resident",
  '该服务器不属于本插件的配置，延迟开关要回到它自己的作用域里改': "This server is not configured by this plugin; switch deferral where it is configured",
  '整台默认按需：模型通过工具搜索按需加载。点击把整台设为全量常驻。': "This server defaults to on-demand tool search. Click to make the whole server fully resident.",
  '整台默认常驻：工具每轮都在上下文里。点击把整台切到按需加载。': "This server defaults to fully resident. Click to make the whole server load on demand.",
  '（另有 {count} 个工具在「工具」页单独设置，仍按那里生效）': " ({count} tool(s) are overridden on the Tools page and still follow that setting)",
  '{count} 个工具在「工具」页被单独设置，仍按那里生效': "{count} tool(s) are overridden on the Tools page and still follow that setting",
  '{count} 单独设置': "{count} overridden",
  'ToolSearch 总开关生效中（所有工具常驻），服务器级开关不生效': "The ToolSearch master switch is on (all tools resident); the server-level switch has no effect",
  'ToolSearch 总开关（DSH_MCP_TOOL_SEARCH=off）生效中：所有工具常驻，本页设置暂不生效；关掉开关后设置会恢复。': "The ToolSearch master switch (DSH_MCP_TOOL_SEARCH=off) is active: all tools are resident and settings here have no effect until it is turned off; your settings are kept.",
  '当前整体方案为「全部常驻」（配置里写的），服务器级开关不生效': "The overall plan is All resident (set in the config); the server-level switch has no effect",
  '已把 {name} 的默认加载方式设为延迟': "{name} now defaults to on-demand",
  '已把 {name} 的默认加载方式设为全量': "{name} now defaults to fully resident",
  '已把全部 MCP 的默认加载方式设为延迟': "All MCP servers now default to on-demand",
  '已把全部 MCP 的默认加载方式设为全量': "All MCP servers now default to fully resident",
  // 详情页摘要：这里显示逐工具的**实际**分布，与芯片的组级默认分开。
  // ⚠️ 这个键在下面「统一工具加载策略」那一段也出现过（"Loading mode"）——对象字面量里
  // 重复键会**静默**取后一个，而 i18n 用例看不到（它只比对键集合）。同一个中文原文只能有
  // 一条译文，所以收在这里写一次：读的时候一律是 "Loading mode"。
  '加载方式': "Loading mode",
  '按需加载（{count} 个工具可通过工具搜索加载）': "On demand ({count} tool(s) can load via tool search)",
  '全量常驻（{count} 个工具每轮都在上下文里）': "Fully resident ({count} tool(s) in context every turn)",
  '混合（{total} 个中 {resident} 个常驻 / {deferred} 个按需）{extra}': "Mixed ({resident} resident / {deferred} on demand out of {total}){extra}",
  '；{count} 个工具在「工具」页单独设置': "; {count} tool(s) overridden on the Tools page",
  '整台设为延迟（尚无工具）': "Server defaults to on-demand (no tools yet)",
  '整台设为全量（尚无工具）': "Server defaults to fully resident (no tools yet)",
  '加载方式（延迟 / 全量）在服务器列表的芯片与「工具」页里改；这里只管连接与超时。': "Loading (deferred / resident) is set from the chip in the server list and the Tools page; this form only covers connection and timeouts.",
  // 批量按钮的 title：它写的是每台服务器的组级默认，不是逐工具策略。
  '把当前 Web profile 的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效': "Make all {count} MCP servers in the current Web profile default to on-demand: the model loads them via tool search; per-tool overrides on the Tools page still apply",
  '把当前 Web profile 的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效': "Make all {count} MCP servers in the current Web profile default to fully resident; per-tool overrides on the Tools page still apply",
  '把该项目的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效': "Make all {count} MCP servers in this project default to on-demand: the model loads them via tool search; per-tool overrides on the Tools page still apply",
  '把该项目的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效': "Make all {count} MCP servers in this project default to fully resident; per-tool overrides on the Tools page still apply",
  // —— 工具页 v2：按服务器分组 + 三态（跟随/常驻/按需） ——
  '跟随服务器': "Follow the server",
  '跟随全局': "Follow global",
  '宿主默认': "Host default",
  '（未单独设置）': " (not set separately)",
  '整台：{value}{follow}': "Server default: {value}{follow}",
  '整台默认在 MCP 列表的芯片上改；这里只显示结果': "The server default is changed by the chip on the MCP list; this only shows the result",
  '整体方案为「全部常驻」（配置里写的）：本页的逐工具设置会保留，但此刻不生效。': "The overall plan is All resident (set in the config): per-tool settings here are kept but have no effect right now.",
  '{source}（{value}）': "{source} ({value})",
  '不单独设置这个工具：使用上一级的决定（当前：{value}）': "Leave this tool unset: use the parent decision (currently: {value})",
  '不跟随上一级设置': "Does not follow the parent setting",
  '单独设置': "Overridden",
  '有覆盖': "Overridden",
  // —— 工具页 v3：自定义分组 + 批量（DESIGN §16/§18）——
  '我的分组': "My groups",
  '未分组': "Ungrouped",
  '+ 新建分组': "+ New group",
  '新建分组': "New group",
  '重命名分组': "Rename group",
  '重命名': "Rename",
  '删除分组': "Delete group",
  '删除': "Delete",
  '确定': "OK",
  '分组名称': "Group name",
  '例如：表格工具': "For example: spreadsheet tools",
  '组名不能为空': "The group name cannot be empty",
  '组名已存在': "That group name already exists",
  '分组是全局的；切到「全局」作用域里改': "Groups are global; switch to the Global scope to change them",
  '分组操作': "Group actions",
  '整组加载方式': "Group loading mode",
  '跟随宿主默认': "Follow the host default",
  '跟随': "Follow",
  '跟随分组「{name}」': "Follow group \u201c{name}\u201d",
  '不单独设置这个分组：成员跟随宿主默认': "Leave this group unset: members follow the host default",
  '把选中的 {count} 个加进来': "Add the {count} selected",
  '加入选中的 {count} 个': "Add the {count} selected",
  '还没有工具：勾选上面的工具后点「加入分组」': "No tools yet: select tools above, then choose Add to group",
  '{count} 个在自定义分组里': "{count} in custom groups",
  '这些工具已归入自定义分组，去「我的分组」里管理': "These tools live in custom groups; manage them under My groups",
  '{count} 个工具将回到「未分组」并跟随宿主默认；它们自己的逐工具设置不受影响。': "{count} tools will return to Ungrouped and follow the host default; their per-tool settings are untouched.",
  '批量设置': "Bulk settings",
  '匹配 {count} 个': "{count} matching",
  '已选 {count} 个 · 共匹配 {total} 个': "{count} selected \u00b7 {total} matching",
  '设为常驻': "Set resident",
  '设为按需': "Set on demand",
  '存为分组': "Save as group",
  '撤销这一步': "Undo this step",
  '清空选择': "Clear selection",
  '加入分组': "Add to group",
  '加入分组…': "Add to group\u2026",
  '新建分组…': "New group\u2026",
  '选择 {name}': "Select {name}",
  '选择这一组的全部工具': "Select every tool in this group",
  '没有可设置的工具。': "No tools to configure.",
  '没有匹配的工具': "No matching tools",
  '其他工具': "Other tools",

  '只看 {name}': "Showing {name} only",
  '只看这台': "Only this server",
  '显示全部': "Show all",
  '未归属': "Unassigned",
  '全部常驻': "All resident",
  '全部按需': "All on demand",
  '{resident} 常驻 / {deferred} 按需': "{resident} resident / {deferred} on demand",
  '{policy} · {count} 个单独设置': "{policy} · {count} overridden",
  '搜索设置': "Search settings",
  '搜索设置是全局配置；切到「全局」作用域里改。': "Search settings are global; switch to the Global scope to change them.",
  '作用域': "Scope",
  '更多作用域（{count}）': 'More scopes ({count})',
  // —— 工具页的分区/分类（内置按用途分组）——
  '类型': "Type",
  '按类型筛选': "Filter by type",
  '内置': "Built-in",
  '其他': "Other",
  'MCP 服务器': "MCP servers",
  '内置工具（按用途）': "Built-in tools (by purpose)",
  '工具箱插件': "Toolbox plugin",
  '本插件': "This plugin",
  '其他插件与未识别': "Other plugins and unrecognised",
  '文件': "Files",
  '命令与终端': "Commands and terminals",
  '桌面操作': "Desktop control",
  '网络': "Web",
  'MCP 资源': "MCP resources",
  '任务与后台': "Tasks and background jobs",
  '子代理与团队': "Subagents and teams",
  '消息': "Messages",
  '技能与交互': "Skills and interaction",
  '定时': "Schedules",
  '代码与工作区': "Code and workspace",
  '宿主与插件': "Host and plugins",
  '其他内置': "Other built-ins",
  '按宿主已知工具名归类，实际来源以当前部署为准。': "Built-in tools are grouped by known host tool names; the actual source depends on the current deployment.",
  '按服务器 / 用途分组': "Grouped by server / purpose",

  '在工具页管理': "Manage on the Tools page",
  '加载方式（整台默认与逐工具）在「工具」页按服务器分组管理；这里显示已注册的工具与参数。': "Loading (server default and per tool) is managed by server groups on the Tools page; this view shows registered tools and their parameters.",
  // —— C2：延迟加载参数表单 ——
  // —— 统一工具加载策略（表驱动文案走 localized()，这里只收 t() 的调用点）——
  '工具': "Tools",
  // '加载方式' 已在上面的详情页摘要里登记（同一原文只能一条译文），这里不再重复。

  '放弃修改': "Discard changes",
  '保存已完成，但重新读取失败：{error}': "Saved, but reloading failed: {error}",
  '已保存工具加载策略': "Tool loading policy saved",
  '目录上限': "Catalog limit",
  '目录上限需要一个正整数': "The catalog limit needs a positive whole number.",
  // —— 工具加载页（第三个能力面）——
  '工具加载': "Tool loading",

  '可设置': "Configurable",
  '常驻': "Resident",
  '按需': "On demand",
  '每轮都在上下文里': "In context every turn",
  '搜索命中后加载': "Loaded after a search hit",
  '受保护': "Protected",
  '已改 {count} 项': "{count} changed",
  '已改 {count} 项 + 参数': "{count} changed + settings",
  '参数已修改': "Settings changed",
  '未保存，保存后下一次请求生效': "Unsaved; applies to the next request after saving",

  '目录默认全部列出，只有工具特别多时才需要设上限。': "The catalog lists all tools by default; cap it only when there are very many.",
  '参数已保存': "Settings saved",
  '最多字符数': "Maximum characters",
  '按名称或用途搜索': "Search by name or purpose",
  '按加载策略筛选': "Filter by loading policy",
  '没有匹配的工具。': "No matching tools.",
  '正在读取…': "Loading…",
  '默认': "Default",
  '断开后自动重连': "Auto-reconnect after disconnect",
  '首次延迟 ms': "Initial delay ms",
  '最大延迟 ms': "Max delay ms",
  '最大尝试次数': "Max attempts",
  '读取 MCP 目录失败': "Failed to read MCP directory",
  '移除失败：{name}': "Remove failed: {name}",
  '已移除 {names}': "Removed {names}",
  '安装 MCP 失败': "Failed to install MCP",
  '已配置': "Configured",
  '需密钥': "Needs secret",
  '需连接信息': "Needs connection info",
  '免密钥': "No secret needed",
  '全局已装': "Installed globally",
  '需填参数': "Needs args",
  '安装后需编辑，替换 {names}': "Edit after install, replace {names}",
  '密钥：{names}': "Secrets: {names}",
  '连接：{names}': "Connections: {names}",
  '已写入{scope}': "Written to {scope}",
  '本项目配置': "This project's config",
  '需先填参数': "Parameters required first",
  '全局已装 · 可加一份项目副本': "Installed globally · you can add a project copy",
  '可直接安装': "Ready to install",
  '打开官方文档': "Open official docs",
  'MCP 发现市场': "MCP discovery marketplace",
  '安装到': "Install to",
  '安装到哪个作用域': "Which scope to install to",
  '内置 MCP 目录': "Built-in MCP catalog",
  '正在读取目录…': "Reading catalog…",
  '{total} 个服务 · 已配置 {installed} 个 · 装入{scope}': "{total} services · {installed} configured · installing to {scope}",
  '本项目 {name}': "This project {name}",
  '未配置优先': "Unconfigured first",
  '只要免密钥': "Keyless only",
  '显示 {visible} / {total}': "Showing {visible} / {total}",
  '读取目录失败': "Failed to read catalog",
  '移除失败': "Failed to remove",
  '安装失败': "Failed to install",
  '没有匹配的服务，换个关键词或分类试试': "No matching services — try another keyword or category",
  '目录是空的': "The catalog is empty",
  '收录 ≠ 背书。': "Listing ≠ endorsement.",
  '内置目录只保证「命令与协议形态已核对」，不审查服务端行为。装上之前请确认来源可信——尤其是需要密钥或连接信息的那些。': "The built-in catalog only guarantees that the command and protocol shape have been verified; it does not audit server behavior. Before installing, make sure the source is trustworthy — especially for those that need keys or connection details.",
  '读取本机客户端配置失败': "Failed to read local client config",
  '这条配置里没有可导入的 MCP': "No importable MCP in this config",
  '预览失败': "Preview failed",
  'JSON 解析失败': "JSON parse failed",
  '导入失败': "Import failed",
  '替换会删除{scope}': "Replacing will delete {scope}",
  '该项目': "this project",
  '当前 Web profile': "Current Web profile",
  '{warning}中未出现在 JSON 里的 MCP。确认继续？': "MCP in {warning} that do not appear in the JSON. Continue anyway?",
  '{warning}中未出现在这份来源里的 MCP。确认继续？': "MCP in {warning} that do not appear in this source. Continue anyway?",
  '无': "None",
  '更新：{names}': "Update: {names}",
  '移除：{names}': "Remove: {names}",
  '提示：{warning}': "Note: {warning}",
  '项目级': "Project-level",
  '没检测到这个项目的项目级 MCP 配置（.mcp.json / .codex/config.toml / .pi/mcp.json / opencode.json 等），可在下面手动粘贴': "No project-level MCP config detected for this project (.mcp.json / .codex/config.toml / .pi/mcp.json / opencode.json, etc.) — you can paste it manually below",
  '没检测到本机客户端的全局 MCP 配置（~/.claude.json / ~/.codex/config.toml / ~/.config/opencode/opencode.json 等），可在下面手动粘贴': "No global MCP config detected for local clients (~/.claude.json / ~/.codex/config.toml / ~/.config/opencode/opencode.json, etc.) — you can paste it manually below",
  '导入 MCP{scope}': "Import MCP {scope}",
  '（{name}）': " ({name})",
  '从本机客户端导入{layer}配置（只读，不修改它们的文件）': "Import {layer} config from local clients (read-only, their files are not modified)",
  '正在扫描本机客户端配置…': "Scanning local client configs…",
  '{count} 个 MCP：{names}': "{count} MCP: {names}",
  '没有可导入的 MCP': "No importable MCP",
  '含需掩码字段：{names}（导入后在详情页可用眼睛查看）': "Contains fields to mask: {names} (after importing, view them on the details page with the eye icon)",
  '环境变量未设置：{names}（导入后该处会得到空值）': "Environment variables not set: {names} (after importing, those will be empty)",
  '{count} 条提示，导入时逐条列出': "{count} notes, listed one by one during import",
  '或粘贴 JSON：支持 Claude/Cursor/Cline/Roo 的 mcpServers、VS Code 的 servers，以及单个 MCP 对象': "Or paste JSON: supports Claude/Cursor/Cline/Roo mcpServers, VS Code servers, and a single MCP object",
  '合并（同名更新）': "Merge (update by name)",
  '替换该项目': "Replace this project",
  '替换当前 Profile': "Replace current profile",
  '取消选择来源': "Clear selected source",
  '导入中…': "Importing…",
  '确认从来源导入': "Confirm import from source",
  '解析中…': "Parsing…",
  '预览': "Preview",
  '确认导入': "Confirm import",
  '解析并预览': "Parse and preview",
  '导出失败': "Export failed",
  '已开始下载 {filename}': "Download started: {filename}",
  '下载失败：{error}（可改用「复制 JSON」）': "Download failed: {error} (you can use \"Copy JSON\" instead)",
  '导出项目 MCP{scope}': "Export project MCP {scope}",
  '正在读取项目配置…': "Reading project config…",
  '共 {count} 个 MCP{suffix}': "{count} MCP total{suffix}",
  '，含 exclude（{names}）': ", including exclude ({names})",
  '这是完整配置：字面写死的凭据（URL 里的 token、字面 header / env 值）会原样出现在这里，请按密钥对待。用 ${VAR} 引用的位置保持引用写法，不会被解析成明文。': "This is the complete config: hardcoded credentials (tokens in URLs, literal header / env values) appear here verbatim, so treat them as secrets. Places that reference ${VAR} keep the reference form and are not resolved to plaintext.",
  '格式与 .dsh/mcp.json 一致：可以直接放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴只读取 mcpServers，exclude 需要手动设）。': "The format matches .dsh/mcp.json: you can drop it straight into the target workspace's .dsh/mcp.json, or paste it back via \"Import MCP\" (pasting only reads mcpServers; exclude must be set manually).",
  '无法预览目标工作区': "Cannot preview the target workspace",
  '源：{source}。复制在宿主内完成，配置与凭据不会经过浏览器。': "Source: {source}. Copying happens inside the Host; config and credentials never pass through the browser.",
  '目标工作区': "Target workspace",
  '选择目标工作区…': "Select target workspace…",
  '{name}（{count} 个 MCP）{suffix}': "{name} ({count} MCP){suffix}",
  ' · 配置无效': " · invalid config",
  '没有其他已注册的工作区：先在 DSH 里打开另一个项目，它会出现在顶部标签页里。': "No other registered workspaces: open another project in DSH first and it will appear in the top tabs.",
  '要复制的 MCP（{selected}/{total}）': "MCP to copy ({selected}/{total})",
  '全不选': "Deselect all",
  '全选': "Select all",
  '目标已有同名条目时按下方选择处理': "When the target already has an entry with the same name, apply the choice below",
  '跳过目标同名': "Skip same-name in target",
  '覆盖目标同名': "Overwrite same-name in target",
  '写入结果预览': "Write result preview",
  '正在读取目标工作区配置…': "Reading target workspace config…",
  '选择已变化，正在按当前选择重算…': "Selection changed, recalculating for the current selection…",
  '等预览算出当前选择的结果': "Wait for the preview to compute the current selection",
  '复制中…': "Copying…",
  '已刷新项目 MCP，共 {count} 个': "Project MCP refreshed, {count} total",
  '已刷新，共 {count} 个 MCP': "Refreshed, {count} MCP total",
  '{method} 成功': "{method} succeeded",
  '{method} 失败': "{method} failed",
  '已启用 ': "Enabled ",
  '已禁用 ': "Disabled ",
  '已重连 {name}': "Reconnected {name}",
  '已请求重连 {name}': "Reconnect requested for {name}",
  '确认移除 MCP「{name}」？将从{scope}中删除。': "Remove MCP \"{name}\"? It will be deleted from {scope}.",
  '当前 Web profile 配置': "Current Web profile config",
  '已屏蔽 {name}，对运行中的会话立即生效': "Blocked {name}, effective immediately for running sessions",
  '已取消屏蔽 {name}，对运行中的会话立即生效': "Unblocked {name}, effective immediately for running sessions",
  '该 MCP 来自其他配置层，配置只读，无法查看具体值': "This MCP comes from another config layer; its config is read-only, so specific values can't be viewed",
  '读取配置失败': "Failed to read config",
  '已保存 {name}': "Saved {name}",
  '已添加 {name}': "Added {name}",
  '保存失败': "Save failed",
  '添加失败': "Add failed",
  '已导入 MCP': "MCP imported",
  '已安装所选 MCP': "Selected MCP installed",
  '已复制': "Copied",
  '调用失败': "Invocation failed",
  '（配置无效：{error}）': "(Invalid config: {error})",
  '技能服务未连接': "Skill service not connected",
  '{count} 个项目 MCP 未能挂载到会话': "{count} project MCPs could not be mounted to the session",
  '。首个原因：{reason}　点开对应条目查看每一条的具体错误。': ". First reason: {reason} Click the corresponding entry to see the specific error for each one.",
  '　本项目当前有 {count} 个会话在运行。': " This project currently has {count} running sessions.",
  '{count} 个项目 MCP 的工具无法隔离（会出现在所有项目的会话里）': "Tools of {count} project MCPs can't be isolated (they will appear in sessions of all projects)",
  '屏蔽未能写入会话作用域': "Blocking could not be written to session scope",
  '正在升级到 v{version}…': "Upgrading to v{version}…",
  '已升级到 v{version}，重启宿主后生效': "Upgraded to v{version}; takes effect after the Host restarts",
  '升级失败：{text}': "Upgrade failed: {text}",
  '本地链接安装，无法一键升级{suffix}': "Local link install, one-click upgrade unavailable{suffix}",
  '（当前 v{version}）': "(current v{version})",
  '新版本 v{version} 可用': "New version v{version} available",
  '宿主代码在进程内执行，不重启等于没升级。': "Host code runs in-process, so not restarting is the same as not upgrading.",
  '升级由官方 pluginManager 执行，装完需要重启宿主。': "The upgrade is performed by the official pluginManager; the Host must be restarted afterwards.",
  '升级由官方 pluginManager 执行，装完需要重启宿主': "The upgrade is performed by the official pluginManager; the Host must be restarted afterwards",
  '升级': "Upgrade",
  '看这次改了什么': "See what changed",
  '查看更新方式': "View update method",
  '本版本内不再提示': "Don't show again in this version",
  '写入当前 Web profile 的 MCP 配置，所有项目共享': "Write MCP config to the current Web profile, shared by all projects",
  '{path}（.dsh/mcp.json，只对该项目的会话生效）': "{path} (.dsh/mcp.json, effective only for this project's sessions)",
  '还没有项目 MCP。点上方「添加项目 MCP」，或去「发现市场」安装。': "No project MCP yet. Use \"Add project MCP\" above, or install one from \"Discover marketplace\".",
  '共享的全局 MCP': "Shared global MCP",
  '项目 MCP': "Project MCP",
  '此项目还没有 MCP': "This project has no MCP yet",
  'MCP 来源': "MCP source",
  '全局共享': "Shared global",
  '搜索参数需要正整数': "Search settings must be positive whole numbers",
  '已显示 {shown} / 共 {total} 条': "Showing {shown} of {total}",
  '正在连接 skills 服务…': "Connecting to the skills service…",
  '{visible}/{total} 可见': "{visible}/{total} visible",
  '新版本与当前 DSH 不兼容，未升级。': "The new version is incompatible with the current DSH; not upgraded.",
  '该包没有声明组合包，不能作为插件安装。': "This package does not declare a bundle package, so it cannot be installed as a plugin.",
  '版本号不合法，未升级。': "Invalid version number; not upgraded.",
  '无法确定要升级哪个包，未升级。': "Cannot determine which package to upgrade; not upgraded.",
  '在 profile 里找不到这个插件，未升级。': "This plugin was not found in the profile; not upgraded.",
  '宿主正在停止，未升级；请重启后再试。': "The Host is stopping; not upgraded. Please restart and try again.",
  '该包正在被使用，未升级。': "This package is in use; not upgraded.",
  '构建授权已过期，未升级；请重试。': "Build authorization has expired; not upgraded. Please try again.",
  '当前 profile 由应用托管，不允许在这里改动。': "The current profile is managed by the application and cannot be modified here.",
  '这一项无法被单独改动（随 DSH 提供）。': "This item cannot be modified individually (it ships with DSH).",
  '错误码 {code}': "Error code {code}",
  'pnpm 退出码 {code}': "pnpm exit code {code}",
  '升级失败（{bits}）：': "Upgrade failed ({bits}):",
  '，': ", ",
  '升级失败：': "Upgrade failed:",
  '升级失败（{bits}）。': "Upgrade failed ({bits}).",
  '升级失败。': "Upgrade failed.",
  '本次更新内容': "What's in this update",
  'v{version} 的更新': "What's new in v{version}",
  '这些变化你可能想知道': "These changes may be of interest",
  '知道了': "Got it",
  '已让位给另一个 MCP 管理插件': "Yielded to another MCP management plugin",
  '检测到 {name} 已挂载，本面板不再注册入口，以免两个面板互相遮挡、同时改写同一份配置。': "Detected that {name} is already mounted, so this panel no longer registers an entry, to avoid the two panels covering each other and both rewriting the same config.",
  '另一个 MCP 管理插件': "Another MCP management plugin",
  '卸载其中一个后重启 DSH 即可恢复。': "Uninstall one of them and restart DSH to restore.",
  '旧机制停用': "Legacy mechanism disabled",
  '已停用': "Disabled",
  '模型不会自动调用它': "The model will not invoke it automatically",
  '模型不用': "Not model-invocable",
  '你不能用 /名字 手动调用它': "You cannot invoke it manually with /name",
  '不可手调': "Not user-invocable",
  '模型只会收到「{scope}」那一份': "The model will only receive the \"{scope}\" copy",
  '被遮蔽': "Shadowed",
  '另有 {names}': "Plus {names}",
  '同名 {count} 份': "{count} with the same name",
  '：已停用': ": disabled",
  '内置技能只读': "Built-in skills are read-only",
  '面板没能定位这条技能的目录（技能目录可能是符号链接），因此读不到它的调用权限——文件本身可能是好的': "The panel could not locate this skill's directory (the skill directory may be a symlink), so its invocation permissions could not be read — the file itself may be fine",
  'SKILL.md 的 frontmatter 读不出来（宿主会跳过这条技能），无法判断它的调用权限': "The SKILL.md frontmatter cannot be read (the Host will skip this skill), so its invocation permissions cannot be determined",
  '（加载中…）': "(Loading…)",
  '读取失败': "Read failed",
  '宿主未返回原因': "Host returned no reason",
  '（无正文）': "(No body)",
  '内置只读': "Built-in, read-only",
  '已启用': "Enabled",
  '模型可调用': "Model-invocable",
  '模型不可调用': "Not model-invocable",
  '调用权限未知': "Invocation permission unknown",
  '用户不可调用': "Not user-invocable",
  '这是旧版启停机制（改名成 .disabled）留下的条目；恢复后请用新的停用方式': "This entry was left behind by the old enable/disable mechanism (renaming to .disabled); after restoring it, use the new way to disable it",
  '旧机制残留': "Legacy mechanism leftover",
  '删除技能': "Delete skill",
  '技能属性': "Skill properties",
  '（未报告）': "(Not reported)",
  '旧机制停用（SKILL.md.disabled）——点「启用」把它改回来': "Disabled by the old mechanism (SKILL.md.disabled) — click \"Enable\" to change it back",
  '已停用（disable-model-invocation: true + user-invocable: false）': "Disabled (disable-model-invocation: true + user-invocable: false)",
  '未知（读不到这个文件）': "Unknown (cannot read this file)",
  '模型自动调用': "Model auto-invocation",
  '{name}：允许模型自动调用': "{name}: allow model auto-invocation",
  '写入 SKILL.md 的 disable-model-invocation。宿主用文件监听盯技能根，改动约 0.25 秒就生效（实测中位数 246ms），不必重启': "Writes disable-model-invocation in SKILL.md. The Host watches the skill root with a file watcher, so changes take effect in about 0.25 seconds (measured median 246ms) — no restart needed",
  '允许': "Allow",
  '禁止': "Forbid",
  '未知': "Unknown",
  '用户可调用': "User-invocable",
  '{name}：允许用户手动调用': "{name}: allow manual user invocation",
  '写入 SKILL.md 的 user-invocable：关掉后你就不能用 /名字 手动调用它（模型仍可自动调用）。与上面那个一起关掉就是「已停用」': "Writes user-invocable in SKILL.md: turning it off means you can no longer invoke it manually with /name (the model can still auto-invoke it). Turning it off together with the one above makes it \"Disabled\"",
  '同名遮蔽': "Same-name shadowing",
  '实际生效': "Actually in effect",
  '来自 {scope}，模型只会收到那一份；本行是另一个作用域里的副本。': "Comes from {scope}; the model only receives that one. This row is the copy in another scope.",
  '未检测到跨作用域同名遮蔽，本份已进入模型目录。': "No cross-scope same-name shadowing detected; this copy is in the model catalog.",
  '安装 {name}': "Install {name}",
  '上游未提供许可信息': "Upstream provided no license information",
  '上游页面': "Upstream page",
  '外部源（skillhub.cn）': "External source (skillhub.cn)",
  '本插件未核验': "Not verified by this plugin",
  '只做来源披露，不做许可判定、不做安全审查': "Source disclosure only; no license determination and no security review",
  '发布方': "Publisher",
  '已认证{suffix}': "Verified{suffix}",
  '：{name}': ": {name}",
  '未提供认证信息': "No verification information provided",
  '安全扫描': "Security scan",
  '上游未提供扫描结论': "Upstream provided no scan conclusion",
  '运行前提': "Requirements",
  '需要 API Key': "API Key required",
  '不需要 API Key': "No API Key required",
  '它会带来什么': "What it brings",
  '进入模型上下文': "Enters the model context",
  '技能正文会作为指令注入会话': "The skill body is injected into the session as instructions",
  '可执行片段': "Executable content",
  '上游未提供清单，本插件未核验：正文可能引用 scripts/ 等可执行文件': "Upstream provided no manifest and this plugin did not verify it: the body may reference executables such as scripts/",
  '含 scripts/ 目录': "Contains a scripts/ directory",
  '无 scripts/ 目录': "No scripts/ directory",
  '工具权限': "Tool permissions",
  '上游未提供，本插件未核验': "Not provided by upstream, not verified by this plugin",
  '未声明': "Undeclared",
  '　安装时创建': " Created at install time",
  '没有可写入的技能目录': "No writable skill directory",
  '宿主报告的作用域都是只读的（例如只有内置技能）。装不了任何位置——先确认 DSH 的用户级技能目录存在且可写。': "Every scope reported by the Host is read-only (for example, only built-in skills). Nothing can be installed anywhere — first make sure the DSH user-level skill directory exists and is writable.",
  '我知道这是外部来源、本插件未做核验，愿意自行承担安装后的风险。': "I understand this is an external source that this plugin has not verified, and I accept the risk of installing it.",
  '先勾选上面的确认': "Check the confirmation above first",
  '确认并安装': "Confirm and install",
  '未知发布者': "Unknown publisher",
  '下载 {count}': "Download {count}",
  '（上游未提供说明）': "(No description provided by upstream)",
  '已认证': "Verified",
  '需 API Key': "API Key required",
  '本地已有同名技能': "A skill with the same name already exists locally",
  '来自 skillhub.cn': "From skillhub.cn",
  '在 skillhub.cn 上查看': "View on skillhub.cn",
  '搜索失败': "Search failed",
  '确认删除技能「{name}」？{target}会从磁盘移除，不可撤销。': "Delete skill \"{name}\"? {target} will be removed from disk and cannot be undone.",
  '整个目录（含 scripts/references）': "The entire directory (including scripts/references)",
  '该文件': "That file",
  '技能面板': "Skills panel",
  '技能发现市场': "Skill discovery marketplace",
  'skillhub.cn（外部源）': "skillhub.cn (external source)",
  '正在搜索…': "Searching…",
  '已显示 {shown} / 共 {total} 条 · 装入{scope}': "Showing {shown} of {total} · Install into {scope}",
  '当前宿主进程还没有外部源接口': "The current Host process does not yet have the external source interface",
  '面板已更新，但这个正在运行的宿主进程是在更新之前启动的，所以它不认识 skillHubSearch。重启宿主（dsh 进程）后即可使用。': "The panel has been updated, but this running Host process was started before the update, so it does not recognize skillHubSearch. Restart the Host (the dsh process) to use it.",
  '连接 skillhub.cn 失败': "Failed to connect to skillhub.cn",
  '没有匹配的外部技能。': "No matching external skills.",
  '加载更多失败': "Failed to load more",
  '加载更多': "Load more",
  '外部源，本插件未核验。': "External source, not verified by this plugin.",
  'skillhub.cn 上的技能由任何人发布，条目里没有许可信息；安装前会把上游给的发布方认证与安全扫描结论摆出来，但那不等于本插件的审查结论。收录 ≠ 背书。': "Skills on skillhub.cn are published by anyone, and listings carry no license information; before installation, the publisher verification and security scan conclusions provided by upstream are shown, but those are not this plugin's own review conclusions. Listed ≠ endorsed.",
  'MCP 市场服务未连接（面板仍可用）': "MCP marketplace service not connected (the panel still works)",
  '技能服务未连接（需要宿主挂载 dsh-skill）': "Skill service not connected (requires the Host to mount dsh-skill)",

  // —— 上下文观测面 ——
  // 键全部是**中文原文**：t() 的查表口径就是"原文字符串 → 译文"，不引入 key 常量，
  // 这样漏翻时界面上仍是能读的中文，而不是一个 `context.used` 占位符。
  '上下文': "Context",
  '上下文读取失败': "Failed to read the context",
  '已用上下文': "Context used",
  '提示词缓存': "Prompt cache",
  '新增 {fresh}': "{fresh} new",
  // 这三条经 CONTEXT_KIND_LABELS / CONTEXT_KINDS 两张表到达（渲染点 t(CONTEXT_KIND_LABELS[kind])）。
  // 源码扫描看不见 `t(表[键])`，所以它们必须同时登记进 client-i18n 的可达集，
  // 否则会被判成"死词条"——那是扫描器的视角盲区，不是词条真的没人用。
  '工具结果': "Tool results",
  '工具定义': "Tool definitions",
  '会话内容': "Conversation",
  '附件': "Attachments",
  '构成视图': "Composition view",
  '块图': "Blocks",
  '网格': "Grid",
  '没有可画的内容': "Nothing to draw",
  '最近的工具搜索': "Recent tool searches",
  '关键词': "Keyword",
  '剩余空间': "Free space",
  '系统提示词': "System prompt",
  '接近上限': "Near the limit",
  '偏高': "Elevated",
  '健康': "Healthy",
  // '未知' 已在上面登记过（--mcp-mut 那一段），同一原文只留一条。
  '正在读取上下文…': "Reading the context…",
  '还没有可排布的上下文内容': "No context content to lay out yet",
  '这一类还没有内容': "Nothing in this category yet",
  '未知会话': "Unknown session",
  '会话': "Session",
  '命中': "cached",
  '整场 {percent}': "Session-wide {percent}",
  '{label}：{size} {unit}': "{label}: {size} {unit}",
  '第 {turn} 轮：{size} token（缓存命中 {cache}）': "Turn {turn}: {size} tokens ({cache} cached)",
  '第 {turn} 轮': "Turn {turn}",
  // ⚠️ 不要给 'token' 建条目：中英同形，词典里放一条"译文与原文相同"的键会被
  // client-i18n 的死键检查判成无效条目（它守的正是"这条译了等于没译"）。
  // 单位里的 token 由渲染处直接用字面量，只有中文的「字符」才需要翻译。
  '字符': "characters",
  '已用上下文 {percent}': "Context used {percent}",

  // —— 工具页的目录体检卡（默认收起的那一行）——
  '目录': "Catalog",
  '{names} 的工具按需搜索': "Tools from {names} are searched on demand",
  ' 等 {count} 台': " and {count} total",
  '{chars} 字符／轮': "{chars} chars / turn",
  '截掉 {count} 个': "{count} cut",
  '截掉的只能靠关键词碰运气；到「工具」页把「目录上限」调大就能全部列出。': "Cut tools can only be guessed by keyword. Raise \"Catalog limit\" on the Tools tab to list them all.",
  // 块图列内的短名：窄列（四十来像素）放得下两个汉字。「图例/筛选器/明细」仍用全名。
  // 「工具」这条在上面（能力层页签）已经有了，不再重复登记。
  '系统': "System",
  '剩余': "Free",

  '现在没有会话在运行': "No session is running",
  '还没有会话发出过请求': "No session has sent a request yet",
  '跑起来之后，这里会显示每个会话占用了多少上下文。': "Once sessions are running, this shows how much context each one uses.",

  '{count} 个会话正在运行': "{count} sessions running",
  '← 全部会话': "← All sessions",
  '生成中': "generating",
  '还没有数据': "No data yet",
  ' · {count} 次请求': " · {count} request(s)",




  // —— 上下文面：全部用"人话"，不用内部名词（目录预算 / 延迟服务器 / token-meter / 遍历）
  '已用 {percent} · 还剩 {free}': "{percent} used · {free} left",
  ' · 大约还能发 {count} 条': " · about {count} more message(s) fit",
  '上下文被谁占着': "What is holding the context",
  '每格 {size}，共 {count} 格': "{size} per cell, {count} cells",
  '工具数': "Tools",
  '占上下文': "Context share",
  '搜索次数': "Searches",
  '按名 {byName} · 关键词 {byKeyword}': "{byName} by name · {byKeyword} by keyword",
  // 明细行的副标题：宿主只给 count，措辞在这里——所以英文界面不会漏出「3 条消息」。
  '其余 {count} 项': "{count} more",
  '未知工具': "Unknown tool",
  '{count} 条消息': "{count} messages",
  '{count} 轮': "{count} turns",
  '{count} 个工具的 schema': "{count} tool schemas",
  '读取失败，正在重试': "Read failed, retrying",
  '明细': "Details",
  '按分类筛选': "Filter by category",
  '每轮用掉多少': "How much each turn used",
  // 趋势标题行的两个绝对量：只说"峰值"与"最新"，不放"约"字——它们就是宿主报的原值。
  '峰值 {peak} · 最新 {latest}': "Peak {peak} · latest {latest}",
  '按名': "By name",
  '（空）': "(empty)",
  '这是上一轮的读数，本轮还在生成': "Numbers from the previous turn; this one is still generating",
  '这是最近一轮的读数': "Numbers from the latest turn",
  '{turns} 轮': "{turns} turn(s)",
  '更新中': "updating",
  '单次返回数': "Results per search",
  '模型搜一次最多拿回几个工具。调小可能漏掉要用的那个，调大每次多占一点上下文。默认 10。': "How many tools one search returns. Smaller may miss the one you need; larger costs a little context each time. Default 10.",
  '基础保留': "Base retention",
  '平时保留的已发现工具数量。': "How many discovered tools are normally kept available.",
  '额外保护': "Extra protection",
  '额外保护已关闭。': "Extra protection is off.",
  '设为 0 可关闭额外保护。': "Set it to 0 to turn off extra protection.",
  '需要时最多保留 {total} 个工具，会多占上下文。设为 0 可关闭额外保护。': "When needed, keep up to {total} tools; this uses more context. Set it to 0 to turn off extra protection.",
  '额外保护需要 0 到 4 的整数': "Extra protection must be a whole number from 0 to 4",

  // —— 输出精简面（「精简」能力层）——
  '精简': "Slim",
  '输出精简': "Output Slim",
  '输出精简服务未连接': "Output Slim service not connected",
  '读取输出精简状态失败': "Failed to read Output Slim status",
  '读取输出精简配置失败': "Failed to read Output Slim settings",
  '读取输出精简统计失败': "Failed to read Output Slim statistics",
  '已刷新输出精简状态': "Refreshed Output Slim status",
  '保存输出精简配置失败': "Failed to save Output Slim settings",
  '{message} · 提示：{detail}': "{message} · Note: {detail}",
  '已切换为「{mode}」': "Switched to \"{mode}\"",
  '每日节省 Token（近 {days} 天）': "Daily tokens saved (last {days} days)",
  '实际节省': "Active saved",
  '今日 {today} · 峰值 {peak}': "Today {today} · Peak {peak}",
  '近 {days} 天每日节省 Token 柱状图': "Daily tokens saved bar chart for the last {days} days",
  '{date}：节省 {tokens} token（精简 {replaced} 次 · {bytes}）': "{date}: saved {tokens} tokens ({replaced} compacted · {bytes})",
  '{date}：0 token': "{date}: 0 tokens",
  '今天 ({date})': "Today ({date})",
  '输出精简状态不可用': "Output Slim status unavailable",
  '运行模式': "Mode",
  '共观察 {count} 次调用': "{count} call(s) observed",
  '数据未知': "Data unknown",
  '{date}：未采样': "{date}: not sampled",
  '运行状态与保存设置不一致': "Runtime and saved settings differ",
  '当前实例仍按「{live}」执行，已保存设置为「{saved}」。请显式停用当前运行或同步已保存设置。': "This instance is still running in \"{live}\", while the saved setting is \"{saved}\". Explicitly disable the current runtime or sync the saved settings.",
  '停用当前运行': "Disable current runtime",
  '同步已保存设置': "Sync saved settings",
  '同步已保存设置失败': "Failed to sync saved settings",
  '已同步运行设置': "Runtime settings synced",
  '未知': "Unknown",
  '正在读取输出精简状态…': "Reading Output Slim status…",
  '项目列表读取失败': "Could not load projects",
  '无法读取宿主工作区列表，项目级 MCP 和技能暂时不可用；全局配置仍可使用。请重试。': "The host workspace list could not be read, so project MCP and skills are temporarily unavailable. Global settings still work. Please retry.",
  '尚未登记项目': "No projects registered yet",
  '先在 DSH 中打开项目，再点刷新；已登记项目会显示在这里。': "Open a project in DSH, then refresh; registered projects will appear here.",
  '所选项目已不可用': "Selected project is unavailable",
  '所选项目不在当前已登记列表中。操作仍锁定在该项目，不会改投全局；请刷新或切回全局。': "The selected project is no longer registered. Actions remain scoped to that project and will not be redirected globally; refresh or switch back to Global.",
  '所选安装目标已不可用': "Selected install target is unavailable",
  '所选项目已不在已登记列表中。不会自动改为全局，请重新选择安装目标。': "The selected project is no longer registered. It will not automatically switch to Global; choose another install target.",
  '（共享配置）': " (shared config)",
  '与其他项目标题共享同一配置目录': " Shares the same config directory with another project title",
  '多个项目标题共享同一配置目录': "Multiple project titles share one config directory",
  '切换这些标题会读写同一份项目 MCP 和技能配置；复制目标已排除共享根。': "Switching between these titles reads and writes the same project MCP and skill configuration; the shared root is excluded from copy targets.",
  '无法确认当前设置快照，请刷新后重试': "Could not confirm the current settings snapshot. Refresh and retry.",
  '输出精简设置已在其他窗口更新，请刷新后同步或切换': "Output compaction settings changed in another window. Refresh, then explicitly sync or switch.",
  '保持原始输出': "Keep original output",
  '不处理工具输出，也不改写任何内容。': "Leaves tool output untouched and rewrites nothing.",
  '只观察': "Observe only",
  '看看能省多少': "See how much could be saved",
  '不改模型看到的输出，只记录预计能节省多少。': "Does not change what the model sees; only records how much could be saved.",
  '开启精简': "Turn on slimming",
  '自动精简并保留原文': "Slim automatically, keep originals",
  '自动精简已支持的输出；需要时可按范围回读原文。': "Slims supported output automatically; the original can be read back by range when needed.",
  '在工具执行后精简输出，原始内容会保留，需要时可以按需回读。不改写命令，也不需要安装外部工具。': "Slims tool output after it runs. Original content is kept and can be read back when needed. Commands are never rewritten, and no external tools are required.",
  '当前实例的运行设置与已保存设置不同。请显式同步已保存设置。': "The running settings of this instance differ from the saved settings. Explicitly sync the saved settings.",
  '暂时无法精简': "Slimming is temporarily unavailable",
  '输出会保持原样，工具仍可正常使用。': "Output will stay as-is; tools keep working normally.",
  '部分统计可能不准确': "Some statistics may be inaccurate",
  '有 {count} 次统计记录写入失败，保存的记录可能不完整。': "{count} statistics records failed to save; saved records may be incomplete.",
  '保存后立即生效': "Applies immediately after saving",
  '开启后会自动识别并精简受支持的命令、测试与构建输出，无需手动配置。': "Once on, supported command, test and build output is detected and slimmed automatically — no manual setup needed.",
  '预计节省': "Estimated savings",
  '预计可减少': "Could be reduced by",
  '约可缩减 {rate} · 命中 {count} 次': "About {rate} smaller · {count} hits",
  '命中 {count} 次': "{count} hits",
  '预计节省 Token': "Estimated tokens saved",
  '按输出文本估算': "Estimated from output text",
  '预计精简次数': "Estimated slimmed calls",
  '未改动模型看到的输出': "Model-visible output unchanged",
  '实际减少': "Bytes saved",
  '缩减 {rate} · 精简 {count} 次': "{rate} smaller · {count} slimmed",
  '已精简 {count} 次': "{count} calls slimmed",
  '还没有精简过输出': "No output slimmed yet",
  '节省 Token': "Tokens saved",
  '回读后净节省': "Net saved after read-back",
  '回读后多用': "Used more after read-back",
  '回读 {count} 次 · 回读 {bytes}': "{count} read-backs · {bytes} read back",
  '回读 {count} 次': "{count} read-backs",
  '未回读原文': "No originals read back",
  '还没有可显示的每日趋势': "No daily trend to show yet",
  '每日预计节省 Token（近 {days} 天）': "Estimated tokens saved per day (last {days} days)",
  '今日预计 {today} · 峰值 {peak}': "Today est. {today} · Peak {peak}",
  '近 {days} 天每日预计节省 Token 柱状图': "Bar chart of estimated tokens saved per day over the last {days} days",
  '{date}：预计可省 {tokens} token（命中 {shadow} 次）': "{date}: about {tokens} tokens could be saved ({shadow} hits)",
  '原文回读': "Original read-back",
  '已保留 {count} 条 · {bytes}': "{count} kept · {bytes}",
  '已保留 {count} 条': "{count} kept",
  '占用空间 {bytes}': "Using {bytes}",
  '清理中…': "Clearing…",
  '清理缓存': "Clear cache",
  '清理原文缓存失败': "Failed to clear the original-output cache",
  '已清理 {count} 条原文缓存': "Cleared {count} cached originals",

}

/** EN_DICT 里有没有这条键（中文原文 → 英文译文的查表存在性判断）。 */
const dictHas = (key) => Object.prototype.hasOwnProperty.call(EN_DICT, key);

/**
 * 中文「词典」：恒等映射（键就是中文原文本身）。
 *
 * 为什么必须注册它：宿主按 **active → fallback 链** 查命名空间，而英文是每条链的
 * 终点（`LocaleRuntime.fallbackChain` 末尾强制追加 `FALLBACK_LOCALE='en'`，
 * 见 deepseek-harness 的 packages/client/locale）。只注册 en 那一份时，中文模式下
 * 链是 ['zh','en']：zh 未命中 → **落到 en 命中** → 整片面板变英文（真机事故：
 * DSH 设中文，面板除了走数据的分类标签全是英文）。平台的 register 契约也要求
 * 双语平衡（"every shipped locale is required"）——单语言注册双语命名空间是违规用法。
 * 中文这份恒等，正是「我们的中文就是原文本身」的诚实表达。
 */
const ZH_DICT = Object.fromEntries(Object.keys(EN_DICT).map((key) => [key, key]));

/**
 * 把一个中文字面量渲染成**当前语言**的文案。
 *
 * 唯一判据是 locale 服务报的 active 语言：
 *   · active === 'en' 且 EN_DICT 有这条 → 英文；
 *   · 其他一律返回中文原文。
 *
 * ⚠️ 这里**刻意不做**「EN_DICT 无条件兜底」。曾经写成「locale 服务不在时也出英文」，
 * 结果是测试里（以真 bundle 渲染但不装 locale 服务）全部文案变英文、28 个断言中文的
 * 用例集体失败——而那 28 个断言是对的：**没有 locale 服务 = 没有语言切换能力 = 原文**。
 * 英文不是默认值，它是被显式选中的语言；把英文当兜底等于替用户改了他的语言设置。
 *
 * @param {string} zh - 源码里的中文字面量（带 {占位符} 时用 vars 填充）。
 * @param {object} [vars] - 占位符取值；未提供的占位符原样留在文案里（便于发现漏填）。
 * @returns {string}
 */
let localeT = null;
/** 当前 active 语言是否为英文。由 apply 接线时更新（见文件末尾）。
 *  BCP 47 用连字符、部分宿主/老配置用下划线（en_US），两种分隔符都切。 */
let localeActive = null;
const localeIsEnglish = () => typeof localeActive === 'string' && localeActive.toLowerCase().split(/[-_]/)[0] === 'en';
// Note: the Host owns language selection; content's two-variant fallback is separate — see .agents/notes/implemented/2026-12-13-russian-localization-content-fallback.md
// Content has a two-variant contract (zh + English/original): an absent/unresolved active locale keeps the existing Chinese default.
const localeIsChinese = () => typeof localeActive !== 'string' || localeActive.toLowerCase().split(/[-_]/)[0] === 'zh';
/**
 * 送给**宿主**的语言标记（市场条目的文案用）。中文或语言服务未就绪时不传；
 * 其余已选语言都请求英文字段，作为中文目录条目的 source-language 版本。
 *
 * 为什么中文仍给 undefined 而不是 'zh'：宿主 `pickLocalized` 的默认分支就是中文优先，
 * 不传字段 = 走默认 = 与改前逐字节一致；无 locale 服务也继续保留这条默认语义。
 */
const contentLocale = () => (localeIsChinese() ? undefined : 'en');

/**
 * 从目录条目里取一条**随语言变**的文案（label / summary / access / vendor）。
 *
 * 目录是随插件发下来的静态数据，每条只有中文原文 + 可选的 `*En` 字段
 * （由 scripts/build-catalog.mjs 从英文副本生成）。所以这里不是 t() 那种「查词典」，
 * 而是「同一份数据里挑一种写法」。
 *
 * ⚠️ 中文（含 locale 服务缺席时的默认）返回**原字段**，与改前逐字节一致。
 * 非中文侧缺少英文副本就回落中文，绝不返回空串（宁可显示中文，也不要一张空卡片）。
 *
 * @param {object} item - MCP_CATALOG 的一项。
 * @param {string} field - 字段基名（label / summary / access / vendor）。
 * @returns {string}
 */
function pickCatalogText(item, field) {
  const zh = item?.[field]
  if (localeIsChinese()) return zh ?? '';
  const en = item?.[`${field}En`]
  return (typeof en === 'string' && en.trim() !== '') ? en : (zh ?? '');
}

function t(zh, vars) {
  let out = zh;
  // 宿主词典优先：它登记了这条就用它（语言包可以覆盖本 bundle 自带的译法）。
  if (localeT) {
    const hit = localeT(zh);
    // 语言包没登记这条键时 bind() 返回键本身——那不代表「翻译成中文」，
    // 而是「这条没翻」，此时才轮到自带表。
    if (typeof hit === 'string' && hit !== zh) out = hit;
  }
  // 自带表只在 active 明确是英文时生效。**不能**当成无条件兜底：
  // 没有 locale 服务 = 没有语言切换能力 = 原文（中文），英文必须是被显式选中的语言。
  if (out === zh && localeIsEnglish() && dictHas(zh)) out = EN_DICT[zh];
  if (vars === undefined) return out;
  return out.replace(/\{(\w+)\}/g, (whole, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole);
}

/**
 * 取一条**本地化内容值**的当前语言文本。DSH 的 LocalizedText 形状：
 * `string | { en, ...locale }`（见宿主 `@deepseek-ai/dsh-package-manifest`，
 * 它配 resolveText 的回落链解析包文案）。内容只有中文与英文/发布方原文两种：中文或
 * 未解析的 active locale 取 zh，其余已选择语言取 en；没有语言服务仍保持原文。UI 词典走 t()，规则独立。
 *
 * 使用者是**数据**（whats-new 的条目），不是界面文案：那些走 t() + namespace 字典。
 * @param {string|{zh?:string,en?:string}|undefined} value - 本地化内容值。
 * @returns {string}
 */
function localized(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  return localeIsChinese() ? (value.zh ?? value.en ?? '') : (value.en ?? value.zh ?? '');
}

// ── 当前语言版本：让 effect 依赖能感知语言切换 ──────────────────────────────
// 组件渲染时直接读 localeActive 就够了（宿主每个 outlet 在语言切换时都会重渲染），
// 但 **effect 依赖不行**：切语言不会改变任何 props/state，依赖里没有它，
// 「按语言重新拉取」这类 effect 就不会跑（真机表现：切英文后技能市场的描述与
// 分类名停在中文，要等下次搜索/重挂才变）。所以给语言一个版本号 store，
// readActive 在语言真变时 bump，组件用 useLocaleVersion() 把它列进依赖。
function createLocaleVersion() {
  let version = 0;
  const listeners = new Set();
  return {
    get: () => version,
    bump: () => {
      version += 1;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
const localeVersion = createLocaleVersion();
const useLocaleVersion = () => {
  const [version, setVersion] = useState(localeVersion.get());
  useEffect(() => localeVersion.subscribe(() => setVersion(localeVersion.get())), []);
  return version;
};

/** 文案层是否已接上线（探到服务且 register/bind 成功）。 */
let localeWired = false;

/**
 * 把面板的词典接到宿主的 locale 服务上。探不到服务就原样返回 false（调用方决定
 * 是否挂等待）。任何异常都按「没接上」处理——翻译层接不上不得挡住面板（fail-open），
 * 退化成中文原文。
 *
 * 注册**中、英、俄三份**词典（见 ZH_DICT 的注释：只注册 en 会让中文模式整片变英文，
 * 因为宿主把英文设为每条回落链的终点）。
 * @param {object} ctx - 插件 apply 的 cordis 上下文（或 `ctx.inject` 给出的作用域）。
 * @returns {boolean} 是否接上了。
 */
function wireLocale(ctx) {
  try {
    const locale = typeof ctx?.get === 'function' ? ctx.get('locale') : null;
    if (!locale || typeof locale.register !== 'function' || typeof locale.bind !== 'function') return false;
    // Host 已拥有 ru 语言定义（fallback=en）；本插件只注册 namespace 字典，不能重复 addLanguage。
    // ctx.effect 保证插件卸载时词典随之注销（否则 HMR 重载会因 (ns, locale) 重复占用而抛错）。
    // 清理回调同时复位模块级接线状态：localeWired 不复位时，同页 HMR 重载后
    // `wireLocaleWhenAvailable` 会误以为已接线而不再重新绑定；localeT / localeActive 不复位
    // 则残留旧词典绑定与旧语言快照（模块级变量跨 reload 存活）。
    ctx.effect(() => {
      const disposeDictionary = locale.register(LOCALE_NS, { zh: ZH_DICT, en: EN_DICT, ru: RU_DICT });
      return () => {
        try {
          if (typeof disposeDictionary === 'function') disposeDictionary();
        } finally {
          localeWired = false;
          localeT = null;
          localeActive = null;
        }
      };
    }, 'dsh-toolbox-ui: dictionaries');
    // bind 的返回值必须验一次：宿主若返回非函数，下面每次渲染调 localeT(zh) 都会抛，
    // 而整段接线在 try 里——异常会被 catch 吞掉、面板无声退化。这里挡在接线处，
    // 坏 bind 按「没有语言包」处理（退回自带表/中文原文），不留定时炸弹。
    const bound = locale.bind(LOCALE_NS);
    localeT = typeof bound === 'function' ? bound : null;
    // 记录 active 语言。用订阅而不是只读一次：用户在设置里切语言时不能要求重开面板。
    // getLocale() 缺失（老宿主）时不订阅，active 保持 null → t() 恒等回中文，
    // 面板在该宿主上就是纯中文——这是没有语言服务时唯一诚实的表现。
    if (typeof locale.getLocale === 'function' && typeof locale.subscribe === 'function') {
      const readActive = () => {
        const next = locale.getLocale()?.active ?? null;
        // 只在语言**真变**时 bump：宿主每次发布（含我们自己注册词典）都会通知订阅者，
        // 无脑 bump 会让市场的 effect 白拉一遍。
        if (next === localeActive) return;
        localeActive = next;
        localeVersion.bump();
      };
      readActive();
      ctx.effect(() => locale.subscribe(readActive), 'dsh-toolbox-ui: locale subscription');
    }
    localeWired = true;
    return true;
  } catch {
    // 刻意吞掉：翻译层接不上不得挡住面板（fail-open），退化成中文原文。
    localeT = null;
    localeActive = null;
    return false;
  }
}

/**
 * apply 时 locale 服务还没 provide（桌面壳给它挂了原生桥，它的 apply 要先 await）时的**唯一**
 * 补接路径：用 cordis 自己的 `ctx.inject` 等那个服务，绝不在 React 里重试。
 *
 * 为什么不能在组件挂载时补接（2026-12-14 实测教训）：`locale.register` 会 publish 一次
 * 语言快照 → 宿主 `ShortcutRegistry.refreshLabels` → 快捷键目录 store 置值 → 每个 outlet 的
 * `useLocaleRevision` 订阅者 `forceStoreRerender`。在**提交阶段**（被动 effect 挂载）里做这件事，
 * 就是往 React 的嵌套更新计数器上记一笔；0.3 的启动期本来就有上百次语言注册（每个插件的
 * namespace 各一次），再叠上几笔就可能越过 50 次上限，报出一个与现场毫无关系的
 * `[client-store] subscriber failed: React error #185`。宿主的 fanout 我们改不了，
 * 但我们**不能**在提交阶段往里加笔——补接必须走生命周期。
 * @param {object} ctx - 插件 apply 的 cordis 上下文。
 * @returns {boolean} 是否挂上了等待（已接上或宿主不支持 inject 时返回 false）。
 */
function wireLocaleWhenAvailable(ctx) {
  if (localeWired) return false;
  if (typeof ctx?.inject !== 'function') return false;
  ctx.inject(['locale'], (scope) => {
    if (localeWired) return;
    wireLocale(scope);
  });
  return true;
}
// ── 技能面板的纯逻辑 ────────────────────────────────────────────────────
// 单独放一组、且都是纯函数：面板组件本身在 jsdom 里测不出多少真东西（渲染得出来 ≠ 对），
// 而下面这些推导才是最容易出错的地方（作用域归属、遮蔽、诊断合并、红绿灯判定）。

/**
 * 宿主六级 source 的可读标签（SPEC 约束 2 的完整集合）。
 *
 * ⚠️ 表里存的是**中文原文（词典键）**，不是 t() 的结果。
 * 模块级求值的 t() 一定拿到中文：这些常量在 bundle 加载时就建好了，而 active 语言要等
 * apply() 读到 locale 服务才知道——先求值就等于把语言**在加载那一刻定死**。
 * 真机表现：切到 English 后，凡来自这些表的文案仍是中文（详情页签、排序菜单、入口菜单、
 * 作用域标签），其余都正常。所以统一改成「存键、用时翻」，调用点见各处的 t(...)。
 */
const SCOPE_LABELS = {
  'project-dsh': '项目 · .dsh/skills',
  'project-agents': '项目 · .agents/skills',
  custom: '自定义目录',
  'user-dsh': '全局 · .dsh/skills',
  'user-agents': '全局 · .agents/skills',
  bundled: '内置（只读）',
};

/**
 * 项目级 source 的**路径部分**（不含「项目」前缀）。
 *
 * 为什么单独存一份：带项目名的那句是「项目 {name} · {detail}」——
 * 前缀与路径各自要能翻译，而合起来又必须是一条整句（中英语序不同）。
 * 所以把不随项目变的那半段提出来，按 source 取。
 */
const PROJECT_SOURCE_PREFIX = 'project-';
// 同 SCOPE_LABELS：存原文，用时翻（模块级 t() 会锁死成加载时的语言）。
const SCOPE_LABEL_DETAILS = {
  'project-dsh': '.dsh/skills',
  'project-agents': '.agents/skills',
};

/**
 * 从工作区路径取项目名（末段目录名）。
 * Windows 与 POSIX 都要吃：宿主回的是各平台原生分隔符。
 */
function projectLabelOf(cwd) {
  const parts = String(cwd || '').split(/[\\/]+/).filter(Boolean);
  return parts.length === 0 ? '' : parts[parts.length - 1];
}

/**
 * 一行的作用域标签：在「哪一级 source」之上补上「**哪个项目**」。
 *
 * SCOPE_LABELS 只回答前者，于是多工作区下每个项目级技能都写着同一句
 * 「项目 · .agents/skills」——用户问的「你分项目和全局，但没说哪个项目啊」
 * 就是这个。行数据上一直有 cwd（toView 带过来的），只是从没被用上。
 *
 * 完整路径放 title 与详情页的根目录行；两个项目末段目录同名时，靠这两处区分。
 *
 * ⚠️ 这里**按 source 判「是不是项目级」**，绝不按显示出来的标签判。
 * 曾经写成 `base.startsWith(t('项目'))` / `base.replace(t('项目'), …)`——那是用**文案**
 * 当判据：`t()` 在英文下返回 'Project · .agents/skills'，而 `t('项目')` 返回 'Project'，
 * 于是英文界面里两件事同时坏掉——`startsWith` 侥幸还对（都以 Project 开头），
 * 但 replace 只会换掉第一处、且中文下 `'项目 ' + name` 里的前缀又没走 t()。
 * 判据必须是数据（source），文案只负责显示。
 */
function skillScopeLabel(row) {
  const source = row?.source;
  // 两张表存的都是中文原文（词典键），所以这里必须过 t()：这是**渲染路径**，
  // 每次调用都读当前语言，切语言后立刻正确。
  const base = t(SCOPE_LABELS[source] || source || '');
  // 项目级 source 是 project-dsh / project-agents 两个（见 skillScopeOptions 的同源判据）。
  if (!String(source || '').startsWith(PROJECT_SOURCE_PREFIX)) return base;
  const name = projectLabelOf(row?.cwd);
  return name === '' ? base : t('项目 {name} · {detail}', { name, detail: t(SCOPE_LABEL_DETAILS[source] || '') });
}

/**
 * 作用域候选项，**由实际发现的 source 集合派生**（SPEC 约束 12）。
 *
 * 为什么不能写死一份「全局/项目」清单：本机 `~/.dsh/skills`（rank 400）**不存在**，
 * 11 个技能全在 `~/.agents/skills`（rank 500）。写死的清单会让用户看到一个空的作用域、
 * 或看不到自己技能真正所在的那一级。所以只列宿主真报出来的来源，并带上真实根路径。
 *
 * @param {object[]} rows - 技能行（listSkillViews 的结果）。
 * @returns {{ source: string, label: string, scope: string, root: string|undefined, cwd: string|undefined }[]}
 */
/**
 * 候选的**展示顺序**按宿主 rank（见 docs/skills.md 的优先级表）。
 *
 * 这只决定「谁排在前面」（也就是安装时的默认选中项），**不决定谁存在**——
 * 存在与否永远只看宿主实际报了什么（约束 12）。所以表里没有的 source 一律排到最后。
 * 为什么值得单独一张表：localeCompare 会把 bundled 排到 user-dsh 前面（'b' < 'u'），
 * 于是只读的内置目录成了安装弹窗的默认目标。
 */
const SOURCE_RANK = { 'project-dsh': 100, 'project-agents': 200, custom: 300, 'user-dsh': 400, 'user-agents': 500, bundled: 600 };
const sourceRank = (source) => SOURCE_RANK[source] ?? 999;

/**
 * 安装目标的**唯一身份**：`source + root`。
 *
 * ⚠️ 不能只用 `source`：两个工作区都会有 `project-agents`。只按 source 做 key/查找，会让
 * 两个单选项撞同一个 key、同一个选中值，而且 `find` 取首个 → 用户以为选的是项目 B，
 * 实际写进项目 A（或 `installTargets[0]` 那个默认）。宿主本来就是按 `source\0root`
 * 去重的（skills-registry.js 的 skillTargetsView），面板必须用同一套身份。
 */
const installTargetId = (option) => `${option?.source || ''}\u0000${option?.root || ''}`

/**
 * 已明确选中的目标失效时保持失效，不回落到候选第一项；
 * 只有从未选择（空 id）时才采用宿主排序后的默认目标。
 */
function resolveInstallTarget(options, selectedId) {
  const list = Array.isArray(options) ? options : []
  return selectedId
    ? (list.find((option) => option.id === selectedId) || null)
    : (list[0] || null)
}

function skillScopeOptions(rows) {
  const seen = new Map();
  for (const entry of Array.isArray(rows) ? rows : []) {
    // ⚠️ 去重键必须是**作用域身份（source + cwd）**，不是 source：两个工作区都会有
    // `project-agents`，只按 source 去重会把它们合成一项，还带上第一个的 root。
    //
    // 曾经这里还要展开 `row.disabled`（旧版把已停用技能放在**第二个数组**里）——
    // 那个数组已经不存在了（停用是行上的派生态，见 SkillsManagerGateway.list）。
    const source = entry?.source;
    if (typeof source !== 'string' || source === '' || seen.has(skillScopeIdentity(entry))) continue;
    seen.set(skillScopeIdentity(entry), {
      // 安装目标的身份与宿主一致：source + root（见 installTargetId）。
      id: installTargetId({ source, root: entry.root }),
      source,
      // 标签同样带项目名：筛选下拉里两行「项目 · .agents/skills」是没法选的。
      label: skillScopeLabel(entry),
      scope: entry.scope === 'project' ? 'project' : 'global',
      root: entry.root,
      cwd: entry.cwd,
      // wire 上的目标引用用的是 projectPath；这条退路上它等于行的 cwd。
      projectPath: entry.cwd,
      // ⚠️ writable 必须带下去：宿主在每一行上标了它（bundled 为 false），
      // 第一版把它丢了，于是「内置（只读）」既进了候选、还因为排在前面成了**默认**
      // 安装目标。注意它现在只是**显示用**：真正的可写与否由服务端判定（不接受载荷里的 writable）。
      writable: entry.writable !== false,
    });
  }
  // 全局在前、项目在后（与宿主 rank 的语义一致：rank 小的先被采纳，用户级是默认视角）。
  return [...seen.values()].sort((left, right) => {
    if (left.scope !== right.scope) return left.scope === 'global' ? -1 : 1;
    const rank = sourceRank(left.source) - sourceRank(right.source);
    return rank !== 0 ? rank : left.label.localeCompare(right.label);
  });
}

/**
 * 技能行的**唯一身份**：`source + cwd + name`。
 *
 * 为什么必须只有一个：同一件事曾经在面板里被写成四份不同的身份——行的 key 用
 * `scope:source:name`、分组键用 `rank\0source\0cwd`、诊断去重用 `scope:name`、
 * 安装目标用 `source`——于是「同名跨作用域是合法配置」这条事实在每个推导里都要被
 * 重新记得一次，漏掉一个就是静默错：
 *   · 诊断按 `scope:name` 去重 → 同名的一条启用一条停用会被判成「已在工作中」而丢掉，
 *     调用方为了避免重复只好把输入清空，整块诊断 UI 因此恒为空；
 *   · 行的 key 少了 cwd → 两个工作区的同名技能撞同一个 React key，看起来是一行；
 *   · 安装目标只用 source → 两个工作区合成一项，装进第一个。
 * scope 不再进身份：它是 source 的函数（project-* / custom / user-* / bundled），
 * 写进来等于给同一件事留第二处判据。
 */
const skillScopeIdentity = (row) => `${row?.source || 'unknown'}\u0000${row?.cwd || ''}`;
const skillIdentity = (row) => `${skillScopeIdentity(row)}\u0000${row?.name || ''}`;

/**
 * 把技能行加工成面板要的形状：加一个**稳定的 key**。
 *
 * key 必须是「来源 + 项目 + 名称」而不是名称：同名跨作用域是合法配置（DSH 按 rank 裁决谁生效），
 * 按名字当 key 会让 React 把两份不同的技能认成同一行，用户就只能看到一个副本——
 * 而启停/删除是精确作用到某一个根上的（SPEC 决策 D8）。
 */
function skillRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    key: skillIdentity(row),
  }));
}

/**
 * 组的排序档位：全局在前、项目居中、自定义次之、内置垫底。
 *
 * 原先候选项按 `source.localeCompare` 排，于是 `bundled`（'b' < 'u'）**排在用户自己的
 * 全局技能之前**——最不该日常操作的那一组反倒置顶。
 */
function skillGroupRank(row) {
  const source = String(row?.source || '');
  if (source === 'bundled') return 'bundled';
  if (source.startsWith('project-')) return 'project';
  if (source === 'custom') return 'custom';
  return 'user';
}

const GROUP_RANK_ORDER = { user: 0, project: 1, custom: 2, bundled: 3 };

/**
 * 一行的组身份：`档位 \0 source \0 cwd`。
 *
 * 抽出来是因为**两个地方必须算出同一个 key**：列表分组（skillGroups）和第二行那条作用域
 * 药丸（skillScopeTabs 的选择值）。各写一份的话，药丸点了之后筛不出任何行——而界面上
 * 看不出哪里错了（药丸高亮正常、列表空着）。
 *
 * 身份含 cwd 的理由见 skillGroups：两个项目都有 project-agents 时，只按 source 会混组。
 */
function skillGroupKey(row) {
  return `${skillGroupRank(row)}\u0000${skillScopeIdentity(row)}`;
}

/**
 * 按作用域给技能行分组——**作用域在技能面是列表的结构，不是一个筛选值**。
 *
 * 为什么必须分组而不是塞进下拉：一条作用域标签是「哪一级 source × 哪个项目」两维，
 * 压成一句 `项目 easyStory · .agents/skills` 后长度不可控，而侧栏筛选器只有 ~139px
 * （原生 select 的面板宽度等于自身宽度、option 不换行），于是必然被裁——
 * 用户看到的「显示也不全」是维度用错了控件，不是字号问题。
 * 组头占满整行宽度，路径放得下，且作用域从「要选的」变成「看到的」。
 *
 * ⚠️ 组的身份是 (source + cwd)，**不是 source**：两个项目都有 `project-agents` 时，
 * 只按 source 分组会把两个项目的技能混进同一组——那正是「没说哪个项目」本身。
 */
function skillGroups(rows) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const rank = skillGroupRank(row);
    const key = skillGroupKey(row);
    let group = groups.get(key);
    if (group === undefined) {
      group = { key, rank, source: row.source, cwd: row.cwd, root: row.root, label: skillScopeLabel(row), rows: [] };
      groups.set(key, group);
    }
    group.rows.push(row);
  }
  return [...groups.values()].sort((left, right) => {
    const rank = GROUP_RANK_ORDER[left.rank] - GROUP_RANK_ORDER[right.rank];
    if (rank !== 0) return rank;
    // 同档位内按项目名排，让多项目的顺序稳定且可读（而不是按宿主返回顺序）。
    return left.label.localeCompare(right.label);
  });
}

/**
 * 第二行那条作用域药丸的候选：**全部** + 每个实际存在的组。
 *
 * 为什么以组（source + cwd）为单位、而不是以 source：组才是列表的结构，也是用户能
 * 点击的最小作用域单位。以 source 为单位的话，两个项目会合成一个药丸，点下去筛出
 * 两个项目的技能——而用户以为选的是某一个项目。
 *
 * 计数取组内行数，所以药丸上的数字与它筛出来的行数**一定相等**（都由 skillGroups 派生）。
 */
function skillScopeTabs(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return [
    { key: 'all', label: t('全部'), count: list.length, title: t('全部作用域（{count}）', { count: list.length }) },
    ...skillGroups(list).map((group) => ({
      key: group.key,
      label: group.label,
      count: group.rows.length,
      title: group.root ? group.label + ' — ' + group.root : group.label,
    })),
  ];
}

/**
 * 同名跨作用域的行 → 「还有几份、都在哪」。
 *
 * 分组之后这件事第一次**看得见**：同一个名字出现在两个组里就是遮蔽的现场。
 * 原先只有一个「被遮蔽」badge，用户知道有问题但找不到另一份在哪。
 */
function skillTwinCounts(rows) {
  const byName = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const list = byName.get(row.name) || [];
    list.push(row);
    byName.set(row.name, list);
  }
  const counts = new Map();
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    for (const row of list) {
      counts.set(row.key, {
        total: list.length,
        // 其他份在哪：最多列两个，多了放不下。
        others: list.filter((other) => other.key !== row.key).slice(0, 2).map((other) => skillScopeLabel(other)),
      });
    }
  }
  return counts;
}

/**
 * 详情要渲染的那一行：**按身份从当前 rows 派生**。
 *
 * 为什么不是把选中的行对象存进 state：那样存的是"上一次取数时的那个对象"。面板里刚启停一个
 * 技能时列表会重新取数，而详情仍渲染旧对象——真机实测：磁盘上的状态已经改了，详情却仍写旧值，
 * 点「刷新」也不变，只有重新选中那一行才对。派生之后这个状态无法存在。
 * 选中项从列表里消失（被删掉/换了作用域）时返回 null，详情自然回到空态。
 */
const selectedSkillRow = (rows, key) => (Array.isArray(rows) ? rows.find((row) => row?.key === key) ?? null : null)

/**
 * 指出哪些条目**被同名条目遮蔽**（相对模型可见目录的差异）。
 *
 * DSH 按 rank 裁决同名技能谁生效，被遮蔽的那份模型收不到——但用户确实装了它。
 * 不提示的话，用户会以为自己操作的是生效的那份（本仓库的独有价值之一）。
 *
 * ⚠️ 判据必须是 **rank**，不是数组位置。曾经取「排在最前的那个」当生效者，而那个前提是错的：
 * 宿主 `list` 的输出按**名字**排序（dsh-skill 的 compareSkillSummary），面板自己又按
 * 「全局在前、项目在后」拼接——而项目级 rank(100/200) 恰好**小于**用户级(400/500)，
 * 于是"最前的"正好是 rank 最大、也就是真正**落选**的那份，方向完全相反（真机报告 + 已复现）。
 * 结果是面板指着生效的那份说「你被遮蔽了」，用户照它去操作，改的其实是模型收不到的那份。
 *
 * 同名里 rank 最小者胜；rank 相同（同一档的不同项目）时按输入顺序取先者——那种情况下
 * 谁生效由宿主的 providerOrder 决定，面板拿不到，但两个不同项目里的同名技能互不影响，
 * 标一份为胜者只是为了让提示有个主语，不会误导操作。
 *
 * 已停用的行不参与：两个调用面都关掉的技能，模型和用户都拿不到它，
 * 说它"遮蔽/被遮蔽"都是假的。它只该出现在诊断里（见 skillDiagnostics）。
 * ⚠️ 判据是 `enabled === false`——**不知道**（null）的行要参与：
 * 它可能照样进了模型目录，把它排除掉才是漏报。
 *
 * @param {object[]} rows
 * @returns {object[]} 被遮蔽的行（附生效者信息）。
 */
function shadowedSkills(rows) {
  const groups = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (row?.enabled === false) continue;
    const list = groups.get(row.name) || [];
    list.push(row);
    groups.set(row.name, list);
  }
  const shadowed = [];
  for (const [, list] of groups) {
    if (list.length < 2) continue;
    // 生效者 = rank 最小者（同 rank 取先出现的）。不能改用位置，理由见上。
    const winner = list.reduce((best, row) => (sourceRank(row.source) < sourceRank(best.source) ? row : best), list[0]);
    for (const row of list) {
      if (row === winner) continue;
      shadowed.push({ ...row, shadowedBy: winner });
    }
  }
  return shadowed;
}

/**
 * 汇总「用户需要知道但模型看不到」的条目。
 *
 * ⚠️ 输入只有**行**，判据与行身份同源：`enabled === false` 就是「两个调用面都关掉了」。
 * 停用现在是 frontmatter 的两个字段，宿主照样把它报在目录里，所以这里不需要第二个数组，
 * 也就不可能「同一条出现两次」或「整块 UI 恒为空」。
 *
 * 非法 frontmatter（宿主只 warn + skip）目前**没有**生产者，见 TODO row 21——
 * 在它落地之前，这里不假装能报。
 */
function skillDiagnostics(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.enabled === false)
    .map((row) => ({ ...row, kind: 'disabled', level: 'warn' }));
}

/**
 * detail 等动作请求的参数：**送整条引用**（source + root + 项目路径 + 磁盘条目 + 形态）。
 *
 * 为什么不能只送 name（或 name + cwd）：宿主侧 `ctx.skills.get(name)` 按 rank 返回
 * **生效者**，而面板的模型是 (根, 条目) 精确操作（D8）——只送名字时，点「被遮蔽」
 * 那一行看到的是生效者的正文，用户以为自己在读被遮蔽的那份。
 *
 * ⚠️ 送的是 **entry（磁盘条目名）而不是 name（技能名）**：宿主允许两者不一致
 * （`dir-name/SKILL.md` 里写 `name: dir-alias` 照收），而定位必须按磁盘上的真实位置。
 * name 只是显示用的身份，服务端从文件里自己读得出来。
 *
 * 单独成一个函数：这条不变量得有个能被直接断言的家里，而不是埋在组件闭包里。
 */
function skillDetailRequest(row) {
  return {
    name: row?.name,
    source: row?.source,
    root: row?.root,
    projectPath: row?.cwd,
    entry: row?.entry,
    kind: row?.kind,
  };
}

const MAX_TIMER_DELAY_MS = 2147483647;
const REDACTED_VALUE = '__DSH_MCP_REDACTED__';
/**
 * 表单里表示「这个字段没改，沿用原值」的**哨兵字符串**。
 *
 * ⚠️ 它**必须是中文原文、且与语言无关**，不能写成 t(...)：
 *   · 它是**数据**不是文案——`row.v === PRESERVED_VALUE_LABEL` 这类 `===` 判据有五处，
 *     `fromFormValue` 还靠它把值还原成 REDACTED_VALUE 再送回宿主；
 *   · 模块级 t() 又会在 apply() 拿到 locale 之前求值，把哨兵锁死成加载时的语言；
 *   · 一旦哨兵随语言变化，用户在英文界面下编辑一次表单，`===` 就不再成立——
 *     原本「保留原值」的字段会被当成用户**手输的字面量**写进配置，
 *     等于把凭据位置的占位符固化成真实配置（静默的数据损坏）。
 * 所以哨兵恒为中文，**显示**时才按语言换（见 PRESERVED_VIEW 与 toFormValue 的渲染侧）。
 */
const PRESERVED_VALUE_LABEL = '••••••（保留原值）';
/** 哨兵在输入框里的**显示**形态：按当前语言给，但绝不参与比较。 */
const preservedView = () => t(PRESERVED_VALUE_LABEL);
/**
 * 这个值是不是「保留原值」哨兵？**两种形态都算**：原文（来自宿主/初始 state）与
 * 当前语言的显示形态（用户在英文界面里碰过该字段后回写的）。
 * 判据统一走这里，别在别处直接 `=== PRESERVED_VALUE_LABEL`——那样英文界面下会漏判。
 */
const isPreservedValue = (value) => value === PRESERVED_VALUE_LABEL || value === preservedView();
const MASKED_VALUE = '••••••';
// Text presentation is not serialization: unknown objects are a diagnostic, never a JSON command.
const textValue = (value) => value === null || value === undefined ? ''
  : ['string', 'number', 'boolean', 'bigint'].includes(typeof value) ? String(value)
    : t('不支持的配置值');
const toFormValue = (value) => value === REDACTED_VALUE ? PRESERVED_VALUE_LABEL : textValue(value);
/**
 * 表单值 → 送往宿主的取值：哨兵还原成 REDACTED_VALUE（表示「沿用原值」）。
 *
 * ⚠️ 必须同时认**哨兵原文**和它的**当前语言显示形态**：输入框显示的是 preservedView()，
 * 而用户一旦改动该字段，onChange 把「显示出来的那串」写回 state——英文界面下回写的
 * 就是英文标签。只认中文原文的话，那种回写会被当成用户手输的字面量写进配置。
 * 这里两种都还原成 REDACTED_VALUE（用户没改内容、只是碰了一下字段时，语义仍是"保留原值"）。
 */
const fromFormValue = (value) => (isPreservedValue(value) ? REDACTED_VALUE : value);
const displayValue = (value) => value === REDACTED_VALUE ? MASKED_VALUE : textValue(value);
const configEntries = (server) => Object.entries(server?.configValues ?? {});
const configSourceText = (server, field, literal) => {
  const state = server?.configValues?.[field];
  if (!state) return literal;
  if (state.kind === 'expression') return state.hidden ? t('表达式（原值已隐藏）') : state.text ? displayValue(state.text) : t('表达式配置（未求值）');
  return t('不支持的配置值');
};
const configEditingProblem = (server) => {
  if (!server) return '';
  if (server.managed === false || server.foreign === 'global') return t('此配置只读，不能在这里保存');
  if (!['stdio', 'http'].includes(server.transport)) return t('无法识别传输类型，不能安全编辑');
  if (configEntries(server).some(([, state]) => !state || state.kind !== 'expression')) return t('部分配置值不受当前面板支持，请在源配置中修正');
  // An old Host response has no expression provenance. Never turn its object into editable placeholder text.
  if (['command', 'cwd', 'url'].some((field) => server[field] !== null && typeof server[field] === 'object')) return t('配置值缺少可编辑的类型信息，请刷新后重试');
  return '';
};
const ConfigValueNotes = ({ server }) => {
  const entries = configEntries(server);
  if (!entries.length) return null;
  return h('div', { className: 'dsh-mcp-log warn', role: 'status' }, entries.map(([field, state]) =>
    h('div', { key: field }, state?.kind === 'expression'
      ? t('字段 {field} 使用表达式，展示时不求值；保留时不改原文', { field })
      : t('字段 {field} 的值不受当前面板支持', { field }))));
};
function setOwn(target, key, value) {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}

const Toggle = ({ on, disabled, onChange, title, label }) =>
  h('button', {
    type: 'button',
    role: 'switch',
    className: 'dsh-mcp-toggle',
    disabled,
    title,
    // 状态只走 aria-checked，不另设 class —— 与官方 ui-primitives/Switch 同一形状
    // （Switch.module.css 开头的注释：外观键于 aria-checked 而非并行 class，视觉状态
    // 就不会与辅助技术读到的状态不一致）。CSS 侧读 [aria-checked='true']。
    'aria-checked': on,
    'aria-label': label,
    onClick: (e) => { e.stopPropagation(); if (onChange) onChange(!on); },
  });

// 选中条目与同行设置是不同动作，不能把开关嵌进选中按钮的语义树。
const rowSelectButton = (label, selected, onSelect) => h('button', {
  type: 'button', className: 'dsh-mcp-item-name', title: label, 'aria-pressed': !!selected,
  onClick: (event) => { event.stopPropagation(); onSelect(); },
}, label);

const Dot = ({ phase }) => {
  const cls = phase === 'connected' ? 'connected' : phase === 'failed' ? 'failed' : phase === 'loading' || phase === 'waiting' ? 'loading' : '';
  return h('span', { className: 'dsh-mcp-dot ' + cls });
};

const Badge = ({ cls, title, children }) => h('span', { className: 'dsh-mcp-badge ' + (cls || ''), title }, children);

/**
 * 折叠指示器。全面板只有这一种：向下的 chevron，收起时转 -90°（指向右）。
 *
 * 曾经是三套写法——列表里的向下/向右三角**字符**、组头的常驻三角加 CSS 旋转、
 * 诊断组头的感叹号。同一个「能不能展开」在三处长得不一样，用户读不出哪一处可点。
 * 现在统一成一个图标 + 一个 `open` 布尔，旋转也只剩 .dsh-mcp-caret.closed 一条规则。
 *
 * 图标而不是字符：三角字符的基线、字号、字体回退各平台都不同（它是 U+25BE，
 * 命中不到任何字体约定），换台机器就换一副样子。
 */
const Caret = ({ open, cls }) => h('span', { className: 'dsh-mcp-caret' + (cls ? ' ' + cls : '') + (open ? '' : ' closed'), 'aria-hidden': true }, h(Icon, { d: ICONS.chev, size: 12 }));

/**
 * 通知条：面板里所有「非阻断、但你需要知道」的一句话都走这一张卡。
 *
 * 为什么统一：原先有四种写法各画一遍——更新条用 .dsh-mcp-upd（自己的边框色与按钮），
 * 让位提示用 .dsh-skills-banner，挂载/作用域失败用 .dsh-mcp-log（红/黄左边框块），
 * 降级提示还不存在。「同一件事长什么样」因此取决于它是谁写的。
 *
 * tone 只有四档，各自对应一个语义令牌：中性（无 tone，读配置失败之类的事实陈述）、
 * warn、err、info。图标按语义给（不是按 tone 给）——「更新」用 info 色调但配 up 图标。
 *
 * role='status'：warn/err 是异步出现的结果，读屏需要被念出来；info 不需要打断。
 */
const Notice = ({ tone, icon, title, children, actions }) => h('div', {
  className: 'dsh-mcp-notice' + (tone ? ' ' + tone : ''),
  role: tone === 'warn' || tone === 'err' ? 'status' : undefined,
},
  h(Icon, { d: ICONS[icon || 'info'], size: 18 }),
  h('div', { className: 'dsh-mcp-notice-body' },
    h('b', null, title),
    children ? h('span', null, children) : null,
  ),
  actions && actions.length ? h('div', { className: 'dsh-mcp-notice-actions' }, ...actions) : null,
);

const Icon = ({ d, size }) =>
  h('svg', { width: size || 13, height: size || 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('path', { d }));

/**
 * 图标表。**全部路径都画在 `Icon` 的 16×16 viewBox 坐标系里**（Icon 的 viewBox 是
 * '0 0 16 16'，不做缩放），所以坐标一旦超出 0–16 就被 viewBox 裁掉、图标整个不可见。
 *
 * 曾经 edit / eye / eyeOff / copy 四条是照 24 单位的网格写的（edit 的 y 一直到 20），
 * 在 16 的盒子里等于画到框外——「编辑」按钮上那个图标一直是空的，而没有任何测试会红。
 * 统一到 16 网格是这条表的不变量：新增图标请照 16 画。
 */
const ICONS = {
  search: 'M7 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM13.5 13.5L11 11',
  plus: 'M8 3v10M3 8h10',
  refresh: 'M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3',
  trash: 'M3 4h10M6.5 4V2.8a.8.8 0 0 1 .8-.8h1.4a.8.8 0 0 1 .8.8V4M4.5 4l.6 9a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-9M6.7 7v4.5M9.3 7v4.5',
  // 面板图标：四格网格，比插头更贴近「管理面板」语义。
  panel: 'M2.5 2.5h4.3v4.3H2.5zM9.2 2.5h4.3v4.3H9.2zM2.5 9.2h4.3v4.3H2.5zM9.2 9.2h4.3v4.3H9.2z',
  x: 'M4 4l8 8M12 4l-8 8',
  edit: 'M11.6 2.4l2 2L6 12l-2.6.6L4 10zM10.2 3.8l2 2',
  eye: 'M1.2 8S3.6 4.2 8 4.2 14.8 8 14.8 8 12.4 11.8 8 11.8 1.2 8 1.2 8zM8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z',
  eyeOff: 'M2 2l12 12M6.2 4.5A6.6 6.6 0 0 1 8 4.2c4.4 0 6.8 3.8 6.8 3.8a9.4 9.4 0 0 1-1.9 2.4M9.8 11.5a6.6 6.6 0 0 1-1.8.3C3.6 11.8 1.2 8 1.2 8a9.6 9.6 0 0 1 1.9-2.4',
  copy: 'M5.5 5.5h6.2v6.2H5.5zM3 10.2V4.3h6',
  entry: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M6.5 6.5v6',
  more: 'M3.2 8h.01M8 8h.01M12.8 8h.01',
  sort: 'M4.5 13V3.2M4.5 13L2.5 11M4.5 13l2-2M11.5 3v9.8M11.5 3l-2 2M11.5 3l2 2',
  check: 'M3 8.4l3.4 3.4L13 4.6',
  warn: 'M8 2.2l6 11.6H2zM8 6.4v3.4M8 11.6h.01',
  info: 'M8 1.6a6.4 6.4 0 1 0 0 12.8A6.4 6.4 0 0 0 8 1.6zM8 7.4v4M8 5.1h.01',
  help: 'M8 1.8a6.2 6.2 0 1 0 0 12.4A6.2 6.2 0 0 0 8 1.8zM6.2 6.1a1.9 1.9 0 0 1 3.7.6c0 1.1-1.2 1.4-1.6 2.2M8 11.4h.01',
  shield: 'M8 1.8l5.2 2v4.3c0 3.3-2.2 5.4-5.2 6.1-3-.7-5.2-2.8-5.2-6.1V3.8z',
  up: 'M8 13.2V3M4.2 6.8L8 3l3.8 3.8',
  into: 'M8 3v7M5 7l3 3 3-3M3 12.5h10',
  out: 'M8 10V3M5 6l3-3 3 3M3 12.5h10',
  play: 'M5 3.2l7.6 4.8L5 12.8z',
  pause: 'M6 3.2v9.6M10 3.2v9.6',
  chev: 'M4.2 6.2L8 10l3.8-3.8',
  box: 'M8 1.6l5.4 2.9v6.2L8 13.6l-5.4-2.9V4.5zM2.6 4.5L8 7.4l5.4-2.9M8 7.4v6.2',
  // 闪电 = 按需加载（延迟）：工具不常驻，需要时才取。用于「全部延迟」主按钮。
  zap: 'M9 1.6L3.6 9.4h3.5L6.4 14.4l5.6-8H8.4z',
  // 能力导航与中性分类图标：全部严格画在 16×16 viewBox 内，仅表示功能类别，绝不伪造第三方品牌 logo。
  navMcp: 'M5.2 2.4v3.2M10.8 2.4v3.2M3.4 5.6h9.2v2.1a4.6 4.6 0 0 1-9.2 0zM8 12.3v2.1',
  navSkills: 'M8 1.8l1.6 4.2 4.2 1.6-4.2 1.6L8 13.4l-1.6-4.2-4.2-1.6 4.2-1.6z',
  navTools: 'M2.5 4.2h11M2.5 8h11M2.5 11.8h11M5.4 2.8v2.8M10.6 6.6v2.8M6.6 10.4v2.8',
  navSlim: 'M2.6 3.5h10.8M4.6 7.2h6.8M6.5 10.8h3M8 10.8v2.8',
  navContext: 'M2.5 13.4h11M4.6 13.4V9M8 13.4V5.6M11.4 13.4V3',
  catDev: 'M5.6 4.5L2.2 8l3.4 3.5M10.4 4.5L13.8 8l-3.4 3.5M9 3.2L7 12.8',
  catData: 'M3.2 4.4c0-1 2.1-1.9 4.8-1.9s4.8.9 4.8 1.9-2.1 1.9-4.8 1.9-4.8-.9-4.8-1.9zM3.2 4.4v7.2c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9V4.4M3.2 8c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9',
  catBrowser: 'M2.2 3.4h11.6v9.2H2.2zM2.2 6.4h11.6M4.4 4.9h.01M6.6 4.9h.01',
  catCloud: 'M4.8 12.4h6.7a2.5 2.5 0 0 0 .3-5A3.7 3.7 0 0 0 4.6 6a2.7 2.7 0 0 0 .2 6.4z',
  catProd: 'M3 3h10v10H3zM5.4 6.4h5.2M5.4 9.6h3.6',
  catFiles: 'M2.2 4.6a1 1 0 0 1 1-1h3l1.3 1.4H12.8a1 1 0 0 1 1 1v5.6a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1z',
  catComms: 'M2.4 3.4h11.2v7.4H6.8L3.8 13.4v-2.6H2.4z',
};

const ABILITY_ICONS = {
  mcp: 'navMcp',
  skills: 'navSkills',
  'tool-loading': 'navTools',
  compactor: 'navSlim',
  context: 'navContext',
};

/**
 * 帮助说明标记：简短标签旁挂一个「?」，悬停、聚焦或点按显示完整解释。
 * 点按只开合提示，不抢相邻输入框的焦点，也不冒泡成保存动作。
 */
const HintMarker = ({ text }) => {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState(null);
  const anchorRef = useRef(null);
  const popoverRef = useRef(null);
  const show = open || pinned;
  const locate = () => {
    const rect = anchorRef.current?.getBoundingClientRect?.();
    if (!rect) return;
    const width = typeof window !== 'undefined' && Number.isFinite(window.innerWidth)
      ? window.innerWidth
      : rect.left + 292;
    const height = typeof window !== 'undefined' && Number.isFinite(window.innerHeight)
      ? window.innerHeight
      : rect.bottom + 80;
    const popoverWidth = Math.min(popoverRef.current?.offsetWidth || 280, Math.max(0, width - 24));
    const popoverHeight = popoverRef.current?.offsetHeight || 72;
    const below = rect.bottom + 6;
    const top = below + popoverHeight <= height - 12
      ? below
      : Math.max(12, rect.top - popoverHeight - 6);
    setPosition({
      left: Math.max(12, Math.min(rect.left, width - popoverWidth - 12)),
      top,
    });
  };
  useEffect(() => {
    if (!pinned || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
    const closeOutside = (event) => {
      if (anchorRef.current?.contains?.(event.target)) return;
      setPinned(false);
      setOpen(false);
    };
    const closeEscape = (event) => {
      if (event.key !== 'Escape') return;
      setPinned(false);
      setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, [pinned]);
  useEffect(() => {
    if (!show || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    const reposition = () => locate();
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [show]);
  return h(React.Fragment, null,
    h('button', {
      ref: anchorRef,
      type: 'button',
      className: 'dsh-mcp-hint',
      'aria-label': text,
      'aria-expanded': show,
      onMouseDown: (event) => event.preventDefault?.(),
      onPointerDown: (event) => {
        if (event?.pointerType === 'touch') event.preventDefault?.();
      },
      onMouseEnter: () => {
        locate();
        setOpen(true);
      },
      onMouseLeave: () => setOpen(false),
      onFocus: () => {
        locate();
        setOpen(true);
      },
      onBlur: () => {
        setOpen(false);
        setPinned(false);
      },
      onClick: (event) => {
        event.preventDefault?.();
        event.stopPropagation?.();
        locate();
        setPinned((previous) => {
          const next = !previous;
          if (!next) setOpen(false);
          return next;
        });
      },
      onKeyDown: (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault?.();
        event.stopPropagation?.();
        setPinned(false);
        setOpen(false);
      },
    }, h(Icon, { d: ICONS.help, size: 11 })),
    show ? h('span', {
      ref: popoverRef,
      className: 'dsh-mcp-hint-popover',
      role: 'tooltip',
      style: position === null ? undefined : {
        left: position.left + 'px',
        top: position.top + 'px',
      },
    }, text) : null,
  );
};

const MARKET_CATEGORY_VISUALS = {
  search: { icon: 'search', tone: 'info' },
  dev: { icon: 'catDev', tone: 'accent' },
  security: { icon: 'shield', tone: 'warn' },
  data: { icon: 'catData', tone: 'info' },
  ai: { icon: 'navSkills', tone: 'violet' },
  browser: { icon: 'catBrowser', tone: 'info' },
  cloud: { icon: 'catCloud', tone: 'accent' },
  productivity: { icon: 'catProd', tone: 'ok' },
  files: { icon: 'catFiles', tone: 'warn' },
  comms: { icon: 'catComms', tone: 'violet' },
};

// ── 常用 MCP 预设模板（主流管理器常见的“浏览即添加”能力）────────────
// 预设只填充表单，不直接写入；命令依赖本机 npx / uvx，保存前请确认可用。
// ⚠️ 表里存**中文原文**（= EN_DICT 的键），翻译发生在渲染点（t(p.label)）：
// 在这里写 t() 会把语言冻在 bundle 加载那一刻，英文界面下整个下拉仍是中文。
const MCP_PRESETS = [
  { id: 'filesystem', serverName: 'filesystem', label: 'Filesystem · 本地文件读写', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/path/to/allowed/dir'] },
  { id: 'memory', serverName: 'memory', label: 'Memory · 知识图谱记忆', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] },
  { id: 'sequential-thinking', serverName: 'sequential-thinking', label: 'Sequential Thinking · 分步推理', transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'] },
  { id: 'time', serverName: 'time', label: 'Time · 时区时间工具（需 uvx）', transport: 'stdio', command: 'uvx', args: ['mcp-server-time'] },
  { id: 'git', serverName: 'git', label: 'Git · 版本控制（需 uvx）', transport: 'stdio', command: 'uvx', args: ['mcp-server-git'] },
];

// ── 工具参数 JSON Schema 的可读化渲染辅助 ────────────────────────────
function clearRevealState(generation, setValues, setBusy) {
  generation.current += 1;
  setValues({});
  setBusy?.('');
}
function consumeRevision(ref, next) {
  if (typeof next !== 'string') return false;
  const changed = ref.current !== '' && next !== ref.current;
  ref.current = next;
  return changed;
}
async function copyText(text) {
  let area;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof window !== 'undefined' && window.isSecureContext) {
      await navigator.clipboard.writeText(String(text));
      return true;
    }
    area = document.createElement('textarea');
    area.value = String(text);
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    return document.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    area?.remove();
  }
}
function describeType(node) {
  if (!node || typeof node !== 'object') return 'any';
  if (Array.isArray(node.type)) return node.type.join(' | ');
  if (node.anyOf || node.oneOf) {
    const branches = node.anyOf || node.oneOf || [];
    return branches.map(describeType).filter((value, index, list) => list.indexOf(value) === index).join(' | ');
  }
  if (node.type === 'array') return node.items ? 'array<' + describeType(node.items) + '>' : 'array';
  return typeof node.type === 'string' ? node.type : 'any';
}
function enumText(node) {
  return node && Array.isArray(node.enum) ? node.enum.map((value) => JSON.stringify(value)).join(', ') : '';
}

// 标签页估算宽度：用于溢出折叠（中文按 15px、ASCII 按 8px 粗估，含 padding）。
function estimateTabWidth(label, hasCount) {
  let width = 0;
  for (const ch of label) width += ch.charCodeAt(0) > 255 ? 15 : 8;
  return width + 26 + (hasCount ? 26 : 0);
}
// 与 `.dsh-mcp-tab-pop{min-width:170px}` 同源：锚点夹取要用它算「弹层还能放多左」。
const POPOVER_MIN_WIDTH = 170;

// 作用域标签页：全局固定首位；项目超出宽度时折叠为「…N」弹出层。
const ScopeTabs = ({ tabs, active, onSelect }) => {
  const rootRef = useRef(null);
  const barRef = useRef(null);
  const moreRef = useRef(null);
  const [barWidth, setBarWidth] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  // 弹层要贴着「…N」按钮，而不是贴标签条右边缘：标签条右侧常留有大段空白
  // （估算宽度偏保守，可见标签提前截断），贴右边缘会让弹层离点击处很远。
  const [moreRight, setMoreRight] = useState(0);
  const syncMoreAnchor = useCallback(() => {
    const wrap = rootRef.current;
    const btn = moreRef.current;
    if (!wrap || !btn) return;
    // 对齐到按钮右边缘；但窄屏上按钮可能很靠左，若右对齐会让 170px 的弹层从左边溢出，
    // 因此夹取到「弹层仍能完整落在标签条内」的范围（170 与 CSS 的 min-width 一致）。
    const gap = Math.round(wrap.getBoundingClientRect().right - btn.getBoundingClientRect().right);
    const maxRight = Math.max(0, Math.round(wrap.clientWidth) - POPOVER_MIN_WIDTH);
    setMoreRight(Math.min(Math.max(0, gap), maxRight));
  }, []);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    if (typeof ResizeObserver === 'undefined') { setBarWidth(el.clientWidth); return; }
    const update = () => setBarWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setMoreOpen(false); }, [active]);
  useEffect(() => {
    if (moreOpen) syncMoreAnchor();
  }, [moreOpen, barWidth, tabs, syncMoreAnchor]);
  useEffect(() => {
    if (!moreOpen) return;
    const close = (e) => { if (!rootRef.current || !rootRef.current.contains(e.target)) setMoreOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [moreOpen]);
  const visibleCount = useMemo(() => {
    if (!barWidth || tabs.length === 0) return tabs.length;
    let acc = 0;
    let count = 0;
    for (let i = 0; i < tabs.length; i += 1) {
      const w = estimateTabWidth(tabs[i].label, tabs[i].count !== undefined) + 8;
      if (acc + w > barWidth) break;
      acc += w;
      count += 1;
    }
    if (count >= tabs.length) return tabs.length;
    // 有溢出时至少保留一个 tab，并为「…N」预留宽度。
    const moreWidth = 58;
    while (count > 1 && acc + moreWidth > barWidth) {
      count -= 1;
      acc -= estimateTabWidth(tabs[count].label, tabs[count].count !== undefined) + 8;
    }
    return count;
  }, [tabs, barWidth]);
  const hidden = visibleCount < tabs.length ? tabs.slice(visibleCount) : [];
  const visible = visibleCount < tabs.length ? tabs.slice(0, visibleCount) : tabs;
  const closeMore = () => { setMoreOpen(false); moreRef.current?.focus(); };
  const scopeButton = (tab, inOverflow) => h('button', {
    key: tab.key, type: 'button', 'aria-pressed': active === tab.key,
    className: 'dsh-mcp-tab' + (active === tab.key ? ' sel' : ''), title: tab.title || tab.label,
    onClick: () => { if (inOverflow) closeMore(); else setMoreOpen(false); onSelect(tab.key); },
  }, tab.label, tab.count !== undefined ? h('span', { className: 'dsh-mcp-tab-count' }, tab.count) : null);

  // 弹层在 overflow-x:auto 的滚动容器之外，避免被条带裁掉。原生按钮按视觉顺序参与 Tab。
  const popover = moreOpen && hidden.length
    ? h('div', { className: 'dsh-mcp-tab-pop', style: { right: moreRight + 'px' } }, hidden.map((tab) => scopeButton(tab, true)))
    : null;
  return h('div', {
    className: 'dsh-mcp-tabs-wrap', ref: rootRef, role: 'group', 'aria-label': t('作用域'),
    onBlur: (event) => {
      if (moreOpen && !event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
    },
    onKeyDown: (event) => {
      if (event.key === 'Escape' && moreOpen) { event.stopPropagation(); closeMore(); }
    },
  },
    h('div', { className: 'dsh-mcp-tabs', ref: barRef },
      visible.map((tab) => scopeButton(tab, false)),
      hidden.length ? h('button', {
        key: '__more__', ref: moreRef, type: 'button', 'aria-expanded': moreOpen,
        'aria-label': t('更多作用域（{count}）', { count: hidden.length }),
        className: 'dsh-mcp-tab more' + (moreOpen ? ' open' : ''),
        onClick: () => { syncMoreAnchor(); setMoreOpen((value) => !value); },
      }, h('b', null, '…'), hidden.length) : null,
    ),
    popover,
  );
};
function flattenParameters(schema) {
  if (!schema || typeof schema !== 'object') return { required: [], properties: [] };
  const required = Array.isArray(schema.required) ? schema.required : [];
  const props = schema.properties;
  if (!props || typeof props !== 'object') return { required, properties: [] };
  const requiredSet = new Set(required);
  const properties = Object.keys(props).map((name) => {
    const node = props[name] && typeof props[name] === 'object' ? props[name] : {};
    return {
      name,
      type: describeType(node),
      description: node.description || '',
      required: requiredSet.has(name),
      hasDefault: Object.prototype.hasOwnProperty.call(node, 'default'),
      default: node.default,
      enumText: enumText(node),
    };
  });
  return { required, properties };
}
const ToolRow = ({ tool }) => {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(false);
  const hasSchema = !!tool.parameters && typeof tool.parameters === 'object';
  const { properties } = hasSchema ? flattenParameters(tool.parameters) : { properties: [] };
  const toggle = () => setOpen((value) => !value);
  const headProps = hasSchema ? {
    className: 'dsh-mcp-tool-head interactive',
    role: 'button',
    tabIndex: 0,
    'aria-expanded': open,
    title: open ? t('收起参数') : t('查看参数'),
    onClick: toggle,
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } },
  } : { className: 'dsh-mcp-tool-head' };
  return h('div', { className: 'dsh-mcp-tool' },
    h('div', headProps,
      h('span', { className: 'dsh-mcp-tool-name', title: tool.name }, tool.name),
      h('span', { className: 'dsh-mcp-tool-desc', title: tool.description }, tool.description || ''),
      hasSchema ? h(Caret, { open }) : null,
    ),
    open && hasSchema ? h('div', { className: 'dsh-mcp-tool-body' },
      properties.length ? h('div', { className: 'dsh-mcp-params' },
        properties.map((p) => h('div', { key: p.name, className: 'dsh-mcp-param' },
          h('div', { className: 'dsh-mcp-param-head' },
            h('code', { className: 'dsh-mcp-param-name' }, p.name),
            p.required ? h('span', { className: 'dsh-mcp-req' }, t('必填')) : h('span', { className: 'dsh-mcp-opt' }, t('可选')),
            h('span', { className: 'dsh-mcp-param-type' }, p.type),
          ),
          p.description ? h('div', { className: 'dsh-mcp-param-desc' }, p.description) : null,
          p.enumText ? h('div', { className: 'dsh-mcp-param-enum' }, t('可选值：{values}', { values: p.enumText })) : null,
          p.hasDefault ? h('div', { className: 'dsh-mcp-param-enum' }, t('默认值：{value}', { value: JSON.stringify(p.default) })) : null,
        )),
      ) : null,
      h('button', { type: 'button', className: 'dsh-mcp-tool-rawbtn', onClick: () => setRaw((value) => !value) }, raw ? t('收起原始 JSON') : t('查看原始 JSON')),
      raw ? h('pre', { className: 'dsh-mcp-json' }, JSON.stringify(tool.parameters, null, 2)) : null,
    ) : null,
  );
};

const Btn = ({ cls, icon, onClick, disabled, title, children }) =>
  h('button', { type: 'button', className: 'dsh-mcp-btn' + (cls ? ' ' + cls : ''), onClick, disabled, title }, icon ? h(Icon, { d: ICONS[icon] }) : null, children);

/**
 * 下拉菜单：详情操作栏的「⋯ 更多」、以及列表底栏的排序都用它。
 *
 * ⚠️ 必须是**组件**（唯一带 hooks 的那一层）。ServerDetail / SkillDetail 是纯函数——
 * 测试直接以普通函数调用它们，函数体里放 useState 会抛 "Invalid hook call"。所以开合状态
 * 封在这里，详情那两个函数只负责把 items 摆好。
 *
 * 行用原生 <button>，状态走 aria-pressed（与面板里那个眼睛开关、入口菜单同一惯用法）：
 * role=menuitemradio 要配一整套方向键 / Home / Esc / roving tabindex 的键盘行为，
 * 不实现就等于这个菜单对键盘用户不存在，还多了一句假声明。
 */
const DropMenu = ({ label, icon, iconOnly, title, items, disabled, cls }) => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!boxRef.current || !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  // 菜单内容变了（换了一台服务器、换了一个作用域）就收起来：留着上一次的条目会点错东西。
  const signature = (items || []).map((item) => item.key).join('|');
  useEffect(() => { setOpen(false); }, [signature]);
  const rows = (items || []).filter(Boolean);
  const menuRows = [];
  rows.forEach((item, index) => {
    if (item.separator) {
      menuRows.push(h('div', { key: item.key, className: 'dsh-mcp-dd-sep' }));
      return;
    }
    if (item.danger && index > 0 && !rows[index - 1].separator) {
      menuRows.push(h('div', { key: 'sep-before-' + item.key, className: 'dsh-mcp-dd-sep' }));
    }
    menuRows.push(h('button', {
      key: item.key,
      type: 'button',
      className: 'dsh-mcp-dd-item' + (item.danger ? ' danger' : '') + (item.on ? ' sel' : ''),
      disabled: item.disabled,
      title: item.title,
      'aria-pressed': typeof item.on === 'boolean' ? item.on : undefined,
      onClick: (e) => { e.stopPropagation(); setOpen(false); item.onSelect(); },
    },
      item.icon ? h(Icon, { d: ICONS[item.icon], size: 13 }) : null,
      h('span', { className: 'dsh-mcp-dd-label' }, item.label),
      item.on ? h(Icon, { d: ICONS.check, size: 12 }) : null,
    ));
  });
  return h('div', {
    className: 'dsh-mcp-dd' + (cls ? ' ' + cls : ''),
    ref: boxRef,
    onKeyDown: (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } },
  },
    h(Btn, {
      cls: (iconOnly ? 'icon ' : '') + (open ? 'sel' : ''),
      icon,
      disabled,
      title: title || label,
      onClick: (e) => { e.stopPropagation(); setOpen((value) => !value); },
      children: iconOnly ? null : label,
    }),
    open && rows.length
      ? h('div', { className: 'dsh-mcp-dd-pop', role: 'group', 'aria-label': title || label }, ...menuRows)
      : null,
  );
};

/**
 * 自定义下拉选择器：替代原生 select。
 * 原生 select 的弹层由操作系统绘制，在 DSH 暗色主题下会露出默认白底/蓝高亮；Windows 上自定义箭头
 * 也容易和系统箭头叠成双三角。这里统一成「按钮触发器 + 主题弹层列表」，交互与 DropMenu 一致，
 * 同时保留 onChange({ target: { value } }) 形状，调用方无需改协议。
 */
const Select = ({ value, options, onChange, disabled, className, placeholder, title, 'aria-label': ariaLabel, align }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const list = (options || []).map((opt) => (
    opt && typeof opt === 'object' ? opt : { value: opt, label: String(opt) }
  ));
  const currentIndex = list.findIndex((opt) => opt.value === value);
  const current = currentIndex >= 0 ? list[currentIndex] : null;
  const display = current ? current.label : (placeholder ?? '');
  useEffect(() => {
    if (!open) return undefined;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
    const close = (e) => { if (!rootRef.current || !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  const pick = (next) => {
    setOpen(false);
    if (typeof onChange === 'function') onChange({ target: { value: next } });
    triggerRef.current?.focus?.();
  };
  const onTriggerKey = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(currentIndex >= 0 ? currentIndex : 0);
      } else if (list.length) {
        setActive((idx) => {
          const base = idx < 0 ? currentIndex : idx;
          return e.key === 'ArrowDown' ? (base + 1) % list.length : (base - 1 + list.length) % list.length;
        });
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(currentIndex >= 0 ? currentIndex : 0);
      } else if (active >= 0 && list[active]) {
        pick(list[active].value);
      }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  return h('div', {
    className: 'dsh-mcp-select' + (open ? ' open' : '') + (className ? ' ' + className : ''),
    ref: rootRef,
    onKeyDown: (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); triggerRef.current?.focus?.(); } },
  },
    h('button', {
      type: 'button',
      ref: triggerRef,
      className: 'dsh-mcp-select-btn',
      disabled,
      title: title || ariaLabel || (current && current.title) || undefined,
      'aria-haspopup': 'listbox',
      'aria-expanded': open,
      'aria-label': ariaLabel,
      onClick: (e) => {
        e.stopPropagation();
        if (disabled) return;
        setOpen((v) => !v);
        setActive(currentIndex >= 0 ? currentIndex : 0);
      },
      onKeyDown: onTriggerKey,
    },
      h('span', { className: 'dsh-mcp-select-label' + (current ? '' : ' is-placeholder') }, display),
      h('span', { className: 'dsh-mcp-select-chev', 'aria-hidden': true }, h(Icon, { d: ICONS.chev, size: 12 })),
    ),
    open && list.length
      ? h('div', {
        className: 'dsh-mcp-select-pop' + (align === 'right' ? ' align-right' : ''),
        role: 'listbox',
        'aria-label': ariaLabel,
      },
        list.map((opt, idx) => {
          const selected = opt.value === value;
          return h('button', {
            key: String(opt.value),
            type: 'button',
            role: 'option',
            'aria-selected': selected,
            title: opt.title,
            className: 'dsh-mcp-select-opt' + (selected ? ' sel' : '') + (idx === active ? ' active' : ''),
            onMouseEnter: () => setActive(idx),
            onClick: (e) => { e.stopPropagation(); pick(opt.value); },
          },
            h('span', { className: 'dsh-mcp-select-opt-label' }, opt.label),
            selected ? h('span', { className: 'dsh-mcp-select-check', 'aria-hidden': true }, h(Icon, { d: ICONS.check, size: 12 })) : null,
          );
        }),
      )
      : null,
  );
};

/**
 * 列表底栏：统计文本 + 排序/刷新图标组。
 *
 * 原型的「批量」缺一个 RPC（多选启停要 Host 支持一次改多条），所以那一版**不做**——
 * 与其画一个点了没反应的按钮，不如让它缺席。这个判断至今成立：**多选仍然没有做**。
 *
 * 这里曾经还有一个 `action` 槽位，docstring 写着它是给「全部延迟」用的。实际它从来只有一个
 * 真渲染处：列表的过滤器行（ServerList 的 toolbarAction，第一屏可见），两个 ListFooter
 * 调用点都不传 action——于是槽位与它的四条 CSS 全是死代码，而 docstring 还在指示下一个
 * 人往底栏加第二个入口（与「唯一入口在过滤器行」自相矛盾）。已删。
 */
const ListFooter = ({ text, sortKey, onSort, onRefresh, refreshing, sortTitle }) => h('div', { className: 'dsh-mcp-side-foot' },
  h('span', { className: 'dsh-mcp-foot-text' }, text),
  h('span', { className: 'dsh-mcp-foot-spacer' }),
  onSort ? h(DropMenu, {
    icon: 'sort',
    iconOnly: true,
    cls: 'dsh-mcp-foot-dd',
    title: (sortTitle || t('排序')) + t('：') + t(SORT_LABELS[sortKey || 'default']),
    items: SORT_KEYS.map((key) => ({
      key,
      label: t(SORT_LABELS[key]),
      on: (sortKey || 'default') === key,
      onSelect: () => onSort(key),
    })),
  }) : null,
  h('button', {
    type: 'button',
    className: 'dsh-mcp-foot-btn',
    'aria-label': t('刷新列表'),
    title: t('刷新'),
    disabled: !!refreshing,
    onClick: onRefresh,
  }, h(Icon, { d: ICONS.refresh })),
);

/**
 * 详情头部的操作栏槽位：**[主行为] + [次要行为] + [⋯ 更多]**。
 *
 * 为什么是槽位而不是「把按钮排一排」：头部是一行，按钮一多它就开始换行、把标题挤扁
 * （MCP 面曾经 6 个按钮，窄屏下两行起步）。定死位置之后，新增的动作有唯一去处——⋯，
 * 于是「加功能」不再等于「头部变高」。
 *
 * 普通函数而不是组件：调用方 ServerDetail / SkillDetail 必须是纯函数（测试直接调用），
 * 里面放不下 hooks。⋯ 的开合状态封在 DropMenu 里。
 */
const actionBar = ({ primary, secondary, more }) => h('div', { className: 'dsh-mcp-d-actions' },
  primary || null,
  secondary || null,
  more && more.length ? h(DropMenu, { icon: 'more', iconOnly: true, cls: 'dsh-mcp-d-more', title: t('更多操作'), items: more }) : null,
);

// 面板里所有 .dsh-mcp-modal 对话框的唯一外壳——**只渲染弹层本体**，遮罩留在调用点（有两个对话框
// 在忙碌时整块不可关闭，那是各调用点自己的可见性语义；遮罩多套一层就会嵌套出两个 overlay）。
// 存在的理由是**一条实测过的故障**：焦点不吸进对话框，按一次 Esc 会冒泡到面板自己的 Esc 处理器，
// 把面板和对话框一起关掉（侧栏入口形态下则是按了没反应）。以前这条规矩靠五个调用点各写一遍五行
// prop 来维持，于是它只可能被下一个忘了写的人破坏——焦点契约因此放在这里：调用点无从遗漏，
// 也没有第二份要同步的实现（`test/package-contract.test.mjs` 数着渲染站点）。
// 面板本体（dsh-mcp-panel）与「更新内容」卡片走的是各自的焦点策略（panelRef / boxRef + 文档级
// keydown），刻意不套这一层：它们的关闭语义与弹窗不同。
// onClose 传 null 表示这一刻不可关闭（例如市场正在安装），Escape 不生效——与旧行为一致。
const Dialog = ({ label, cls, onClose, children }) => {
  const dialogRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialogRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  const nodes = (Array.isArray(children) ? children.flat(Infinity) : [children]).filter((node) => node != null && node !== false);
  const heading = nodes[0]?.type === 'h3' ? nodes.shift() : h('h3', null, label);
  const actions = nodes.at(-1)?.props?.className === 'dsh-mcp-modal-actions' ? nodes.pop() : null;
  return h('div', {
    ref: dialogRef, className: 'dsh-mcp-modal' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': true, 'aria-label': label, tabIndex: -1,
    onKeyDown: (e) => {
      if (e.key === 'Escape' && onClose) { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const items = Array.from(dialogRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') || [])
        .filter((node) => node.getClientRects().length > 0);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    },
  },
    h('div', { className: 'dsh-mcp-modal-head' }, heading,
      h(Btn, { cls: 'icon ghost', title: t('关闭'), onClick: onClose }, h(Icon, { d: ICONS.x }))),
    h('div', { className: 'dsh-mcp-modal-body' }, ...nodes),
    actions,
  );
};

// 服务器列表。embedded=true 时作为项目 tab 的分区内容渲染：去掉自身卡片外框，
// 并在条目较少时隐藏搜索/过滤（否则控件会挤占本就有限的列表高度）。
const CONTROLS_THRESHOLD = 6;
// 项目行的两个事实判定与文案：**放在模块作用域**，因为它是纯函数 —— 抽出来才能被真正测到
// （组件内部的闭包在 node 里跑不起来，只能靠钉源码文本，那种测试证明不了文案对不对）。
//   link  —— 这条连接在不在（"没人用"不等于"没连上"：连接按空闲策略保留）；
//   scope —— 投射范围（几个会话正在用它）。
// 旧文案把两者压成一句「待会话挂载」，读起来像"还没连上/排队中"，而事实是"连接在、只是当前没会话用"。
const mountFailed = (s) => s.mountFailed === true;
// 作用域故障是第三类失败：连接可能完全正常，但工具不在共享作用域层（两个 dsh-scope 模块实例）。
// Host 已在行上标好 scopeFailed 与具体原因，这里只负责不要把它显示成「连接失败」。
const scopeFailed = (s) => s.scopeFailed === true;
const wsSub = (s) => {
  if (mountFailed(s)) return t('挂载失败');
  if (scopeFailed(s)) return t('作用域隔离失败');
  if (s.status === 'disabled') return t('已禁用');
  if (s.status === 'unknown') return t('状态未知');
  if (s.status === 'loading') return t('连接中…');
  if (s.status === 'failed') return t('连接失败');
  if (s.status !== 'connected') return t('尚未建立连接（新会话自动挂载）');
  const refs = typeof s.refs === 'number' ? s.refs : 0;
  // 工具数后缀是**整句的一部分**，拼进同一条键里：中文说「…会话在用 · 3 工具」，
  // 英文说「…session(s) · 3 tool(s)」——把碎片分两处拼会把语序写死在代码里。
  const tools = typeof s.toolCount === 'number' ? t(' · {count} 工具', { count: s.toolCount }) : '';
  return refs > 0
    ? t('已连接 · {refs} 个会话在用{tools}', { refs, tools })
    : t('已连接 · 当前无会话使用（连接保留，下次直接用）{tools}', { tools });
};

const workspaceScopeKey = (workspace) => (
  typeof workspace?.key === 'string' && workspace.key !== '' ? workspace.key : workspace?.path
);

// Windows 盘符与 UNC 路径大小写/分隔符不区分；POSIX 上反斜杠却是合法文件名字符。
const comparableWorkspacePath = (path) => {
  const value = typeof path === 'string' ? path.replace(/[\\/]+$/, '') : '';
  if (/^[A-Za-z]:[\\/]/.test(value) || /^\\\\/.test(value)) {
    return value.replace(/\\/g, '/').toLowerCase();
  }
  return value;
};

const sameWorkspacePath = (left, right) => comparableWorkspacePath(left) !== ''
  && comparableWorkspacePath(left) === comparableWorkspacePath(right);

// 跨工作区复制的目标候选 = 除当前工作区及其共享同一物理根的其他标题之外的所有已注册工作区。
// 抽成纯函数是为了能脱离 React 断言，也为了让“不会复制回自己”这条不变量只写一遍。
const copyTargets = (workspaces, from) => (workspaces || []).filter((ws) => (
  ws && ws.path && !sameWorkspacePath(ws.path, from)
));
// 两条失败横幅（挂载失败、工具无法隔离）共用的那句话：把**第一条原因**摆到横幅上。只列
// serverName 等于把真因留在每行详情里等用户自己找，而用户拿着横幅去提问时最需要的恰恰是它；
// 同一条事实（Host 记的 error 文本）只在这里成形，两处横幅都读它。
const firstFailureReason = (entry) => String(entry?.error ?? '').trim() || t('（宿主没有给出原因）');
/**
 * 一条共享连接是不是处于**异常**状态，以及为什么。
 *
 * 为什么要有这个视图：宿主侧的 `projectConnections` 一直在（只读排障面），但面板没有入口——
 * 它回答的是单行视图回答不了的问题：`refs > sessions` 说明某条连接的引用卡住不归还。
 * 那些引用由 cordis 的 agent scope effect 拥有，泄漏时**没有任何单行 UI 能看出来**：
 * 面板会一直显示连接正常、工具可用，直到空闲回收永远不发生。
 *
 * 判定顺序就是排查顺序（先看引用是否归还，再看连接是不是旧配置建的，最后才是环境问题）。
 * 返回 `null` 表示健康；**空闲待回收不是异常**（refs=0 且没人用是设计好的常态）。
 *
 * @param {object} row - projectConnections 的一行。
 * @returns {{code: string, text: string} | null}
 */
const connectionAnomalyOf = (row) => {
  if (!row || typeof row !== 'object') return null;
  const refs = Number(row.refs) || 0;
  const sessions = Number(row.sessions) || 0;
  if (refs > sessions) {
    // 这是唯一能提前发现“引用泄漏”的信号：重构/卸载路径少跑一次 disposer 就会长这样。
    return { code: 'leaked', text: t('引用未归还：refs {refs} > 会话 {sessions}', { refs, sessions }) };
  }
  if (row.configStale === true) return { code: 'stale', text: t('连接是旧配置建的（写盘后重载未完成）') };
  if (String(row.configError ?? '') !== '') return { code: 'config', text: t('读不出当前配置：{reason}', { reason: row.configError }) };
  if (String(row.scopeError ?? '') !== '') return { code: 'scope', text: t('作用域故障：{reason}', { reason: row.scopeError }) };
  if (Array.isArray(row.duplicateOwners) && row.duplicateOwners.length) {
    return { code: 'duplicate', text: t('同名条目多条：{names}', { names: row.duplicateOwners.join(t('、')) }) };
  }
  return null;
};
// 一行诊断的紧凑文本：serverName 是定位键，refs/sessions 是核心数字。
const connectionDiagText = (row) => t('{name}  refs {refs} / 会话 {sessions}', {
  name: row?.serverName ?? '?',
  refs: Number(row?.refs) || 0,
  sessions: Number(row?.sessions) || 0,
});

// ── 本机技能导入（R11）：浏览器只能给**内容**，给不了宿主路径 ─────────────────
// 为什么这两个是纯函数：客户端在本仓库跑不了真实文件选择器，但"字节 → base64"与
// "这份文件该发什么 payload"完全可以真跑。它们也正好是最容易写错的两处。
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/**
 * 字节 → base64。
 *
 * 为什么不用 `btoa`：① vm 沙箱里没有 btoa（测试跑不了）；② btoa 要求先拼成一个巨大的
 * 二进制字符串，大文件会卡栈。这里直接按 3 字节一组查表，既不依赖宿主环境也没有中间字符串。
 * @param {Uint8Array|number[]} bytes
 * @returns {string}
 */
const base64FromBytes = (bytes) => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : undefined;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : undefined;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 3) << 4) | ((b1 ?? 0) >> 4)];
    out += b1 === undefined ? '=' : B64_ALPHABET[((b1 & 15) << 2) | ((b2 ?? 0) >> 6)];
    out += b2 === undefined ? '=' : B64_ALPHABET[b2 & 63];
  }
  return out;
};
/** 纯文本技能（.md）的扩展名集合：只有这些走 `content`，其余一律当归档传字节。 */
const TEXT_SKILL_EXTENSIONS = ['md', 'markdown', 'txt'];
/**
 * 浏览器选中的文件 → `importSkill` 的 payload。
 *
 * 两个决定写在注释里，因为它们不显然：
 *   ① **不猜归档格式**：宿主的 `detectArchiveFormat` 按魔数判 zip/tar.gz/tar，客户端若再抄一份
 *      就等于第二真相源。这里只看用户意图（扩展名）决定走哪条**传送形式**，真正的格式与
 *      安全性全部由宿主在解压那一步判定（错判只会得到一句明确的报错，不会绕过校验）。
 *   ② 落点参数（source/root/projectPath）由调用方给，**不在这里拼路径**：那是落点解析的事
 *      （skills-file-ops 的 resolveTargetReference 是唯一真相源）。
 *
 * @param {{ name: string, text?: string, bytes?: Uint8Array, target?: object }} input
 * @returns {object} wire payload
 */
const skillImportPayloadOf = ({ name, text, bytes, target }) => {
  const fileName = String(name ?? '');
  const dot = fileName.lastIndexOf('.');
  const extension = dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
  const payload = {
    source: target?.source,
    root: target?.root,
    projectPath: target?.projectPath,
  };
  if (TEXT_SKILL_EXTENSIONS.includes(extension)) return { ...payload, content: String(text ?? '') };
  return { ...payload, archiveBase64: base64FromBytes(bytes ?? []) };
};
/**
 * 日志时间戳 → 固定宽度的本地时钟（HH:MM:SS）。
 *
 * 刻意不用 `toLocaleTimeString`：它跟着运行环境 locale 变，快照与断言会因环境而异。
 * 非法/缺失时间给固定占位符，而不是 "Invalid Date"。
 */
const logClock = (ts) => {
  const value = Number(ts);
  if (!Number.isFinite(value) || value <= 0) return '--:--:--';
  const date = new Date(value);
  const pad = (n) => String(n).padStart(2, 0);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};
/**
 * 最近日志 → 逐行文本（**最新在最前**，与人读日志的习惯一致；宿主给的数组是升序）。
 *
 * 为什么返回数组而不是拼成一大串：单条日志可能是多行 stack（`white-space: pre-wrap`
 * 已经保留换行），拼成一条之后就没法给每一行加时间前缀了。
 */
const recentLogLines = (logs) => (Array.isArray(logs) ? logs : [])
  .slice()
  .reverse()
  .map((record) => `${logClock(record?.ts)} ${String(record?.type || 'log').toUpperCase()} ${String(record?.text ?? '')}`.trimEnd());

// 预览文案：把「这次会新增 / 覆盖 / 跳过什么」逐条说清。抽成纯函数是为了能在 node 里直接断言
// ——组件在测试环境只跑首帧，异步预览那段逻辑靠它才测得到。
const copyPlanText = (plan) => {
  const lines = [t('目标工作区当前有 {count} 个 MCP', { count: plan.targetCount })];
  if (plan.added.length) lines.push(t('新增：{names}', { names: plan.added.join(t('、')) }));
  if (plan.updated.length) lines.push(t('覆盖同名：{names}', { names: plan.updated.join(t('、')) }));
  if (plan.skipped.length) lines.push(t('跳过同名（保留目标原配置）：{names}', { names: plan.skipped.join(t('、')) }));
  if (!plan.added.length && !plan.updated.length && !plan.skipped.length) lines.push(t('没有要写入的条目'));
  return lines.join('\n');
};
// 预览只对"算出它的那份输入"负责。把输入压成一个可比较的键，界面据此判断手上这份计划还是不是
// 当前选择的结论——抽成纯函数是为了能在 node 里断言（同 copyTargets/copyPlanText）。没有目标时
// 返回空串：那种状态下不存在"当前计划"。
const copyPlanKey = ({ from, to, names, overwrite } = {}) => (to
  ? JSON.stringify({ from: from || '', to, names: names || [], overwrite: overwrite === true })
  : '');
// 确认按钮的准入条件：当前选择必须已有一份**成功**的计划。少了这条，用户就能在"新预览还在路上"
// 的窗口里按旧结论落一份新结果——"预览说跳过、实际却覆盖"正是这么发生的（Host 侧那份同源不变量
// 拦不住客户端的这个时间差）。这条不变量只用这一个表达式表达，别在别处再判一次。
const copyPlanReady = (key, preview) => Boolean(key) && preview?.key === key && Boolean(preview?.plan);
// 兜底文件名与 .dsh/mcp.json 同名，用户拿到就能直接放进目标工作区。
const exportFileName = (name) => String(name || 'workspace').replace(/[\\/:*?"<>|\s]+/g, '-') + '-mcp.json';

/**
 * 排序键。两个能力面共用同一套键名与同一份文案，切换能力层时排序按钮不用重新学。
 *
 * ⚠️ **没有「按作用域」**：两个面的列表本身已经按作用域切开了——MCP 面是作用域药丸
 * （每个列表里只可能有一种 scope），技能面是分组（组顺序由 skillGroups 的档位固定，
 * 与输入顺序无关）。所以按作用域排序**永远不可能改变任何可见的东西**。
 * 一个点了永远没反应的菜单项比没有这一项更糟：用户会以为排序坏了。
 */
const SORT_KEYS = ['default', 'name', 'status'];
// 同 SCOPE_LABELS：存中文原文，渲染时翻（模块级 t() 会把语言锁死在加载那一刻）。
const SORT_LABELS = { default: '默认顺序', name: '按名称', status: '按状态' };

/**
 * 能力层枚举：MCP / 技能 / 工具。计数由外壳填（技能的来自 SkillsPanel 回传）。
 *
 * ⚠️ label 存**中文原文**，由 seg 的渲染点过 t()。这里不写成 t('技能')：
 * 模块级求值发生在 apply() 拿到 locale 之前，会把语言锁死在加载那一刻——
 * 真机表现正是「能力层那个『技能』页签切到 English 后仍是中文」。
 */
const ABILITY_TABS = [
  { id: 'mcp', label: 'MCP' },
  { id: 'skills', label: '技能' },
  { id: 'tool-loading', label: '工具' },
  { id: 'compactor', label: '精简' },
  // 上下文面是**观测**，不是配置：它只读宿主的会话与计量，写不了任何东西。
  // 放在最后一格是因为前三个是"改什么"，它是"现在是什么样"——先动手再有读数。
  { id: 'context', label: '上下文' },
];

/**
 * 模式层枚举：已安装 / 发现市场。**两个能力面共用这一套**，由外壳渲染在第二行。
 *
 * 曾经它叫「管理 / 市场」且由技能面自己画：MCP 面的市场是一个弹窗按钮、技能面的市场是
 * 一个模式切换——同一个概念两种形态。现在两边都是第二行上的同一个分段控件。
 */
// 同 ABILITY_TABS：label 存中文原文，由 seg 的渲染点过 t()（模块级 t() 会锁死语言）。
const SKILL_MODES = [
  { id: 'manage', label: '已安装' },
  { id: 'market', label: '发现市场' },
];

// ── 列表底栏：统计与排序（纯函数）──────────────────────────────────────
//
// 为什么不写在组件里：这些推导（「几个启用」「几个失败」「排序后第一条是谁」）正是最容易
// 算错的部分，而组件内部的闭包在 node 里跑不起来，只能靠钉源码文本——那种测试证明不了
// 数字对不对。抽到模块作用域后可以直接以普通函数调用。
//
// 数字只统计**当前已取到的那一批行**（当前作用域），不跨作用域求和：外壳拿不到跨作用域的
// 全量（见 ABILITY_TABS 那边的注释），编一个总数比不显示更糟。

function countRows(rows, predicate) {
  let n = 0;
  for (const row of Array.isArray(rows) ? rows : []) if (predicate(row)) n += 1;
  return n;
}

// 宿主侧结构化 code → 词典中文源文。宿主不再下发中文默认文案（B5）：
//   · hostMcpServers 的 host.error.code / row.lastErrorCode
//   · index.js status() 的 toolListReasonCode
// 表是**数据**（键是 code，值是词典键），t() 只在渲染时求值；这些表驱动的 t(值)
// 在 client-i18n 的源码扫描里看不见，已显式登记进可达集（HOST_MCP_CODE_LABELS）。
const HOST_MCP_CODE_LABELS = {
  HOST_MCP_LIST_FAILED: '读取宿主管辖的 MCP 清单失败',
  HOST_MCP_LIST_INVALID: '宿主 mcpManager.list() 返回了无效结果',
  HOST_MCP_TOOL_LIST_UNAVAILABLE: '该服务器由宿主的 MCP 管理器管辖，本面板只读，不读取它的工具定义',
  HOST_MCP_CREDENTIALS_MISSING: '缺少凭据',
  HOST_RECONNECT_GAVE_UP: 'MCP 重连次数用尽，连接已放弃',
  HOST_RECONNECT_DISABLED: '连接已断开（未启用自动重连）',
  HOST_UNCLOSED_GENERATION: '上一代连接未确认关闭，已阻止替换',
  HOST_LOAD_FAILED: '插件激活失败',
  HOST_CLEANUP_FAILED: '关闭未确认或本地清理失败',
};
const hostCodeLabel = (code) => (typeof code === 'string' && Object.prototype.hasOwnProperty.call(HOST_MCP_CODE_LABELS, code) ? t(HOST_MCP_CODE_LABELS[code]) : null);
const withCodeDetail = (label, detail) => {
  if (typeof detail !== 'string' || detail.trim() === '') return label;
  return label + t('：') + detail;
};
/** 把宿主结构化错误（{code, detail}）或旧字符串文案渲染成当前语言的诊断文本。 */
const hostCodeText = (code, detail) => {
  const label = hostCodeLabel(code);
  if (label) return withCodeDetail(label, detail);
  if (typeof detail === 'string' && detail.trim() !== '') return detail;
  return t('宿主 MCP 读取失败');
};
/** 宿主行的硬错误：有 code 时按词条翻译并拼接原始 detail；没有 code 时原样显示宿主原文。 */
const hostRowErrorText = (server) => {
  const label = hostCodeLabel(server?.lastErrorCode);
  if (label) return withCodeDetail(label, server.lastError);
  return typeof server?.lastError === 'string' && server.lastError !== '' ? server.lastError : null;
};
/** 传输徽标：宿主管辖（transport:'?'）与未知传输不冒充 stdio（B4）。 */
const transportBadge = (server) => {
  if (server?.origin === 'host' || server?.transport === '?') return null;
  return h(Badge, { cls: server?.transport === 'http' ? 't-http' : 't-stdio' }, server?.transport === 'http' ? 'HTTP' : 'stdio');
};
const hostConfiguredBadge = (server) => (server?.origin === 'host' && server.configured === false
  ? h(Badge, { cls: 's-err', title: t('此服务器已从宿主配置中移除，但宿主未能确认清理完成；它只是残留记录，会在宿主完成清理或重启后消失。') }, t('已移除但释放失败'))
  : null);
const hostShadowedBadge = (server) => (server?.hostShadowed === true
  ? h(Badge, { cls: 's-err', title: t('另有一个同名的宿主管辖 MCP 服务器，由 DSH 的 MCP 管理器挂载。本面板这一行可正常编辑；要改宿主管辖的那条，请到宿主侧（profile / 其它插件 / 设置页）。') }, t('同名宿主管辖'))
  : null);
const hostDiagnosticBar = (host) => (host && host.error
  ? h('div', { className: 'dsh-mcp-log warn', role: 'status' }, hostCodeText(host.error.code, host.error.detail))
  : null);

/**
 * 一行的状态档位，只用于排序：有问题的排前面。
 *
 * 0 失败 / 1 连接中 / 2 正常 / 3 停用。与 Dot 的 phase 取值域一致（deriveMcpPhase），
 * 但**不是同一件事**：Dot 要的是一个颜色，排序要的是一个全序，所以这里把 unknowns 归到 3。
 */
function mcpStatusRank(row) {
  const s = row || {};
  if (s.mountFailed === true || s.scopeFailed === true) return 0;
  if (s.enabled === false) return 3;
  const status = s.status || s.phase || 'stopped';
  if (status === 'failed') return 0;
  if (status === 'loading' || status === 'waiting') return 1;
  if (status === 'connected') return 2;
  return 3;
}

const mcpStatsText = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const on = countRows(list, (s) => s && s.enabled !== false);
  const bad = countRows(list, (s) => mcpStatusRank(s) === 0);
  return t('{total} 个服务 · {on} 启用{suffix}', { total: list.length, on, suffix: bad ? t(' · {count} 失败', { count: bad }) : '' });
};

const skillStatsText = (rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const off = countRows(list, (r) => r && r.enabled === false);
  return t('{total} 个技能 · {on} 已启用{suffix}', { total: list.length, on: list.length - off, suffix: off ? t(' · {count} 已停用', { count: off }) : '' });
};

/**
 * 一键「全部延迟」的状态判定。
 *
 * `includeWorkspace` 决定**这次一键的范围**：全局作用域只数当前 profile 能改的全局行
 * （项目行的 defer 写在 <项目>/.dsh/mcp.json，不该被扫进来）；项目作用域打开它，
 * 于是一次翻转的就是这个项目自己的所有 MCP。两个作用域各一次写入、各写各的文件。
 */
const deferAllState = (rows, { includeWorkspace = false } = {}) => {
  const list = (Array.isArray(rows) ? rows : []).filter((s) => s && s.managed === true && (includeWorkspace || s.scope !== 'workspace'));
  // 按钮写的是**组级默认**，所以这里也数组级默认（不是逐工具分布）：否则一台“3 个工具被单独
  // 设为常驻、其余按需”的服务器会让按钮显示“部分延迟”而永远无法一键归一。
  const deferred = countRows(list, (s) => (s.deferConfigured ?? (s.defer === true ? 'deferred' : 'resident')) === 'deferred');
  return { total: list.length, deferred, all: list.length > 0 && deferred === list.length };
};

/**
 * 稳定排序：同键的行保持**宿主返回的原始顺序**。
 *
 * 直接 `Array.prototype.sort` 在 V8 上现在也是稳定的，但这里显式带上下标，是因为比较
 * 函数里会出现大量 0（同一状态、同一作用域），依赖引擎实现等于把「列表顺序会不会突然
 * 变」交给运行时版本决定——而顺序突变在面板里看起来像「数据被改了」。
 */
function stableSort(rows, compare) {
  return (Array.isArray(rows) ? rows : [])
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compare(a.row, b.row) || a.index - b.index)
    .map((item) => item.row);
}

const byName = (pick) => (a, b) => String(pick(a) || '').localeCompare(String(pick(b) || ''), 'zh-Hans-CN');

/** MCP 列表排序。键只有默认/名称/状态——作用域维度的理由见 SORT_KEYS 的注释。 */
function sortServers(rows, key) {
  if (key === 'name') return stableSort(rows, byName((s) => s.serverName));
  if (key === 'status') return stableSort(rows, (a, b) => mcpStatusRank(a) - mcpStatusRank(b));
  return Array.isArray(rows) ? rows : [];
}

/** 技能列表排序。已停用排在**前面**：那是需要你处理的那一批。 */
function sortSkills(rows, key) {
  if (key === 'name') return stableSort(rows, byName((r) => r.name));
  if (key === 'status') return stableSort(rows, (a, b) => Number(a.enabled === false ? 0 : 1) - Number(b.enabled === false ? 0 : 1));
  return Array.isArray(rows) ? rows : [];
}

const ServerList = ({ servers, total, selected, query, onQuery, onSelect, onToggle, onToggleDefer, busy, transportFilter, statusFilter, onTransportFilter, onStatusFilter, embedded, workspace, emptyHint, footer, toolbarAction, host }) => {
  const count = total === undefined ? servers.length : total;
  // 门分两道。控件本身（搜索 + 两个过滤 select）在条目少时藏起来，把高度让给列表——
  // 但**一键动作不跟着藏**：项目作用域是 embedded，而它恰恰是延迟开关的第二个写入口
  // （.dsh/mcp.json）。曾经整行共用一个门，项目 MCP ≤6 时「全部延迟」直接不渲染，
  // "唯一入口"在项目小列表下不存在。
  const showControls = !embedded || count > CONTROLS_THRESHOLD;
  const showToolbar = showControls || Boolean(toolbarAction);
  // mountFailed / scopeFailed / wsSub 现在在模块作用域（纯函数，可被测试直接调用）。
  // 项目 MCP 的 status 与全局同一个取值域（deriveMcpPhase）：connected / failed / loading /
  // stopped / disabled / unknown。状态点因此直接复用，不再需要为项目行特例。
  const dotPhase = (s) => (mountFailed(s) || scopeFailed(s) ? 'failed' : s.status || s.phase);
  const toggleLocked = (s) => busy || !s.managed || (s.scope !== 'workspace' && !s.enabled && s.phase !== 'stopped');
  return h('div', { className: 'dsh-mcp-side' + (embedded ? ' embedded' : '') },
    showControls ? h('div', { className: 'dsh-mcp-search' }, h(Icon, { d: ICONS.search }), h('input', { placeholder: t('搜索 MCP…'), value: query, onChange: (e) => onQuery(e.target.value) })) : null,
    showToolbar ? h('div', { className: 'dsh-mcp-filters' + (showControls ? '' : ' bare') },
      showControls ? h(Select, {
        value: transportFilter,
        'aria-label': t('按传输过滤'),
        options: [
          { value: 'all', label: t('全部传输') },
          { value: 'http', label: 'HTTP' },
          { value: 'stdio', label: 'stdio' },
        ],
        onChange: (e) => onTransportFilter(e.target.value),
      }) : null,
      showControls ? h(Select, {
        value: statusFilter,
        'aria-label': t('按状态过滤'),
        options: [
          { value: 'all', label: t('全部状态') },
          ...(workspace ? [] : [
            { value: 'connected', label: t('已连接') },
            { value: 'failed', label: t('失败') },
          ]),
          { value: 'disabled', label: t('已禁用') },
        ],
        onChange: (e) => onStatusFilter(e.target.value),
      }) : null,
      // 全局动作（「全部延迟」）放在过滤器行右侧：这一行原本只有两个 select、右边大片空白，
      // 而它**必须**在列表第一屏可见——曾经它在列表底栏（footer），服务器一多就滚出视野，
      // 用户原话是「我都没注意到，差点以为没有这个功能」。
      // 主按钮 + 闪电图标，与底栏那个纯文字按钮的视觉重量差一个量级。
      toolbarAction ? h('button', {
        type: 'button',
        className: 'dsh-mcp-defer-all',
        disabled: toolbarAction.disabled === true,
        title: toolbarAction.title,
        onClick: toolbarAction.onClick,
      }, h(Icon, { d: ICONS.zap }), toolbarAction.label) : null,
    ) : null,
    hostDiagnosticBar(host),
    h('div', { className: 'dsh-mcp-list' },
      servers.length === 0
        ? h('div', { className: 'dsh-mcp-empty-list' }, count === 0 && emptyHint ? emptyHint : t('没有匹配的 MCP'))
        : servers.map((s) =>
            h('div', { key: s.serverName, className: 'dsh-mcp-item' + (selected === s.serverName ? ' sel' : ''), onClick: () => onSelect(s.serverName) },
              h('div', { className: 'dsh-mcp-item-main' },
                h('div', { className: 'dsh-mcp-item-name-row' },
                  h(Dot, { phase: dotPhase(s) }),
                  rowSelectButton(s.serverName, selected === s.serverName, () => onSelect(s.serverName)),
                ),
                h('div', { className: 'dsh-mcp-item-sub' },
                  transportBadge(s),
                  // 宿主管辖的服务器：列出来、标只读，绝不假装是我们自己的。
                  s.origin === 'host' ? h(Badge, { title: t('由 DSH 的 MCP 管理器管辖，本面板只读') }, t('宿主管辖')) : null,
                  hostConfiguredBadge(s),
                  hostShadowedBadge(s),
                  h('span', { className: 'dsh-mcp-item-meta' }, s.scope === 'workspace' ? wsSub(s) : t('{count} 工具', { count: s.toolCount })),
                  // 延迟开关：**两种状态都渲染**，点一下只改“整台默认”（组级），不必进「编辑」框。
                  // 逐工具覆盖比它高，所以另有「N 覆盖」徽标把例外摆出来——否则用户会以为
                  // 整台切了、却看见部分工具没跟着变。
                  h(DeferChip, {
                    on: s.deferLocked ? false : ((s.deferConfigured ?? (s.defer === true ? 'deferred' : 'resident')) === 'deferred'),
                    overrides: s.deferOverrides ?? 0,
                    locked: s.deferLocked ?? null,
                    // 只读行（宿主管辖）没有任何我们可写的配置：开关置灰而不是"点了没反应"。
                    interactive: s.managed === true && s.readOnly !== true && !busy,
                    onClick: () => onToggleDefer(s),
                  }),
                  (s.deferOverrides ?? 0) > 0 ? h(Badge, { title: t('{count} 个工具在「工具」页被单独设置，仍按那里生效', { count: s.deferOverrides }) }, t('{count} 单独设置', { count: s.deferOverrides })) : null,
                  mountFailed(s) ? h(Badge, { cls: 's-err' }, t('挂载失败')) : null,
                  scopeFailed(s) ? h(Badge, { cls: 's-err' }, t('作用域故障')) : null,
                ),
              ),
              h(Toggle, { on: s.enabled, disabled: toggleLocked(s) || s.readOnly === true, label: s.serverName + (s.enabled ? t('：已启用') : t('：已禁用')), title: s.readOnly === true ? t('宿主管辖，只读') : s.managed ? (s.enabled ? t('禁用') : t('启用')) : t('来自其他配置层，只读'), onChange: () => onToggle(s) }),
            ),
          ),
    ),
    // 底栏（统计 + 排序/刷新）由调用方给：同一张卡片在全局与项目两种布局下都要有底栏，
    // 但文案与可用动作不同（项目作用域没有连接态）。放在 .dsh-mcp-list 之后、卡片之内。
    footer || null,
  );
};

// 可见性按钮：与「启用」滑块刻意用不同控件——滑块表示启用状态，眼睛表示在本项目是否可见。
const EyeToggle = ({ hidden, disabled, onChange, label }) =>
  h('button', {
    type: 'button',
    className: 'dsh-mcp-eye' + (hidden ? ' off' : ''),
    disabled,
    'aria-pressed': !hidden,
    'aria-label': (hidden ? t('已屏蔽：') : t('可见：')) + label,
    title: hidden ? t('已在此项目屏蔽，点击恢复可见') : t('在此项目可见，点击屏蔽'),
    onClick: (e) => { e.stopPropagation(); onChange(!hidden); },
  }, h(Icon, { d: ICONS[hidden ? 'eyeOff' : 'eye'], size: 15 }));

// 延迟开关芯片：**状态即按钮**。它显示的是**组级默认**（项目组 > 全局组 > 旧 defer > 模式），
// 不是逐工具分布——逐工具例外由旁边的「N 单独设置」徽标表达。
//
// 为什么不是开关：右侧那颗 Toggle 是「启用/禁用」（关掉 = 该服务器不加载、工具全没）。
// 延迟只是“工具放不放常驻上下文”，两者外观一致会让人以为关掉延迟等于关掉服务器。
// 与眼睛（可见性）同一条教训：后果不同的控件必须长得不一样。
//
// 锁定（总开关 off / 整体方案为全部常驻）时只展示不可点，并把原因写在 title 里——
// 能点却没效果是最难排查的反馈。
const DeferChip = ({ on, overrides = 0, locked = null, interactive, onClick }) => {
  const label = on ? t('延迟') : t('全量');
  const lockTitle = locked === 'master-switch'
    ? t('ToolSearch 总开关生效中（所有工具常驻），服务器级开关不生效')
    : locked === 'all-resident'
      ? t('当前整体方案为「全部常驻」（配置里写的），服务器级开关不生效')
      : null;
  const base = on
    ? t('整台默认按需：模型通过工具搜索按需加载。点击把整台设为全量常驻。')
    : t('整台默认常驻：工具每轮都在上下文里。点击把整台切到按需加载。');
  const title = (lockTitle || base) + (overrides > 0 ? t('（另有 {count} 个工具在「工具」页单独设置，仍按那里生效）', { count: overrides }) : '');
  const icon = h(Icon, { d: ICONS.zap, size: 11 });
  if (!interactive || lockTitle) {
    return h('span', {
      className: 'dsh-mcp-chip sm ro' + (on ? ' sel' : ''),
      title: lockTitle || t('该服务器不属于本插件的配置，延迟开关要回到它自己的作用域里改'),
    }, icon, label);
  }
  return h('button', {
    type: 'button',
    className: 'dsh-mcp-chip sm' + (on ? ' sel' : ''),
    'aria-pressed': on,
    'aria-label': title,
    title,
    // 芯片只设置加载方式，不同时选择父行。
    onClick: (e) => { e.stopPropagation(); onClick(); },
  }, icon, label);
};

// 项目 tab 中的「全局 MCP（可屏蔽）」列表：配置只读，可点选查看详情，可切换本项目可见性。
// 搜索框置于滚动列表之外，避免随列表滚走。
const GlobalServerList = ({ servers, exclude, onToggleExclude, onSelect, selected, busy, host }) => {
  const [q, setQ] = useState('');
  const hidden = new Set(exclude || []);
  const query = (q || '').toLowerCase();
  const list = query ? servers.filter((s) => s.serverName.toLowerCase().includes(query)) : servers;
  return h(React2.Fragment, null,
    servers.length > CONTROLS_THRESHOLD ? h('div', { className: 'dsh-mcp-global-search' }, h(Icon, { d: ICONS.search }), h('input', { placeholder: t('搜索全局 MCP…'), value: q, onChange: (e) => setQ(e.target.value) })) : null,
    hostDiagnosticBar(host),
    h('div', { className: 'dsh-mcp-global-list' },
      servers.length === 0
        ? h('div', { className: 'dsh-mcp-empty-list' }, t('没有全局 MCP'))
        : list.length === 0
          ? h('div', { className: 'dsh-mcp-empty-list' }, t('没有匹配的全局 MCP'))
          : list.map((s) => {
              const isHidden = hidden.has(s.serverName);
              return h('div', {
                key: s.serverName,
                className: 'dsh-mcp-item' + (selected === s.serverName ? ' sel' : '') + (isHidden ? ' muted' : ''),
                onClick: () => onSelect(s.serverName),
              },
                h('div', { className: 'dsh-mcp-item-main' },
                  h('div', { className: 'dsh-mcp-item-name-row' },
                    h(Dot, { phase: s.status || s.phase }),
                    rowSelectButton(s.serverName, selected === s.serverName, () => onSelect(s.serverName)),
                  ),
                  h('div', { className: 'dsh-mcp-item-sub' },
                    transportBadge(s),
                    s.origin === 'host' ? h(Badge, { title: t('由 DSH 的 MCP 管理器管辖，本面板只读') }, t('宿主管辖')) : null,
                    hostConfiguredBadge(s),
                    hostShadowedBadge(s),
                    h('span', { className: 'dsh-mcp-item-meta' }, t('{count} 工具', { count: s.toolCount })),
                    isHidden ? h(Badge, { cls: 's-off' }, t('已屏蔽')) : null,
                  ),
                ),
                // 眼睛 = 可见性，与项目 MCP 的启用滑块在语义与外观上都区分开。
                h(EyeToggle, { hidden: isHidden, disabled: busy, label: s.serverName, onChange: (next) => onToggleExclude(s.serverName, next) }),
              );
            }),
    ),
  );
};

/**
 * 详情页签的公共构造。各能力面必须长得一样、行为一样，所以规则只写在这里。
 *
 * 刻意做成**普通函数而不是组件**：组件节点在假 React 树里不会被展开（测试收集到的
 * 只有 `{ type: DetailTab, props }`），于是「页签文案与计数正确」这类断言只能空转。
 * 直接返回元素则让两个能力面的页签在测试里都是可见的。
 */
const detailTab = (tab, onTab, id, label, count) => h('button', {
  key: id,
  type: 'button',
  role: 'tab',
  'aria-selected': tab === id,
  className: 'dsh-mcp-tab' + (tab === id ? ' sel' : ''),
  onClick: () => { if (onTab) onTab(id); },
}, label, count ? h('span', { className: 'dsh-mcp-tab-count' }, String(count)) : null);

/** 非当前页签的卡片不参与布局——只渲染当前页会让别处的文本断言失去意义，所以是隐藏而非卸载。 */
const detailPaneOff = (tab, id) => (tab === id ? '' : ' dsh-mcp-pane-off');

// 详情页的加载方式一句话：由**逐工具实际结果**（deferEffective）决定，与芯片的组级默认分开：
// 芯片回答“整台默认怎么走”，这里回答“模型实际看到多少”。两者不同时正好说明存在逐工具覆盖。
const deferSummaryText = (server) => {
  const configured = server.deferConfigured ?? (server.defer === true ? 'deferred' : 'resident');
  const total = server.toolCountForDefer ?? 0;
  const deferred = server.deferredCount ?? 0;
  const overrides = server.deferOverrides ?? 0;
  const extra = overrides > 0 ? t('；{count} 个工具在「工具」页单独设置', { count: overrides }) : '';
  if (server.deferEffective === 'mixed') {
    return t('混合（{total} 个中 {resident} 个常驻 / {deferred} 个按需）{extra}', { total, resident: total - deferred, deferred, extra });
  }
  if (total === 0) {
    return (configured === 'deferred' ? t('整台设为延迟（尚无工具）') : t('整台设为全量（尚无工具）')) + extra;
  }
  return (server.deferEffective === 'deferred'
    ? t('按需加载（{count} 个工具可通过工具搜索加载）', { count: total })
    : t('全量常驻（{count} 个工具每轮都在上下文里）', { count: total })) + extra;
};

const ServerDetail = ({ server, tools, onToggle, onReconnect, onEdit, onRemove, busy, onReveal, revealed, onCopy, excluded, onToggleExclude, emptyTitle, emptyActions, tab = 'overview', onTab, onOpenToolLoading, recentLogs = null, onLoadRecentLogs }) => {
  if (!server)
    return h('div', { className: 'dsh-mcp-detail' }, h('div', { className: 'dsh-mcp-d-empty' },
      h('b', null, emptyTitle || t('选择左侧的一个 MCP')),
      emptyTitle ? null : h('span', null, t('这里会显示它的连接配置、已注册的工具，以及连接失败时的诊断。')),
      emptyActions ? h('div', { className: 'dsh-mcp-d-actions' }, ...emptyActions) : null));
  const env = server.env || {};
  const headers = server.headers || {};
  const envKeys = Object.keys(env);
  const headerKeys = Object.keys(headers);
  const revealId = (field, key) => server.serverName + ':' + field + (key !== undefined ? ':' + key : '');
  const revealedValue = (field, key) => {
    const r = revealed[revealId(field, key)];
    if (!r || r.value === undefined) return undefined;
    return Array.isArray(r.value) ? r.value.join(' ') : String(r.value);
  };
  // 项目 MCP 由会话挂载，管理面板不持有其连接：状态保持中性，除非它确实挂载失败过
  // （workspaceServerView 不产生 lastError，此处的 lastError 只会来自挂载失败）。
  const isWorkspace = server.scope === 'workspace';
  // 项目行的两类失败是两回事，由 Host 分开标记，不再用“lastError 存在”去反推：
  //   mountFailed  = 我们自己 setup 阶段挂不上（serverName 冲突/启动失败）
  //   status=failed = 连接已建但 mcp-client 报错/重连耗尽（工具被注销）
  //   scopeFailed  = 工具注册到了全局层而不是共享作用域层（dsh-scope 两份模块实例）
  const mountFailed = isWorkspace && server.mountFailed === true;
  const scopeFailed = isWorkspace && server.scopeFailed === true;
  // 宿主管辖的服务器：由 DSH 的 MCP 管理器挂载，本面板只有读的能力。
  const isHost = server.origin === 'host';
  // 在项目 tab 里查看的全局 MCP：配置属于全局作用域，此处只读，仅能切换本项目可见性。
  const isForeign = server.foreign === 'global';
  const editRestriction = configEditingProblem(server);
  const sourceLabel = isHost ? t('宿主的 MCP 管理器（只读）')
    : isForeign ? t('全局配置（在此只读）')
    : isWorkspace ? editRestriction ? t('项目配置 .dsh/mcp.json（当前面板只读）') : t('项目配置 .dsh/mcp.json（可编辑，本项目会话共享一份连接）')
      : server.managed ? editRestriction ? t('当前 Web profile（当前面板只读）') : t('当前 Web profile（可编辑）') : t('其他 bundle / Agent（只读）');
  const status = mountFailed ? 'failed' : server.status || server.phase || 'stopped';
  const statusCls = server.enabled ? (status === 'connected' ? 's-on' : status === 'failed' ? 's-err' : '') : 's-off';
  const statusText = !server.enabled
    ? t('已禁用')
    : mountFailed
      ? t('挂载失败')
      : scopeFailed
        ? t('作用域隔离失败')
        : isWorkspace
          // 项目行的 status 与全局同一个取值域（deriveMcpPhase），只是文案不同。
          // 这里只说**连接**那一半事实（"在不在"）；"几个会话在用"由详情页的连接信息与列表行的
          // 副文案给出——两者刻意不合并，见 wsSub 的注释。
          // stopped 在项目语境里意为「这条共享连接尚未建立」（新会话挂载时才建）。
        ? (status === 'connected' ? t('已连接') : status === 'failed' ? t('连接失败') : status === 'unknown' ? t('状态未知') : status === 'loading' ? t('连接中…') : t('尚未建立连接（新会话自动挂载）'))
        : status === 'connected' ? t('已连接') : status === 'failed' ? t('连接失败') : status === 'unknown' ? t('状态未知') : status === 'loading' || status === 'waiting' ? t('连接中…') : t('已停止');
  const mut = (v) => {
    const visible = displayValue(v);
    return typeof visible === 'string' && visible.length > 90 ? visible.slice(0, 88) + '…' : visible;
  };
  const RevealBtn = ({ field, keyName, label, fallback }) => {
    // 眼睛（以及点开后的复制）只属于**被掩码的值**。明文值（如无凭据的 URL）本来就摆在眼前，
    // 给它配一个只会让人以为还藏了东西，而点下去其实什么也不变。
    const masked = fallback === REDACTED_VALUE;
    const state = revealed[revealId(field, keyName)];
    const shown = revealedValue(field, keyName) !== undefined ? revealedValue(field, keyName) : mut(fallback);
    const revealedNow = state?.value !== undefined;
    return h('span', { className: 'dsh-mcp-secret' },
      h('span', { className: 'dsh-mcp-secret-value', title: shown }, shown),
      revealedNow ? h('button', { type: 'button', className: 'dsh-mcp-secret-btn', title: t('复制 {label}', { label }), 'aria-label': t('复制 {label}', { label }), onClick: () => onCopy(shown) }, h(Icon, { d: ICONS.copy })) : null,
      masked ? h('button', { type: 'button', className: 'dsh-mcp-secret-btn', disabled: state?.pending, title: revealedNow ? t('隐藏 {label}', { label }) : t('显示 {label}', { label }), 'aria-label': t('显示/隐藏 {label}', { label }), onClick: () => onReveal(server, field, keyName) }, state?.pending ? '…' : h(Icon, { d: ICONS[revealedNow ? 'eyeOff' : 'eye'] })) : null,
    );
  };
  const RevealRow = ({ field, keyName, label }) =>
    h('div', { className: 'dsh-mcp-secret-row' },
      h('b', null, keyName),
      h(RevealBtn, { field, keyName, label, fallback: String(env[keyName] ?? headers[keyName] ?? '') }),
    );
  // 详情页签：只把**已经取到的**卡片分组，不新增任何取数。MCP 规范继续扩字段时，
  // 新卡片进对应页签即可，右侧不会变成一条无限长的下拉。
  //
  // 硬错误（server.lastError）刻意不进页签：它是「为什么这行是红的」的直接答案，
  // 藏到一次点击后面等于把诊断成本转嫁给最需要它的人。
  const diagBlocks = [
    configEntries(server).length ? h(ConfigValueNotes, { key: 'config-values', server }) : null,
    server.hostShadowed === true ? h('div', { className: 'dsh-mcp-log warn' }, t('另有一个同名的宿主管辖 MCP 服务器，由 DSH 的 MCP 管理器挂载。本面板这一行可正常编辑；要改宿主管辖的那条，请到宿主侧（profile / 其它插件 / 设置页）。')) : null,
    isHost && server.configured === false ? h('div', { className: 'dsh-mcp-log warn' }, t('此服务器已从宿主配置中移除，但宿主未能确认清理完成；它只是残留记录，会在宿主完成清理或重启后消失。')) : null,
    isHost ? h('div', { className: 'dsh-mcp-log warn' }, t('此 MCP 由 DSH 的 MCP 管理器管辖（profile / 其它插件 / 设置页）。本面板只读：连接、启停与配置请在宿主侧修改；这里只显示它的状态与工具数。')) : null,
    isForeign ? h('div', { className: 'dsh-mcp-log warn' }, t('此 MCP 由全局配置提供。要改它的连接配置，请切到「全局」标签页；在这里只能决定它对本项目是否可见。')) : null,
    // 同名在 DSH 0.1.5 起是合法配置（官方按注册作用域隔离），所以只有这份连接真的失败时才
    // 把它摆成原因；成功时不刷屏，更不把一条好连接说成冲突。
    isWorkspace && server.duplicateOwners?.length && status === 'failed' ? h('div', { className: 'dsh-mcp-log warn' }, t('以下项目也定义了同名 serverName：{names}。DSH 0.1.5 起各注册作用域可独立使用同名；更早的版本按全进程唯一判定，同名会导致其中一份启动失败。', { names: server.duplicateOwners.join(t('、')) })) : null,
    // 全局层的同名条目：**说清是谁**，否则这一行看起来只是"坏了"，而用户没有任何线索。
    // 关键事实有两个——(1) 本行仍然可编辑（身份按 id，不按名字）；(2) 另一条不归本 profile，
    // 要改它得去它自己的配置层，删掉本行之后它通常要重启宿主才会重新尝试连接。
    server.duplicates?.length
      ? h('div', { className: 'dsh-mcp-log warn' },
        t('同一 serverName 在 loader 里还有 {count} 条条目，由其他配置层提供（{items}）。mcp-client 在连接期按作用域判重，同名条目里只有一条能连上；本面板只能编辑/移除属于当前 profile 的那条。', {
          count: server.duplicates.length,
          items: server.duplicates.map((other) => other.id + (other.disabled ? t('（已禁用）') : '')).join(t('、')),
        }))
      : null,
    server.toolCountAmbiguous ? h('div', { className: 'dsh-mcp-log warn' }, t('工具命名与其他 serverName 前缀重叠，无法可靠判断归属；请避免在 serverName 中使用双下划线。')) : null,
  ].filter(Boolean);
  const paneOff = (id) => detailPaneOff(tab, id);
  const tabBtn = (id, label, count) => detailTab(tab, onTab, id, label, count);
  return h('div', { className: 'dsh-mcp-detail' },
    h('div', { className: 'dsh-mcp-d-head' },
      h('div', { className: 'dsh-mcp-d-title' },
        h('div', { className: 'dsh-mcp-d-name' }, server.serverName),
        h('div', { className: 'dsh-mcp-d-meta' },
          h(Dot, { phase: status }),
          h(Badge, { cls: statusCls + ' dot' }, statusText),
          isHost
            ? h(Badge, { title: t('由 DSH 的 MCP 管理器管辖') }, t('宿主管辖'))
            : transportBadge(server),
          h(Badge, { cls: isWorkspace ? 'scope-ws' : '' }, isHost ? t('宿主配置') : isWorkspace ? t('项目配置') : t('全局配置')),
          hostConfiguredBadge(server),
          hostShadowedBadge(server),
          isWorkspace ? null : h(Badge, null, t('{count} 个工具', { count: server.toolCount })),
          isWorkspace && server.refs > 0 ? h(Badge, null, t('{count} 个会话共用', { count: server.refs })) : null,
          isWorkspace && server.duplicateOwners?.length && status === 'failed' ? h(Badge, { cls: 's-err' }, t('serverName 同名冲突')) : null,
        ),
      ),
      // 操作栏槽位：[主行为] + [次要行为] + [⋯ 更多]。
      // 主行为 = 启停（最高频、也是唯一会改状态的动作）；「重连」与「移除」收进 ⋯，
      // 于是以后再加动作有确定去处，头部不会因此换行（真机窄屏下 6 个按钮要两行起步）。
      actionBar({
        primary: isHost
          ? h('span', { className: 'dsh-mcp-d-scope-hint' }, t('宿主管辖 · 只读'))
          : isForeign
          ? h(React2.Fragment, null,
              h('span', { className: 'dsh-mcp-d-scope-hint' }, excluded ? t('已在此项目屏蔽') : t('在此项目可见')),
              h(EyeToggle, { hidden: excluded, disabled: busy, label: server.serverName, onChange: (next) => onToggleExclude(server.serverName, next) }),
            )
          : h(Btn, {
            cls: 'primary',
            icon: server.enabled ? 'pause' : 'play',
            onClick: () => onToggle(server),
            disabled: busy || !server.managed,
            title: server.managed ? (server.enabled ? t('禁用') : t('启用')) : t('来自其他配置层，只读'),
            children: server.enabled ? t('停用') : t('启用'),
          }),
        secondary: isHost || isForeign ? null : h(Btn, { icon: 'edit', onClick: () => onEdit(server), disabled: busy || !server.managed || !!configEditingProblem(server), title: configEditingProblem(server) || t('编辑'), children: t('编辑') }),
        more: isHost || isForeign ? [] : [
          {
            key: 'reconnect',
            icon: 'refresh',
            label: t('重连'),
            title: isWorkspace ? t('重连本项目共享连接（拆掉旧连接并按当前配置重建，不影响其他会话）') : t('重连'),
            disabled: busy || !server.enabled || !server.managed,
            onSelect: () => onReconnect(server),
          },
          { key: 'sep', separator: true },
          { key: 'remove', icon: 'trash', label: t('移除'), danger: true, disabled: busy || !server.managed, onSelect: () => onRemove(server) },
        ],
      }),
    ),
    hostRowErrorText(server) ? h('div', { className: 'dsh-mcp-log', title: t('来自 mcp-client 最近日志') }, hostRowErrorText(server)) : null,
    h('div', { className: 'dsh-mcp-tabs', role: 'tablist', 'aria-label': t('详情分区') },
      tabBtn('overview', t('概览')),
      tabBtn('tools', t('工具'), tools.length),
      tabBtn('diag', t('诊断'), diagBlocks.length),
    ),
    h('div', { className: 'dsh-mcp-d-body' },
    h('div', { className: 'dsh-mcp-card' + paneOff('overview') },
      h('h4', null, t('连接信息')),
      server.managed && !isForeign && editRestriction ? h('div', { className: 'dsh-mcp-log warn', role: 'status' }, editRestriction) : null,
      h('div', { className: 'dsh-mcp-kv' },
        h('b', null, t('传输')), h('span', null, isHost || server.configKnown === false ? t('宿主侧配置（本面板不可见）') : server.transport === 'http' ? 'Streamable HTTP' : 'stdio'),
        server.url ? h('b', null, 'URL') : null, server.url ? h(RevealBtn, { field: 'url', label: 'URL', fallback: server.url }) : null,
        server.command ? h('b', null, t('命令')) : null, server.command ? h('span', null, mut(server.command)) : null,
        server.args && server.args.length ? h('b', null, t('参数')) : null, server.args && server.args.length ? h(RevealBtn, { field: 'args', label: t('参数'), fallback: server.args.map(mut).join(' ') }) : null,
        server.cwd ? h('b', null, t('工作目录')) : null, server.cwd ? h('span', null, mut(server.cwd)) : null,
        h('b', null, t('启用')), h('span', null, server.enabled ? t('是') : t('否')),
        // 「可不可编辑」只看 managed（= 本 profile 有没有这一条），同名与否只是附加事实。
        // 原来 conflict 优先并写成「冲突，只读」，等于把"别人也有一条"读成"你的这条也锁了"。
        h('b', null, t('配置来源')), h('span', null,
          server.conflict
            ? t('{base}，另有 {count} 条同名条目由其他配置层提供（{ids}）', {
              base: sourceLabel,
              count: Math.max(1, server.duplicates?.length ?? 0),
              ids: (server.duplicates ?? []).map((other) => other.id).join(t('、')) || t('未知'),
            })
            : sourceLabel),
        server.toolCallTimeoutMs !== undefined || server.configValues?.toolCallTimeoutMs ? h('b', null, t('调用超时')) : null,
        server.toolCallTimeoutMs !== undefined || server.configValues?.toolCallTimeoutMs ? h('span', null, configSourceText(server, 'toolCallTimeoutMs', server.toolCallTimeoutMs + ' ms')) : null,
        h('b', null, t('启动失败策略')), h('span', null, isHost ? t('宿主侧决定') : configSourceText(server, 'failOnStartupError', server.failOnStartupError ? t('阻止插件启动') : t('记录错误并继续'))),
        h('b', null, t('加载方式')), h('span', null, isHost ? t('宿主侧决定') : deferSummaryText(server)),
        server.reconnect || server.configValues?.reconnect ? h('b', null, t('自动重连')) : null,
        server.reconnect || server.configValues?.reconnect ? h('span', null, configSourceText(server, 'reconnect', server.reconnect?.enabled === false ? t('关闭') : t('{min}–{max} ms，最多 {attempts} 次', { min: server.reconnect?.initialDelayMs ?? 500, max: server.reconnect?.maxDelayMs ?? 30000, attempts: server.reconnect?.maxAttempts ?? 10 }))) : null,
        headerKeys.length || server.configValues?.headers ? h('b', null, t('请求头')) : null,
        headerKeys.length ? h('div', { className: 'dsh-mcp-secret-list' }, headerKeys.map((k) => h(RevealRow, { key: k, field: 'headers', keyName: k, label: t('请求头 {name}', { name: k }) }))) : server.configValues?.headers ? h('span', null, configSourceText(server, 'headers', '')) : null,
        envKeys.length || server.configValues?.env ? h('b', null, t('环境变量')) : null,
        envKeys.length ? h('div', { className: 'dsh-mcp-secret-list' }, envKeys.map((k) => h(RevealRow, { key: k, field: 'env', keyName: k, label: t('环境变量 {name}', { name: k }) }))) : server.configValues?.env ? h('span', null, configSourceText(server, 'env', '')) : null,
      ),
    ),
    h('div', { className: 'dsh-mcp-card' + paneOff('tools') },
      h('div', { className: 'dsh-mcp-tools-head' },
        h('h4', null, t('工具（{count}）', { count: tools.length })),
        !isHost && onOpenToolLoading ? h(Btn, { cls: 'sm', onClick: () => onOpenToolLoading(server), children: t('在工具页管理') }) : null,
      ),
      // 加载方式不在这张卡片里重复：全局面板按服务器分组管它，那里同时能看到逐工具例外。
      h('div', { className: 'dsh-mcp-d-note' }, t('加载方式（整台默认与逐工具）在「工具」页按服务器分组管理；这里显示已注册的工具与参数。')),
      h('div', { className: 'dsh-mcp-tools' },
        tools.length === 0
          ? h('div', { className: 'dsh-mcp-empty-list' }, server.toolListUnavailable ? hostCodeText(server.toolListReasonCode, server.toolListReason) : server.toolCountAmbiguous ? t('工具归属存在命名歧义') : server.scope === 'workspace' ? t('尚无会话持有该项目连接，或连接尚未就绪') : t('暂无工具'))
          : tools.map((t) => h(ToolRow, { key: t.name, tool: t })),
      ),
    ),
    h('div', { className: 'dsh-mcp-d-diag' + paneOff('diag') },
      diagBlocks.length
        ? diagBlocks
        : h('div', { className: 'dsh-mcp-d-note' }, t('未检测到配置层冲突或工具归属歧义。')),
      // 最近日志（R12）：宿主已采集 12 条，这里按需取一次。为什么不做成页签：
      // 页签数已经参与「诊断 (N)」的计数，为一个可选的排障面板再加一页会让那个数字
      // 变成两件事（冲突数 + 有没有日志）——那正是"同一个数字两种含义"的老毛病。
      h('div', { className: 'dsh-mcp-source-detail' },
        onLoadRecentLogs
          ? h(Btn, { cls: 'sm ghost', onClick: onLoadRecentLogs, children: recentLogs ? t('重新读取最近日志') : t('查看最近日志') })
          : null,
        recentLogs && recentLogs.error ? h('div', { className: 'dsh-mcp-log' }, recentLogs.error) : null,
        recentLogs && recentLogs.logs
          ? (recentLogs.logs.length === 0
            ? h('div', null, t('没有采集到日志'))
            : h('div', { className: 'dsh-mcp-log', title: t('最新的在最前（宿主只保留最近 12 条）') }, ...recentLogLines(recentLogs.logs).map((line, index) => h('div', { key: String(index) }, line))))
          : null,
      ),
    ),
    ),
  );
};

/**
 * 详情页签的状态宿主。
 *
 * 为什么要有这一层：ServerDetail / SkillDetail 都是**纯函数**——测试直接以普通函数
 * 调用它们来校验渲染出的文本，函数体里放 useState 会在那种调用下抛 "Invalid hook
 * call"。所以页签状态放在这个薄包装里，详情组件只收 tab / onTab：
 * 不给 props 时默认第一页，且所有页内容照样全部渲染、只用 class 关掉非当前的，
 * 于是「详情必须画出正文」这类断言在分页之后依然成立。
 */
const ServerDetailPane = (props) => {
  const [tab, setTab] = useState('overview');
  // 换一台 server 就回到概览：上一台的页签选择对新的一台没有意义。
  const key = props.server ? props.server.serverName + ':' + (props.server.scope || '') : '';
  useEffect(() => { setTab('overview'); }, [key]);
  // 最近日志（R12）：宿主一直在采 12 条，但只有 lastError 被用上。**点击才取**——
  // 单条最多 2000 字符，12 条最坏 24KB/服务器，那是详情该付的钱，不是列表轮询该付的。
  // null = 还没取；{ logs } 或 { error } 表示取过了。换一台就清空（上一台的日志对新的一台没意义）。
  const [recentLogs, setRecentLogs] = useState(null);
  useEffect(() => { setRecentLogs(null); }, [key]);
  const loadRecentLogs = () => {
    if (!props.server || typeof props.call !== 'function') return;
    const name = props.server.serverName;
    void (async () => {
      try {
        const res = await props.call('status', name);
        if (!res || res.ok !== true) { setRecentLogs({ error: (res && res.error) || t('读取日志失败') }); return; }
        setRecentLogs({ logs: Array.isArray(res.server && res.server.recentLogs) ? res.server.recentLogs : [] });
      } catch (error) {
        setRecentLogs({ error: String((error && error.message) || error) });
      }
    })();
  };
  return h(ServerDetail, { ...props, tab, onTab: setTab, recentLogs, onLoadRecentLogs: loadRecentLogs });
};

const AddEditModal = ({ open, onClose, onSubmit, busy, initial, onRevealValue, revealEpoch, scope, scopeName }) => {
  const [name, setName] = useState('');
  const [transport, setTransport] = useState('http');
  const [url, setUrl] = useState('');
  const [command, setCommand] = useState('');
  const [args, setArgs] = useState('');
  const [cwd, setCwd] = useState('');
  const [toolCallTimeoutMs, setToolCallTimeoutMs] = useState('60000');
  const [failOnStartupError, setFailOnStartupError] = useState(false);
  const [reconnectEnabled, setReconnectEnabled] = useState(true);
  const [initialDelayMs, setInitialDelayMs] = useState('500');
  const [maxDelayMs, setMaxDelayMs] = useState('30000');
  const [maxAttempts, setMaxAttempts] = useState('10');
  const [headers, setHeaders] = useState([{ k: '', v: '' }]);
  const [envs, setEnvs] = useState([{ k: '', v: '' }]);
  const [error, setError] = useState('');
  const [revealBusy, setRevealBusy] = useState('');
  const [editRevealed, setEditRevealed] = useState({});
  const editRevealGeneration = useRef(0);
  const editing = !!initial;
  const [preservedFields, setPreservedFields] = useState([]);
  const [dirtyFields, setDirtyFields] = useState([]);
  const markDirty = (field) => setDirtyFields((previous) => previous.includes(field) ? previous : [...previous, field]);
  const changeValue = (field, setter) => (event) => { markDirty(field); setter(event.target.value); };
  const changeChecked = (field, setter) => (event) => { markDirty(field); setter(event.target.checked); };
  const editingProblem = configEditingProblem(initial);
  const isKept = (field) => preservedFields.includes(field)
    && (!initial?.configValues?.[field]?.transports || initial.configValues[field].transports.includes(transport));
  const preserveControl = (field) => initial?.configValues?.[field]?.kind === 'expression' && initial.configValues[field].preservable
    ? h('label', { className: 'dsh-mcp-check' }, h('input', {
        type: 'checkbox', name: 'preserve:' + field, checked: isKept(field), 'aria-label': t('保留现有表达式：{field}', { field }),
        onChange: (event) => setPreservedFields((previous) => event.target.checked ? [...new Set([...previous, field])] : previous.filter((name) => name !== field)),
      }), t('保留现有表达式：{field}', { field })) : null;
  const keptNotice = (field) => isKept(field) ? h('div', { className: 'dsh-mcp-d-note' }, t('此字段保留原值；取消保留后按下方新值替换')) : null;
  const preserveOrEdit = (field, content) => h(React.Fragment, null, preserveControl(field), isKept(field) ? keptNotice(field) : content);
  const booleanEditor = (field, value, setter, label) => initial?.configValues?.[field]?.kind === 'expression'
    ? h('div', { className: 'dsh-mcp-field' }, h('label', null, label), h(Select, {
      value: value === undefined ? '' : String(value),
      'aria-label': label,
      options: [
        { value: '', label: t('请选择新的布尔值') },
        { value: 'true', label: 'true' },
        { value: 'false', label: 'false' },
      ],
      onChange: (event) => {
        if (!['true', 'false'].includes(event.target.value)) { setError(t('请选择新的布尔值')); return; }
        markDirty(field); setter(event.target.value === 'true');
      },
    }))
    : h('label', { className: 'dsh-mcp-check' }, h('input', { name: field, type: 'checkbox', checked: value, onChange: changeChecked(field, setter) }), label);
  const applyPreset = (id) => {
    const preset = MCP_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setName(preset.serverName);
    setTransport(preset.transport);
    setUrl('');
    setCommand(preset.command || '');
    setArgs((preset.args || []).join('\n'));
    setCwd('');
    setHeaders([{ k: '', v: '' }]);
    setEnvs([{ k: '', v: '' }]);
    setError('');
  };
  useEffect(() => {
    clearRevealState(editRevealGeneration, setEditRevealed, setRevealBusy);
  }, [revealEpoch]);
  useEffect(() => {
    editRevealGeneration.current += 1;
    if (!open) return;
    setDirtyFields([]);
    setPreservedFields(initial ? configEntries(initial).filter(([, state]) => state?.kind === 'expression' && state.preservable).map(([field]) => field) : []);
    if (initial) {
      setName(initial.serverName);
      setTransport(initial.transport === 'http' ? 'http' : 'stdio');
      setUrl(toFormValue(initial.url || ''));
      setCommand(toFormValue(initial.command ?? ''));
      setArgs(Array.isArray(initial.args) ? initial.args.map(toFormValue).join('\n') : '');
      setCwd(toFormValue(initial.cwd ?? ''));
      setToolCallTimeoutMs(initial.configValues?.toolCallTimeoutMs?.kind === 'expression' ? '' : String(initial.toolCallTimeoutMs ?? 60000));
      setFailOnStartupError(initial.configValues?.failOnStartupError?.kind === 'expression' ? undefined : initial.failOnStartupError === true);
      const reconnectExpression = initial.configValues?.reconnect?.kind === 'expression';
      setReconnectEnabled(reconnectExpression ? undefined : initial.reconnect?.enabled !== false);
      setInitialDelayMs(reconnectExpression ? '' : String(initial.reconnect?.initialDelayMs ?? 500));
      setMaxDelayMs(reconnectExpression ? '' : String(initial.reconnect?.maxDelayMs ?? 30000));
      setMaxAttempts(reconnectExpression ? '' : String(initial.reconnect?.maxAttempts ?? 10));
      const hd = Object.keys(initial.headers || {}).map((k) => ({ k, originalKey: k, v: toFormValue(initial.headers[k]) }));
      setHeaders(hd.length ? hd : [{ k: '', v: '' }]);
      const ev = Object.keys(initial.env || {}).map((k) => ({ k, originalKey: k, v: toFormValue(initial.env[k]) }));
      setEnvs(ev.length ? ev : [{ k: '', v: '' }]);
    } else {
      setName(''); setTransport('http'); setUrl(''); setCommand(''); setArgs(''); setCwd('');
      setToolCallTimeoutMs('60000'); setFailOnStartupError(false); setReconnectEnabled(true);
      setInitialDelayMs('500'); setMaxDelayMs('30000'); setMaxAttempts('10');
      setHeaders([{ k: '', v: '' }]); setEnvs([{ k: '', v: '' }]);
    }
    setError('');
    setRevealBusy('');
    setEditRevealed({});
  }, [open, initial]);
  if (!open) return null;
  const kv = (rows, setRows, i, field, v) => {
    markDirty(transport === 'http' ? 'headers' : 'env');
    const next = rows.slice();
    const row = { ...next[i], [field]: v };
    if (field === 'k' && isPreservedValue(row.v) && v !== row.originalKey) row.v = '';
    next[i] = row;
    setRows(next);
  };
  const addRow = (rows, setRows) => setRows([...rows, { k: '', v: '' }]);
  const delRow = (rows, setRows, i) => { if (rows[i]?.k || rows[i]?.v) markDirty(transport === 'http' ? 'headers' : 'env'); setRows(rows.filter((_, x) => x !== i)); };
  const editRevealId = (field, key) => (initial?.serverName || 'new') + ':' + field + (key !== undefined ? ':' + key : '');
  const formatRevealedValue = (value) => Array.isArray(value)
    ? value.join('\n')
    : value && typeof value === 'object'
      ? Object.entries(value).map(([key, item]) => `${key}=${typeof item === 'object' ? JSON.stringify(item) : String(item)}`).join('\n')
      : String(value ?? '');
  // 输入框里显示的哨兵要按语言给（英文界面下不该冒出中文「保留原值」），但**只换显示**：
  // 值本身仍是 PRESERVED_VALUE_LABEL，提交时 fromFormValue 才认得出它。见哨兵的注释。
  const visibleEditValue = (field, key, fallback) => {
    const shown = Object.hasOwn(editRevealed, editRevealId(field, key)) ? editRevealed[editRevealId(field, key)] : fallback;
    return isPreservedValue(shown) ? preservedView() : shown;
  };
  const hideEditReveal = (field, key) => setEditRevealed((prev) => {
    const next = { ...prev };
    delete next[editRevealId(field, key)];
    return next;
  });
  const toggleEditReveal = async (field, key) => {
    if (!editing || !initial) return;
    const id = editRevealId(field, key);
    if (Object.hasOwn(editRevealed, id)) { hideEditReveal(field, key); return; }
    const generation = editRevealGeneration.current;
    setRevealBusy(id); setError('');
    try {
      const value = await onRevealValue(initial, field, key);
      if (generation !== editRevealGeneration.current) return;
      setEditRevealed((prev) => ({ ...prev, [id]: formatRevealedValue(value) }));
    } catch (e) {
      if (generation !== editRevealGeneration.current) return;
      setError(String(e?.message || e));
    } finally {
      if (generation === editRevealGeneration.current) setRevealBusy('');
    }
  };
  const submit = () => {
    if (editingProblem) { setError(editingProblem); return; }
    const unconfirmed = configEntries(initial).find(([field, state]) => state?.kind === 'expression' && state.preservable
      && (!state.transports || state.transports.includes(transport)) && !isKept(field) && !dirtyFields.includes(field));
    if (unconfirmed) return setError(t('请为字段 {field} 提供新值，或恢复保留原值', { field: unconfirmed[0] }));
    const n = (name || '').trim();
    if (!n) return setError(t('请填写 MCP 名称'));
    const spec = { name: n, transport };
    const preserved = new Set();
    const shouldWrite = (field) => {
      const sourcePresent = initial && (Object.hasOwn(initial, field) && initial[field] !== undefined || initial.configValues?.[field]?.kind === 'expression');
      if (isKept(field) || sourcePresent && !dirtyFields.includes(field)) { preserved.add(field); return false; }
      return !initial || dirtyFields.includes(field);
    };
    if (transport === 'http') {
      if (shouldWrite('url')) spec.url = fromFormValue(url.trim());
      if (shouldWrite('headers')) {
        const hd = {};
        headers.forEach((row) => { if (row.k.trim()) setOwn(hd, row.k.trim(), fromFormValue(row.v)); });
        if (Object.keys(hd).length) spec.headers = hd;
      }
    } else {
      if (shouldWrite('command')) spec.command = command.trim();
      if (shouldWrite('args')) {
        const parts = args.split(/\r?\n/).map((value) => fromFormValue(value.trim())).filter(Boolean);
        if (parts.length) spec.args = parts;
      }
      if (shouldWrite('cwd') && cwd.trim()) spec.cwd = cwd.trim();
      if (shouldWrite('env')) {
        const ev = {};
        envs.forEach((row) => { if (row.k.trim()) setOwn(ev, row.k.trim(), fromFormValue(row.v)); });
        if (Object.keys(ev).length) spec.env = ev;
      }
    }
    // Only convert the draft to lossless JSON numbers here. Field/range rules remain in Host admission.
    const numericDraft = (value) => value.trim() === '' ? undefined : Number(value);
    const numeric = {};
    if (shouldWrite('toolCallTimeoutMs')) numeric.toolCallTimeoutMs = numericDraft(toolCallTimeoutMs);
    if (shouldWrite('reconnect')) {
      numeric.initialDelayMs = numericDraft(initialDelayMs);
      numeric.maxDelayMs = numericDraft(maxDelayMs);
      numeric.maxAttempts = numericDraft(maxAttempts);
    }
    if (Object.values(numeric).some((value) => !Number.isFinite(value))) return setError(t('数字字段必须填写有效数字'));
    if (shouldWrite('toolCallTimeoutMs')) spec.toolCallTimeoutMs = numeric.toolCallTimeoutMs;
    if (shouldWrite('failOnStartupError')) {
      if (typeof failOnStartupError !== 'boolean') return setError(t('请选择新的布尔值'));
      spec.failOnStartupError = failOnStartupError;
    }
    if (shouldWrite('reconnect') && typeof reconnectEnabled !== 'boolean') return setError(t('请选择新的布尔值'));
    if (shouldWrite('reconnect')) spec.reconnect = { enabled: reconnectEnabled, initialDelayMs: numeric.initialDelayMs, maxDelayMs: numeric.maxDelayMs, maxAttempts: numeric.maxAttempts };
    // Lifecycle state is not a configuration source value. Host preserves unprovided disabled/defer.
    if (initial) {
      for (const key of ['idleTimeoutMs', 'readyTimeoutMs']) if (initial[key] !== undefined && shouldWrite(key)) spec[key] = initial[key];
    }
    if (preserved.size) spec.preserveFields = [...preserved];
    onSubmit(spec, setError);
  };
  const kvRows = transport === 'http' ? headers : envs;
  const setKvRows = transport === 'http' ? setHeaders : setEnvs;
  const revealIcon = (id, label, onClick) => {
    const shown = Object.hasOwn(editRevealed, id);
    return h('button', { type: 'button', className: 'dsh-mcp-btn dsh-mcp-inline-icon', disabled: revealBusy === id, title: (shown ? t('隐藏原值：') : t('显示原值：')) + label, 'aria-label': (shown ? t('隐藏原值：') : t('显示原值：')) + label, onClick }, revealBusy === id ? '…' : h(Icon, { d: ICONS[shown ? 'eyeOff' : 'eye'] }));
  };
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose() },
    h(Dialog, { label: editing ? t('编辑 MCP') : t('添加 MCP'), onClose },
      h('h3', null, (editing ? t('编辑 MCP') : t('添加 MCP')) + (scope !== 'global' && scopeName ? t('（{name}）', { name: scopeName }) : '')),
      !editing ? h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('从预设模板快速填充（可选，命令需本机 npx/uvx）')),
        h(Select, {
          value: '',
          'aria-label': t('选择预设模板'),
          placeholder: t('— 选择预设 —'),
          options: [
            { value: '', label: t('— 选择预设 —') },
            ...MCP_PRESETS.map((p) => ({ value: p.id, label: t(p.label) })),
          ],
          onChange: (e) => applyPreset(e.target.value),
        }),
      ) : null,
      h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('MCP 名称（唯一标识，不可改）')),
        h('input', { value: name, disabled: editing, onChange: (e) => setName(e.target.value), placeholder: 'my-server' }),
      ),
      h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('传输类型')),
        h('div', { className: 'dsh-mcp-radio-row' },
          h('label', { className: transport === 'http' ? 'sel' : '' }, h('input', { type: 'radio', checked: transport === 'http', onChange: () => setTransport('http') }), t('HTTP（远程）')),
          h('label', { className: transport === 'stdio' ? 'sel' : '' }, h('input', { type: 'radio', checked: transport === 'stdio', onChange: () => setTransport('stdio') }), t('stdio（本地进程）')),
        ),
      ),
      transport === 'http'
        ? h('div', { className: 'dsh-mcp-field' },
            h('label', null, 'URL'), preserveControl('url'), keptNotice('url'),
            h('div', { className: 'dsh-mcp-input-action' },
              h('input', { name: 'url', disabled: isKept('url'), value: visibleEditValue('url', undefined, url), onChange: (e) => { hideEditReveal('url'); markDirty('url'); setUrl(e.target.value); }, placeholder: 'https://example.com/mcp' }),
              editing && isPreservedValue(url) ? revealIcon('url', 'URL', () => toggleEditReveal('url')) : null,
            ),
          )
        : h('div', null,
            h('div', { className: 'dsh-mcp-field' }, h('label', null, t('命令')), preserveControl('command'), keptNotice('command'), h('input', { name: 'command', disabled: isKept('command'), value: command, onChange: changeValue('command', setCommand), placeholder: t('npx 或 C:\\path\\to\\bin.exe') })),
            h('div', { className: 'dsh-mcp-field' },
              h('label', null, t('参数（每行一个，原样传给进程）')), preserveControl('args'), keptNotice('args'),
              h('div', { className: 'dsh-mcp-input-action' },
                h('textarea', { name: 'args', disabled: isKept('args'), rows: 4, value: visibleEditValue('args', undefined, args), onChange: (e) => { hideEditReveal('args'); markDirty('args'); setArgs(e.target.value); }, placeholder: '-y\nmcp-server@latest' }),
                editing && isPreservedValue(args) ? revealIcon('args', t('参数'), () => toggleEditReveal('args')) : null,
              ),
            ),
            h('div', { className: 'dsh-mcp-field' }, h('label', null, t('工作目录 cwd（可选）')), preserveControl('cwd'), keptNotice('cwd'), h('input', { name: 'cwd', disabled: isKept('cwd'), value: cwd, onChange: changeValue('cwd', setCwd), placeholder: 'C:\\path\\to\\workspace' })),
          ),
      h('div', { className: 'dsh-mcp-field' },
        h('label', null, transport === 'http' ? t('请求头（可选）') : t('环境变量（可选，值写 !!js process.env.KEY 引用密钥）')),
        preserveControl(transport === 'http' ? 'headers' : 'env'), keptNotice(transport === 'http' ? 'headers' : 'env'),
        isKept(transport === 'http' ? 'headers' : 'env') ? null : kvRows.map((row, i) => {
          const field = transport === 'http' ? 'headers' : 'env';
          const originalKey = row.originalKey || row.k;
          const id = editRevealId(field, originalKey);
          return h('div', { key: i, className: 'dsh-mcp-kv-edit' },
            h('input', { placeholder: transport === 'http' ? 'Authorization' : 'API_KEY', value: row.k, onChange: (e) => { hideEditReveal(field, originalKey); kv(kvRows, setKvRows, i, 'k', e.target.value); } }),
            h('input', { placeholder: transport === 'http' ? t('Bearer … 或 !!js process.env.KEY') : 'value', value: visibleEditValue(field, originalKey, row.v), onChange: (e) => { hideEditReveal(field, originalKey); kv(kvRows, setKvRows, i, 'v', e.target.value); } }),
            h('div', { className: 'dsh-mcp-kv-row-actions' },
              editing && isPreservedValue(row.v) ? revealIcon(id, row.k, () => toggleEditReveal(field, originalKey)) : null,
              h('button', { type: 'button', className: 'dsh-mcp-kv-del', onClick: () => delRow(kvRows, setKvRows, i), title: t('删除此项'), 'aria-label': t('删除 {name}', { name: row.k || t('配置项') }) }, h(Icon, { d: ICONS.x })),
            ),
          );
        }),
        isKept(transport === 'http' ? 'headers' : 'env') ? null : h('div', { className: 'dsh-mcp-kv-add' }, h(Btn, { onClick: () => addRow(kvRows, setKvRows), children: t('+ 添加') })),
      ),
      h('div', { className: 'dsh-mcp-card dsh-mcp-advanced' },
        h('h4', null, t('运行策略')),
        h('div', { className: 'dsh-mcp-field' }, h('label', null, t('工具调用超时（毫秒）')), preserveOrEdit('toolCallTimeoutMs', h('input', { name: 'toolCallTimeoutMs', type: 'number', min: 1, value: toolCallTimeoutMs, onChange: changeValue('toolCallTimeoutMs', setToolCallTimeoutMs) }))),
        preserveOrEdit('failOnStartupError', booleanEditor('failOnStartupError', failOnStartupError, setFailOnStartupError, t('首次连接失败时阻止插件启动'))),
        // 加载方式不在这里重复：服务器列表的芯片改“整台默认”，「工具」页改逐工具。
        // 同一件事只留一个写入口，编辑框里只说明去哪儿改。
        h('div', { className: 'dsh-mcp-d-note' }, t('加载方式（延迟 / 全量）在服务器列表的芯片与「工具」页里改；这里只管连接与超时。')),
        preserveControl('reconnect'), keptNotice('reconnect'),
        isKept('reconnect') ? null : booleanEditor('reconnect', reconnectEnabled, setReconnectEnabled, t('断开后自动重连')),
        isKept('reconnect') ? null : h('div', { className: 'dsh-mcp-number-grid' },
          h('div', { className: 'dsh-mcp-field' }, h('label', null, t('首次延迟 ms')), h('input', { name: 'reconnect.initialDelayMs', type: 'number', min: 1, step: 'any', value: initialDelayMs, onChange: changeValue('reconnect', setInitialDelayMs) })),
          h('div', { className: 'dsh-mcp-field' }, h('label', null, t('最大延迟 ms')), h('input', { name: 'reconnect.maxDelayMs', type: 'number', min: 1, step: 'any', value: maxDelayMs, onChange: changeValue('reconnect', setMaxDelayMs) })),
          h('div', { className: 'dsh-mcp-field' }, h('label', null, t('最大尝试次数')), h('input', { name: 'reconnect.maxAttempts', type: 'number', min: 1, value: maxAttempts, onChange: changeValue('reconnect', setMaxAttempts) })),
        ),
      ),
      error || editingProblem ? h('div', { className: 'dsh-mcp-d-err' }, error || editingProblem) : null,
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: onClose, children: t('取消') }),
        h(Btn, { cls: 'primary', onClick: submit, disabled: busy || !!editingProblem, children: busy ? t('保存中…') : (editing ? t('保存') : t('添加')) }),
      ),
    ),
  );
};

// 「MCP 市场」：目录的浏览与安装入口。
//
// 与旧的「内置 MCP」对话框的区别是它成了**主要入口**：搜索框是主操作，分类 chips 让用户
// 按用途找而不是按名字找，卡片直接可装，不再需要先勾选再确认。多选保留着——批量装同一类
// （比如把搜索类一次装齐）仍然比一个个点快。
//
// 数据来自 Host 的 builtins RPC，**分类标签也在那里**：这个文件是预构建 bundle，不 import
// Host 模块，所以 lib/mcp-catalog.js 的常量在这里读不到——Host 已把 categoryLabel 带在每条
// 目上。分类的**顺序**取目录里的首次出现序，而生成器已按 CATEGORY_ORDER 重排了目录，所以这里
// 取到的就是产品定的顺序；客户端不再维护一份顺序表：否则加一个分类要记得改两个文件。
/**
 * MCP 发现市场 —— **内联视图**，不再是浮层。
 *
 * 为什么改：从前它是个 1080×820 的弹窗（.dsh-mcp-modal.dsh-mcp-market），而技能面的市场
 * 是内联的。同一个「发现市场」在两个能力面里是两种形态、两个入口（一个按钮弹窗、
 * 一个模式切换），用户得分别学一遍。现在两边都是第二行「发现市场」模式下的内联网格，
 * 共用同一批原语（.dsh-mcp-chips / .dsh-mcp-grid / .dsh-mcp-mcard）。
 *
 * 逐条安装，不做多选批量：多选那套（全选 / 安装选中）与技能面、与原型都不一致，
 * 而且它把一个「看见就能装」的动作变成了「先勾再确认」两步。
 */
/**
 * 把目录条目对齐到**当前作用域**的「已配置」语义。
 *
 * 为什么必须有这一步：Host 的目录是按**全局 effective 配置**标 `installed` 的，
 * 而面板有全局与项目两种作用域。第一版只在项目作用域里**补** true、从不改成 false，
 * 于是切到某个项目后：全局装过的服务被显示成「已写入本项目配置」并给一个「移除」按钮
 * （那个项目其实一条配置都没有，按钮点下去只会报错）——真机上就是这么表现的：
 * 药丸写着 0 个 MCP，市场里却有 11 个「已配置」。
 *
 * 两种作用域的含义本来就不同，所以这里明确二分：
 *   全局：Host 报什么就是什么（就是当前 profile 的配置）。
 *   项目：**只有该项目自己的配置算数**；全局装过但本项目没有的，标成
 *         `globallyInstalled` 让卡片说清楚「全局已装，可以再装一份项目副本」，
 *         而不是假装它已经在这个项目里。
 *
 * 纯函数：目录映射是「同一份数据在两种作用域下两种含义」这类最容易错的地方，
 * 抽出来才能直接断言，而不是只在真机上看一眼。
 */
function catalogForScope(items, { isWorkspace, knownNames } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!isWorkspace) return list;
  const names = new Set((Array.isArray(knownNames) ? knownNames : [])
    .map((entry) => entry?.serverName)
    .filter((name) => typeof name === 'string' && name !== ''));
  return list.map((item) => (names.has(item.name)
    ? { ...item, installed: true, installedAs: [item.name], globallyInstalled: item.installed === true }
    // installed:false 是**判定**，不是「不知道」：本项目确实没有这一条。
    : { ...item, installed: false, installedAs: undefined, globallyInstalled: item.installed === true }));
}

/**
 * 安装目标：优先用宿主报的**全部**位置（`skillTargets`，含还没建的），
 * 拿不到就退回「实际发现」的候选。
 *
 * 为什么要两条路：`skillTargets` 是新方法，老宿主没有它——那时 `call` 返回 `{ok:false}`，
 * 面板必须退回原来的行为（只列已经在用的位置），而不是把「安装到」变成空的。
 * 为什么新方法才是正解：观察 ≠ 能力。「`~/.dsh/skills` 里还没有技能」不代表不能往里装，
 * 而按发现派生的候选永远列不出这种位置（用户的原话：「用户没有选择的权力？」）。
 *
 * @param {object[]} targets - 宿主 skillTargets 的结果（{source, root, scope, writable, exists, projectPath}）。
 * @param {object[]} discovered - skillScopeOptions(rows) 的退路。
 * @returns {{ source, label, scope, root, writable, exists, pending }[]}
 */
function skillTargetOptions(targets, discovered) {
  const host = (Array.isArray(targets) ? targets : []).filter((target) => typeof target?.source === 'string' && typeof target?.root === 'string')
  if (host.length === 0) return Array.isArray(discovered) ? discovered : []
  return host
    // 标签复用同一套（SCOPE_LABELS + 项目名），不另起一份文案。
    // projectPath 是原始工作区路径，用来补出「项目 easyStory」里的名字。
    .map((target) => ({
      id: installTargetId(target),
      source: target.source,
      label: skillScopeLabel({ source: target.source, cwd: target.projectPath }),
      scope: target.scope === 'project' ? 'project' : 'global',
      root: target.root,
      // wire 上的目标引用（source + root + projectPath）：服务端拿自己算出的目标集合核对。
      projectPath: target.projectPath,
      // 只用于**过滤**掉只读位置（服务端仍会独立判定一次，不接受载荷里的 writable）。
      writable: target.writable !== false,
      // exists=false：目录还没建。**照样可装**（宿主 importSkill 会 mkdir -p），
      // 但要在选项里说清楚，别让人以为选了个坏位置。
      exists: target.exists !== false,
      pending: target.exists === false,
    }))
    // 展示顺序：**全局在前、项目在后**（用户级是默认视角，与作用域药丸同一套语义），
    // 组内按宿主 rank。这是**面板的**呈现顺序，与宿主返回的顺序（纯 rank）故意不同：
    // host 的 rank 是「谁被优先采纳」，不是「用户先看到谁」。
    .sort((left, right) => {
      if (left.scope !== right.scope) return left.scope === 'global' ? -1 : 1
      return sourceRank(left.source) - sourceRank(right.source)
    })
}

/**
 * 区分「宿主没提供这个接口」与「上游失败」。
 *
 * 为什么必须分开：新版面板在老宿主进程上跑时，`skillHubSearch` 这个 endpoint 根本不存在，
 * wire 直接 404。把它显示成「skillhub.cn 不可用」是**误报**——上游一次都没被访问过，
 * 用户会去查网络/上游，而真正要做的是重启宿主加载新版插件。
 *
 * 判据取自 wire 的实际形状（真机抓到过）：
 *   client api: skillsManager/skillHubSearch failed: transport failure for
 *   /api/skillsManager/skillHubSearch: HTTP 404
 * 也就是「transport failure」/「HTTP 404」这两个网关用词。这里没有更好的办法：
 * 网关不暴露能力自省（没有 methods() 之类的公开面），所以只能按这两个标记分类。
 * 分类错了最坏只是措辞不对（两条路径都不会假装成功）。
 *
 * @param {string} message - callSkills 返回的 error 原文。
 * @returns {'missing' | 'upstream'}
 */
function classifyHubError(message) {
  const text = String(message || '');
  return /transport failure|HTTP 404/i.test(text) ? 'missing' : 'upstream';
}

// These are the exact tokens written to args, not translated descriptions.
const itemPlaceholders = (item) => item.placeholders || [];

const McpMarketView = ({ call, busy, setBusy, onInstalled, scope, scopeKey, scopeName, scopeOptions, onScope, knownNames }) => {
  const isWorkspace = scope !== 'global' && scope !== undefined;
  const loadGeneration = useRef(0);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(false);
  // 错误卡片带**来源**而不是一句通用标题：这个面板里三种动作（读目录 / 安装 / 移除）都会往这里
  // 写，一律写成「读取目录失败」时，一次移除失败看起来像目录坏了（真机就是这么误导的），
  // 旁边那个「重试」其实只是重新读一次目录，跟用户想重试的那件事也不是同一件。
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState('default');
  const [onlyKeyless, setOnlyKeyless] = useState(false);

  // ⚠️ 目录的重载键必须是「作用域 + 该作用域当前的 serverName 集合」，不能只是「是不是项目」。
  // 真机实测两处都错在这一条上：
  //   1) 全局 ↔ 项目：`servers` 是**异步**到的。切过去的那一帧目录已经重载、而名字还是上一
  //      个作用域的，于是全局装过的条目被算成「本项目已配置」（实测显示「已配置 9 个」
  //      并给 9 个「移除」按钮，而那个项目一条配置都没有）。
  //   2) 项目 ↔ 项目：isWorkspace 不变 → loadCatalog 身份不变 → **目录根本不重载**，
  //      卡片停在上一个项目的已配置状态。
  // 把名字集合压成一个字符串进依赖，两处一起解决：名字到位后自动重算一次，
  // 而字符串相同就不会因为数组换了引用而空转。
  const knownNamesKey = (Array.isArray(knownNames) ? knownNames : [])
    .map((server) => server?.serverName)
    .filter((name) => typeof name === 'string' && name !== '')
    .sort()
    .join('|');

  const loadCatalog = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setLoading(true); setError('');
    try {
      const res = await call('builtins');
      if (!res?.ok) throw new Error(res?.error || t('读取 MCP 目录失败'));
      if (generation !== loadGeneration.current) return;
      // 项目作用域：「已配置」必须以**这个项目自己的配置**为准，不能用 Host 那份
      // 全局 effective 的标记（理由与后果见 catalogForScope 的注释）。
      setCatalog(catalogForScope(res.builtins, { isWorkspace, knownNames }));
    } catch (e) {
      if (generation === loadGeneration.current) setError({ title: t('读取目录失败'), message: String(e?.message || e) });
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, [call, isWorkspace, knownNames, knownNamesKey]);
  // 挂载即加载（市场模式才渲染这个组件），换作用域重新加载一遍：已配置状态是按作用域算的。
  useEffect(() => {
    setCatalog([]); setError(null);
    loadCatalog();
  }, [loadCatalog]);

  // 分类按目录里的首次出现顺序排列；标签取条目自带的 categoryLabel。
  const categoryCounts = new Map();
  for (const item of catalog) {
    const key = item.category || 'other';
    const entry = categoryCounts.get(key) || { label: pickCatalogText(item, 'categoryLabel') || key, count: 0 };
    entry.count += 1;
    categoryCounts.set(key, entry);
  }
  const categories = [...categoryCounts.keys()];

  // 「需不需要密钥」是用户最先要判断的事之一：免密的可以立刻装来试，要 Key 的得先申请。
  const needsKey = (item) => Array.isArray(item.envKeys) && item.envKeys.length > 0;
  // 连接参数（Redis 的 HOST/PORT、ClickHouse 的 HOST/USER）不是密钥，但同样要用户先准备，
  // 所以「只要免密钥」这个筛选项把它们也排除掉——否则 Redis 会被当成装上就能用。
  const needsConfig = (item) => Array.isArray(item.configKeys) && item.configKeys.length > 0;
  // 参数里含 <占位符>：装完要去编辑里替换，否则拿占位符当真实路径启动。
  // Show the exact token installed in args, never the translated display-only
  // placeholder: otherwise the user is instructed to replace a token that is absent.
  const needsArgs = (item) => Array.isArray(item.placeholders) && item.placeholders.length > 0;
  const readyToRun = (item) => !needsKey(item) && !needsConfig(item) && !needsArgs(item);

  const filtered = catalog.filter((item) => {
    if (category !== 'all' && (item.category || 'other') !== category) return false;
    if (onlyKeyless && !readyToRun(item)) return false;
    if (!query.trim()) return true;
    // 两种语言都进搜索域：英文界面下用户可能按中文名找，反之亦然。
    const haystack = [item.label, item.labelEn, item.id, item.name, item.summary, item.summaryEn, item.vendor, item.vendorEn, item.access, item.accessEn]
      .filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });
  const visible = sort === 'installed'
    ? [...filtered].sort((a, b) => Number(a.installed || false) - Number(b.installed || false))
    : sort === 'name'
      ? [...filtered].sort((a, b) => String(a.label).localeCompare(String(b.label), 'zh-Hans-CN'))
      : filtered;

  const remove = async (item) => {
    setBusy(true); setError(null);
    try {
      // Host 的移除是单数 RPC、按 serverName 定位。一条目录项可能以多个名字装过（用户改过名），
      // 所以逐个移除；任一失败都如实报出来——静默跳过会让「移除」看着成功、实际留下半条配置。
      const names = item.installedAs && item.installedAs.length ? item.installedAs : [item.name];
      const notes = [];
      for (const name of names) {
        // 两个方法的 wire 形状**不同**，不能照着写成一个对象：
        //   removeWorkspaceServer 收一个 payload（wire `payload`），传对象；
        //   removeServer 收**标量 name**（wire `name`），传字符串。
        // 客户端代理按位置把实参映射到 `parameters[i].wire`（dsh-api-gateway 的
        // ClientRemote.invoke），所以 `removeServer({ name })` 到宿主就是 `{ name: { name } }`，
        // 被 name 的 String codec 拦下——真机报 `wire field "name" failed boundary validation`，
        // 「移除」永远失败（而面板把这条错误显示成「读取目录失败」，更像目录坏了）。
        const res = isWorkspace
          ? await call('removeWorkspaceServer', { wsPath: scope, name })
          : await call('removeServer', name);
        if (!res?.ok) throw new Error(res?.error || t('移除失败：{name}', { name }));
        // 宿主那句 note 里带着「还剩下几条同名条目、要重启宿主才会重连」——直接覆盖成
        // 「已移除 xxx」会把这唯一的线索丢掉，用户随后仍然看到失败日志，只会以为没删掉。
        if (typeof res.note === 'string' && res.note.trim() !== '') notes.push(res.note);
      }
      onInstalled({ note: notes.length ? notes.join('；') : t('已移除 {names}', { names: names.join(t('、')) }) });
      await loadCatalog();
    } catch (e) {
      setError({ title: t('移除失败'), message: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };
  const install = async (ids) => {
    if (!ids || !ids.length) return;
    setBusy(true); setError(null);
    try {
      const res = isWorkspace
        ? await call('installWorkspaceBuiltins', { wsPath: scope, ids })
        : await call('installBuiltins', { ids });
      if (!res?.ok) throw new Error(res?.error || t('安装 MCP 失败'));
      onInstalled(res);
      await loadCatalog();
    } catch (e) {
      setError({ title: t('安装失败'), message: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const installedCount = catalog.filter((item) => item.installed).length;
  const cardOf = (item) => {
    const http = item.transport === 'streamable-http';
    const catVis = MARKET_CATEGORY_VISUALS[item.category] || { icon: 'box', tone: 'neutral' };
    const iconName = item.installed ? 'check' : catVis.icon;
    const iconTone = item.installed ? 'ok' : catVis.tone;
    // 与技能面的市场卡片同一个原语（.dsh-mcp-mcard）：
    //   左边一个按类别着色的中性几何图标块（绝不伪造第三方品牌 logo）/ 名字 + 来源 / 一句说明 / 标签 / 底栏。
    return h('div', {
      key: item.id,
      className: 'dsh-mcp-mcard' + (item.installed ? ' installed' : ''),
    },
      h('div', { className: 'dsh-mcp-mcard-top' },
        h('div', { className: 'dsh-mcp-mcard-icon tone-' + iconTone }, h(Icon, { d: ICONS[iconName], size: 16 })),
        h('div', { className: 'dsh-mcp-mcard-main' },
          h('div', { className: 'dsh-mcp-mcard-name' }, pickCatalogText(item, 'label')),
          h('div', { className: 'dsh-mcp-mcard-meta' },
            item.vendor ? h('span', null, pickCatalogText(item, 'vendor')) : null,
            h('span', null, http ? 'streamable-http' : 'stdio'),
          ),
        ),
      ),
      h('div', { className: 'dsh-mcp-mcard-desc', title: pickCatalogText(item, 'summary') }, pickCatalogText(item, 'summary')),
      h('div', { className: 'dsh-mcp-mcard-tags' },
        item.categoryLabel ? h(Badge, null, pickCatalogText(item, 'categoryLabel')) : null,
        item.installed
          ? h(Badge, { cls: 's-on' }, t('已配置'))
          : (needsKey(item)
            ? h(Badge, null, t('需密钥'))
            : needsConfig(item)
              // 连接参数与密钥分开说：Redis / ClickHouse 是本机服务，标成「需密钥」会让人
              // 以为要去申请账号。
              ? h(Badge, null, t('需连接信息'))
              : h(Badge, { cls: 's-off' }, t('免密钥'))),
        // 项目作用域下：全局装过、但这个项目没有。说清楚而不是假装它已在这个项目里——
        // 装一份项目副本是完全合理的动作，用户需要知道「全局那份还在」。
        !item.installed && item.globallyInstalled ? h(Badge, { cls: 's-lock' }, t('全局已装')) : null,
        // 含 <占位符> 的条目（如 filesystem 的「允许访问的目录」）装完**不能直接用**：
        // 拿占位符当真实参数启动一定失败。这里如实标出来，别让用户以为装完就好了。
        needsArgs(item) ? h(Badge, { cls: 's-err' }, t('需填参数')) : null,
      ),
      h('div', { className: 'dsh-mcp-mcard-access', title: pickCatalogText(item, 'access') }, pickCatalogText(item, 'access')),
      needsArgs(item)
        ? h('div', { className: 'dsh-mcp-mcard-note' }, t('安装后需编辑，替换 {names}', { names: itemPlaceholders(item).join(t('、')) }))
        : null,
      // 把要填的变量名直接写出来。只说「需密钥」等于没说——用户知道要申请，却不知道
      // 填进哪个名字（ClickHouse 要 4 个变量，Redis 要 HOST/PORT）。
      needsKey(item) || needsConfig(item)
        ? h('div', { className: 'dsh-mcp-mcard-vars' },
            needsKey(item) ? h('span', null, t('密钥：{names}', { names: item.envKeys.join(t('、')) })) : null,
            needsConfig(item) ? h('span', null, t('连接：{names}', { names: item.configKeys.join(t('、')) })) : null,
          )
        : null,
      h('div', { className: 'dsh-mcp-mcard-foot' },
        h('span', { className: 'dsh-mcp-mcard-stat' + (needsArgs(item) ? ' err' : '') },
          item.installed
            ? t('已写入{scope}', { scope: isWorkspace ? t('本项目配置') : t('全局配置') })
            : (needsArgs(item)
              ? t('需先填参数')
              : (!item.installed && item.globallyInstalled ? t('全局已装 · 可加一份项目副本') : t('可直接安装')))),
        h('div', { className: 'dsh-mcp-mcard-actions' },
          item.installed
            ? h(Btn, { cls: 'danger sm', disabled: busy, onClick: () => remove(item), children: t('移除') })
            : h(Btn, { cls: 'primary sm', disabled: busy, onClick: () => install([item.id]), children: t('安装') }),
          item.homepage
            ? h('a', {
              className: 'dsh-mcp-btn sm',
              href: item.homepage,
              target: '_blank',
              rel: 'noreferrer',
              title: t('打开官方文档'),
              children: t('文档'),
            })
            : null,
        ),
      ),
    );
  };

  return h('div', { className: 'dsh-mcp-market-view', role: 'region', 'aria-label': t('MCP 发现市场') },
    h('div', { className: 'dsh-mcp-market-toolbar' },
      h('div', { className: 'dsh-mcp-market-head' },
        h('div', { className: 'dsh-mcp-chips', role: 'tablist', 'aria-label': t('按分类浏览') },
          h('button', {
            type: 'button', role: 'tab', 'aria-selected': category === 'all',
            className: 'dsh-mcp-chip' + (category === 'all' ? ' sel' : ''),
            onClick: () => setCategory('all'),
          }, t('全部'), h('span', { className: 'dsh-mcp-chip-count' }, catalog.length)),
          categories.map((key) => h('button', {
            key, type: 'button', role: 'tab', 'aria-selected': category === key,
            className: 'dsh-mcp-chip' + (category === key ? ' sel' : ''),
            onClick: () => setCategory(key),
          }, categoryCounts.get(key).label, h('span', { className: 'dsh-mcp-chip-count' }, categoryCounts.get(key).count))),
        ),
        h('div', { className: 'dsh-mcp-market-tools' },
          h('div', { className: 'dsh-mcp-search' },
            h(Icon, { d: ICONS.search }),
            h('input', {
              type: 'search',
              placeholder: t('搜索服务、用途或提供方…'),
              value: query,
              'aria-label': t('搜索 MCP 服务'),
              onChange: (e) => setQuery(e.target.value),
            }),
          ),
          // 「安装到」：市场模式下**唯一**的作用域入口（已安装模式用药丸，两者写同一份 state）。
          // 原型有这一项，第一版漏了——结果是「装到哪」只在脚注里用一行小字说，
          // 而用户真正需要的是在按「安装」之前能改它。
          h('div', { className: 'dsh-mcp-market-scope' },
            h('span', null, t('安装到')),
            h(Select, {
              value: scopeKey ?? scope,
              'aria-label': t('安装到哪个作用域'),
              options: scopeOptions.map((option) => ({ value: option.key, label: option.label, title: option.title })),
              onChange: (e) => onScope(e.target.value),
            }),
          ),
        ),
      ),
    ),
    // 目录说明：装到哪里是这一屏最要紧的事实（写错作用域等于装了个用不上的服务）。
    h('div', { className: 'dsh-mcp-market-section' },
      h('b', null, t('内置 MCP 目录')),
      h('span', null, loading
        ? t('正在读取目录…')
        : t('{total} 个服务 · 已配置 {installed} 个 · 装入{scope}', { total: catalog.length, installed: installedCount, scope: isWorkspace ? t('本项目 {name}', { name: scopeName }) : t('全局配置') })),
    ),
    h('div', { className: 'dsh-mcp-market-filters' },
      h('div', { className: 'dsh-mcp-market-sort' }, t('排序'),
        h(Select, {
          value: sort,
          'aria-label': t('排序方式'),
          options: [
            { value: 'default', label: t('默认') },
            { value: 'installed', label: t('未配置优先') },
            { value: 'name', label: t('名称') },
          ],
          onChange: (e) => setSort(e.target.value),
        }),
      ),
      h('label', null,
        h('input', { type: 'checkbox', checked: onlyKeyless, onChange: (e) => setOnlyKeyless(e.target.checked) }),
        t('只要免密钥'),
      ),
      h('span', null, t('显示 {visible} / {total}', { visible: visible.length, total: catalog.length })),
    ),
    h('div', { className: 'dsh-mcp-grid' },
      error
        ? h(Notice, {
          tone: 'err', icon: 'warn', title: error.title, children: error.message,
          actions: [h(Btn, { key: 'retry', cls: 'sm', disabled: loading || busy, onClick: loadCatalog, children: loading ? t('重试中…') : t('重试') })],
        })
        : null,
      !error && !loading && !visible.length
        ? h('div', { className: 'dsh-mcp-market-empty' }, catalog.length ? t('没有匹配的服务，换个关键词或分类试试') : t('目录是空的'))
        : null,
      visible.map(cardOf),
    ),
    h('div', { className: 'dsh-skills-note' },
      h('b', null, t('收录 ≠ 背书。')),
      t('内置目录只保证「命令与协议形态已核对」，不审查服务端行为。装上之前请确认来源可信——尤其是需要密钥或连接信息的那些。'),
    ),
  );
};

const sourceImportNames = (row) => (row.entries || []).filter((entry) => !entry.error).map((entry) => entry.name);
// 只在界面上提示「这条来源带了会被掩码的字段」。具体值一律留在 Host：Host 只给字段名。
const sourceMaskedFields = (row) => [...new Set((row.entries || []).flatMap((entry) => entry.maskedFields || []))];
// 环境变量名不算秘密（值才是），但缺值会让导入后的那个位置变成空字符串，得先说。
const sourceMissingEnv = (row) => [...new Set((row.entries || []).flatMap((entry) => entry.missingEnv || []))];

const JsonImportModal = ({ open, onClose, call, busy, setBusy, onImported, scope, scopeName }) => {
  const isWorkspace = scope !== 'global' && scope !== undefined;
  const [text, setText] = useState('');
  const [mode, setMode] = useState('merge');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [sources, setSources] = useState([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState('');
  const [source, setSource] = useState(null);
  const [sourcePreview, setSourcePreview] = useState(null);
  const clearSource = () => { setSource(null); setSourcePreview(null); };
  // 项目标签同时决定「扫哪些项目级来源」与「写到哪个项目」，与粘贴路径的分工一致。
  // 注意：这个对象每次渲染都是新的，**不能**进 useCallback 的依赖——那会让 loadSources
  // 每渲染换一次身份、扫描无限重跑。loadSources 里按 isWorkspace/scope 原值重建一份。
  const scopePayload = isWorkspace ? { wsPath: scope } : {};
  const loadSources = useCallback(async () => {
    setSourcesLoading(true); setSourcesError('');
    try {
      const res = await call('scanImportSources', isWorkspace ? { wsPath: scope } : {});
      if (!res?.ok) throw new Error(res?.error || t('读取本机客户端配置失败'));
      setSources(res.sources || []);
    } catch (e) { setSourcesError(String(e?.message || e)); }
    finally { setSourcesLoading(false); }
  }, [call, isWorkspace, scope]);
  useEffect(() => { if (open) { setPreview(null); setError(''); } }, [open]);
  useEffect(() => {
    if (!open) { setSources([]); setSourcesError(''); clearSource(); return; }
    loadSources();
  }, [open, loadSources]);
  if (!open) return null;
  // 选中来源后，来源导入优先于粘贴内容：两者不会同时在生效状态。
  const pickSource = async (row) => {
    const names = sourceImportNames(row);
    if (row.error || !names.length) { setError(row.error || t('这条配置里没有可导入的 MCP')); return; }
    setBusy(true); setError(''); setPreview(null); clearSource();
    try {
      const res = await call('previewImportSource', { sourceId: row.sourceId, scope: row.scope, names, ...scopePayload });
      if (!res?.ok) throw new Error(res?.error || t('预览失败'));
      setSource(row); setSourcePreview(res);
    } catch (e) { setError(String(e?.message || e)); }
    finally { setBusy(false); }
  };
  const runPreview = async () => {
    setBusy(true); setError(''); clearSource();
    try {
      const res = isWorkspace
        ? await call('previewWorkspaceImport', { wsPath: scope, json: text, mode })
        : await call('previewImport', { json: text, mode });
      if (!res?.ok) throw new Error(res?.error || t('JSON 解析失败'));
      setPreview(res);
    } catch (e) { setError(String(e?.message || e)); }
    finally { setBusy(false); }
  };
  // 两条导入流程（粘贴 / 本机来源）只有「确认文案」与「调哪个 RPC」不同：把
  // 确认 → busy → RPC → 报错或收尾的骨架收在一处，避免两处各写一遍、改一处漏一处。
  const submitImport = async (confirmMessage, run) => {
    if (confirmMessage && !confirm(confirmMessage)) return;
    setBusy(true); setError('');
    try {
      const res = await run();
      if (!res?.ok) throw new Error(res?.error || t('导入失败'));
      onImported(res);
      onClose();
    } catch (e) { setError(String(e?.message || e)); }
    finally { setBusy(false); }
  };
  const replaceWarning = t('替换会删除{scope}', { scope: isWorkspace ? t('该项目') : t('当前 Web profile') });
  const applyImport = async () => {
    if (!preview) return runPreview();
    // 同名冲突不再让整批失败：Host 会跳过那几条并在预览的提示里写明，用户按需处理。
    return submitImport(
      mode === 'replace' ? t('{warning}中未出现在 JSON 里的 MCP。确认继续？', { warning: replaceWarning }) : '',
      () => (isWorkspace
        ? call('importWorkspaceJson', { wsPath: scope, json: text, mode })
        : call('importJson', { json: text, mode })),
    );
  };
  const applySourceImport = async () => {
    if (!source || !sourcePreview) return;
    return submitImport(
      mode === 'replace' ? t('{warning}中未出现在这份来源里的 MCP。确认继续？', { warning: replaceWarning }) : '',
      // 送出的是来源标识 + 条目名 + 预览时的内容指纹；路径与凭据都留在 Host 重算。
      () => call('importSource', {
        sourceId: source.sourceId,
        scope: source.scope,
        names: sourceImportNames(source),
        mode,
        contentHash: sourcePreview.contentHash,
        ...scopePayload,
      }),
    );
  };
  const activePreview = sourcePreview?.preview || preview;
  const summary = activePreview ? [
    t('新增：{names}', { names: activePreview.added?.join(', ') || t('无') }),
    t('更新：{names}', { names: activePreview.updated?.join(', ') || t('无') }),
    mode === 'replace' ? t('移除：{names}', { names: activePreview.removed?.join(', ') || t('无') }) : null,
    // 被跳过的同名条目（其他配置层占用、或来源里重名）由 Host 放进 warnings，这里只渲染一处，
    // 免得同一件事既显示"冲突"又显示"提示"。
    ...(activePreview.warnings || []).map((warning) => t('提示：{warning}', { warning })),
  ].filter(Boolean).join('\n') : '';
  // 来源列表已按当前层过滤（Host 侧保证）：全局标签只有全局来源，项目标签只有该项目的来源，
  // 所以行上不需要「（项目）」后缀，也不再需要用户自己判断「这一行会导到哪儿去」。
  const layerLabel = isWorkspace ? t('项目级') : t('全局');
  const layerHint = isWorkspace
    ? t('没检测到这个项目的项目级 MCP 配置（.mcp.json / .codex/config.toml / .pi/mcp.json / opencode.json 等），可在下面手动粘贴')
    : t('没检测到本机客户端的全局 MCP 配置（~/.claude.json / ~/.codex/config.toml / ~/.config/opencode/opencode.json 等），可在下面手动粘贴');
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose() },
    h(Dialog, { label: t('导入 MCP'), onClose },
      h('h3', null, t('导入 MCP{scope}', { scope: isWorkspace && scopeName ? t('（{name}）', { name: scopeName }) : '' })),
      h('div', { className: 'dsh-mcp-field dsh-mcp-source-box' },
        h('label', null, t('从本机客户端导入{layer}配置（只读，不修改它们的文件）', { layer: layerLabel })),
        sourcesLoading ? h('div', { className: 'dsh-mcp-source-detail' }, t('正在扫描本机客户端配置…')) : null,
        sourcesError ? h('div', { className: 'dsh-mcp-d-err' }, sourcesError) : null,
        !sourcesLoading && !sourcesError && !sources.length
          ? h('div', { className: 'dsh-mcp-source-detail' }, layerHint)
          : null,
        sources.length ? h('div', { className: 'dsh-mcp-source-list' }, sources.map((row) => {
          const names = sourceImportNames(row);
          const masked = sourceMaskedFields(row);
          const missingEnv = sourceMissingEnv(row);
          const detail = row.error || (names.length ? t('{count} 个 MCP：{names}', { count: names.length, names: names.join(', ') }) : t('没有可导入的 MCP'));
          return h('button', {
            key: row.key,
            type: 'button',
            className: 'dsh-mcp-source-row' + (source?.key === row.key ? ' sel' : ''),
            disabled: busy || !!row.error || !names.length,
            title: row.displayPath,
            onClick: () => pickSource(row),
          },
            h('span', { className: 'dsh-mcp-source-head' },
              h('span', { className: 'dsh-mcp-source-name' }, row.label),
              h('code', { className: 'dsh-mcp-source-path' }, row.displayPath),
            ),
            h('span', { className: 'dsh-mcp-source-detail' }, detail),
            masked.length ? h('span', { className: 'dsh-mcp-source-note' }, t('含需掩码字段：{names}（导入后在详情页可用眼睛查看）', { names: masked.join(t('、')) })) : null,
            missingEnv.length ? h('span', { className: 'dsh-mcp-source-warn' }, t('环境变量未设置：{names}（导入后该处会得到空值）', { names: missingEnv.join(t('、')) })) : null,
            row.warnings?.length ? h('span', { className: 'dsh-mcp-source-warn' }, t('{count} 条提示，导入时逐条列出', { count: row.warnings.length })) : null,
          );
        })) : null,
      ),
      h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('或粘贴 JSON：支持 Claude/Cursor/Cline/Roo 的 mcpServers、VS Code 的 servers，以及单个 MCP 对象')),
        h('textarea', { className: 'dsh-mcp-import-json', value: text, onChange: (e) => { setText(e.target.value); setPreview(null); clearSource(); }, placeholder: '{\n  "mcpServers": {\n    "example": { "command": "npx", "args": ["-y", "example-mcp"] }\n  }\n}' }),
      ),
      h('div', { className: 'dsh-mcp-radio-row' },
        h('label', { className: mode === 'merge' ? 'sel' : '' }, h('input', { type: 'radio', checked: mode === 'merge', onChange: () => { setMode('merge'); setPreview(null); } }), t('合并（同名更新）')),
        h('label', { className: mode === 'replace' ? 'sel' : '' }, h('input', { type: 'radio', checked: mode === 'replace', onChange: () => { setMode('replace'); setPreview(null); } }), isWorkspace ? t('替换该项目') : t('替换当前 Profile')),
      ),
      summary ? h('div', { className: 'dsh-mcp-card dsh-mcp-import-preview' }, summary) : null,
      error ? h('div', { className: 'dsh-mcp-d-err' }, error) : null,
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: onClose, children: t('取消') }),
        source ? h(Btn, { onClick: () => { clearSource(); setError(''); }, disabled: busy, children: t('取消选择来源') }) : null,
        source
          ? h(Btn, { cls: 'primary', onClick: applySourceImport, disabled: busy || !sourcePreview, children: busy ? t('导入中…') : t('确认从来源导入') })
          : h(Btn, { onClick: runPreview, disabled: busy || !text.trim(), children: busy ? t('解析中…') : t('预览') }),
        source ? null : h(Btn, { cls: 'primary', onClick: applyImport, disabled: busy || !text.trim(), children: preview ? t('确认导入') : t('解析并预览') }),
      ),
    ),
  );
};

// ── 导出项目配置 ─────────────────────────────────────────────────────────
// 只读快照，写入目标不在这里发生：拿到 JSON 的用户可以自己决定放进哪个工作区、或备份起来。
// 与「复制到…」的分工：这个功能把配置**给你**（可跨机器、可分享、可存档），凭据因此会经过浏览器；
// 同机搬运不需要这一点，用复制即可（那条路凭据不出 Host）。
const WorkspaceExportModal = ({ open, onClose, call, scope, scopeName }) => {  const [state, setState] = useState({ phase: 'loading' });
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setState({ phase: 'loading' });
    setNote('');
    (async () => {
      try {
        // 两个数据源、同一个形状：项目层读 <工作区>/.dsh/mcp.json，全局层读 profile patch 里的
        // managed 条目。客户端只需要知道"问哪个方法"，其余字段（count/excluded/json）含义一致。
        const res = scope === 'global'
          ? await call('exportGlobalJson')
          : await call('exportWorkspaceJson', { wsPath: scope });
        if (cancelled) return;
        if (!res?.ok) throw new Error(res?.error || t('导出失败'));
        setState({ phase: 'ready', data: res });
      } catch (e) {
        if (!cancelled) setState({ phase: 'error', error: String(e?.message || e) });
      }
    })();
    return () => { cancelled = true; };
  }, [open, call, scope]);
  if (!open) return null;
  const data = state.phase === 'ready' ? state.data : null;
  // excluded 可能缺席（HMR 期间新旧代次短暂重叠）：只读它自己的字段，不让一次 undefined
  // 把整个面板打崩——面板崩了用户连重载都点不到。
  const excluded = data && Array.isArray(data.excluded) ? data.excluded : [];
  const json = data ? data.json : '';
  const download = () => {
    const filename = exportFileName(data.name);
    try {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setNote(t('已开始下载 {filename}', { filename }));
    } catch (e) {
      setNote(t('下载失败：{error}（可改用「复制 JSON」）', { error: String(e?.message || e) }));
    }
  };
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose() },
    h(Dialog, { label: t('导出项目 MCP'), onClose },
      h('h3', null, scope === 'global'
        ? t('导出全局 MCP')
        : t('导出项目 MCP{scope}', { scope: scopeName ? t('（{name}）', { name: scopeName }) : '' })),
      state.phase === 'loading' ? h('div', { className: 'dsh-mcp-source-detail' }, t('正在读取项目配置…')) : null,
      state.phase === 'error' ? h('div', { className: 'dsh-mcp-d-err' }, state.error) : null,
      data ? h(React2.Fragment, null,
        h('div', { className: 'dsh-mcp-field' },
          h('label', null, t('共 {count} 个 MCP{suffix}', { count: data.count, suffix: excluded.length ? t('，含 exclude（{names}）', { names: excluded.join(t('、')) }) : '' })),
          h('textarea', { className: 'dsh-mcp-import-json', readOnly: true, value: json, onFocus: (e) => e.target.select() }),
        ),
        h('div', { className: 'dsh-mcp-log warn' }, scope === 'global'
          // ⚠️ 全局层的警告**不能**照抄项目层：patch 里存的是**求值后**的实际值
          // （toMcpClientConfig 用 evaluateEnvExpression），所以面板添加过的 env/header 在这里
          // 已经是明文，导出只能如实给出；而手写的 `!!js process.env.X` 仍会被转回 `${X}`。
          // 两条路混在同一份文件里，所以文案必须把这两种情况都说出来。
          ? t('这是全局层的完整配置。⚠️ 字面写入的凭据会原样出现在这里，请按密钥对待。!!js 表达式保留源码；展示和导出不会把它求值为实际值。')
          : t('这是完整配置：字面写死的凭据（URL 里的 token、字面 header / env 值）会原样出现在这里，请按密钥对待。用 ${VAR} 引用的位置保持引用写法，不会被解析成明文。')),
        h('div', { className: 'dsh-mcp-source-detail' }, scope === 'global'
          ? t('格式与 .dsh/mcp.json 一致：可以放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴到全局层就是同名更新）。全局层没有 exclude（那是项目屏蔽全局 MCP 的字段）。')
          : t('格式与 .dsh/mcp.json 一致：可以直接放进目标工作区的 .dsh/mcp.json，或用「导入 MCP」粘贴回来（粘贴只读取 mcpServers，exclude 需要手动设）。')),
      ) : null,
      note ? h('div', { className: 'dsh-mcp-source-detail' }, note) : null,
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: onClose, children: t('关闭') }),
        data ? h(Btn, { onClick: () => copyText(json).then((ok) => setNote(ok ? t('已复制 JSON 到剪贴板') : t('复制失败，请手动全选复制'))), children: t('复制 JSON') }) : null,
        data ? h(Btn, { cls: 'primary', onClick: download, children: t('下载文件') }) : null,
      ),
    ),
  );
};

// ── 工具加载页 ───────────────────────────────────────────────────────────
//
// 这一页只有一个问题：**每个工具下一轮要不要占上下文**。它由三层配置决定（见
// lib/tool-loading-policy.js）：整体方案 mode、服务器组 groups、逐工具 tools。
// 页面按**使用路径**组织，不按“配置的存储位置”组织：
//
//   ① 内置按用途分类（文件 / 命令与终端 / 网络 / …）排在最前：MCP 的整台默认在 MCP 页的
//      芯片上管，来工具页通常是给内置工具做逐工具配置；
//   ② 服务器组（MCP）排第二：组头**只读**显示「整台默认」，写入口在 MCP 页；行里处理逐工具例外；
//   ③ 本插件实际注册的工具单列“工具箱插件”；
//   ④ 名单外的插件工具单列。宿主没有通用 provenance 接口，无法可靠区分新内置与第三方，不猜；
//   ⑤ 受保护项（实际搜索入口 / run_code）：只读，不进可设置列表。
//
// 面板是**全局 + 项目**两种作用域：项目的覆盖写在 .dsh/mcp.json 的 toolLoading，
// 与全局同形；行里的「跟随全局」在项目里表示删掉项目键，回落到全局。
//
// ⚠️ 表里存**中文原文**（= EN_DICT 的键），翻译发生在渲染点 t(field.label)：在这里写 t()
// 会把语言冻在 bundle 加载那一刻（i18n 用例里那组真机缺陷就是它）。

/**
 * 目录上限开关打开时的**建议起点**，不是默认值：默认完全不限制（服务端
 * `DEFAULTS.maxCatalogChars = undefined`）。12,500 有实测依据——456 个延迟工具只列名字约
 * 11,690 字符，等于"花今天的钱"。它同时是输入框的 placeholder，两者必须是同一个数。
 */
const CATALOG_CHARS_SUGGESTION = 12500

/** 逐工具三态。`inherit` 用**删掉覆盖键**表达（与配置模型一致，不发明第三取值）。 */
const TOOL_POLICY_CHOICES = [
  { id: 'inherit' },
  { id: 'resident', label: '常驻' },
  { id: 'deferred', label: '按需' },
]

/** 面板侧的成员索引：与宿主 `groupMembershipOf` 同一条规则（先出现者胜）。 */
const groupMembershipOf = (groups) => {
  const membership = new Map()
  for (const [name, entry] of Object.entries(groups || {})) {
    for (const tool of entry?.tools ?? []) if (!membership.has(tool)) membership.set(tool, name)
  }
  return membership
}

/** 分组草稿的等价比：键顺序也算（顺序即显示顺序）。 */
const sameGroups = (left, right) => JSON.stringify(left || {}) === JSON.stringify(right || {})

/** 把工具从所有组里摘掉，再放进目标组（移动语义）。返回新对象，不改入参。 */
const moveToolsIntoGroup = (groups, target, toolNames) => {
  const moving = new Set(toolNames)
  const next = {}
  for (const [name, entry] of Object.entries(groups || {})) {
    next[name] = { ...entry, tools: (entry.tools || []).filter((tool) => !moving.has(tool)) }
  }
  if (target === null) return next
  next[target] = { ...(next[target] || {}), tools: [...(next[target]?.tools || []), ...toolNames] }
  return next
}

/** 组策略缺席时行内要跟的那一层：宿主已经把 `inheritedPolicy` 算成"去掉逐工具覆盖后的值"，
 *  所以有组策略时它必然是组值；这里只决定文案说的是"跟谁"。 */
const followSourceOf = (row, groupName, groups) => {
  if (groupName && groups?.[groupName]?.policy) return { key: 'group', name: groupName }
  return { key: row.kind === 'mcp' ? 'server' : 'host' }
}

// 整体方案（mode）**没有 UI**：它只由配置文件/部署决定，页面只在被它压住时给横幅。
// 两个写入口保持清晰：MCP 页芯片 → 整台默认（groups）；工具页每行 → 逐工具（tools）。

/**
 * 已知宿主内置工具的唯一展示表：按用途排列，一项同时给出原名与中文短名。
 *
 * 名单只收有发行证据的第一方工具名（deepseek-harness 的发行标签 `docs/tool-catalog.md`、
 * 其 Package Map 的发行别名，以及按包名定位的目录外注册点）。证据与生成快照见
 * `test/fixtures/host-tool-names.json` 与 `test/builtin-tools-sync.test.mjs`；短名表只是
 * 展示层，不参与工具身份、来源、权限或延迟策略判断——同名第三方工具仍可能落到这些标签上，
 * 实际来源以当前部署为准。
 *
 * 覆盖范围是宿主安装准入范围（`peerDependencies` 的 `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1`）：同一个名字在不同
 * 代宿主上可能"有→没有→改叫别的"（例：`cordis_inspect_list` / `cordis_inspect_query` 在
 * 0.2.2 与 0.3.0-rc.1 是两个工具，更晚的 0.3 才并成 `cordis_inspect`），而本插件同时服务
 * 多代宿主。所以这里**只增不删**：老名字留着，新名字加上，直到窗口下限抬过它存在的最后一版。
 *
 * 人员只维护这一张表：`BUILTIN_LABELS`、`BUILTIN_CATEGORY`、分类标签与顺序都由它派生，
 * 原始条目里的重复工具名/空短名会在加载期直接报错，避免静默落到「其他内置」。
 */
const BUILTIN_TOOL_GROUPS = [
  {
    id: 'files',
    label: '文件',
    tools: [
      ['working_directory', '切换工作目录'],
      ['read', '读取文件'],
      ['write', '写入文件'],
      ['edit', '编辑文件'],
      ['read_image', '查看图片'],
      ['apply_patch', '应用补丁'],
      ['str_replace_editor', '结构化编辑'],
      ['glob', '查找文件'],
      ['grep', '搜索文件内容'],
      // 文件：office kit（旧名 dsh-tool-office 与 0.3 的 document 工具并存于窗口内）
      ['office_convert', '转换文档'],
      ['office_recalculate', '重算表格'],
      ['office_render', '渲染文档'],
      ['document_render', '渲染文档'],
      ['document_convert', '转换文档'],
      ['document_recalculate', '重算表格'],
    ],
  },
  {
    id: 'shell',
    label: '命令与终端',
    tools: [
      ['bash', '运行命令'],
      ['pwsh', '运行命令'],
      ['terminal_open', '打开终端'],
      ['terminal_send', '向终端发送'],
      ['terminal_read', '读取终端'],
      ['terminal_signal', '发送终端信号'],
      ['terminal_close', '关闭终端'],
      ['terminal_list', '列出终端'],
      ['user_terminal_list', '列出用户终端'],
      ['user_terminal_read', '读取用户终端'],
    ],
  },
  {
    id: 'desktop',
    label: '桌面操作',
    tools: [
      ['cua', '操作桌面'],
      ['cua_run_code', '运行桌面脚本'],
    ],
  },
  {
    id: 'web',
    label: '网络',
    tools: [
      ['web_search', '网页搜索'],
      ['web_fetch', '抓取网页'],
      ['stagehand_act', '浏览器操作'],
      ['stagehand_extract', '提取网页数据'],
      ['stagehand_navigate', '打开网页'],
      ['stagehand_observe', '观察页面'],
      ['stagehand_screenshot', '网页截图'],
      ['stagehand_tabs', '管理标签页'],
    ],
  },
  {
    id: 'mcp-resources',
    label: 'MCP 资源',
    tools: [
      ['list_mcp_resources', '列出 MCP 资源'],
      ['list_mcp_resource_templates', '列出资源模板'],
      ['read_mcp_resource', '读取 MCP 资源'],
    ],
  },
  {
    id: 'tasks',
    label: '任务与后台',
    tools: [
      ['todo_write', '待办清单'],
      ['get_goal', '查看当前目标'],
      ['create_goal', '创建持续目标'],
      ['update_goal', '更新目标'],
      ['exit_plan_mode', '退出计划模式'],
      ['job_list', '列出后台任务'],
      ['job_output', '读取任务输出'],
      ['job_kill', '停止后台任务'],
      ['timeline_tree', '创建或选择任务树'],
      ['timeline_tasks', '更新任务'],
      ['timeline_pull', '查看待处理任务'],
      ['timeline_read', '读取计划与报告'],
      ['timeline_reply', '回复任务讨论'],
    ],
  },
  {
    id: 'agents',
    label: '子代理与团队',
    tools: [
      ['subagent', '委派子任务'],
      ['subagent_fork', '带上下文委派'],
      ['list_subagent_models', '列出子代理模型'],
      ['send_message', '给子代理发消息'],
      ['list_agents', '列出子代理'],
      ['interrupt_agent', '中断子代理'],
      ['wait_agent', '等待子代理'],
      ['workflow', '编排多代理'],
      ['team_task_create', '创建团队任务'],
      ['team_task_get', '查看团队任务'],
      ['team_task_list', '列出团队任务'],
      ['team_task_update', '更新团队任务'],
      ['subagent_oar', '按别名委派'],
    ],
  },
  {
    id: 'messages',
    label: '消息',
    tools: [
      ['session_send_message', '发送会话消息'],
      ['im_history', '查看聊天记录'],
      ['im_members', '查看成员'],
      ['im_read', '读取消息'],
      ['im_read_file', '读取消息文件'],
      ['im_read_image', '查看消息图片'],
      ['im_reply', '回复消息'],
      ['im_send', '发送消息'],
      ['im_send_file', '发送文件'],
    ],
  },
  {
    id: 'interaction',
    label: '技能与交互',
    tools: [
      ['skill', '加载技能'],
      ['ask_user_question', '向用户提问'],
      ['present', '交付文件'],
      ['propose_action', '提议操作'],
    ],
  },
  {
    id: 'schedule',
    label: '定时',
    tools: [
      ['schedule_create', '创建定时任务'],
      ['schedule_list', '列出定时任务'],
      ['schedule_view', '查看定时任务'],
      ['schedule_edit', '编辑定时任务'],
    ],
  },
  {
    id: 'code',
    label: '代码与工作区',
    tools: [
      ['lsp', '代码导航'],
      ['create_worktree', '创建工作树'],
      ['enter_worktree', '进入工作树'],
      ['exit_worktree', '退出工作树'],
      ['load_workspace_dependencies', '加载工作区依赖'],
      ['list_workspace', '列出工作区'],
    ],
  },
  {
    id: 'host',
    label: '宿主与插件',
    tools: [
      ['plugin_manager', '管理插件'],
      ['plugin_market', '插件市场'],
      ['cordis_inspect_list', '列出 Cordis 条目'],
      ['cordis_inspect_query', '查询 Cordis 条目'],
      ['cordis_inspect', '检查 Cordis 接口'],
      ['change_host', '切换执行主机'],
      ['list_host', '列出执行主机'],
    ],
  },
  {
    id: 'misc',
    label: '其他内置',
    tools: [
      ['run_code', '运行代码'],
      ['list_session', '列出会话'],
      ['session_search', '搜索会话'],
      ['session_trace', '追踪会话'],
      ['session_event_read', '读取会话事件'],
      ['session_event_search', '搜索会话事件'],
      ['session_event_trace', '追踪会话事件'],
      ['ralph', '循环任务'],
    ],
  },
]

const buildBuiltinToolTables = (groups) => {
  const labels = {}
  const category = {}
  const seenGroups = new Set()
  for (const group of groups) {
    if (!group || typeof group.id !== 'string' || group.id === '' || seenGroups.has(group.id)) {
      throw new Error(`重复或无效的内置工具分类 id：${String(group?.id)}`)
    }
    if (typeof group.label !== 'string' || group.label === '') throw new Error(`内置工具分类 ${group.id} 缺少标签`)
    seenGroups.add(group.id)
    if (!Array.isArray(group.tools)) throw new Error(`内置工具分类 ${group.id} 缺少工具列表`)
    for (const entry of group.tools) {
      const [name, label] = Array.isArray(entry) ? entry : []
      if (typeof name !== 'string' || name === '') throw new Error(`内置工具分类 ${group.id} 存在空工具名`)
      if (typeof label !== 'string' || label === '') throw new Error(`内置工具 ${name} 缺少中文短名`)
      if (Object.hasOwn(labels, name)) throw new Error(`内置工具名重复：${name}`)
      labels[name] = label
      category[name] = group.id
    }
  }
  return {
    labels,
    category,
    categoryLabels: Object.fromEntries(groups.map((group) => [group.id, group.label])),
    categoryOrder: groups.map((group) => group.id),
  }
}

const {
  labels: BUILTIN_LABELS,
  category: BUILTIN_CATEGORY,
  categoryLabels: BUILTIN_CATEGORY_LABELS,
  categoryOrder: BUILTIN_CATEGORY_ORDER,
} = buildBuiltinToolTables(BUILTIN_TOOL_GROUPS)

const builtinLabel = (row) => (row.kind === 'builtin' && Object.hasOwn(BUILTIN_LABELS, row.name))
  ? BUILTIN_LABELS[row.name] : ''
const originalToolLabel = (row) => (row.source === 'toolbox' && typeof row.displayName === 'string' && row.displayName !== '')
  ? row.displayName : builtinLabel(row)
const toolLabel = (row) => originalToolLabel(row) === '' ? row.name : t(originalToolLabel(row))
// Search both the active translation and the original alias; tool identifiers
// and third-party descriptions are always searched without modification.
const toolMatchesText = (row, needle) => !needle || [row.name, toolLabel(row),
  originalToolLabel(row),
  row.description || ''].join(' ').toLowerCase().includes(needle)

/** 顶层分区：内置 / 工具箱 / MCP / 其他。类型筛选就是按它过滤。
 *
 * 顺序是**使用路径**，不是数据量：MCP 的整台默认在 MCP 页的芯片上管，来工具页主要是给内置工具
 * 做逐工具配置；MCP 服务器组留在后面（只用来处理某台服务器的逐工具例外）。
 */
const TOOL_SECTION_ORDER = ['builtin', 'toolbox', 'mcp', 'other']
const sectionLabel = (section) => (section === 'mcp'
  ? t('MCP 服务器')
  : section === 'builtin' ? t('内置工具（按用途）')
    : section === 'toolbox' ? t('工具箱插件') : t('其他插件与未识别'))

/**
 * 按“用户会去哪儿找”分组：MCP 按服务器、其余合成一组、归属有歧义的 MCP 单列。
 *
 * 不按 kind 只分两类：`kind` 只有 mcp/builtin 两值，而 builtin 里还可能混着宿主内置与第三方
 * 工具。本插件实际拥有的工具由宿主按注册身份显式标记；其余没有通用 provenance 证据，仍不猜。
 *
 * 排序用 **code-unit** 而不是 localeCompare：排序结果必须与面板外的日志/配置对得上，
 * 而 localeCompare 依赖 ICU 与区域，同一份数据在不同机器上会给出不同顺序。
 */
const toolGroups = (rows) => {
  const map = new Map()
  for (const row of rows) {
    let key
    let section
    let owner = null
    let category = null
    let label = null
    if (row.kind === 'mcp') {
      key = row.owner ? 'mcp:' + row.owner : 'mcp:'
      section = 'mcp'
      owner = row.owner || null
    } else if (row.source === 'toolbox' && row.displayName) {
      key = 'toolbox'
      section = 'toolbox'
      label = '本插件'
    } else if (Object.hasOwn(BUILTIN_LABELS, row.name)) {
      category = BUILTIN_CATEGORY[row.name]
      if (category === undefined) throw new Error('已知内置工具缺少分类：' + row.name)
      key = 'builtin:' + category
      section = 'builtin'
      label = BUILTIN_CATEGORY_LABELS[category]
    } else {
      key = 'plugin'
      section = 'other'
    }
    let group = map.get(key)
    if (group === undefined) {
      group = { key, section, owner, category, label, rows: [] }
      map.set(key, group)
    }
    group.rows.push(row)
  }
  for (const group of map.values()) {
    group.rows.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  }
  return [...map.values()].sort((left, right) => {
    const bySection = TOOL_SECTION_ORDER.indexOf(left.section) - TOOL_SECTION_ORDER.indexOf(right.section)
    if (bySection !== 0) return bySection
    if (left.section === 'builtin') {
      return BUILTIN_CATEGORY_ORDER.indexOf(left.category) - BUILTIN_CATEGORY_ORDER.indexOf(right.category)
    }
    if (left.section === 'mcp') {
      // 归属不明的 MCP 工具放**最后**：它不是一个服务器，放在第一行会把正常的服务器组挤下去。
      const byOwned = (left.owner ? 0 : 1) - (right.owner ? 0 : 1)
      if (byOwned !== 0) return byOwned
      const a = left.owner || ''
      const b = right.owner || ''
      return a < b ? -1 : a > b ? 1 : 0
    }
    return 0
  })
}

const groupLabel = (group) => (group.section === 'mcp'
  ? (group.owner || t('未归属'))
  : group.section === 'other' ? t('未分组') : t(group.label))

/** 组的“跟随值”：没有组级键时模型实际会用的值。服务端下发；老宿主按方案兜底。 */
const groupInherited = (loaded, owner) => {
  if (owner === null) return 'resident' // 非 MCP（内置/插件）不受 mode=recommended 影响
  const state = (loaded?.groups || []).find((group) => group.owner === owner)
  if (state?.inherited === 'deferred' || state?.inherited === 'resident') return state.inherited
  return loaded?.policy?.mode === 'recommended' ? 'deferred' : 'resident'
}

/**
 * 一个工具 = 一行：宿主原名（等宽）+ 中文短名 + 三态。
 *
 * 名字必须是宿主原名：`working_directory`、`job_output` 是可搜索、可与日志/文档对上号的
 * 唯一标识；换成中文标题后，用户在别处看到英文名就找不到对应行。
 * “继承项”必须写清**跟谁**、**当前是什么**：只写“跟随”，用户既不知道上一层是谁，也不知道
 * 选它会发生什么。服务器行写「跟随服务器」，内置工具写「宿主默认」，项目里的覆盖写「跟随全局」。
 */
const toolLoadingRow = (row, draft, saved, onChange, { saving, inherited, followLabel, checked = false, onToggle = null }) => {
  const alias = originalToolLabel(row) === '' ? '' : toolLabel(row)
  const explicit = Object.hasOwn(draft, row.name)
  const policy = explicit ? draft[row.name] : (row.policy || 'resident')
  const savedExplicit = Object.hasOwn(saved || {}, row.name)
  const changed = explicit !== savedExplicit || (explicit && draft[row.name] !== saved[row.name])
  const inheritedText = inherited === 'deferred' ? t('按需') : t('常驻')
  // “跟随”必须说清**跟谁**、**当前是什么**：只写“跟随”，用户既不知道上一层是谁，也不知道
  // 选它会发生什么。服务器行跟服务器默认，内置工具跟宿主默认，项目里的覆盖跟全局。
  const inheritLabel = t('{source}（{value}）', { source: followLabel, value: inheritedText })
  return h('div', { className: 'dsh-mcp-tool-row' + (changed ? ' is-changed' : '') + (explicit ? ' is-overridden' : '') + (checked ? ' is-selected' : ''), key: row.name },
    // 一行两列：名字/说明在左，三态在右。三态不另起一行——那会让 700 多行时每张卡多占
    // 一整行，而“这行是什么工具”和“它怎么加载”本就是同一眼的判断。
    h('div', { className: 'dsh-mcp-tool-head' },
      onToggle ? h('input', {
        type: 'checkbox',
        className: 'dsh-mcp-tool-check',
        checked,
        disabled: saving,
        'aria-label': t('选择 {name}', { name: alias || row.name }),
        onClick: (e) => e.stopPropagation(),
        onChange: () => onToggle(row.name),
      }) : null,
      h('div', { className: 'dsh-mcp-tool-info' },
        h('span', { className: 'dsh-mcp-tool-name', title: row.name }, row.name),
        alias ? h('span', { className: 'dsh-mcp-tool-alias' }, alias) : null,
        explicit ? h('span', { className: 'dsh-mcp-tool-override', title: t('不跟随上一级设置') }, t('单独设置')) : null,
        row.description ? h(HintMarker, { text: row.description }) : null,
      ),
      h('span', { className: 'dsh-mcp-tool-pick', role: 'group', 'aria-label': (alias || row.name) + ' · ' + t('加载方式') },
        ...TOOL_POLICY_CHOICES.map((choice) => h('button', {
          key: choice.id,
          type: 'button',
          className: choice.id === 'resident' ? 'is-resident' : choice.id === 'deferred' ? 'is-deferred' : 'is-inherit',
          'aria-pressed': choice.id === 'inherit' ? !explicit : (explicit && policy === choice.id),
          title: choice.id === 'inherit' ? t('不单独设置这个工具：使用上一级的决定（当前：{value}）', { value: inheritedText }) : undefined,
          disabled: saving,
          onClick: () => onChange(row.name, choice.id),
        }, choice.id === 'inherit' ? inheritLabel : t(choice.label))),
      ),
    ),
    // 说明只作辨认线索：一行截断、全文留在 title。决定加载方式不需要读整段 schema 描述，
    // 铺开只会让卡片高低不一（density 用例钉着双列网格，不齐整的双列比单列更乱）。
    row.description ? h('div', { className: 'dsh-mcp-tool-desc', title: row.description }, row.description) : null,
  )
}

/** 搜索参数：与原来的「延迟参数」同一套字段与校验，只是收进了顶部的「搜索设置」。 */
const searchFieldBounds = (field, limits) => {
  const declared = limits?.[field.key] || {}
  return {
    min: declared.min ?? 1,
    ...(declared.max === undefined ? {} : { max: declared.max }),
  }
}
const parseSearchField = (field, rawValue, defaults, limits) => {
  const raw = String(rawValue ?? '').trim()
  if (raw === '') return { omitted: true, value: defaults?.[field.key] }
  const value = Number(raw)
  const bounds = searchFieldBounds(field, limits)
  if (!Number.isSafeInteger(value) || value < bounds.min || (bounds.max !== undefined && value > bounds.max)) {
    return { omitted: false, error: field.error || '搜索参数需要正整数' }
  }
  return { omitted: false, value }
}
const retentionHint = (params, options = {}) => {
  const defaults = options.defaults || {}
  const limits = options.limits || {}
  const extra = parseSearchField(
    SEARCH_PARAM_FIELDS.find((field) => field.key === 'extraProtection'),
    params.extraProtection,
    defaults,
    limits,
  )
  if (extra.error) return { text: extra.error }
  if (extra.value === 0) return { text: '额外保护已关闭。' }
  const maxResults = parseSearchField(
    SEARCH_PARAM_FIELDS.find((field) => field.key === 'maxResults'),
    params.maxResults,
    defaults,
    limits,
  )
  const maxDiscovered = parseSearchField(
    SEARCH_PARAM_FIELDS.find((field) => field.key === 'maxDiscovered'),
    params.maxDiscovered,
    defaults,
    limits,
  )
  if (maxResults.error || maxDiscovered.error || !Number.isSafeInteger(extra.value)) {
    return { text: '设为 0 可关闭额外保护。' }
  }
  return {
    text: '需要时最多保留 {total} 个工具，会多占上下文。设为 0 可关闭额外保护。',
    vars: { total: Math.max(maxResults.value, maxDiscovered.value) + extra.value },
  }
}
const SEARCH_PARAM_FIELDS = [
  { key: 'maxResults', label: '单次返回数', about: '模型搜一次最多拿回几个工具。调小可能漏掉要用的那个，调大每次多占一点上下文。默认 10。' },
  { key: 'maxDiscovered', label: '基础保留', about: '平时保留的已发现工具数量。' },
  { key: 'extraProtection', label: '额外保护', about: retentionHint, error: '额外保护需要 0 到 4 的整数' },
]

const ToolLoadingModal = ({ open, onClose, call, onSaved, inline = false, scopes = null, scope = 'global', onScope = null, focus = null, onFocusConsumed = null }) => {
  const [loaded, setLoaded] = useState(null)
  const [toolDraft, setToolDraft] = useState({})
  const [params, setParams] = useState({})
  const [savedParams, setSavedParams] = useState({})
  const [limitOn, setLimitOn] = useState(false)
  const [error, setError] = useState('')
  const [searchError, setSearchError] = useState('')
  const [searchLoaded, setSearchLoaded] = useState(false)
  const [searchSaved, setSearchSaved] = useState(false)
  const [searchDefaults, setSearchDefaults] = useState({})
  const [searchLimits, setSearchLimits] = useState({})
  // 保存后显示**宿主原话**（`note`）：它区分"已写入并立即生效"与"已写入，重启后生效"。
  const [savedNotice, setSavedNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [toolQuery, setToolQuery] = useState('')
  const [toolFilter, setToolFilter] = useState('all')
  const [toolType, setToolType] = useState('all')
  // 折叠状态：只记用户显式拨过的组；所有组（MCP 与内置分类）默认收起。
  const [openGroups, setOpenGroups] = useState({})
  // 筛选态下用户显式折叠的组。筛选变化时清空——"筛选默认展开、但别抢走折叠权"，
  // 之前这里是 `filtering ? true : …`，于是选了类型筛选后所有组都点不动（实测复现）。
  const [collapsedFiltered, setCollapsedFiltered] = useState({})
  const [focusOwner, setFocusOwner] = useState(null)
  // ── 自定义分组与批量（DESIGN §16/§18）──────────────────────────────────
  // 分组、勾选、撤销全部是**草稿**：与逐工具三态进同一个保存条，唯一的落盘点仍是一次保存。
  const [groupDraft, setGroupDraft] = useState({})
  const [selected, setSelected] = useState({})
  // 只保留最近一次批量前的快照：撤销一步足够，多级撤销会让"放弃修改"变成第三种语义。
  const [lastBulk, setLastBulk] = useState(null)
  // { mode: 'create' | 'save' | 'rename', value, error, target? }
  const [groupPrompt, setGroupPrompt] = useState(null)
  const [groupDelete, setGroupDelete] = useState(null)
  // 段落级折叠：我的分组 / 内置 / MCP / 其他 整段收起（700 工具时不想滚过整段）。
  const [closedSections, setClosedSections] = useState({})
  const sectionOpen = (id) => closedSections[id] !== true
  // 筛选一变就重新展开：否则用户上次折叠的组会一直藏着，看着像"筛选没结果"。
  useEffect(() => { setCollapsedFiltered({}) }, [toolQuery, toolFilter, toolType])
  const inWorkspace = typeof scope === 'string' && scope !== '' && scope !== 'global'
  const readPolicy = () => (inWorkspace ? call('workspaceToolLoading', { wsPath: scope }) : call('toolLoadingSettings'))
  const savePolicy = (policy, customGroups) => (inWorkspace
    ? call('setWorkspaceToolLoading', { wsPath: scope, policy })
    : call('updateToolLoadingSettings', customGroups === undefined ? { policy } : { policy, customGroups }))

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    setLoaded(null)
    setError('')
    setSearchError('')
    setSearchLoaded(false)
    setSearchSaved(false)
    setSearchDefaults({})
    setSearchLimits({})
    setParams({})
    setLimitOn(false)
    setSavedParams({})
    setToolDraft({})
    setFocusOwner(null)
    setGroupDraft({})
    setSelected({})
    setLastBulk(null)
    setGroupPrompt(null)
    setGroupDelete(null)
    ;(async () => {
      try {
        // 搜索参数是插件全局配置（不是项目配置）：项目作用域下不显示、也不请求。
        const [res, search] = await Promise.all([readPolicy(), inWorkspace ? Promise.resolve(null) : call('toolSearchSettings')])
        if (cancelled) return
        if (!res?.ok) throw new Error(res?.error || t('读取失败'))
        setToolDraft({ ...(res.policy?.tools || {}) })
        setGroupDraft({ ...(res.customGroups || {}) })
        setLoaded(res)
        if (search?.ok && search.settings) {
          setSearchLoaded(true)
          setParams({ ...search.settings })
          setSavedParams({ ...search.settings })
          setSearchDefaults({ ...(search.defaults || {}) })
          setSearchLimits({ ...(search.limits || {}) })
          setLimitOn(search.settings.maxCatalogChars !== undefined)
        } else if (!inWorkspace) {
          setSearchError(search?.error || t('读取失败'))
        }
      } catch (e) {
        if (!cancelled) setError(String(e?.message || e))
      }
    })()
    return () => { cancelled = true }
  }, [open, call, scope])

  // 深链：从 MCP 详情的「工具」页签切过来时，只显示那台服务器并把它展开。
  // 只消费一次（consume 后上层清空 focus），否则用户手动切走再回来会被再次定位。
  useEffect(() => {
    if (!open || !focus || loaded === null) return
    if (focus.scope && focus.scope !== scope) return
    setFocusOwner(focus.name)
    setToolQuery('')
    setToolFilter('all')
    setToolType('all')
    setOpenGroups((prev) => ({ ...prev, ['mcp:' + focus.name]: true }))
    onFocusConsumed?.()
  }, [open, focus, loaded, scope])

  if (!open) return null
  const savedTools = loaded?.policy?.tools || {}
  const savedGroups = loaded?.customGroups || {}
  const entriesKey = (value) => JSON.stringify(Object.entries(value || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  const groupsDirty = !sameGroups(groupDraft, savedGroups)
  const dirty = loaded !== null && (entriesKey(toolDraft) !== entriesKey(savedTools) || groupsDirty)
  const paramKey = (value, limited) => JSON.stringify([
    ...SEARCH_PARAM_FIELDS.map((field) => String(value[field.key] ?? '')),
    limited ? String(value.maxCatalogChars ?? '') : null,
  ])
  const paramsChanged = !inWorkspace && searchLoaded && paramKey(params, limitOn) !== paramKey(savedParams, savedParams.maxCatalogChars !== undefined)
  const setTool = (name, value) => setToolDraft((prev) => {
    const next = { ...prev }
    if (value === 'inherit') delete next[name]
    else next[name] = value
    return next
  })
  const discard = () => {
    setToolDraft({ ...savedTools })
    setGroupDraft({ ...savedGroups })
    setSelected({})
    setLastBulk(null)
    setParams({ ...savedParams })
    setLimitOn(savedParams.maxCatalogChars !== undefined)
    setError('')
    setSearchSaved(false)
  }
  const submit = async () => {
    if (saving || loaded === null || (inline && !dirty && !paramsChanged)) return
    setSaving(true)
    let notice = ''
    setError('')
    setSearchError('')
    try {
      const settings = {}
      if (paramsChanged) {
        for (const field of SEARCH_PARAM_FIELDS) {
          const parsed = parseSearchField(field, params[field.key], searchDefaults, searchLimits)
          if (parsed.omitted) continue
          if (parsed.error) {
            if (field.error) throw new Error(t(field.error))
            throw new Error(t('搜索参数需要正整数'))
          }
          settings[field.key] = parsed.value
        }
        if (limitOn) {
          const value = Number(String(params.maxCatalogChars ?? '').trim())
          if (!Number.isSafeInteger(value) || value < 1) throw new Error(t('目录上限需要一个正整数'))
          settings.maxCatalogChars = value
        }
      }
      if (dirty) {
        // tools 与 mode/groups（MCP 服务器组）原样保留；自定义分组是**另一个兄弟键**，
        // 只有全局作用域能写，项目页签只读。
        // mode: legacy 用删键表达，否则写侧校验会拒。
        const policy = { ...loaded.policy, tools: { ...toolDraft } }
        if (policy.mode === 'legacy') delete policy.mode
        const res = await savePolicy(policy, inWorkspace || !groupsDirty ? undefined : groupDraft)
        if (!res?.ok) throw new Error(res?.error || t('保存失败'))
        notice = res.note || ''
        setSavedNotice(notice)
      }
      if (paramsChanged) {
        const res = await call('updateToolSearchSettings', { settings })
        if (!res?.ok) throw new Error(res?.error || t('保存失败'))
        const saved = { ...(res.settings || settings) }
        setParams(saved)
        setSavedParams(saved)
        if (res.defaults) setSearchDefaults({ ...res.defaults })
        if (res.limits) setSearchLimits({ ...res.limits })
        setLimitOn(saved.maxCatalogChars !== undefined)
        setSearchSaved(true)
        if (res.note) { notice = res.note; setSavedNotice(res.note) }
      }
      // 回读当前作用域（参数保存后服务端可能规范化；策略也可能被合并）
      const fresh = await readPolicy()
      if (!fresh?.ok) throw new Error(t('保存已完成，但重新读取失败：{error}', { error: fresh?.error || t('读取失败') }))
      setToolDraft({ ...(fresh.policy?.tools || {}) })
      setGroupDraft({ ...(fresh.customGroups || {}) })
      setLoaded(fresh)
      onSaved?.(fresh, notice || undefined)
    } catch (e) {
      setError(String(e?.message || e))
    } finally {
      setSaving(false)
    }
  }
  const setParam = (key, value) => {
    if (!searchLoaded) return
    setParams((prev) => ({ ...prev, [key]: value }))
    setSearchSaved(false)
  }
  // 单一数据源：这一页只认 `toolLoadingSettings()` / `workspaceToolLoading()` 的 tools 行。
  // 计数、分组、覆盖数全部从同一份 rows 派生，不再“概览数一套、列表数另一套”。
  const manageable = (loaded?.tools || []).filter((row) => row.protected !== true)
  const policyOf = (row) => (Object.hasOwn(toolDraft, row.name) ? toolDraft[row.name] : (row.policy || 'resident'))
  const residentCount = manageable.filter((row) => policyOf(row) === 'resident').length
  const deferredCount = manageable.length - residentCount
  const overrideOf = (row) => Object.hasOwn(toolDraft, row.name)
  const changedCount = manageable.filter((row) => {
    const explicit = Object.hasOwn(toolDraft, row.name)
    return explicit !== Object.hasOwn(savedTools, row.name) || (explicit && toolDraft[row.name] !== savedTools[row.name])
  }).length
  const protectedTools = (loaded?.tools || []).filter((row) => row.protected === true)
  const needle = toolQuery.trim().toLowerCase()
  const searching = needle !== ''
  // 任何筛选命中都要展开命中的组（DESIGN §14.4-3）：否则"匹配 26 个"和眼前三个组头对不上。
  const filtering = searching || toolFilter !== 'all' || toolType !== 'all'
  const rowMatches = (row) => toolMatchesText(row, needle)
    && (toolFilter === 'all' || (toolFilter === 'overridden' ? overrideOf(row) : policyOf(row) === toolFilter))
  // 分组草稿 → 成员索引。**一个工具只出现一处**：被分走的行从系统分组里退出显示。
  const membership = groupMembershipOf(groupDraft)
  const ungrouped = manageable.filter((row) => !membership.has(row.name))
  const groups = toolGroups(ungrouped)
  const allSystemGroups = new Map(toolGroups(manageable).map((group) => [group.key, group]))
  const customGroups = Object.entries(groupDraft).map(([name, entry]) => {
    const allRows = manageable.filter((row) => membership.get(row.name) === name)
    return { key: 'custom:' + name, section: 'custom', name, policy: entry?.policy, allRows, rows: allRows.filter(rowMatches) }
  })
  const showCustomSection = toolType === 'all' || toolType === 'custom'
  const visibleCustom = showCustomSection
    ? customGroups
      .filter((group) => focusOwner === null)
      .filter((group) => group.rows.length > 0 || (!searching && toolFilter === 'all'))
    : []
  const visibleGroups = groups
    .filter((group) => toolType === 'all' || group.section === toolType)
    .filter((group) => (focusOwner === null || group.owner === focusOwner))
    .map((group) => ({ ...group, allRows: group.rows, rows: group.rows.filter(rowMatches) }))
    .filter((group) => group.rows.length > 0 || (focusOwner === null && !searching && toolFilter === 'all'))
  // 系统组头据此说"这 N 个在自定义分组里"：少了的工具要有去处，不能凭空消失。
  const movedOf = (group) => {
    const all = allSystemGroups.get(group.key)
    return all ? all.rows.filter((row) => membership.has(row.name)).length : 0
  }
  // 批量作用对象：勾选优先，否则当前匹配集合；两者都没有时不渲染动作条。
  const selectedRows = manageable.filter((row) => selected[row.name])
  const matchedRows = manageable.filter(rowMatches)
  const batchRows = selectedRows.length ? selectedRows : matchedRows
  const showBatch = loaded !== null && (selectedRows.length > 0 || filtering)
  const batchLabel = selectedRows.length
    ? t('已选 {count} 个 · 共匹配 {total} 个', { count: selectedRows.length, total: matchedRows.length })
    : t('匹配 {count} 个', { count: matchedRows.length })
  // 默认全部收起：MCP 与内置分类都是。首屏只留分区/组头（各带工具数与策略摘要），
  // 搜一次或点一下才展开。曾经 MCP 收起、内置展开，结果 34 个内置行把首屏铺满，
  // “按用途分类”在视觉上等于没做。
  const groupOpen = (group) => {
    if (collapsedFiltered[group.key]) return false
    if (filtering && group.rows.length > 0) return true
    return openGroups[group.key] ?? false
  }
  const toggleGroup = (group) => {
    const open = groupOpen(group)
    if (filtering && group.rows.length > 0) {
      setCollapsedFiltered((prev) => {
        const next = { ...prev }
        if (open) next[group.key] = true
        else delete next[group.key]
        return next
      })
      return
    }
    setOpenGroups((prev) => ({ ...prev, [group.key]: !open }))
  }
  const summaryOf = (group) => {
    const rows = group.allRows || group.rows
    const resident = rows.filter((row) => policyOf(row) === 'resident').length
    const deferred = rows.length - resident
    const policyText = resident === rows.length
      ? t('全部常驻')
      : deferred === rows.length ? t('全部按需') : t('{resident} 常驻 / {deferred} 按需', { resident, deferred })
    const overrides = rows.filter(overrideOf).length
    return overrides > 0 ? t('{policy} · {count} 个单独设置', { policy: policyText, count: overrides }) : policyText
  }

  // ── 批量与分组动作（全部只改草稿；保存条仍是唯一落盘点）────────────────
  const toggleSelect = (name) => setSelected((prev) => {
    const next = { ...prev }
    if (next[name]) delete next[name]
    else next[name] = true
    return next
  })
  const selectRows = (rows) => setSelected((prev) => {
    const next = { ...prev }
    const every = rows.length > 0 && rows.every((row) => next[row.name])
    for (const row of rows) {
      if (every) delete next[row.name]
      else next[row.name] = true
    }
    return next
  })
  // 一步一次撤销：快照只在批量动作前取一份，整页仍有「放弃修改」。
  const setMany = (value) => {
    if (!batchRows.length) return
    setLastBulk({ draft: { ...toolDraft }, groups: { ...groupDraft } })
    setToolDraft((prev) => {
      const next = { ...prev }
      for (const row of batchRows) {
        if (value === 'inherit') delete next[row.name]
        else next[row.name] = value
      }
      return next
    })
  }
  const undoBulk = () => {
    if (!lastBulk) return
    setToolDraft(lastBulk.draft)
    setGroupDraft(lastBulk.groups)
    setLastBulk(null)
  }
  const setGroupPolicy = (name, value) => setGroupDraft((prev) => {
    const next = { ...prev, [name]: { ...(prev[name] || { tools: [] }) } }
    if (value === 'inherit') delete next[name].policy
    else next[name].policy = value
    return next
  })
  // 移动语义：从原组移除，再进目标组。一个工具只在一个组里。
  const joinGroup = (target) => {
    const names = batchRows.map((row) => row.name)
    if (!names.length || !target) return
    setGroupDraft((prev) => moveToolsIntoGroup(prev, target, names))
    setSelected({})
  }
  const deleteGroup = (name) => {
    setGroupDraft((prev) => {
      const next = { ...prev }
      delete next[name]
      return next
    })
    setGroupDelete(null)
  }
  const openCreate = () => setGroupPrompt({ mode: 'create', value: '', error: '', target: '' })
  const openSaveAs = () => setGroupPrompt({
    mode: 'save',
    value: toolQuery.trim() || (toolType === 'other' ? t('其他工具') : ''),
    error: '',
    target: '',
  })
  const openRename = (name) => setGroupPrompt({ mode: 'rename', value: name, error: '', target: name })
  const submitPrompt = () => {
    const prompt = groupPrompt
    if (!prompt) return
    const name = String(prompt.value || '').trim()
    const fail = (error) => setGroupPrompt({ ...prompt, error })
    if (name === '') return fail(t('组名不能为空'))
    if (prompt.mode === 'rename') {
      if (name !== prompt.target && Object.hasOwn(groupDraft, name)) return fail(t('组名已存在'))
      setGroupDraft((prev) => {
        const next = {}
        for (const [key, entry] of Object.entries(prev)) next[key === prompt.target ? name : key] = entry
        return next
      })
      setOpenGroups((prev) => ({ ...prev, ['custom:' + name]: true }))
      setGroupPrompt(null)
      return
    }
    if (Object.hasOwn(groupDraft, name)) return fail(t('组名已存在'))
    const names = prompt.mode === 'save' ? batchRows.map((row) => row.name) : []
    // 刚批量设成同一个显式值时，把它**上提**为组策略并删掉逐工具覆盖：
    // 否则组策略会被这些覆盖压住，组头点了没反应（DESIGN §13.2-2）。
    let promoted
    if (prompt.mode === 'save' && names.length) {
      const values = new Set(names.map((tool) => toolDraft[tool]))
      const [only] = values
      if (values.size === 1 && (only === 'resident' || only === 'deferred')) promoted = only
    }
    setGroupDraft((prev) => {
      const next = moveToolsIntoGroup(prev, name, names)
      next[name] = { ...(next[name] || { tools: [] }) }
      if (promoted) next[name].policy = promoted
      return next
    })
    if (promoted) {
      setToolDraft((prev) => {
        const next = { ...prev }
        for (const tool of names) delete next[tool]
        return next
      })
    }
    setOpenGroups((prev) => ({ ...prev, ['custom:' + name]: true }))
    setSelected({})
    setGroupPrompt(null)
  }
  // 概览条：一格回答一个“现在是什么局面”。数值全部与列表同源。
  const stat = (mark, value, label, note) => h('div', { className: 'dsh-mcp-tool-stat', title: note || label },
    h('span', { className: 'dsh-mcp-tool-stat-mark' + (mark ? ' ' + mark : '') }),
    h('span', { className: 'dsh-mcp-tool-stat-value' }, String(value)),
    h('span', { className: 'dsh-mcp-tool-stat-copy' },
      h('span', { className: 'dsh-mcp-tool-stat-label' }, label),
      note ? h('span', { className: 'dsh-mcp-tool-stat-note' }, note) : null,
    ),
  )
  const hero = h('div', { className: 'dsh-mcp-tool-hero' }, h('div', { className: 'dsh-mcp-tool-hero-copy' },
    h('h3', { className: 'dsh-mcp-tool-title' }, t('工具加载')),
  ))
  const scopeBar = inline && scopes && scopes.length > 1
    ? h('div', { className: 'dsh-mcp-tool-scope' },
      h('span', { className: 'dsh-mcp-tool-scope-label' }, t('作用域')),
      h(ScopeTabs, { tabs: scopes, active: scope, onSelect: (next) => onScope?.(next) }),
    )
    : null
  const overview = loaded === null ? null : h('div', { className: 'dsh-mcp-tool-overview' },
    stat('', manageable.length, t('可设置'), t('按服务器 / 用途分组')),
    stat('resident', residentCount, t('常驻'), t('每轮都在上下文里')),
    stat('deferred', deferredCount, t('按需'), t('搜索命中后加载')),
    stat('protected', protectedTools.length, t('受保护'), protectedTools.map((row) => row.name).join(' / ')),
  )
  const toolbar = h('div', { className: 'dsh-mcp-tool-toolbar' },
    h('div', { className: 'dsh-mcp-search' }, h(Icon, { d: ICONS.search }), h('input', { value: toolQuery,
      placeholder: t('按名称或用途搜索'), 'aria-label': t('按名称或用途搜索'), onChange: (e) => setToolQuery(e.target.value) })),
    h('div', { className: 'dsh-mcp-tool-filters' },
      // 类型是**视图筛选**，不是策略：MCP 与内置工具在策略上本来就分开（组级 vs 逐工具），
      // 这个筛选只回答“我现在只想看哪一类”。切类型时清掉「只看这台」，否则内置页会被
      // 一个服务器名过滤成空列表。
      h('span', { className: 'dsh-mcp-tool-filter-label' }, t('类型')),
      h('div', { className: 'dsh-mcp-tool-filter', role: 'group', 'aria-label': t('按类型筛选') },
        ...[['all', t('全部')], ['custom', t('我的分组')], ['builtin', t('内置')], ['toolbox', t('工具箱')], ['mcp', t('MCP')], ['other', t('其他')]].map(([id, label]) => h('button', {
          key: id, type: 'button', 'aria-pressed': toolType === id, onClick: () => { setToolType(id); if (id !== 'all') setFocusOwner(null) },
        }, label)),
      ),
      h('span', { className: 'dsh-mcp-tool-filter-label' }, t('加载方式')),
      h('div', { className: 'dsh-mcp-tool-filter', role: 'group', 'aria-label': t('按加载策略筛选') },
        ...[['all', t('全部')], ['resident', t('常驻')], ['deferred', t('按需')], ['overridden', t('有覆盖')]].map(([id, label]) => h('button', {
          key: id, type: 'button', 'aria-pressed': toolFilter === id, onClick: () => setToolFilter(id),
        }, label)),
      ),
    ),
  )
  // 这一页**不写**整台默认（groups）：整台默认只有一个入口——MCP 列表的芯片。
  // 页面只显示它，并在被整体方案压住时给横幅，避免同一件事在三个地方各有一个开关。
  const banner = loaded?.masterSwitch === 'off'
    ? h('div', { className: 'dsh-mcp-tool-banner', role: 'status' }, t('ToolSearch 总开关（DSH_MCP_TOOL_SEARCH=off）生效中：所有工具常驻，本页设置暂不生效；关掉开关后设置会恢复。'))
    : manageable.some((row) => row.reason === 'mode-resident')
      ? h('div', { className: 'dsh-mcp-tool-banner', role: 'status' }, t('整体方案为「全部常驻」（配置里写的）：本页的逐工具设置会保留，但此刻不生效。'))
      : null
  const focusBar = focusOwner === null ? null : h('div', { className: 'dsh-mcp-tool-focus' },
    h('span', null, t('只看 {name}', { name: focusOwner })),
    h('button', { type: 'button', className: 'dsh-mcp-btn sm ghost', onClick: () => setFocusOwner(null) }, t('显示全部')),
  )
  // 搜索参数是 ToolSearch 的**核心配置**（一次返回几条、目录多大、已发现集能留多久），
  // 因此固定在页面顶部、默认可见，不折叠、不塞到列表末尾。
  const parameters = h('section', { className: 'dsh-mcp-tool-params' },
    h('h4', { className: 'dsh-mcp-tool-params-title' }, t('搜索设置')),
    h('div', { className: 'dsh-mcp-tool-params-grid' },
      ...SEARCH_PARAM_FIELDS.map((field) => {
        const inputId = 'dsh-tool-search-' + field.key
        return h('div', { className: 'dsh-mcp-tool-param', key: field.key },
          h('div', { className: 'dsh-mcp-tool-param-label' },
            h('label', { htmlFor: inputId }, t(field.label)),
            h(HintMarker, {
              text: (() => {
                const about = typeof field.about === 'function'
                  ? field.about(params, { defaults: searchDefaults, limits: searchLimits })
                  : { text: field.about }
                return t(about.text, about.vars)
              })(),
            })),
          h('input', {
            id: inputId,
            type: 'number',
            ...searchFieldBounds(field, searchLimits),
            step: 1, disabled: !searchLoaded || saving,
            value: params[field.key] ?? '', onChange: (e) => setParam(field.key, e.target.value) }),
        )
      }),
      h('div', { className: 'dsh-mcp-tool-param' },
        h('div', { className: 'dsh-mcp-tool-param-label' },
          h('label', { htmlFor: 'dsh-tool-search-maxCatalogChars' }, t('目录上限')),
          h(HintMarker, { text: t('目录默认全部列出，只有工具特别多时才需要设上限。') })),
        h('div', { className: 'dsh-mcp-tool-param-inline' },
          h(Toggle, { on: limitOn, disabled: !searchLoaded || saving, label: t('目录上限'), onChange: (next) => {
            if (!searchLoaded) return
            setLimitOn(next)
            if (next && String(params.maxCatalogChars ?? '').trim() === '') setParam('maxCatalogChars', String(CATALOG_CHARS_SUGGESTION))
            setSearchSaved(false)
          } }),
          h('input', { id: 'dsh-tool-search-maxCatalogChars', type: 'number', min: searchFieldBounds({ key: 'maxCatalogChars' }, searchLimits).min, step: 1, disabled: !limitOn || !searchLoaded || saving,
            value: params.maxCatalogChars ?? '', placeholder: String(CATALOG_CHARS_SUGGESTION),
            'aria-label': t('最多字符数'), onChange: (e) => setParam('maxCatalogChars', e.target.value) }),
        ),
      ),
    ),
    searchError ? h('div', { className: 'dsh-mcp-d-err' }, searchError) : null,
    searchSaved ? h('p', { role: 'status', className: 'dsh-mcp-tool-param-saved' }, savedNotice || t('参数已保存')) : null,
  )
  const sectionHead = (id, label, extra = null) => {
    const open = sectionOpen(id)
    return h('div', { className: 'dsh-mcp-tool-section-head', key: 'section:' + id },
      h('button', {
        type: 'button',
        className: 'dsh-mcp-tool-section-toggle',
        'aria-expanded': open,
        onClick: () => setClosedSections((prev) => ({ ...prev, [id]: open })),
      }, h(Caret, { open }), h('h4', null, label)),
      extra,
    )
  }
  const checkAll = (rows) => {
    const allChecked = rows.length > 0 && rows.every((row) => selected[row.name])
    const someChecked = rows.some((row) => selected[row.name])
    return h('input', {
      type: 'checkbox',
      className: 'dsh-mcp-tool-check',
      checked: allChecked,
      disabled: saving,
      'aria-label': t('选择这一组的全部工具'),
      ref: (el) => { if (el) el.indeterminate = !allChecked && someChecked },
      onChange: () => selectRows(rows),
    })
  }
  const customGroupNode = (group) => {
    const open = groupOpen(group)
    const follow = group.policy === undefined
    const followLabel = t('跟随宿主默认')
    return h('section', { className: 'dsh-mcp-tool-group' + (open ? ' open' : ''), key: group.key },
      h('div', { className: 'dsh-mcp-tool-group-head' },
        checkAll(group.allRows),
        h('button', { type: 'button', className: 'dsh-mcp-tool-group-toggle', 'aria-expanded': open, onClick: () => toggleGroup(group) },
          h(Caret, { open }),
          h('span', { className: 'dsh-mcp-tool-group-name' }, group.name),
          h('span', { className: 'dsh-mcp-tool-group-count' }, String(group.allRows.length)),
          h('span', { className: 'dsh-mcp-tool-group-summary' }, summaryOf(group)),
        ),
        h('span', { className: 'dsh-mcp-tool-pick', role: 'group', 'aria-label': t('整组加载方式') },
          ...TOOL_POLICY_CHOICES.map((choice) => h('button', {
            key: choice.id,
            type: 'button',
            className: choice.id === 'resident' ? 'is-resident' : choice.id === 'deferred' ? 'is-deferred' : 'is-inherit',
            'aria-pressed': choice.id === 'inherit' ? follow : (!follow && group.policy === choice.id),
            title: choice.id === 'inherit' ? t('不单独设置这个分组：成员跟随宿主默认') : undefined,
            disabled: saving || inWorkspace,
            onClick: () => setGroupPolicy(group.name, choice.id),
          }, choice.id === 'inherit' ? followLabel : t(choice.label))),
        ),
        h(DropMenu, {
          label: '⋯',
          title: t('分组操作'),
          cls: 'sm',
          disabled: inWorkspace || saving,
          items: [
            { key: 'rename', label: t('重命名'), onSelect: () => openRename(group.name) },
            {
              key: 'add',
              label: t('把选中的 {count} 个加进来', { count: batchRows.length }),
              disabled: !batchRows.length,
              onSelect: () => joinGroup(group.name),
            },
            { key: 'delete', label: t('删除分组'), danger: true, onSelect: () => setGroupDelete(group.name) },
          ],
        }),
      ),
      open ? h('div', { className: 'dsh-mcp-tool-list' },
        group.rows.length
          ? group.rows.map((row) => toolLoadingRow(row, toolDraft, savedTools, setTool, {
            saving,
            inherited: row.inheritedPolicy || 'resident',
            followLabel: group.policy ? t('跟随分组「{name}」', { name: group.name }) : (row.kind === 'mcp' ? t('跟随服务器') : t('宿主默认')),
            checked: !!selected[row.name],
            onToggle: toggleSelect,
          }))
          : h('div', { className: 'dsh-mcp-tool-empty' }, t('还没有工具：勾选上面的工具后点「加入分组」')),
        !group.allRows.length && batchRows.length
          ? h('button', { type: 'button', className: 'dsh-mcp-btn sm', onClick: () => joinGroup(group.name) },
            t('加入选中的 {count} 个', { count: batchRows.length }))
          : null,
      ) : null,
    )
  }
  const groupNode = (group) => {
    const open = groupOpen(group)
    const groupState = group.owner ? (loaded?.groups || []).find((item) => item.owner === group.owner) : null
    // 整台默认的**唯一写入口**在 MCP 列表芯片；这里只读展示，并说清它从哪来。
    const serverDefault = groupState
      ? { value: groupState.configured === 'inherit' ? groupState.inherited : groupState.configured, follow: groupState.configured === 'inherit' }
      : (group.owner ? { value: group.allRows?.[0]?.inheritedPolicy || 'resident', follow: true } : null)
    const defaultText = serverDefault
      ? t('整台：{value}{follow}', { value: serverDefault.value === 'deferred' ? t('按需') : t('常驻'), follow: serverDefault.follow ? t('（未单独设置）') : '' })
      : null
    const moved = movedOf(group)
    return h('section', { className: 'dsh-mcp-tool-group' + (open ? ' open' : ''), key: group.key },
      h('div', { className: 'dsh-mcp-tool-group-head' },
        checkAll(group.allRows),
        h('button', { type: 'button', className: 'dsh-mcp-tool-group-toggle', 'aria-expanded': open, onClick: () => toggleGroup(group) },
          h(Caret, { open }),
          h('span', { className: 'dsh-mcp-tool-group-name' }, groupLabel(group)),
          h('span', { className: 'dsh-mcp-tool-group-count' }, String(group.allRows.length)),
          h('span', { className: 'dsh-mcp-tool-group-summary' }, summaryOf(group)),
        ),
        moved > 0 ? h('span', { className: 'dsh-mcp-tool-group-moved', title: t('这些工具已归入自定义分组，去「我的分组」里管理') },
          t('{count} 个在自定义分组里', { count: moved })) : null,
        defaultText ? h('span', { className: 'dsh-mcp-tool-group-default', title: t('整台默认在 MCP 列表的芯片上改；这里只显示结果') }, defaultText) : null,
        group.owner && focusOwner === null ? h('button', { type: 'button', className: 'dsh-mcp-tool-group-only', onClick: (e) => { e.stopPropagation(); setFocusOwner(group.owner) } }, t('只看这台')) : null,
      ),
      open ? h('div', { className: 'dsh-mcp-tool-list' },
        ...group.rows.map((row) => toolLoadingRow(row, toolDraft, savedTools, setTool, {
          saving,
          inherited: row.inheritedPolicy || groupInherited(loaded, group.owner),
          followLabel: inWorkspace ? t('跟随全局') : row.kind === 'mcp' ? t('跟随服务器') : t('宿主默认'),
          checked: !!selected[row.name],
          onToggle: toggleSelect,
        })),
      ) : null,
    )
  }
  const showList = manageable.length > 0
  const systemNodes = (() => {
    const nodes = []
    let lastSection = null
    for (const group of visibleGroups) {
      if (group.section !== lastSection) {
        lastSection = group.section
        nodes.push(sectionHead(group.section, sectionLabel(group.section),
          group.section === 'builtin'
            ? h(HintMarker, { text: t('按宿主已知工具名归类，实际来源以当前部署为准。') })
            : null))
      }
      if (sectionOpen(group.section)) nodes.push(groupNode(group))
    }
    return nodes
  })()
  const list = loaded === null
    ? (error ? null : h('div', { className: 'dsh-mcp-source-detail' }, t('正在读取…')))
    : !showList
      ? h('div', { className: 'dsh-mcp-source-detail' }, t('没有可设置的工具。'))
      : (visibleCustom.length || visibleGroups.length || showCustomSection)
        ? h('div', { className: 'dsh-mcp-tool-groups' },
          showCustomSection
            ? sectionHead('custom', t('我的分组'),
              h('span', { className: 'dsh-mcp-tool-section-actions' },
                inWorkspace ? h('span', { className: 'dsh-mcp-tool-group-default' }, t('分组是全局的；切到「全局」作用域里改')) : null,
                h('button', { type: 'button', className: 'dsh-mcp-btn sm ghost', disabled: saving || inWorkspace, onClick: openCreate }, t('+ 新建分组'))))
            : null,
          ...(showCustomSection && sectionOpen('custom') ? visibleCustom.map(customGroupNode) : []),
          ...systemNodes,
        )
        : h('div', { className: 'dsh-mcp-source-detail' }, t('没有匹配的工具。'))
  // 动作条：只在"已经缩小了范围"时出现（有勾选或有筛选）。不做"全部工具一键"——
  // 那和策略层拒绝"非 MCP 全局开关"是同一条理由：没有明确意图的批量等于误伤。
  const batchBar = showBatch ? h('div', { className: 'dsh-mcp-tool-batch', role: 'toolbar', 'aria-label': t('批量设置') },
    h('span', { className: 'dsh-mcp-tool-batch-count' }, batchRows.length ? batchLabel : t('没有匹配的工具')),
    h('span', { className: 'dsh-mcp-tool-batch-actions' },
      h(Btn, { cls: 'sm', disabled: saving || !batchRows.length, onClick: () => setMany('resident'), children: t('设为常驻') }),
      h(Btn, { cls: 'sm', disabled: saving || !batchRows.length, onClick: () => setMany('deferred'), children: t('设为按需') }),
      h(Btn, { cls: 'sm ghost', disabled: saving || !batchRows.length, onClick: () => setMany('inherit'), children: t('跟随') }),
      h(Select, {
        className: 'dsh-mcp-tool-join',
        value: '',
        disabled: saving || !batchRows.length,
        'aria-label': t('加入分组'),
        options: [
          { value: '', label: t('加入分组…') },
          ...Object.keys(groupDraft).map((name) => ({ value: name, label: name })),
          { value: '__new__', label: t('新建分组…') },
        ],
        onChange: (e) => {
          const value = e.target.value
          if (value === '__new__') openSaveAs()
          else if (value !== '') joinGroup(value)
        },
      }),
      h(Btn, { cls: 'sm', disabled: saving || !batchRows.length, onClick: openSaveAs, children: t('存为分组') }),
      lastBulk ? h(Btn, { cls: 'sm ghost', onClick: undoBulk, children: t('撤销这一步') }) : null,
      selectedRows.length ? h(Btn, { cls: 'sm ghost', onClick: () => setSelected({}), children: t('清空选择') }) : null,
    ),
  ) : null
  const promptDialog = groupPrompt ? h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && setGroupPrompt(null) },
    h(Dialog, { label: groupPrompt.mode === 'rename' ? t('重命名分组') : t('新建分组'), onClose: () => setGroupPrompt(null) },
    h('div', { className: 'dsh-mcp-field' },
      h('label', null, t('分组名称')),
      h('input', {
        value: groupPrompt.value,
        maxLength: 40,
        autoFocus: true,
        placeholder: t('例如：表格工具'),
        onChange: (e) => setGroupPrompt({ ...groupPrompt, value: e.target.value, error: '' }),
        onKeyDown: (e) => { if (e.key === 'Enter') submitPrompt() },
      }),
    ),
    groupPrompt.error ? h('div', { className: 'dsh-mcp-d-err', role: 'alert' }, groupPrompt.error) : null,
    h('div', { className: 'dsh-mcp-modal-actions' },
      h(Btn, { onClick: () => setGroupPrompt(null), children: t('取消') }),
      h(Btn, { cls: 'primary', onClick: submitPrompt, children: t('确定') }),
    )),
  ) : null
  const deleteDialog = groupDelete ? h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && setGroupDelete(null) },
    h(Dialog, { label: t('删除分组'), onClose: () => setGroupDelete(null) },
      h('p', null, t('{count} 个工具将回到「未分组」并跟随宿主默认；它们自己的逐工具设置不受影响。', {
        count: (groupDraft[groupDelete]?.tools || []).length,
      })),
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: () => setGroupDelete(null), children: t('取消') }),
        h(Btn, { cls: 'primary', onClick: () => deleteGroup(groupDelete), children: t('删除') }),
      )),
  ) : null
  const fixed = [
    inline ? null : hero,
    error ? h('div', { className: 'dsh-mcp-d-err', role: 'alert' }, error) : null,
    scopeBar,
    loaded === null ? null : h(React2.Fragment, null, banner,
      inWorkspace
        ? h('div', { className: 'dsh-mcp-tool-hint' }, t('搜索设置是全局配置；切到「全局」作用域里改。'))
        : parameters,
      overview, toolbar, batchBar, focusBar),
  ]
  // 只有列表进滚动区。
  const scroll = [list]
  if (inline) return h('div', { className: 'dsh-mcp-tool-loading-page' },
    h('div', { className: 'dsh-mcp-tool-fixed' }, ...fixed),
    h('div', { className: 'dsh-mcp-tool-scroll' }, ...scroll),
    h('div', { className: 'dsh-mcp-tool-save' },
      h('span', { className: 'dsh-mcp-tool-save-hint' },
        (dirty || paramsChanged) ? h('span', { className: 'dsh-mcp-tool-save-dirty' },
          dirty && paramsChanged ? t('已改 {count} 项 + 参数', { count: changedCount })
            : dirty ? t('已改 {count} 项', { count: changedCount })
            : t('参数已修改')) : null,
        (dirty || paramsChanged) ? t('未保存，保存后下一次请求生效') : null),
      h('span', { className: 'dsh-mcp-tool-save-spacer' }),
      h('span', { className: 'dsh-mcp-tool-save-actions' },
        (dirty || paramsChanged) ? h(Btn, { onClick: discard, disabled: saving, children: t('放弃修改') }) : null,
        loaded ? h(Btn, { cls: 'primary', onClick: submit, disabled: saving || (!dirty && !paramsChanged), children: saving ? t('保存中…') : t('保存') }) : null,
      ),
    ),
    promptDialog,
    deleteDialog,
  )
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose?.() },
    h(Dialog, { label: t('工具加载'), onClose }, ...fixed, ...scroll, promptDialog, deleteDialog),
  )
}
// ── 上下文观测面（「上下文」能力层）────────────────────────────────────────────
//
// 这一面只回答一个问题：**下一轮请求里，上下文被谁占着**。
//
// 数据全部来自宿主 `contextReport`（lib/context-report.js 组装），这里不做任何估算：
// 数字、分类、排序都是宿主给的；客户端只负责**排布**。
// 这条分工是刻意的——一旦客户端也开始算 token，面板里就会出现两个互相矛盾的数。
//
// ## 三条显示纪律
//
//   1. **总量与构成分开**：上面那个 `已用 / 上限` 是提供方报告的真值；treemap 是按这个真值
//      等比换算过的构成（同一构成内的比例不变，总量对得上）。换算系数会写在图注里。
//   2. **缺数就说缺**：宿主没挂 token-meter 时整面切成"按字符排布"，单位写"字符"，
//      不把字符数伪装成 token。
//   3. **不猜"当前会话"**：先读前端记的当前会话，读不到让宿主挑最近活跃的。
//
// ## 布局为什么是这个顺序
//
// 元素一多就容易乱，所以按"先总量、再构成、再细节"三层排，每层一个问题：
//   总量（多大 / 还剩多少）→ 构成（被谁占着）→ 工具（工具这块的细节）→ 明细（逐项）
//   → 轮次（时间维度）→ 搜索记录（过程）→ 脚注。
// 阅读顺序与问题的自然顺序一致，滚动时不会"跳回去找上下文"。

/**
 * 分类的固定顺序与中文标签。
 *
 * 顺序必须与宿主的 `CONTEXT_KINDS` 同序（`context-face.test.mjs` 有一条跨端断言钉住它）。
 * **文字只在客户端这一处**：宿主报告里没有 label/sublabel，只有 kind、工具名、计数、轮次。
 * 这是刻意的分工——宿主产出事实，客户端产出措辞（`t()` 在这里，也就只有这里能翻）。
 */
const CONTEXT_KIND_ORDER = ['system', 'tools', 'tool-result', 'attachment', 'conversation']

const CONTEXT_KIND_LABELS = {
  system: '系统提示词',
  tools: '工具定义',
  'tool-result': '工具结果',
  attachment: '附件',
  conversation: '会话内容',
}

/** 筛选器：全部 + 五类。标签从上面那张表推出来，不再手抄第三份。 */
const CONTEXT_FILTERS = [
  { id: 'all', label: '全部' },
  ...CONTEXT_KIND_ORDER.map((kind) => ({ id: kind, label: CONTEXT_KIND_LABELS[kind] })),
]

/**
 * 明细一次最多铺多少行、块图每列最多画几块。
 *
 * 长会话的条目是**按轮**增长的（真机一次会话 400+ 步），全铺出来就是上千个 DOM 行、
 * 上千条 1px 高的色带——既滚不动也读不出。折中：按大小取前 N 项（"最费上下文的是谁"
 * 本来就是这张表要回答的问题），剩下的合成一行/一块并**如实给出剩下的条数**。
 */
const DETAIL_ROW_LIMIT = 20
const CHART_ITEM_LIMIT = 6

/**
 * token 数的人类可读形式：`980` / `12.3K` / `1.2M`。
 *
 * 为什么不用 toLocaleString：中文语境下「324,112」读起来比「324K」慢，而这个面板要回答的
 * 是"还剩多少空间"，量级比精确位数重要。精确值放在 title 里（见 `exactTitle`）。
 */
const formatTokens = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  if (abs >= 1000000) return (value / 1000000).toFixed(abs >= 10000000 ? 0 : 1) + 'M'
  if (abs >= 1000) {
    // 四舍五入后可能刚好到 1000（999,600 → "1000K"）：那不是 K 能表达的量级，进位成 M。
    const k = Math.round(value / 1000)
    if (Math.abs(k) >= 1000) return (value / 1000000).toFixed(1) + 'M'
    return String(k) + 'K'
  }
  return String(Math.round(value))
}

const exactTitle = (value, unit) => (typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() + ' ' + unit : '')

const formatPercent = (ratio) => {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '—'
  const percent = ratio * 100
  if (percent > 0 && percent < 1) return '<1%'
  if (percent > 99.5 && percent < 100) return '99%+'
  return Math.round(percent) + '%'
}

/**
 * 块图**列内**的短标签。
 *
 * 列宽是按占比分列的，窄面板下小分类只剩四十来像素：那里放「系统提示词 / 工具定义」会被
 * 省略成「系统…」「工具…」——比短名字更难认。所以图里用短名，**图例、筛选器、明细仍用全名**
 * （它们有整行的宽度）。hover 的 title 也是全名。
 */
const CONTEXT_SHORT_LABELS = { system: '系统', tools: '工具', attachment: '附件', free: '剩余' }

/**
 * 条目的显示名与副标题。
 *
 * 宿主只给事实（kind / 工具名 / count / turn），措辞全部在这里：所以英文界面里不会有中文漏出。
 * 工具名是**标识符**，原样显示才对——它与模型看到的名字一致，翻译它反而让人对不上号。
 */
const contextItemLabel = (item) => {
  if (!item) return ''
  if (item.kind === 'free') return t('剩余空间')
  if (item.kind === 'rest') return t('其余 {count} 项', { count: item.count ?? 0 })
  if (item.kind === 'system') return t('系统提示词')
  if (item.kind === 'tools') return t('工具定义')
  // 「全部」视图里的会话内容是**一行合计**；逐轮只在「会话内容」筛选里出现。
  if (item.kind === 'conversation') return item.aggregate ? t('会话内容') : t('第 {turn} 轮', { turn: item.turn ?? 0 })
  if (item.kind === 'attachment') return t('附件')
  // 剩下的只有"按工具名合并的工具结果"：名字解析不到时说"未知工具"，不留一行空白。
  return String(item.label || '') || t('未知工具')
}

/** 块图里用的短名：只有分类级条目有短名，工具名与轮次照旧（它们本身就是短标识）。 */
const contextChartLabel = (item) => {
  const short = CONTEXT_SHORT_LABELS[item?.kind]
  return short ? t(short) : contextItemLabel(item)
}

/** 副标题：件数 / 条数这种**数量事实**，不是句子（"×37"读起来比"共 37 次调用"快）。 */
const contextItemSub = (item) => {
  if (!item) return null
  if (item.kind === 'tool-result' || item.kind === 'attachment') return '×' + (item.count ?? 0)
  if (item.kind === 'conversation') {
    return item.aggregate
      ? t('{count} 轮', { count: item.count ?? 0 })
      : t('{count} 条消息', { count: item.count ?? 0 })
  }
  if (item.kind === 'tools') return Number.isFinite(item.count) ? t('{count} 个工具的 schema', { count: item.count }) : null
  // 系统提示词的首行是内容本身（给读者一个"这条是什么"的抓手），宿主管它叫 preview。
  if (item.kind === 'system') return item.preview || null
  return null
}

/**
 * 把一类条目压到 `limit` 个：前 `limit - 1` 大项 + 一块"其余"。
 *
 * 只在**真的超了**的时候出现；没超时返回原数组，界面上不会多出一块"其余 0 项"。
 * `items` 已按大小降序（宿主排好的），这里不改顺序。
 *
 * @param {{id: string, value: number}[]} items
 * @param {number} limit
 * @returns {{items: object[], rest: {id: string, kind: string, value: number, count: number}|null}}
 */
const capItems = (items, limit) => {
  const list = Array.isArray(items) ? items : []
  if (limit <= 0 || list.length <= limit) return { items: list, rest: null }
  const head = list.slice(0, limit - 1)
  const tail = list.slice(limit - 1)
  return {
    items: head,
    rest: {
      id: 'rest',
      kind: 'rest',
      value: tail.reduce((sum, item) => sum + (Number.isFinite(item.value) ? item.value : 0), 0),
      count: tail.length,
    },
  }
}

/**
 * 按**分类分列**的块图。
 *
 * 为什么不是一次性 squarify 全局条目：分类顺序固定之后，小分类（附件常常只有几百字符）
 * 会被大分类挤成一条看不见的细线——真机第一版就是这样，图里只剩"工具结果"和"会话内容"
 * 两块大的，另外三类全在左侧 20px 里。
 *
 * ## 列宽按真实占比，只留一条"看得见"的下限
 *
 * 曾经把小分类抬到 68px 再归一化。真机宽度（悬浮面板 420px、六列）下这一步数学上给不到
 * 68px（6×68 > 388），归一化又把它收回去——于是小分类既没拿到可见宽度，面积也不再等比例：
 * 附件 2K 与系统提示词 29K 看起来一样宽，工具定义 36K 看起来是工具结果 442K 的三分之一。
 * 一张面积不按值的图，比没有图更糟（这正是这个面板一直想避免的"假精确"）。
 *
 * 所以：**列宽 = 真实占比**，只给细到看不见的类一个与容器成比例的极小下限
 * （宽度的 1.2%，夹在 2~8px），让"有这一类"能看出来；具体多大请读图例与明细。
 * 窄列放不下标签，也不硬塞——图例就是那张对照表。
 *
 * @param {{kind: string, label: string, value: number, items: {id: string, label: string, value: number, title?: string}[]}[]} groups
 *   已经按固定分类顺序排好
 * @param {number} width
 * @param {number} height
 * @returns {{tiles: {key: string, kind: string, label: string, value: number, x: number, y: number, w: number, h: number}[], columns: {kind: string, x: number, w: number}[]}}
 */
function layoutColumns(groups, width, height) {
  const list = (Array.isArray(groups) ? groups : []).filter((group) => Number.isFinite(group.value) && group.value > 0)
  if (list.length === 0 || !(width > 0) || !(height > 0)) return { tiles: [], columns: [] }
  const total = list.reduce((sum, group) => sum + group.value, 0)
  if (!(total > 0)) return { tiles: [], columns: [] }
  // 可见下限：只为"别让一个真实存在的类变成 0 像素"，不是"给它一个体面的宽度"。
  const floor = Math.min(8, Math.max(2, width * 0.012))
  const wanted = list.map((group) => Math.max(floor, (group.value / total) * width))
  const wantedSum = wanted.reduce((sum, value) => sum + value, 0)
  const scale = wantedSum > 0 ? width / wantedSum : 0
  const tiles = []
  const columns = []
  let x = 0
  list.forEach((group, index) => {
    const w = Math.max(1, wanted[index] * scale)
    // 列内条目按大小降序铺满该列（一列里通常只有 1~3 个条目，竖排比再次 squarify 更好读）。
    const items = (Array.isArray(group.items) ? group.items : []).filter((item) => Number.isFinite(item.value) && item.value > 0)
    const itemSum = items.reduce((sum, item) => sum + item.value, 0)
    if (items.length === 0) {
      tiles.push({ key: 'col:' + group.kind, kind: group.kind, label: group.label, value: group.value, x, y: 0, w, h: height })
    } else if (itemSum <= 0) {
      tiles.push({ key: 'col:' + group.kind, kind: group.kind, label: group.label, value: group.value, x, y: 0, w, h: height })
    } else {
      let y = 0
      items.forEach((item, itemIndex) => {
        // 最后一块吃掉舍入误差，避免底部留一条缝。
        const tileHeight = itemIndex === items.length - 1 ? height - y : (item.value / itemSum) * height
        tiles.push({ key: 'item:' + item.id, kind: group.kind, label: item.label, title: item.title, value: item.value, x, y, w, h: Math.max(1, tileHeight) })
        y += tileHeight
      })
    }
    columns.push({ kind: group.kind, x, w })
    x += w
  })
  return { tiles, columns }
}

/**
 * 网格视图：把一个值切成若干个等量方块（参考"格子墙"那种读法）。
 *
 * 与块图的分工：块图回答"谁大谁小"，网格回答"一共多少个格子、填了多少"——
 * 后者对"还剩多少"的直觉更强（空格子看得见）。每格代表固定量（自动取整），
 * 所以格子数随用量增长，超过上限就按比例放大每格的量（并在图注里说明）。
 *
 * @param {{kind: string, value: number}[]} segments 按分类顺序的用量
 * @param {number} capacity 总容量（与 segments 同单位）
 * @param {number} maxCells 最多画多少格（防止 100 万 token 画出 500 格×N 卡住浏览器）
 * @returns {{cells: {kind: string, value: number}[], unit: number, capped: boolean}}
 */
function buildGridCells(segments, capacity, maxCells) {
  const used = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0)
  const span = Math.max(used, Number.isFinite(capacity) ? capacity : 0)
  if (!(span > 0) || !(maxCells > 0)) return { cells: [], unit: 0, capped: false }
  let unit = Math.ceil(span / maxCells)
  // 取一个"整"的单位，读起来舒服（2K、5K、10K…），也让格子边界稳定。
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]
  const scaled = nice.find((step) => step >= unit) ?? unit
  unit = scaled
  const cells = []
  let capped = false
  let budget = maxCells
  for (const segment of segments) {
    if (segment.value <= 0) continue
    const count = Math.max(1, Math.round(segment.value / unit))
    for (let index = 0; index < count && budget > 0; index += 1) {
      cells.push({ kind: segment.kind, value: unit })
      budget -= 1
    }
    if (budget === 0) { capped = true; break }
  }
  // 剩余空间也画成格子（暗格），这样"填满度"一眼可见。
  const capacityCells = Number.isFinite(capacity) ? Math.round(capacity / unit) : cells.length
  while (cells.length < capacityCells && budget > 0) {
    cells.push({ kind: 'free', value: unit })
    budget -= 1
  }
  if (cells.length < capacityCells) capped = true
  return { cells, unit, capped }
}

// 较老的宿主可能不提供连接代次；仍按选择、call 与布局生命周期隔离。
const NO_CONTEXT_GENERATION = { getSnapshot: () => undefined, subscribe: () => () => {} }

/**
 * 「上下文」能力面。
 *
 * 轮询而不是订阅：读的是一份**派生快照**（日志 → 价格 → 汇总），宿主没有为它开事件；
 * 3s 一次、只在面板开着时跑。
 */
const ContextFace = ({ call, connectionGeneration = NO_CONTEXT_GENERATION }) => {
  const [snapshot, setSnapshot] = useState(null)
  const [failure, setFailure] = useState(null)
  const [loadingSource, setLoadingSource] = useState(null)
  const [filter, setFilter] = useState('all')
  const [view, setView] = useState('treemap')
  // null = 总览（单会话时直接显示详情）；有值 = 用户明确选择的会话。
  const [selection, setSelection] = useState(() => ({ targetId: null }))
  const { targetId } = selection
  const selected = useRef(selection)
  const active = useRef(null)
  const [box, setBox] = useState({ w: 0, h: 288 })
  const boxRef = useRef(null)
  const generation = useSyncExternalStore(connectionGeneration.subscribe, connectionGeneration.getSnapshot)
  const selectTarget = useCallback((targetId) => {
    const next = { targetId }
    selected.current = next
    setSelection(next)
  }, [])

  // Note: 完成顺序与 loading 归属必须分开 — .agents/notes/implemented/2026-11-20-p1-commit-scope-ownership.md
  const source = useMemo(() => ({ selection, call, connectionGeneration, generation }), [selection, call, connectionGeneration, generation])
  useLayoutEffect(() => {
    // 真实 React 提交新树后，被动 cleanup 可能还在排队；卸载也在 layout 清掉归属。
    const owner = { source, issued: 0, committed: 0 }
    active.current = owner
    return () => { if (active.current === owner) active.current = null }
  }, [source])

  const load = useCallback(async (origin) => {
    const owner = active.current
    if (owner?.source !== origin) return
    const inScope = () => active.current === owner && selected.current === origin.selection
      && Object.is(origin.generation, origin.connectionGeneration.getSnapshot())
    if (!inScope()) return
    const sequence = ++owner.issued
    const commitResult = () => {
      // 同源结果按已完成序号推进，不让慢于轮询间隔的 RPC 一直饿死。
      if (!inScope() || sequence < owner.committed) return false
      owner.committed = sequence
      return true
    }
    setLoadingSource(origin)
    const wanted = origin.selection.targetId
    try {
      const result = await origin.call('contextReport', wanted ? { sessionId: wanted } : { view: 'auto' })
      if (!commitResult()) return
      if (!result || result.ok === false) {
        setFailure({ source: origin, message: (result && result.error) || t('上下文读取失败') })
        return
      }
      setFailure(null)
      // 宿主找不到已选会话时会回退到最近活跃会话；该报告只可用来恢复总览。
      const overviewOnly = wanted && result.session && result.session.id !== wanted
      setSnapshot({ source: origin, value: result, overviewOnly })
      if (overviewOnly) selectTarget(null)
    } catch (error) {
      if (commitResult()) setFailure({ source: origin, message: (error && error.message) || t('上下文读取失败') })
    } finally {
      if (inScope() && sequence === owner.issued) setLoadingSource(null)
    }
  }, [selectTarget])

  useEffect(() => {
    let alive = true
    load(source)
    const interval = setInterval(() => { if (alive) load(source) }, 3000)
    return () => { alive = false; clearInterval(interval) }
  }, [load, source])

  const report = snapshot?.source === source && !snapshot.overviewOnly ? snapshot.value : null
  const error = failure?.source === source ? failure.message : ''
  const loading = loadingSource === source
  // 返回多会话总览时只保留同一连接的列表摘要，绝不把上一选择的详情当成当前报告。
  const previous = snapshot?.source
  const sameConnection = previous?.call === call && previous?.connectionGeneration === connectionGeneration && Object.is(previous?.generation, generation)
  const overviewSessions = targetId === null && sameConnection && Array.isArray(snapshot.value.sessions) ? snapshot.value.sessions : []
  const showAllSessions = overviewSessions.length > 1
  const back = targetId !== null
    ? h('button', { type: 'button', className: 'dsh-mcp-ctx-back', onClick: () => selectTarget(null) }, t('← 全部会话'))
    : null
  const pendingBar = back ? h('div', { className: 'dsh-mcp-ctx-sessions' }, back) : null

  // 宽度量容器（treemap / 网格都按真实像素排布），量不到就按面板宽度估。
  useEffect(() => {
    const el = boxRef.current
    if (!el) return undefined
    const measure = () => setBox({ w: el.clientWidth || 0, h: 288 })
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [report, view])

  // ── 多会话：先给"全部会话"总览 ────────────────────────────────────────────
  //
  // 同时跑多个工作区是常态（用户原话："我使用的时候都是好几个工作区，好几个会话同时的"），
  // 所以多会话时不该把人锁在一个会话的详情里、再让他去顶部找芯片切换。先给一屏总览：
  // 每个会话一行，带用量条，谁快满了、谁正在生成一眼看出。点进去才看详情。
  // 单会话用户的路径不变——直接进详情，不经过这一屏。
  if (showAllSessions) {
    return h('div', { className: 'dsh-mcp-ctx' },
      h('div', { className: 'dsh-mcp-ctx-all-head' },
        h('div', { className: 'dsh-mcp-ctx-all-title' }, t('{count} 个会话正在运行', { count: overviewSessions.length })),
        loading ? h('span', { className: 'dsh-mcp-ctx-top-live' }, t('更新中')) : null,
      ),
      h('div', { className: 'dsh-mcp-ctx-all' },
        ...overviewSessions.map((entry) => {
          const percent = typeof entry.ratio === 'number' ? Math.min(100, Math.max(0.5, entry.ratio * 100)) : 0
          const tone = typeof entry.ratio !== 'number' ? '' : entry.ratio >= 0.8 ? ' err' : entry.ratio >= 0.5 ? ' warn' : ' ok'
          return h('button', {
            key: 'all:' + entry.id,
            type: 'button',
            className: 'dsh-mcp-ctx-allrow' + (entry.running ? ' running' : ''),
            title: entry.cwd || entry.id,
            onClick: () => selectTarget(entry.id),
          },
            h('div', { className: 'dsh-mcp-ctx-allrow-top' },
              entry.workspace ? h('span', { className: 'dsh-mcp-ctx-session-ws' }, entry.workspace) : null,
              h('span', { className: 'dsh-mcp-ctx-allrow-title' }, entry.title || String(entry.id).slice(0, 16)),
              entry.running ? h('span', { className: 'dsh-mcp-ctx-allrow-live' }, t('生成中')) : null,
            ),
            h('div', { className: 'dsh-mcp-ctx-meter thin' },
              h('span', { className: 'dsh-mcp-ctx-meter-fill' + tone, style: { width: percent + '%' } })),
            // 用量按"绝对值 | 分隔符 | 占比"拆成三段：占比是**给人一眼比较**的那个数，
            // 所以单独一段才能加粗/上色。三段文本用空格连起来仍是
            // 「472K / 1.0M · 47%」——同一行文字，只是权重有了层级（不是两处说同一件事）。
            h('div', { className: 'dsh-mcp-ctx-allrow-meta' },
              typeof entry.used === 'number'
                ? h(React2.Fragment, null,
                  h('span', { className: 'dsh-mcp-ctx-allrow-usage' }, `${formatTokens(entry.used)} / ${formatTokens(entry.window)}`),
                  h('span', { className: 'dsh-mcp-ctx-allrow-sep' }, '·'),
                  h('span', { className: 'dsh-mcp-ctx-allrow-pct' + tone }, formatPercent(entry.ratio)))
                : t('还没有数据'),
              typeof entry.requests === 'number' && entry.requests > 0 ? t(' · {count} 次请求', { count: entry.requests }) : null,
            ),
          )
        }),
      ),
    )
  }

  if (error && report === null) {
    return h('div', { className: 'dsh-mcp-ctx' },
      pendingBar,
      h('div', { className: 'dsh-mcp-d-err', role: 'alert' }, error),
      h('button', { type: 'button', className: 'dsh-mcp-btn sm', onClick: () => load(source) }, t('重试')),
    )
  }
  if (report === null) {
    return h('div', { className: 'dsh-mcp-ctx' }, pendingBar, h('div', { className: 'dsh-mcp-ctx-empty' }, t('正在读取上下文…')))
  }
  const items = Array.isArray(report.items) ? report.items : []
  const budget = report.budget || {}
  const cache = report.cache || {}
  const billed = report.billed || { prompt: 0, requests: 0 }
  const toolInfo = report.tools || {}
  const search = toolInfo.search || { calls: 0, byName: 0, byKeyword: 0, recent: [] }
  const session = report.session || {}
  const route = report.route || {}
  const sessions = Array.isArray(report.sessions) ? report.sessions : []
  const used = budget.used
  const windowTokens = budget.window

  if (report.empty === true || !report.session) {
    // 空状态就是空的：**通用**提示，不指向任何会话。
    //
    // 这个面板是全局的——一个入口覆盖所有工作区与所有会话，所以"现在没有会话在运行"
    // 本身就是完整的事实。早先这里写"这个会话没在运行"并跟一串会话 id，是在暗示
    // "面板属于某个会话"，与它的定位相反；用户的原话是"我那么多会话你为啥显示这个"。
    return h('div', { className: 'dsh-mcp-ctx' },
      pendingBar,
      h('div', { className: 'dsh-mcp-ctx-blank' },
        h('div', { className: 'dsh-mcp-ctx-blank-title' }, t('现在没有会话在运行')),
        h('div', { className: 'dsh-mcp-ctx-blank-note' }, t('跑起来之后，这里会显示每个会话占用了多少上下文。')),
      ),
    )
  }
  // 会话活着、但**一次请求都还没发过**：也没有任何东西可画。此时不要画一堆"—"卡片再在底部
  // 解释一遍为什么是空的——那就是用户说的"废话"。一个空状态说清"发消息就会有了"即可。
  //
  // ⚠️ 判据用 `session.requests`，不能用"items 为空"：报告里总有一个「工具定义」条目（哪怕
  // 值是 0），所以 items 永远非空——真机上这条判断就是这么失效的，面板照旧画出一整页破折号。
  if (Number(session.requests ?? 0) === 0 && typeof used !== 'number') {
    // 保持**通用说法**（"还没有会话发出过请求"），不点名具体会话：这个面板是全局的，一个入口
    // 覆盖所有工作区；早先这里跟一串会话 id，用户的原话是"我那么多会话你为啥显示这个？"。
    return h('div', { className: 'dsh-mcp-ctx' },
      pendingBar,
      h('div', { className: 'dsh-mcp-ctx-blank' },
        h('div', { className: 'dsh-mcp-ctx-blank-title' }, t('还没有会话发出过请求')),
        h('div', { className: 'dsh-mcp-ctx-blank-note' }, t('跑起来之后，这里会显示每个会话占用了多少上下文。')),
      ),
    )
  }
  // ⚠️ 不要叫 window：那是浏览器全局，同名会让 ResizeObserver 兜底路径读错东西。
  const ratio = budget.ratio
  // 单位：宿主给了至少一个价格就按 token 排布，否则整面退化成"字符"。
  // 'token' 中英同形，所以**不过 t()**——给同形译文建词典条目会被死键检查判掉。
  const priced = items.some((item) => typeof item.tokens === 'number')
  const unit = priced ? 'token' : t('字符')
  const valueOf = (item) => (priced ? item.tokens : item.chars)
  // 分母取宿主给的 `totals.itemTokens`（**封顶前**的全量和），不拿手里这些条目现加：
  // 宿主每类最多带 24 条，自己加出来的和会偏小，于是换算系数把缺口摊到剩下的条目上——
  // 数字变大、还"加得起来"。这正是这个面板反复要避免的那种假精确。
  const carried = items.reduce((sum, item) => sum + (Number.isFinite(valueOf(item)) ? valueOf(item) : 0), 0)
  const sumOfItems = priced && Number.isFinite(report.totals?.itemTokens) && report.totals.itemTokens > 0
    ? report.totals.itemTokens
    : carried
  // 等比换算：把估算构成放大/缩小到**真实总量**（构成内比例不变，各处数字加起来对得上）。
  //
  // ⚠️ 只在**每一类都有价格**（宿主 `totals.measured`）时才换算。缺了某一类的价格时，剩下
  // 几类会被按 `used/已量总和` 放大——看起来仍然铺满、仍然"对得上总量"，实际每个数都偏大，
  // 而偏大的幅度正是缺失的那一类所占的份额（工具定义常见 10~20%）。这是把"未知"算成"零"
  // 的一种变体，且它伪装成完整。此时宁可不换算：数字是估算原值，缺口留在图上。
  const measured = report.totals?.measured === true
  const factor = priced && measured && typeof used === 'number' && sumOfItems > 0 ? used / sumOfItems : 1
  /**
   * 一个条目在**当前尺度**下的大小。
   *
   * ⚠️ 字段必须按 `priced` 选，**不能靠调用方记得传**：曾经写成 `sizeOf(item, field)` 且
   * 默认 `field` 落到 `chars`，于是有 token 价格时块图与明细显示的全是字符数
   * （真机：图例 44K、格子 175K，同一屏两个数）。这类"可选参数默认值错"只有对比两处
   * 数字才看得出来，所以这里不给参数。
   */
  const sizeOf = (item) => {
    const raw = priced ? item.tokens : item.chars
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0
    return Math.max(1, Math.round(raw * factor))
  }
  const remaining = typeof budget.remaining === 'number' ? budget.remaining : null
  // ⚠️ **剩余空间与容量的单位必须跟着构成走**。构成在"有价格"时是 token、在只有字符账时是字符，
  // 而 `remaining` / `budget.window` 永远是 token。直接摆进同一个块图就是量纲混用
  // （真机：549K token 的剩余被 861K 字符的会话内容压成一小块）。
  // 换算口径：used 个 token 对应 sumOfItems 个字符，所以 1 个 token ≈ sumOfItems/used 个字符。
  const charPerToken = !priced && typeof used === 'number' && used > 0 && sumOfItems > 0 ? sumOfItems / used : 1
  const toDisplay = (tokenValue) => (typeof tokenValue !== 'number' || !Number.isFinite(tokenValue)
    ? null
    : priced ? tokenValue : Math.round(tokenValue * charPerToken))
  const remainingDisplay = toDisplay(remaining)
  const capacityDisplay = toDisplay(typeof windowTokens === 'number' ? windowTokens : null)
  const health = typeof ratio !== 'number' ? '' : ratio >= 0.8 ? ' err' : ratio >= 0.5 ? ' warn' : ' ok'
  const healthLabel = typeof ratio !== 'number' ? t('未知') : ratio >= 0.8 ? t('接近上限') : ratio >= 0.5 ? t('偏高') : t('健康')
  const avgRequest = billed.requests > 0 && typeof used === 'number' ? billed.prompt / billed.requests : null
  const room = remaining !== null && avgRequest !== null && avgRequest > 0 ? Math.floor(remaining / avgRequest) : null

  // ── 构成：按**分类固定顺序**聚合（不按面积），分类内按大小降序 ──────────────
  //
  // 每列最多 `CHART_ITEM_LIMIT` 块：长会话的「会话内容」是按轮的（真机 400+ 轮），全画出来
  // 就是几百条 1px 高的色带，既看不见也点不到。取最大的几项 + 一块"其余"，饼图/块图都是
  // 这个读法；剩下的条数写在那一块上，不悄悄丢。
  //
  // 这里的排序与宿主"分类内按大小降序"同向且同序（缩放系数是常数，不改变大小关系），
  // 只是为了决定**折叠哪几项**——不是第二个排序真相源（明细列表那边就不排，见 ⑥）。
  const chartItemsOf = (own, kind, folded, kindValue) => {
    const mapped = own
      .map((item) => ({ id: item.id, label: contextChartLabel(item), value: sizeOf(item) }))
      .sort((left, right) => right.value - left.value)
    const { items: head, rest } = capItems(mapped, CHART_ITEM_LIMIT)
    const hidden = (rest ? rest.count : 0) + (Number.isFinite(folded) ? folded : 0)
    if (hidden === 0) return head
    // 折叠块在窄列里放不下"其余 N 项"（实测被省略成「其…」），所以块里只写 `+N`，
    // 展开的说法放进 title。
    //
    // 它的大小 = **这一类总量 − 已画出的那些**：宿主折叠掉的那 N 条没有单条大小，但它们的
    // 合计是已知的（分类合计）。用"手里这些的和"当块值会让那一截在列里显得比实际小得多。
    const headSum = head.reduce((sum, item) => sum + item.value, 0)
    const restValue = Number.isFinite(kindValue) ? Math.max(1, Math.round(kindValue) - headSum) : (rest ? rest.value : 1)
    return [...head, {
      id: 'rest:' + kind,
      label: '+' + hidden,
      title: t('其余 {count} 项', { count: hidden }),
      value: restValue,
    }]
  }
  const kindDeclared = (kind) => (Array.isArray(report.kinds) ? report.kinds : []).find((entry) => entry.kind === kind) || null
  // 宿主每类最多带 `MAX_ITEMS_PER_KIND` 条，没带过来的条数在 `folded` 里——"其余 N 项"要把
  // 这两笔加起来，否则长会话会被报少一大截（"其余 3 项"其实是 1403 项）。
  const foldedOf = (kind) => {
    const declared = kindDeclared(kind)
    return declared && Number.isFinite(declared.folded) ? declared.folded : 0
  }
  const kindTotals = new Map()
  for (const kind of CONTEXT_KIND_ORDER) {
    const own = items.filter((item) => item.kind === kind)
    if (own.length === 0) continue
    // 分类合计优先取宿主给的 kinds（唯一真源），没有再按条目求和。
    const declared = kindDeclared(kind)
    const tokens = declared && Number.isFinite(declared.tokens) ? declared.tokens : own.reduce((sum, item) => sum + (Number.isFinite(item.tokens) ? item.tokens : 0), 0)
    const chars = declared && Number.isFinite(declared.chars) ? declared.chars : own.reduce((sum, item) => sum + (Number.isFinite(item.chars) ? item.chars : 0), 0)
    const value = priced ? tokens : chars
    kindTotals.set(kind, {
      kind,
      label: CONTEXT_KIND_LABELS[kind] || kind,
      value: Number.isFinite(value) ? value * factor : 0,
      count: own.length,
      items: chartItemsOf(own, kind, foldedOf(kind), Number.isFinite(value) ? value * factor : 0),
    })
  }
  // 只画**有量**的分类。值为 0 的类不是"谁占着"，画出来只会多一条没有意义的边
  // （早先按面积全局排布时更糟：0 会被抬成占满屏幕的一整块，比不画还误导）。
  const segments = CONTEXT_KIND_ORDER
    .map((kind) => kindTotals.get(kind))
    .filter(Boolean)
    .filter((segment) => segment.value > 0)

  const layout = layoutColumns(
    [
      ...segments.map((segment) => ({ ...segment, value: Math.max(1, Math.round(segment.value)) })),
      // 剩余空间作为**最后一列**（不是第一列）。真机反馈说"剩余的显示在左边有点反直觉"——
      // 那是按面积降序的必然结果。分类固定顺序 + 剩余放尾部，读者从左往右看的是
      // "谁占着"，最右边那列才是"还剩多少"，与进度条的直觉一致。
      ...(remainingDisplay !== null && remainingDisplay > 0
        ? [{
          kind: 'free',
          label: t('剩余空间'),
          value: remainingDisplay,
          items: [{ id: 'free', label: t('剩余'), value: remainingDisplay }],
        }]
        : []),
    ],
    box.w || 760,
    box.h || 288,
  )
  const grid = buildGridCells(
    segments.map((segment) => ({ kind: segment.kind, value: Math.max(1, Math.round(segment.value)) })),
    capacityDisplay,
    420,
  )

  /**
   * 图例项。**可点**：点一下把明细筛到这一类，再点一下回「全部」。
   *
   * 为什么让图例承载这个动作，而不是再发明一个筛选器：块图与明细本来就是同一件事的
   * 两种视图（谁占着 / 具体是谁），而图例已经写着每类的名字与数值；把"只看这一类"挂在
   * 它身上，读者不需要先在图里点中小色块（窄列点不到）再去别处找筛选。
   *
   * ⚠️ **图例只给绝对量，不给百分比**。曾经每项后面跟一个占比，而那个占比的分母是
   * 「各分类之和」（不含剩余空间），与工具卡里「占已用」的百分比（分母是已用）**不是同一件事**。
   * 同一屏出现两个都写成 77% 的数、含义却不同，正是最容易被当成算错的那种"假一致"。
   * 比例只留一处（工具卡，且把分母写出来）；图例用绝对 token + 比例条 + 块图表达轻重。
   */
  const legendItem = (segment) => h('button', {
    key: 'legend:' + segment.kind,
    type: 'button',
    'aria-pressed': filter === segment.kind,
    className: 'dsh-mcp-ctx-legend-item pick' + (filter === segment.kind ? ' sel' : ''),
    title: exactTitle(Math.round(segment.value), unit),
    onClick: () => setFilter((current) => (current === segment.kind ? 'all' : segment.kind)),
  },
    h('span', { className: 'dsh-mcp-ctx-dot kind-' + segment.kind }),
    h('span', { className: 'dsh-mcp-ctx-legend-label' }, t(segment.label)),
    h('span', { className: 'dsh-mcp-ctx-legend-size' }, formatTokens(segment.value) + ' ' + unit),
  )
  const legend = segments.length === 0 && remainingDisplay === null ? null : h('div', { className: 'dsh-mcp-ctx-legend' },
    ...segments.map(legendItem),
    // 剩余空间不是"可筛的一类"：它没有明细行，点了也筛不出东西，所以保持不可点。
    remainingDisplay !== null ? h('span', { className: 'dsh-mcp-ctx-legend-item free', title: exactTitle(remaining, 'token') },
      h('span', { className: 'dsh-mcp-ctx-dot kind-free' }),
      h('span', { className: 'dsh-mcp-ctx-legend-label' }, t('剩余空间')),
      h('span', { className: 'dsh-mcp-ctx-legend-size' }, formatTokens(remainingDisplay) + ' ' + unit),
    ) : null,
  )

  // 比例总览条：一条 10px 高的堆叠条，把"谁占着"在一行里说完。
  // 它补的是块图在窄列里看不清的那一半：块图给"大小关系"，这一条给"精确比例"，
  // 具体数字在图例里（同一尺度、同一份 segments，不另算一遍）。
  // aria-hidden：它是同一份数据的第三种画法，读屏读图例与明细就够了。
  const strip = segments.length === 0 ? null : h('div', { className: 'dsh-mcp-ctx-strip', 'aria-hidden': 'true' },
    ...segments.map((segment) => h('span', {
      key: 'strip:' + segment.kind,
      className: 'dsh-mcp-ctx-strip-seg kind-' + segment.kind,
      // flex-grow 就是值本身：一条里每一段的宽度严格按值分配，不需要再算百分比。
      style: { flex: Math.max(1, Math.round(segment.value)) + ' 1 0' },
    })),
  )

  // ── 顶部：总览 + 缓存 ────────────────────────────────────────────────────
  const overview = h('div', { className: 'dsh-mcp-ctx-overview' },
    h('div', { className: 'dsh-mcp-ctx-card wide' },
      h('div', { className: 'dsh-mcp-ctx-card-label' }, t('已用上下文'), h('span', { className: 'dsh-mcp-ctx-badge' + health }, healthLabel)),
      h('div', { className: 'dsh-mcp-ctx-card-value' },
        // 还没发出过请求时没有"已用"这个数：只放一个破折号，不画成「— / 1.0M token」——
        // 那样读起来像"用量正好是 0"，而真实情况是"还不知道"。
        used === null
          ? h('b', null, '—')
          : h(React2.Fragment, null,
            h('b', null, formatTokens(used)),
            h('span', { className: 'dsh-mcp-ctx-card-sep' }, '/'),
            h('span', { className: 'dsh-mcp-ctx-card-cap' }, formatTokens(windowTokens)),
            h('span', { className: 'dsh-mcp-ctx-card-unit' }, 'token'),
          ),
      ),
      h('div', { className: 'dsh-mcp-ctx-card-note' },
        // 没有 ratio 就**什么都不写**：卡片上那个破折号已经把"没有这个数"说完了，
        // 再补一句"还没发出过请求"在"发过请求但提供方没回用量"时还是**假的**。
        typeof ratio === 'number'
          ? t('已用 {percent} · 还剩 {free}', { percent: formatPercent(ratio), free: formatTokens(remaining) })
          : null,
        room === null ? null : t(' · 大约还能发 {count} 条', { count: room }),
      ),
      typeof ratio === 'number'
        ? h('div', { className: 'dsh-mcp-ctx-meter', role: 'img', 'aria-label': t('已用上下文 {percent}', { percent: formatPercent(ratio) }) },
          h('span', { className: 'dsh-mcp-ctx-meter-fill' + health, style: { width: Math.min(100, Math.max(0.5, ratio * 100)) + '%' } }))
        : null,
    ),
    h('div', { className: 'dsh-mcp-ctx-card' },
      h('div', { className: 'dsh-mcp-ctx-card-label' }, t('提示词缓存')),
      h('div', { className: 'dsh-mcp-ctx-card-value sm' }, formatPercent(cache.hitRate), h('span', { className: 'dsh-mcp-ctx-card-unit' }, t('命中'))),
      h('div', { className: 'dsh-mcp-ctx-card-note' },
        // 命中率已经是主角（上面那个大数字），这里只补**要全额付费的那部分**。
        // 曾经写"616K 来自缓存 · 39K 新增"：一半是上面那个百分比已经说完的事，而且在窄面板
        // 里正好挤出换行（"新增"被拆到第二行）。一个事实只说一次。
        typeof cache.fresh === 'number'
          ? t('新增 {fresh}', { fresh: formatTokens(cache.fresh) })
          : t('整场 {percent}', { percent: formatPercent(cache.sessionHitRate) }),
      ),
      // 没有命中率就不画这条进度条：0.5% 宽的空条读起来是"命中 0%"，而真实情况是"不知道"。
      // 上面那个大数字已经写着破折号，这里留白就够（与左边"已用上下文"同一条纪律）。
      typeof cache.hitRate === 'number'
        ? h('div', { className: 'dsh-mcp-ctx-meter thin' },
          h('span', { className: 'dsh-mcp-ctx-meter-fill ok', style: { width: Math.min(100, Math.max(0.5, cache.hitRate * 100)) + '%' } }))
        : null,
    ),
  )

  // ── 构成：视图切换 + 两种画法 ─────────────────────────────────────────────
  const viewSwitch = h('div', { className: 'dsh-mcp-ctx-viewswitch', role: 'group', 'aria-label': t('构成视图') },
    ...[['treemap', t('块图')], ['grid', t('网格')]].map(([id, label]) => h('button', {
      key: 'view:' + id,
      type: 'button',
      'aria-pressed': view === id,
      className: view === id ? 'sel' : '',
      onClick: () => setView(id),
    }, label)),
  )

  // 图表对读屏是噪声：每个色块只是一个数字，而它要说的事在图例里**已经是文字**了
  // （分类名 + 数值），明细里还有逐项数字。所以整块 aria-hidden，别让读屏逐块念。
  const treemap = h('div', { className: 'dsh-mcp-ctx-map', ref: boxRef, 'aria-hidden': 'true', style: { height: (box.h || 288) + 'px' } },
    layout.tiles.length === 0
      ? h('div', { className: 'dsh-mcp-ctx-empty' }, t('还没有可排布的上下文内容'))
      : layout.tiles.map((tile) => {
        // 标签要**宽**也要**高**：列宽现在按真实占比分，小分类只有几像素，放标签只会得到
        // 一条被裁掉的色带。放不下就不放——图例就是那张对照表，悬停的 title 也带全名。
        const hasLabel = tile.h >= 38 && tile.w >= 44
        const hasSize = tile.h >= 38 && tile.w >= 58
        return h('div', {
          key: tile.key,
          className: 'dsh-mcp-ctx-cell kind-' + tile.kind + (tile.kind === 'free' ? ' free' : ''),
          style: { left: tile.x + 'px', top: tile.y + 'px', width: tile.w + 'px', height: tile.h + 'px' },
          title: t('{label}：{size} {unit}', { label: tile.title ?? tile.label, size: formatTokens(tile.value), unit }),
        },
          hasLabel ? h('span', { className: 'dsh-mcp-ctx-cell-label' }, tile.label) : null,
          hasSize ? h('span', { className: 'dsh-mcp-ctx-cell-size' }, formatTokens(tile.value)) : null,
          !hasLabel && tile.w >= 40 && tile.h >= 18 ? h('span', { className: 'dsh-mcp-ctx-cell-size only' }, formatTokens(tile.value)) : null,
        )
      }),
  )

  const gridView = h('div', { className: 'dsh-mcp-ctx-grid' + (grid.capped ? ' capped' : ''), ref: boxRef, 'aria-hidden': 'true' },
    ...grid.cells.map((cell, index) => h('span', {
      key: 'cell:' + index,
      className: 'dsh-mcp-ctx-grid-cell kind-' + cell.kind,
      title: cell.kind === 'free' ? t('剩余空间') : t(CONTEXT_KIND_LABELS[cell.kind] || cell.kind),
    })),
  )

  const composition = h('section', { className: 'dsh-mcp-ctx-section dsh-mcp-ctx-composition' },
    h('div', { className: 'dsh-mcp-ctx-section-head' },
      h('h4', { className: 'dsh-mcp-ctx-section-title' }, t('上下文被谁占着')),
      h('div', { className: 'dsh-mcp-ctx-section-tools' },
        h('span', { className: 'dsh-mcp-ctx-section-hint' },
          view === 'grid'
            ? (grid.unit > 0 ? t('每格 {size}，共 {count} 格', { size: formatTokens(grid.unit), count: grid.cells.length }) : t('没有可画的内容'))
            : null),
        viewSwitch,
      ),
    ),
    // 先给"比例"，再给"图"：读者第一眼要的是"谁最大占几成"，不是先看一张要辨认的图。
    strip,
    view === 'treemap' ? treemap : gridView,
    legend,
  )

  // ── 工具：数量 / 占比 / 搜索 ──────────────────────────────────────────────
  //
  // 三格：工具数（多少）、占上下文（多大一块）、搜索次数（找过几次）。原来还有一格
  // 「搜索结果」单独报字符数——那个数对决策没有用；「占上下文」原来一格数字加一条占比条，
  // 两处说同一件事，现在合成一格：值就是占比，副标题给绝对量。
  const statTile = (label, value, note) => h('div', { className: 'dsh-mcp-ctx-stat', key: 'stat:' + label },
    h('span', { className: 'dsh-mcp-ctx-stat-value' }, value),
    h('span', { className: 'dsh-mcp-ctx-stat-label' }, label),
    note ? h('span', { className: 'dsh-mcp-ctx-stat-note' }, note) : null,
  )
  // ⚠️ 有 token 价格时**不能**拿字符数乘换算系数：那个系数是 token→token 的刻度，
  // 乘到字符上得到的是一个既不是字符也不是 token 的数（降级态里最容易出现的量纲混用）。
  const toolTokens = Number.isFinite(toolInfo.tokens)
    ? toolInfo.tokens * factor
    : (priced ? null : (Number.isFinite(toolInfo.chars) ? toolInfo.chars : null))
  const toolShare = Number.isFinite(toolTokens) && Number.isFinite(used) && used > 0 ? toolTokens / used : null
  // 目录状态一行（原「目录体检」）：多少台 MCP 的工具不随每轮发送、那份目录本身多大、
  // 有没有被上限截掉。只用**人话**，不出现"预算 / 延迟 / revision"这类实现词。
  const catalog = report.catalog || null
  const assembly = catalog?.lastAssembly ?? null
  const deferred = Array.isArray(catalog?.deferredServers) ? catalog.deferredServers : []
  const catalogParts = []
  if (deferred.length > 0) {
    // 「的工具」不是啰嗦：`names` 在超过三台时以"等 N 台"结尾，用「的」才能直接接上，
    // 写成"台 按需搜索"会多出一个看起来像错字空格。
    catalogParts.push(t('{names} 的工具按需搜索', { names: deferred.slice(0, 3).join(t('、')) + (deferred.length > 3 ? t(' 等 {count} 台', { count: deferred.length }) : '') }))
  }
  if (assembly && Number.isFinite(assembly.chars)) {
    // 行首那个「目录」标签已经说明了这是什么，这里不再重复一次"目录"。
    catalogParts.push(t('{chars} 字符／轮', { chars: Math.round(assembly.chars) }))
  }
  // 只在**被截断**时说；没截断就什么都不说——"没有截断"是一句没人需要的信息。
  if (assembly && Number.isFinite(assembly.truncated) && assembly.truncated > 0) {
    catalogParts.push(t('截掉 {count} 个', { count: assembly.truncated }))
  }
  const catalogLine = catalogParts.length === 0 ? null : h('div', { className: 'dsh-mcp-ctx-catalog' + (assembly && assembly.truncated > 0 ? ' warn' : '') },
    h('span', { className: 'dsh-mcp-ctx-catalog-label' }, t('目录')),
    h('span', { className: 'dsh-mcp-ctx-catalog-text' }, catalogParts.join(' · ')),
    assembly && assembly.truncated > 0
      // 给**下一步**，不解释机制：去哪里、改哪个名字，都用「工具」页上那个设置的原名
      // （那里叫「目录上限」，同一个设置只保留一个名字）。
      ? h('span', { className: 'dsh-mcp-ctx-catalog-hint' }, t('截掉的只能靠关键词碰运气；到「工具」页把「目录上限」调大就能全部列出。'))
      : null,
  )
  const toolsSection = h('section', { className: 'dsh-mcp-ctx-section' },
    h('div', { className: 'dsh-mcp-ctx-section-head' },
      h('h4', { className: 'dsh-mcp-ctx-section-title' }, t('工具')),
    ),
    h('div', { className: 'dsh-mcp-ctx-stats' },
      statTile(t('工具数'), toolInfo.total === null || toolInfo.total === undefined ? '—' : String(toolInfo.total), null),
      statTile(
        t('占上下文'),
        formatPercent(toolShare),
        // 把**分母**写出来：只写"8K token"时，旁边那个 77% 会被读成"占 1.0M 窗口的 77%"，
        // 而它其实是"占**已用**上下文的比例"。一个比例配一个可见的分母，歧义就没了。
        Number.isFinite(toolTokens)
          ? formatTokens(toolTokens) + ' / ' + (typeof used === 'number' ? formatTokens(used) : '—') + ' ' + unit
          : '—',
      ),
      statTile(t('搜索次数'), String(search.calls ?? 0), t('按名 {byName} · 关键词 {byKeyword}', { byName: search.byName ?? 0, byKeyword: search.byKeyword ?? 0 })),
    ),
    // 工具目录的状态（原来在工具页叫「目录体检」）：读者在这里已经知道"工具占多少"，
    // 紧接着回答"那份目录本身有多大、有没有被上限截掉"。放在这一卡里，不另开一块。
    catalogLine,
  )

  // ── 明细 ────────────────────────────────────────────────────────────────
  //
  // 会话内容在「全部」视图里**合成一行**（"会话内容 · 14 轮"）：逐轮明细是时间序列，下面的
  // 「每轮用掉多少」已经画得更好；把 14 行几乎一样的"第 N 轮 / 6 条消息"铺在这里，只会把
  // 真正有差别的那几行（工具名）挤下去。点「会话内容」筛选时再看逐轮。
  const conversationDeclared = kindDeclared('conversation')
  const conversationItems = items.filter((item) => item.kind === 'conversation')
  const conversationRow = conversationDeclared && conversationItems.length > 0
    ? {
      id: 'kind:conversation',
      kind: 'conversation',
      aggregate: true,
      // 值取宿主的分类合计（真的那才是全量，手里的条目可能被宿主的 24 条上限截过）。
      tokens: conversationDeclared.tokens,
      chars: conversationDeclared.chars,
      count: conversationDeclared.count,
      turn: null,
    }
    : null
  const withoutConversation = items.filter((item) => item.kind !== 'conversation')
  const filteredItems = filter === 'all'
    ? [...withoutConversation, ...(conversationRow ? [conversationRow] : [])]
    : items.filter((item) => item.kind === filter)
  const shownItems = filteredItems.slice(0, DETAIL_ROW_LIMIT)
  // 被折叠的 = 自己截掉的 + 宿主没随报告带过来的。只算自己那部分会把长会话报少一大截。
  const foldedInView = filter === 'all'
    ? CONTEXT_KIND_ORDER.filter((kind) => kind !== 'conversation').reduce((sum, kind) => sum + foldedOf(kind), 0)
    : foldedOf(filter)
  const restRows = filteredItems.length - shownItems.length + foldedInView
  const maxSize = shownItems.reduce((max, item) => Math.max(max, sizeOf(item)), 0) || 1
  const list = h('section', { className: 'dsh-mcp-ctx-section dsh-mcp-ctx-ranking' },
    h('div', { className: 'dsh-mcp-ctx-section-head' },
      h('h4', { className: 'dsh-mcp-ctx-section-title' }, t('明细')),
      h('div', { className: 'dsh-mcp-ctx-filter', role: 'group', 'aria-label': t('按分类筛选') },
        ...CONTEXT_FILTERS.map((entry) => h('button', {
          key: 'filter:' + entry.id,
          type: 'button',
          'aria-pressed': filter === entry.id,
          className: filter === entry.id ? 'sel' : '',
          onClick: () => setFilter(entry.id),
        }, t(entry.label))),
      ),
    ),
    filteredItems.length === 0
      ? h('div', { className: 'dsh-mcp-ctx-empty' }, t('这一类还没有内容'))
      : h('div', { className: 'dsh-mcp-ctx-rows' },
        ...shownItems.map((item) => h('div', { className: 'dsh-mcp-ctx-row', key: 'row:' + item.id },
          h('span', { className: 'dsh-mcp-ctx-dot kind-' + item.kind }),
          // title 给系统提示词的首行之类放不进一行的内容；副标题是数量，不是句子。
          h('span', { className: 'dsh-mcp-ctx-row-label', title: contextItemSub(item) || '' }, contextItemLabel(item)),
          contextItemSub(item) ? h('span', { className: 'dsh-mcp-ctx-row-sub' }, contextItemSub(item)) : null,
          h('span', { className: 'dsh-mcp-ctx-row-bar' },
            h('span', { className: 'dsh-mcp-ctx-row-fill kind-' + item.kind, style: { width: Math.max(1, Math.round((sizeOf(item) / maxSize) * 100)) + '%' } })),
          h('span', { className: 'dsh-mcp-ctx-row-size', title: exactTitle(valueOf(item), unit) }, formatTokens(sizeOf(item))),
        )),
        restRows > 0 ? h('div', { className: 'dsh-mcp-ctx-more' }, t('其余 {count} 项', { count: restRows })) : null,
      ),
  )

  // ── 各轮规模 ─────────────────────────────────────────────────────────────
  const turns = Array.isArray(report.turns) ? report.turns : []
  const maxTurn = turns.reduce((max, turn) => Math.max(max, turn.prompt || 0), 0) || 1
  const latestTurn = turns.length > 0 ? turns[turns.length - 1] : null
  /**
   * 柱状图每根柱分两层：**底部是缓存读到的**、顶部是新付的。
   *
   * 为什么值得分（原来只有一根单色柱）：这一面要回答"上下文为什么长得这么快"，
   * 而"这一轮的增量有多少是新的、多少是缓存"直接决定它贵不贵。两层柱把这件事
   * 画在同一个高度刻度上，不用再去别处找命中率。
   * 颜色不是唯一线索：每根柱的 title 里同时写着总量与命中率（读屏与悬停都能拿到）。
   */
  const turnsBlock = turns.length === 0 ? null : h('section', { className: 'dsh-mcp-ctx-section dsh-mcp-ctx-trend' },
    h('div', { className: 'dsh-mcp-ctx-section-head' },
      h('h4', { className: 'dsh-mcp-ctx-section-title' }, t('每轮用掉多少')),
      // 峰值与最新值放在标题行：读者先知道"最高多少、现在多少"，再看形状。
      // 少了这两个数，一排柱子只能比出相对高低，说不出绝对量级。
      latestTurn === null
        ? null
        : h('span', { className: 'dsh-mcp-ctx-section-hint' },
          t('峰值 {peak} · 最新 {latest}', { peak: formatTokens(maxTurn), latest: formatTokens(latestTurn.prompt || 0) })),
    ),
    h('div', { className: 'dsh-mcp-ctx-turn-bars' },
      ...turns.slice(-60).map((turn) => h('span', {
        key: 'turn:' + turn.turn,
        className: 'dsh-mcp-ctx-turn-bar',
        title: t('第 {turn} 轮：{size} token（缓存命中 {cache}）', { turn: turn.turn, size: turn.prompt, cache: formatPercent(turn.prompt > 0 ? turn.cacheRead / turn.prompt : null) }),
      }, h('span', { className: 'dsh-mcp-ctx-turn-fill', style: { height: Math.max(4, Math.round((turn.prompt / maxTurn) * 100)) + '%' } },
        // 新增（未命中缓存）那一截，占本轮的 (prompt − cacheRead) / prompt。
        turn.prompt > 0 && typeof turn.cacheRead === 'number' && turn.cacheRead < turn.prompt
          ? h('span', {
            className: 'dsh-mcp-ctx-turn-fresh',
            style: { height: Math.max(2, Math.round(((turn.prompt - turn.cacheRead) / turn.prompt) * 100)) + '%' },
          })
          : null,
      ))),
    ),
    // 首尾刻度：一屏柱子横跨几十轮时，"第 1 根是哪一轮"不写出来就得靠数。
    h('div', { className: 'dsh-mcp-ctx-turn-axis' },
      h('span', null, t('第 {turn} 轮', { turn: turns[0].turn })),
      h('span', null, t('第 {turn} 轮', { turn: turns[turns.length - 1].turn })),
    ),
  )

  // ── 最近的搜索（从工具页搬来：它本来就在讲"上下文里发生了什么"）────────────
  //
  // 一次都没搜过就**整块不画**：工具卡里"搜索次数 0"已经把这件事说完了，
  // 再留一个空区块加一句"这个会话还没搜过工具"只是往页面上贴废话。
  const recent = Array.isArray(search.recent) ? search.recent : []
  const searchBlock = recent.length === 0 ? null : h('section', { className: 'dsh-mcp-ctx-section' },
    h('div', { className: 'dsh-mcp-ctx-section-head' },
      h('h4', { className: 'dsh-mcp-ctx-section-title' }, t('最近的工具搜索')),
    ),
    h('div', { className: 'dsh-mcp-ctx-rows' },
      ...recent.slice().reverse().map((entry, index) => h('div', { className: 'dsh-mcp-ctx-row search', key: 'search:' + index },
        h('span', { className: 'dsh-mcp-ctx-chip' + (entry.exact ? ' exact' : '') }, entry.exact ? t('按名') : t('关键词')),
        h('span', { className: 'dsh-mcp-ctx-row-label', title: entry.query }, entry.query || t('（空）')),
        typeof entry.chars === 'number' ? h('span', { className: 'dsh-mcp-ctx-row-size' }, t('{chars} 字符', { chars: entry.chars })) : null,
      )),
    ),
  )

  // 数据是哪一刻的：面板读的是**最近一次请求**的快照，正在跑的这一轮还没进去。
  // 不标注的话，用户看到数字不变会以为面板坏了（参考产品也都在这里标一句）。
  const freshness = session.running
    ? t('这是上一轮的读数，本轮还在生成')
    : t('这是最近一轮的读数')

  // 详情页顶部：一条**合并**的信息条——左边"你在看哪个会话"（多会话时带返回），
  // 右边"这份数字由什么模型、多少轮、什么时候读出来的"。
  //
  // 为什么合并（原来是"会话条 + 底部脚注"两处）：这两件事回答的是同一个问题——
  // "我看到的这组数字是谁的、什么时候的"。分在页面首尾，读的时候要在屏幕上跳一次；
  // 而原来那条脚注还兼职承载"读取失败/更新中"这些状态，落在最底部等于藏起来。
  //
  // 工作区名取宿主给的 `sessions[].workspace`，**不在这里切 cwd**：Windows 路径有 `\` 与 `/`
  // 两种分隔符，宿主切一次、这里再切一次就是两个真相源（同一个路径可能显示成两个名字）。
  // `active` 也是宿主算的（"这份报告讲的是哪个会话"）：客户端比 id 就是又算一遍。
  const currentEntry = sessions.find((entry) => entry.active === true) || null
  const workspace = currentEntry && typeof currentEntry.workspace === 'string' ? currentEntry.workspace : null
  const sessionChip = h('span', { className: 'dsh-mcp-ctx-session current' },
    workspace ? h('span', { className: 'dsh-mcp-ctx-session-ws', title: session.cwd || '' }, workspace) : null,
    h('span', { className: 'dsh-mcp-ctx-session-title' }, session.title || (session.id ? String(session.id).slice(0, 20) : t('未知会话'))),
  )
  const topBar = h('div', { className: 'dsh-mcp-ctx-top' },
    h('div', { className: 'dsh-mcp-ctx-top-left' },
      // 单会话不给"全部会话"（点了也没地方去），但仍要一个"会话"标签说明这行是什么。
      sessions.length > 1 ? back : h('span', { className: 'dsh-mcp-ctx-sessions-label' }, t('会话')),
      sessionChip,
    ),
    h('div', { className: 'dsh-mcp-ctx-top-meta' },
      // 模型是"尺子"：上限跟着模型走，换了模型就换了量程，所以它在，且在最左。
      route.model
        ? h('span', { className: 'dsh-mcp-ctx-top-model', title: [route.provider, route.model].filter(Boolean).join(' · ') }, route.model)
        : null,
      // 轮询失败时这份数字是**旧的**，而这恰恰是最容易被当成"现在的"的时候：
      // 说一句，不做成弹窗，也不抢占上面的主数字。
      error ? h('span', { className: 'dsh-mcp-ctx-top-err', role: 'status' }, t('读取失败，正在重试')) : null,
      error ? null : h('span', { className: 'dsh-mcp-ctx-top-fresh' + (session.running ? ' busy' : '') }, freshness),
      h('span', { className: 'dsh-mcp-ctx-top-meta-num' }, t('{turns} 轮', { turns: Number.isFinite(report.turnTotal) ? report.turnTotal : turns.length })),
      loading && !error ? h('span', { className: 'dsh-mcp-ctx-top-live' }, t('更新中')) : null,
    ),
  )

  // 三层结构，回答三个问题（顺序即阅读顺序，也是"重点"的所在）：
  //   ① 有多大 / 还剩多少 / 值不值 → hero（总量、缓存、工具三条 KPI 并排）
  //   ② 被谁占着，具体是谁 → duo（左图 + 右表，同一件事的两种视图，图例互相联动）
  //   ③ 过程与趋势 → insights（每轮规模 + 搜索记录；任一为空时整行不占位）
  //
  // 之前是七张等权卡片竖排：总量与工具被 288px 的块图隔开、图与表被工具卡插了一刀，
  // 于是"最大的那块占了快一半"这件事要滚两屏才能拼起来——这正是"太散、没重点"的来源。
  return h('div', { className: 'dsh-mcp-ctx' },
    topBar,
    h('div', { className: 'dsh-mcp-ctx-hero' }, overview, toolsSection),
    h('div', { className: 'dsh-mcp-ctx-duo' }, composition, list),
    turnsBlock === null && searchBlock === null
      ? null
      : h('div', { className: 'dsh-mcp-ctx-insights' }, turnsBlock, searchBlock),
  )
}
// ── 复制到另一个工作区 ───────────────────────────────────────────────────
// 默认全选源项目的 MCP、默认跳过目标同名条目：这两个默认值的方向一致——先让最常见的
// 「把 A 的配置搬给 B」一次点完，同时让"改动目标已有配置"必须由用户显式选一次。
const WorkspaceCopyModal = ({ open, onClose, call, busy, setBusy, onCopied, from, fromName, servers, workspaces }) => {
  const targets = useMemo(() => copyTargets(workspaces, from), [workspaces, from]);
  const [to, setTo] = useState('');
  const [names, setNames] = useState([]);
  const [overwrite, setOverwrite] = useState(false);
  const [error, setError] = useState('');
  // 计划与"算出它的那份输入"一起存：只有两者对得上，手上这份才是当前选择的结论（见 copyPlanKey）。
  const [preview, setPreview] = useState({ key: '', plan: null, error: '' });
  // 选了目标就先把结果算给用户看：写入前说清「目标已有哪几条同名、按当前选择会怎么处理」，
  // 而不是写完才在结果提示里告诉他有几条被跳过。判断全在 Host（resolveWorkspaceCopy），
  // 这里只渲染——所以预览与实际落盘不可能用两套规则。
  // 竞态靠 cleanup 的 cancelled 标志：React 保证下一次 effect 之前先跑 cleanup，卸载时也跑，
  // 所以"先发的请求后到"不可能覆盖后发的结果（多养一个序号 ref 只会让人以为 cancelled 不够用）。
  // 但 cancelled 只解决"谁写状态"，不解决"手上这份计划是不是当前选择的"——那是 requestKey 的事。
  const requestKey = copyPlanKey({ from, to, names, overwrite });
  useEffect(() => {
    if (!requestKey) { setPreview({ key: '', plan: null, error: '' }); return undefined; }
    let cancelled = false;
    (async () => {
      try {
        const res = await call('previewWorkspaceCopy', { from, to, names, overwrite });
        if (cancelled) return;
        if (!res?.ok) throw new Error(res?.error || t('无法预览目标工作区'));
        setPreview({ key: requestKey, plan: res, error: '' });
      } catch (e) {
        if (cancelled) return;
        setPreview({ key: requestKey, plan: null, error: String(e?.message || e) });
      }
    })();
    return () => { cancelled = true; };
  }, [requestKey, from, to, names, overwrite, call]);
  const planCurrent = preview.key === requestKey;
  // 计划过时只影响展示与"能不能按确认"；写入语义仍由 Host 在写锁内按最新配置重算。
  const ready = copyPlanReady(requestKey, preview);
  const plan = planCurrent ? preview.plan : null;
  const planError = planCurrent ? preview.error : '';
  // 打开时重置选择。**不能**依赖 servers：面板每 5s 轮询一次、每次都换数组引用，
  // 依赖它会让用户勾到一半就被重置回全选。
  useEffect(() => {
    if (!open) return;
    setTo('');
    setNames((servers || []).map((server) => server.serverName));
    setOverwrite(false);
    setError('');
    setPreview({ key: '', plan: null, error: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  const list = servers || [];
  const allSelected = list.length > 0 && names.length === list.length;
  const toggleName = (name, checked) => setNames((prev) => (checked ? (prev.includes(name) ? prev : [...prev, name]) : prev.filter((item) => item !== name)));
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await call('copyWorkspaceServers', { from, to, names, overwrite });
      if (!res?.ok) throw new Error(res?.error || t('复制失败'));
      onCopied(res);
      onClose();
    } catch (e) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose() },
    h(Dialog, { label: t('复制项目 MCP'), onClose },
      h('h3', null, t('复制项目 MCP 到另一个工作区')),
      h('div', { className: 'dsh-mcp-source-detail' }, t('源：{source}。复制在宿主内完成，配置与凭据不会经过浏览器。', { source: fromName || from })),
      h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('目标工作区')),
        targets.length
          ? h(Select, {
            className: 'dsh-mcp-copy-target',
            value: to,
            'aria-label': t('目标工作区'),
            placeholder: t('选择目标工作区…'),
            options: [
              { value: '', label: t('选择目标工作区…') },
              ...targets.map((ws) => ({
                value: ws.path,
                label: t('{name}（{count} 个 MCP）{suffix}', { name: ws.name, count: ws.serverCount, suffix: ws.error ? t(' · 配置无效') : '' }),
              })),
            ],
            onChange: (e) => setTo(e.target.value),
          })
          : h('div', { className: 'dsh-mcp-source-detail' }, t('没有其他已注册的工作区：先在 DSH 里打开另一个项目，它会出现在顶部标签页里。')),
      ),
      targets.length ? h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('要复制的 MCP（{selected}/{total}）', { selected: Math.min(names.length, list.length), total: list.length })),
        h('div', { className: 'dsh-mcp-check-toolbar' },
          h('button', { type: 'button', className: 'dsh-mcp-btn sm ghost', onClick: () => setNames(allSelected ? [] : list.map((server) => server.serverName)) }, allSelected ? t('全不选') : t('全选')),
          h('span', null, t('目标已有同名条目时按下方选择处理')),
        ),
        h('div', { className: 'dsh-mcp-check-list' }, list.map((server) => h('label', { key: server.serverName, className: 'dsh-mcp-check-row' },
          h('input', { type: 'checkbox', checked: names.includes(server.serverName), onChange: (e) => toggleName(server.serverName, e.target.checked) }),
          h('span', { className: 'dsh-mcp-check-name' }, server.serverName),
          h('span', { className: 'dsh-mcp-check-meta' }, server.transport === 'http' ? 'HTTP' : 'stdio'),
        ))),
      ) : null,
      targets.length ? h('div', { className: 'dsh-mcp-radio-row' },
        h('label', { className: overwrite ? '' : 'sel' }, h('input', { type: 'radio', checked: !overwrite, onChange: () => setOverwrite(false) }), t('跳过目标同名')),
        h('label', { className: overwrite ? 'sel' : '' }, h('input', { type: 'radio', checked: overwrite, onChange: () => setOverwrite(true) }), t('覆盖目标同名')),
      ) : null,
      to ? h('div', { className: 'dsh-mcp-field' },
        h('label', null, t('写入结果预览')),
        planError ? h('div', { className: 'dsh-mcp-d-err' }, planError) : null,
        plan
          ? h('div', { className: 'dsh-mcp-card dsh-mcp-import-preview' }, copyPlanText(plan))
          : (planError ? null : h('div', { className: 'dsh-mcp-source-detail' }, planCurrent ? t('正在读取目标工作区配置…') : t('选择已变化，正在按当前选择重算…'))),
      ) : null,
      error ? h('div', { className: 'dsh-mcp-d-err' }, error) : null,
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: onClose, children: t('取消') }),
        h(Btn, { cls: 'primary', onClick: submit, disabled: busy || !ready, title: ready ? '' : t('等预览算出当前选择的结果'), children: busy ? t('复制中…') : t('复制') }),
      ),
    ),
  );
};

const POLL_INTERVAL_MS = 5000;
/**
 * 面板顶部通知条的计算：**顺序与条件**是这一块的全部价值，所以它是一个可以单测的纯函数。
 *
 * 顺序固定（有真机依据）：降级 → 读取失败 → 项目级故障 → 更新。前三条是「现在有问题」，
 * 更新是纯增值信息，排最后（它本来就不该抢注意力）。
 *
 * 抽出来的理由不是"少 73 行"，而是这四条的**互斥与共存规则**原先只能靠读 500 行 JSX 才知道：
 *   · 技能服务缺失要在 **MCP 面也**说（否则用户以为是自己没技能，其实是宿主没挂 dsh-skill）；
 *   · 项目级故障（挂载/作用域/restrict）只在项目作用域下说——全局页没有这些概念；
 *   · 更新提示在 done 阶段**不得**再读 updateHint（那时宿主已把它刷成"已是最新"）。
 * 这些规则现在是函数的输入输出，能直接被用例钉住（见 test/panel-chrome.test.mjs 的新用例）。
 */
function buildNotices({ skillsService, flash, error, mountErrors, scopeErrors, restrictError, scope, ability, workspaceStatus, workspacePaths, selectedWorkspaceInvalid: explicitSelectedWorkspaceInvalid, sharedConfig, updateHint, upgradeState, runUpgrade, dismissUpdateHint, liveAgents, refreshing, load }) {
  const workspacePage = ability === 'mcp' || ability === 'skills';
  const workspaceFailureDetail = workspaceStatus?.error?.detail || workspaceStatus?.error?.message || '';
  const selectedWorkspaceInvalid = typeof explicitSelectedWorkspaceInvalid === 'boolean'
    ? explicitSelectedWorkspaceInvalid
    : scope !== 'global'
      && workspaceStatus?.ready
      && !(workspacePaths || []).includes(scope);
  return [
    // 技能服务缺失：**在 MCP 面也要说**。MCP 面照常可用，但用户切到技能面时不能
    // 只看到一个空列表——他需要知道是宿主没挂 dsh-skill，而不是自己没有技能。
    skillsService.state === 'down'
      ? h(Notice, {
        key: 'skills-down', tone: 'err', icon: 'shield',
        title: t('宿主 skills 服务未就绪，技能面已降级'),
        children: t('未取到 remote.skillsManager（{reason}）。技能面不可用，MCP 面不受影响。', { reason: skillsService.error || t('原因未知') }),
        actions: [h(Btn, { key: 'how', cls: 'sm', onClick: () => flash(t('检查宿主是否挂载并启用了 @deepseek-ai/dsh-skill')), children: t('排查') })],
      })
      : null,
    workspacePage && workspaceStatus?.error
      ? h(Notice, {
        key: 'workspace-registry-failed', tone: 'err', icon: 'warn',
        title: t('项目列表读取失败'),
        children: t('无法读取宿主工作区列表，项目级 MCP 和技能暂时不可用；全局配置仍可使用。请重试。')
          + (workspaceFailureDetail ? ' ' + workspaceFailureDetail : ''),
        actions: [h(Btn, { key: 'retry', cls: 'sm', onClick: () => load(true), disabled: refreshing, children: t('重试') })],
      })
      : workspacePage && workspaceStatus?.empty
        ? h(Notice, {
          key: 'workspace-empty', tone: 'info', icon: 'info',
          title: t('尚未登记项目'),
          children: t('先在 DSH 中打开项目，再点刷新；已登记项目会显示在这里。'),
          actions: [h(Btn, { key: 'refresh', cls: 'sm', onClick: () => load(true), disabled: refreshing, children: t('刷新') })],
        })
        : null,
    selectedWorkspaceInvalid && !workspaceStatus?.error
      ? h(Notice, {
        key: 'workspace-selection-invalid', tone: 'warn', icon: 'warn',
        title: t('所选项目已不可用'),
        children: t('所选项目不在当前已登记列表中。操作仍锁定在该项目，不会改投全局；请刷新或切回全局。'),
        actions: [h(Btn, { key: 'retry', cls: 'sm', onClick: () => load(true), disabled: refreshing, children: t('重试') })],
      })
      : null,
    sharedConfig && !workspaceStatus?.error && !selectedWorkspaceInvalid && workspacePage
      ? h(Notice, {
        key: 'workspace-shared-config', tone: 'info', icon: 'info',
        title: t('多个项目标题共享同一配置目录'),
        children: t('切换这些标题会读写同一份项目 MCP 和技能配置；复制目标已排除共享根。'),
      })
      : null,
    error
      ? h(Notice, {
        key: 'load-failed', tone: 'err', icon: 'warn',
        title: t('MCP 配置读取失败'),
        children: error,
        actions: [h(Btn, { key: 'retry', cls: 'sm', onClick: () => load(true), disabled: refreshing, children: t('重试') })],
      })
      : null,
    scope !== 'global' && mountErrors.length
      ? h(Notice, {
        key: 'mount-failed', tone: 'warn', icon: 'warn',
        title: t('{count} 个项目 MCP 未能挂载到会话', { count: mountErrors.length }),
        // 项目 MCP 是「该项目所有会话共享一份连接」，同一项目内不会因并发会话而撞名；这里只
        // 如实给出并发会话数作为上下文（挂载失败的常见外部原因），不再把它说成 serverName 占用。
        // 只列 serverName 等于把真因留给用户自己逐条点开，所以正文直接摆出首条原因（Host 记的
        // 官方原文；同名占用时还带「和谁同名」与根因），其余各条在详情里给全文。
        children: mountErrors.map((m) => m.serverName).join(t('、'))
          + t('。首个原因：{reason}　点开对应条目查看每一条的具体错误。', { reason: firstFailureReason(mountErrors[0]) })
          + (liveAgents > 1 ? t('　本项目当前有 {count} 个会话在运行。', { count: liveAgents }) : ''),
      })
      : null,
    scope !== 'global' && scopeErrors.length
      ? h(Notice, {
        key: 'scope-failed', tone: 'warn', icon: 'warn',
        // 「作用域隔离失败」说清后果：这批工具会出现在**所有**项目的会话里（不是只在这一个项目里
        // 少工具），所以它不是"某个 server 没配好"，而是这台机器的安装让作用域失效——横幅因此
        // 也必须带出原因，否则用户只会去查 MCP 配置。
        title: t('{count} 个项目 MCP 的工具无法隔离（会出现在所有项目的会话里）', { count: scopeErrors.length }),
        children: scopeErrors.map((m) => m.serverName).join(t('、'))
          + t('。首个原因：{reason}　点开对应条目查看每一条的具体错误。', { reason: firstFailureReason(scopeErrors[0]) }),
      })
      : null,
    scope !== 'global' && restrictError
      ? h(Notice, { key: 'restrict', tone: 'warn', icon: 'warn', title: t('屏蔽未能写入会话作用域'), children: restrictError.error })
      : null,
    // 更新条的存活条件：有新版本，**或者**刚升完（要告诉用户重启，否则「点完就消失」
    // 等于没说——实测就是这样：升级成功后 updateHint 立刻变成「已是最新」，这条随之消失）。
    (updateHint || upgradeState.phase === 'done') ? h(Notice, {
      key: 'update', tone: 'info', icon: 'up',
      title: upgradeState.phase === 'running'
        ? t('正在升级到 v{version}…', { version: upgradeState.version })
        // ⚠️ done 分支**不得**再读 updateHint 的字段：那时它已经是 null（宿主已认不出旧版）。
        : upgradeState.phase === 'done' ? t('已升级到 v{version}，重启宿主后生效', { version: upgradeState.version })
          : upgradeState.phase === 'failed' ? t('升级失败：{text}', { text: upgradeState.text })
            : upgradeState.phase === 'blocked' && upgradeState.reason === 'not-npm'
              ? t('本地链接安装，无法一键升级{suffix}', { suffix: updateHint?.current ? t('（当前 v{version}）', { version: updateHint.current }) : '' })
              : t('新版本 v{version} 可用', { version: updateHint.latest }),
      children: upgradeState.phase === 'done' ? t('宿主代码在进程内执行，不重启等于没升级。') : t('升级由官方 pluginManager 执行，装完需要重启宿主。'),
      actions: [
        // 可升级时给按钮，否则退回链接。按钮只在探测确认过 service + npm 来源后出现——
        // 探测失败时这一整条与改动前完全一致，不会出现点了没反应的按钮。
        upgradeState.phase === 'idle' && upgradeState.spec
          ? h(Btn, { key: 'go', cls: 'sm primary', title: t('升级由官方 pluginManager 执行，装完需要重启宿主'), onClick: runUpgrade, children: t('升级') })
          : h('a', {
            key: 'link',
            className: 'dsh-mcp-btn sm',
            href: (updateHint && updateHint.url) || 'https://github.com/Imzl-zl/dsh-toolbox-ui/releases',
            target: '_blank',
            rel: 'noreferrer',
          }, upgradeState.phase === 'done' ? t('看这次改了什么') : t('查看更新方式')),
        h(Btn, { key: 'close', cls: 'icon ghost', title: t('本版本内不再提示'), onClick: dismissUpdateHint }, h(Icon, { d: ICONS.x })),
      ],
    }) : null,
  ].filter(Boolean);
}

function workspaceRegistryError(value) {
  const error = value?.error;
  const detail = typeof error === 'string'
    ? error
    : String(error?.detail ?? error?.message ?? error?.code ?? '');
  return {
    code: String(error?.code || 'WORKSPACE_LIST_FAILED'),
    detail,
    retryable: true,
  };
}

/**
 * 工作区列表有两种非正常界面状态：真实空列表与可重试的读取失败。
 * 两者都带 revision，让“失败空列表 → 恢复成空列表”也能触发技能重取。
 */
function normalizeWorkspaceList(response) {
  if (response?.ok === true) {
    const records = Array.isArray(response.workspaces) ? response.workspaces : [];
    return {
      ok: true,
      records,
      paths: [...new Set(records.map((record) => record?.path).filter((path) => typeof path === 'string' && path !== ''))],
      revision: response.revision ?? `workspace:ok:${JSON.stringify(records)}`,
      error: null,
    };
  }
  const error = workspaceRegistryError(response);
  return {
    ok: false,
    records: [],
    paths: [],
    revision: response?.revision ?? `workspace:error:${error.code}:${error.detail}`,
    error,
  };
}

function rejectedWorkspaceList(error) {
  return normalizeWorkspaceList({
    ok: false,
    workspaces: [],
    error: {
      code: error?.code || 'WORKSPACE_LIST_RPC_FAILED',
      detail: String(error?.message || error),
    },
  });
}

const EMPTY_WORKSPACE_VIEW = {
  records: [], paths: [], revision: null, error: null, ready: false,
};



/**
 * 明文按钮的状态机：哪一条已展开、哪一条正在读、代次什么时候失效。
 *
 * 为什么抽成 hook：这是**一套协议**，不是十个独立状态——
 *   · `revealRevisionRef` 与 `revealGeneration` 必须一起变，否则"配置变了但明文还挂着"与
 *     "切换服务器后旧响应回写到新行上"会各自单独发生；
 *   · 折叠、去重、代次校验三处必须读同一份 `revealed`，散在组件里只能靠人眼对。
 * 抽出来之后它在组件里只剩一次调用，而加载与轮询那一大块不再需要关心明文。
 */
function useReveal({ call, scope, resetOn, flash }) {
  const revealRevisionRef = useRef('');
  const [revealed, setRevealed] = useState({});
  const revealGeneration = useRef(0);
  const clearRevealed = useCallback(() => {
    clearRevealState(revealGeneration, setRevealed);
  }, []);
  const revealValue = useCallback(async (server, field, key) => {
    if (!server.managed) throw new Error(t('该 MCP 来自其他配置层，配置只读，无法查看具体值'));
    const res = server.scope === 'workspace'
      ? await call('revealWorkspaceServer', { wsPath: scope, name: server.serverName, field, key })
      : await call('reveal', { name: server.serverName, field, key });
    if (!res?.ok) throw new Error(res?.error || t('读取配置失败'));
    return res.value;
  }, [call, scope]);
  const onReveal = useCallback(async (server, field, key) => {
    const id = server.serverName + ':' + field + (key !== undefined ? ':' + key : '');
    if (revealed[id]?.value !== undefined) { setRevealed((prev) => ({ ...prev, [id]: false })); return; }
    if (revealed[id]?.pending) return;
    const generation = revealGeneration.current;
    setRevealed((prev) => ({ ...prev, [id]: { pending: true } }));
    try {
      const value = await revealValue(server, field, key);
      if (generation !== revealGeneration.current) return;
      setRevealed((prev) => ({ ...prev, [id]: { value, field, key } }));
    } catch (e) {
      if (generation !== revealGeneration.current) return;
      setRevealed((prev) => ({ ...prev, [id]: false }));
      flash(String(e?.message || e), 'err');
    }
  }, [flash, revealValue, revealed]);
  // 选中项随时会变：上一台服务器的明文不能跟着留在界面上。
  useEffect(() => { clearRevealed(); }, [resetOn, clearRevealed]);
  return { revealed, revealRevisionRef, revealGeneration, clearRevealed, revealValue, onReveal };
}

/**
 * 面板的数据面：一次可见工具收集之外的全部加载状态（列表、诊断、作用域工作区）。
 *
 * 为什么抽成 hook：这十份状态由一个**隐式协议**串着——
 *   · `loadSeq` 决定"这个响应还算不算数"；
 *   · `revisionRef` 决定"内容没变就别重渲染"，于是**乐观更新后必须主动作废它**
 *     （组件里那 5 处 `revisionRef.current = ''` 就是这条协议，包装成 `invalidate()` 之后
 *     它有了名字，也不再要求调用方知道 revision 是什么）；
 *   · `manualRefreshSeq` 决定"转圈什么时候停"。
 * 三者只要有一处单独改动，症状都是"界面停在旧数据"或"转圈不停"，而它们在 973 行里
 * 相隔几百行、各改各的。收进一个 hook 之后，这套协议只有一个地方能改。
 */
function useMcpServers({ call, scope, enabled, timer, flash, revealRevisionRef, clearRevealed, diagEnabled }) {
  const [servers, setServers] = useState([]);
  const [error, setError] = useState('');
  // 宿主侧摘要（{ available, absent, error }）：list / getWorkspaceView 都带；error 非空时
  // 列表上方显示诊断条。缺席（旧宿主/精简组合）是正常态，不显示任何东西。
  const [host, setHost] = useState(null);
  const [refreshingSource, setRefreshingSource] = useState(null);
  const [workspaceView, setWorkspaceView] = useState(() => EMPTY_WORKSPACE_VIEW);
  const source = useMemo(() => ({ call, scope, enabled }), [call, scope, enabled]);
  const activeSource = useRef(null);
  // Note: 延时回调也归发起时的视图 —— .agents/notes/implemented/2026-11-23-toolbox-async-view-ownership.md
  useLayoutEffect(() => {
    activeSource.current = source;
    return () => { activeSource.current = null; };
  }, [source]);
  const [globalServers, setGlobalServers] = useState([]);
  const [exclude, setExclude] = useState([]);
  const [mountErrors, setMountErrors] = useState([]);
  const [scopeErrors, setScopeErrors] = useState([]);
  const [restrictError, setRestrictError] = useState(null);
  const [liveAgents, setLiveAgents] = useState(0);
  const loadSeq = useRef(0);
  const manualRefreshSeq = useRef(0);
  const revisionRef = useRef('');
  // 连接诊断的数据面（排障视图）：**只在展开时**取一次，不跟主轮询——refs/sessions 只在
  // “有人忘了归还引用”时才有意义，常驻轮询只会给每次 5s 都多一个 RPC。
  const [diagRows, setDiagRows] = useState([]);
  const [diagError, setDiagError] = useState('');

  const load = useCallback(async (notify = false) => {
    const ownsSource = () => activeSource.current === source;
    if (!ownsSource()) return;
    const seq = ++loadSeq.current;
    const { call, scope: requestScope, enabled } = source;
    const isWorkspace = requestScope !== 'global';
    // 显式重试可以从共享横幅发起，不受后台轮询开关限制。
    const readView = enabled || notify;
    if (notify) { manualRefreshSeq.current = seq; setRefreshingSource(source); }
    const applyView = (async () => {
      if (!readView) return;
      const viewPromise = !readView ? null : (isWorkspace ? call('getWorkspaceView', { wsPath: requestScope }) : call('list'));
      try {
        const res = await viewPromise;
        if (!ownsSource() || seq !== loadSeq.current) return;
        if (res && res.ok) {
          setHost(res.host ?? null);
          if (isWorkspace) {
            const next = res.servers || [];
            setGlobalServers(res.global || []);
            setExclude(res.exclude || []);
            setMountErrors(res.mountErrors || []);
            setScopeErrors(res.scopeErrors || []);
            setRestrictError(res.restrictError || null);
            setLiveAgents(res.liveAgents || 0);
            setError(res.error || '');
            if (!Object.hasOwn(res, 'revision') || res.revision !== revisionRef.current) {
              revisionRef.current = res.revision || '';
              setServers(next);
            }
            if (notify) flash(t('已刷新项目 MCP，共 {count} 个', { count: next.length }));
          } else {
            const next = res.servers || [];
            if (consumeRevision(revealRevisionRef, res.revealRevision)) clearRevealed();
            const hasRevision = Object.hasOwn(res, 'revision');
            if (!hasRevision || res.revision !== revisionRef.current) {
              revisionRef.current = res.revision || '';
              setServers(next);
            }
            setError('');
            if (notify) flash(t('已刷新，共 {count} 个 MCP', { count: next.length }));
          }
        } else {
          const message = (res && res.error) || t('加载失败');
          setError(message);
          setHost(null);
          if (isWorkspace) {
            revisionRef.current = '';
            setServers([]);
          }
          if (notify) flash(message, 'err');
        }
      } catch (e) {
        if (!ownsSource() || seq !== loadSeq.current) return;
        const message = String((e && e.message) || e);
        setError(message);
        setHost(null);
        if (isWorkspace) {
          revisionRef.current = '';
          setServers([]);
        }
        if (notify) flash(message, 'err');
      }
    })();
    const applyWorkspaces = (async () => {
      let outcome;
      try {
        const response = await call('listWorkspaces');
        if (!ownsSource() || seq !== loadSeq.current) return;
        outcome = normalizeWorkspaceList(response);
      } catch (error) {
        if (!ownsSource() || seq !== loadSeq.current) return;
        outcome = rejectedWorkspaceList(error);
      }
      setWorkspaceView((current) => {
        if (current.ready && current.revision === outcome.revision) return current;
        const samePaths = outcome.ok
          && current.paths.length === outcome.paths.length
          && outcome.paths.every((path, index) => path === current.paths[index]);
        return {
          records: outcome.records,
          paths: samePaths ? current.paths : outcome.paths,
          revision: outcome.revision,
          error: outcome.error,
          ready: true,
        };
      });
    })();
    try {
      // 两个源各自落地：注册表慢或报错不能拖住全局 MCP。
      await Promise.all([applyView, applyWorkspaces]);
    } finally {
      if (notify && ownsSource() && manualRefreshSeq.current === seq) setRefreshingSource(null);
    }
  }, [source, clearRevealed, flash, revealRevisionRef]);

  useEffect(() => {
    load(false);
    const doc = typeof document === 'undefined' ? null : document;
    const reload = () => load(false);
    return enabled ? startVisibilityAwarePolling(doc, timer, POLL_INTERVAL_MS, reload) : onDocumentVisible(doc, reload);
  }, [load, timer, enabled]);

  useEffect(() => {
    if (!enabled || !diagEnabled || scope === 'global') return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await call('projectConnections');
        if (cancelled) return;
        if (res?.ok) { setDiagRows(Array.isArray(res.connections) ? res.connections : []); setDiagError(''); } else setDiagError(res?.error || t('读取连接诊断失败'));
      } catch (e) {
        if (!cancelled) setDiagError(String(e?.message || e));
      }
    })();
    return () => { cancelled = true; };
  }, [enabled, diagEnabled, scope, call]);
  /** 乐观更新之后必须调用：下一次 load 一定写回（否则 revision 没变，界面会停在本地猜测上）。 */
  const invalidate = useCallback(() => { revisionRef.current = ''; }, []);
  /**
   * 切换作用域：先让在途请求失效，再清掉旧作用域的视图数据。
   * 不这么做的话，新 scope 已渲染、旧 servers 仍在树里，用户会先看到「项目里有全局 MCP」，
   * 下一次刷新又消失（完整理由见调用点 switchScope）。
   */
  const resetScope = useCallback(() => {
    // 作为切换事件的一部分失效，而不是等 React 提交/清理 effect。
    activeSource.current = null;
    revisionRef.current = '';
    setRefreshingSource(null);
    setServers([]);
    setGlobalServers([]);
    setExclude([]);
    setMountErrors([]);
    setScopeErrors([]);
    setRestrictError(null);
    setLiveAgents(0);
    setError('');
    setHost(null);
  }, []);
  return {
    servers, error, host, refreshing: refreshingSource === source,
    workspaces: workspaceView.records, workspacePaths: workspaceView.paths,
    workspaceStatus: {
      ready: workspaceView.ready,
      error: workspaceView.error,
      empty: workspaceView.ready && workspaceView.error === null && workspaceView.records.length === 0,
      revision: workspaceView.revision,
    },
    globalServers, exclude, mountErrors, scopeErrors, restrictError, liveAgents,
    load, invalidate, resetScope, diagRows, diagError,
    setServers, setGlobalServers, setExclude,
  };
}

function onDocumentVisible(doc, run) {
  if (!doc || typeof doc.addEventListener !== 'function') return undefined;
  const onVisibilityChange = () => { if (doc.visibilityState !== 'hidden') run(); };
  doc.addEventListener('visibilitychange', onVisibilityChange);
  return () => doc.removeEventListener('visibilitychange', onVisibilityChange);
}

// 只有 MCP 面轮询连接状态；隐藏标签时暂停所有周期读取，恢复可见时补一次。
function startVisibilityAwarePolling(doc, timer, intervalMs, run) {
  const disposeInterval = timer.interval(() => { if (!doc || doc.visibilityState !== 'hidden') run(); }, intervalMs);
  const disposeVisibility = onDocumentVisible(doc, run);
  return () => { disposeInterval(); disposeVisibility?.(); };
}

function useSkillsService(callSkills) {
  const [skillsService, setSkillsService] = useState({ state: 'unknown', count: null, error: '' });
  const summaryEpoch = useRef(0);
  useEffect(() => {
    let cancelled = false;
    const epoch = ++summaryEpoch.current;
    setSkillsService({ state: 'unknown', count: null, error: '' });
    Promise.resolve().then(() => callSkills('list', { workspaces: [] })).then((res) => {
      if (cancelled || epoch !== summaryEpoch.current) return;
      if (res && res.ok) {
        // list 才是权威计数；探针只回答服务在不在。已有面板摘要时 epoch 已推进，旧探针不会覆盖。
        setSkillsService({ state: 'ready', count: null, error: '' });
        return;
      }
      setSkillsService({ state: 'down', count: null, error: (res && res.error) || t('技能服务未连接') });
    }).catch(() => {
      if (!cancelled && epoch === summaryEpoch.current) {
        setSkillsService({ state: 'down', count: null, error: t('技能服务未连接') });
      }
    });
    return () => { cancelled = true; };
  }, [callSkills]);
  const onSkillsSummary = useCallback((info) => {
    summaryEpoch.current += 1;
    setSkillsService((current) => ({ ...current, ...info }));
  }, []);
  return [skillsService, onSkillsSummary];
}

function workspacePresentation(workspaces, scope, scopeKey) {
  const list = Array.isArray(workspaces) ? workspaces : [];
  const selectedWorkspace = scope === 'global'
    ? null
    : (list.find((workspace) => workspaceScopeKey(workspace) === scopeKey) || null);
  const tabFor = (ws, key) => {
    const shared = ws.sharedConfig ? t('（共享配置）') : '';
    return {
      key,
      label: ws.name,
      count: ws.serverCount,
      title: ws.path + shared + (ws.error ? t('（配置无效：{error}）', { error: ws.error }) : ''),
    };
  };
  const scopeTabs = [{ key: 'global', label: t('全局') }];
  const toolScopeTabs = [{ key: 'global', label: t('全局') }];
  for (const ws of list) {
    scopeTabs.push(tabFor(ws, workspaceScopeKey(ws)));
    if (!toolScopeTabs.some((tab) => tab.key !== 'global' && sameWorkspacePath(tab.key, ws.path))) {
      toolScopeTabs.push(tabFor(ws, ws.path));
    }
  }
  const scopeName = scope === 'global'
    ? t('全局')
    : (selectedWorkspace?.path === scope ? selectedWorkspace.name : projectLabelOf(scope));
  const scopeChoices = [
    { key: 'global', label: t('全局（当前 profile）'), title: t('写入当前 Web profile 的 MCP 配置，所有项目共享') },
    ...list.map((ws) => ({
      key: workspaceScopeKey(ws),
      label: t('项目 {name}', { name: ws.name || projectLabelOf(ws.path) })
        + (ws.sharedConfig ? t('（共享配置）') : ''),
      title: t('{path}（.dsh/mcp.json，只对该项目的会话生效）', { path: ws.path })
        + (ws.sharedConfig ? ' ' + t('与其他项目标题共享同一配置目录') : ''),
    })),
  ];
  return { selectedWorkspace, scopeTabs, toolScopeTabs, scopeName, scopeChoices };
}

const McpTab = (props) => {
  const { remotes, onClose, floating, timer, pluginManager, connectionGeneration } = props;
  const call = remotes?.mcp;
  const callSkills = remotes?.skills;
  const callCompactor = remotes?.compactor;
  const panelRef = useRef(null);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [tools, setTools] = useState([]);
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // C2：延迟加载参数的表单。与 add/import 同一层：它也是"改宿主配置"的一次性动作。
  // 统一工具加载策略（内置 + MCP 同一套规则、可整体切换）。与「延迟参数」分开：
  // 一个是**有哪些工具该常驻**，一个是**搜索机制自己的预算**，混在一起会让人以为是同一件事。
  const [editTarget, setEditTarget] = useState(null);
  const [toast, setToast] = useState('');
  const [transportFilter, setTransportFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  // ---- workspace 项目层 ----
  const [scopeState, setScopeState] = useState({ key: 'global', path: 'global' });
  const scope = scopeState.path;
  const scopeKey = scopeState.key;
  const [ability, setAbility] = useState('mcp');
  const [mode, setMode] = useState('manage');
  const mcpActive = ability === 'mcp';
  // 从 MCP 详情的「工具」页签跳到工具页时，定位到那台服务器（只消费一次）。
  const [toolFocus, setToolFocus] = useState(null);
  const [globalOpen, setGlobalOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  // 连接诊断（R10）：宿主侧的 projectConnections 一直在，但面板没有入口。
  // **默认不取数**：它是排障视图，不该让每次打开项目页都多打一个 RPC；展开才问一次。
  const [diagOpen, setDiagOpen] = useState(false);
  const [updateHint, setUpdateHint] = useState(null);

  useEffect(() => {
    if (floating) panelRef.current?.focus();
  }, [floating]);

  const flash = useCallback(
    (msg, kind) => {
      setToast({ msg, kind: kind || 'ok' });
      timer.timeout(() => setToast(''), 3200);
    },
    [timer],
  );

  // 明文的整套状态机（展开/待读/代次失效）归 useReveal，组件只负责把它的三个出口接给详情与表单。
  // ⚠️ 必须在 `flash` 之后调用：hook 内部会用它报「读取配置失败」，而在声明之前引用它是 TDZ 错误
  // （渲染时直接抛 Cannot access 'flash' before initialization，整页空白）。
  const { revealed, revealRevisionRef, revealGeneration, clearRevealed, revealValue, onReveal } = useReveal({ call, scope, resetOn: selected, flash });

  // 数据面：列表、诊断、作用域工作区 + 加载/轮询/防串（见 useMcpServers 的说明）。
  const {
    servers, error, host, refreshing, workspaces, workspacePaths, globalServers, exclude,
    workspaceStatus, mountErrors, scopeErrors, restrictError, liveAgents,
    load, invalidate, resetScope, diagRows, diagError,
    setServers, setGlobalServers, setExclude,
  } = useMcpServers({ call, scope, enabled: mcpActive, timer, flash, revealRevisionRef, clearRevealed, diagEnabled: diagOpen });
  const {
    selectedWorkspace, scopeTabs, toolScopeTabs, scopeName, scopeChoices,
  } = workspacePresentation(workspaces, scope, scopeKey);
  const projectUnavailable = scope !== 'global'
    && workspaceStatus.ready
    && (selectedWorkspace === null || selectedWorkspace.path !== scope);


  // 更新提示：Host 每天最多查一次 npm registry（本包的 latest 端点，见 lib/index.js 的
  // updateLatestUrl）；纯增值信息，任何失败都静默，不打扰面板。
  useEffect(() => {
    let cancelled = false;
    call('updateHint').then((res) => {
      if (cancelled || !res?.ok || !res.updateAvailable) return;
      let dismissed = null;
      try { dismissed = localStorage.getItem('dsh-mcp-manager-ui.updateHint.dismissed'); } catch { /* 存储不可用时视为未关闭 */ }
      if (dismissed !== res.latest) setUpdateHint(res);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [call]);

  // 探测一键升级的可用性：官方 pluginManager 在不在 + 本插件是不是 npm 装的。
  // 与 updateHint 同一条纪律：任何失败都静默（按钮不出现即可），绝不因它让面板报错。
  // 只在确实有新版时才探测——没有新版时按钮本来就不显示，省一次 remote 调用。
  useEffect(() => {
    if (!updateHint?.latest || !pluginManager || typeof pluginManager[UPGRADE_METHOD] !== 'function') return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await pluginManager.listBundles();
        if (cancelled || !res || res.ok !== true || !Array.isArray(res.value)) return;
        const bundle = res.value.find((b) => b && b.name === UPGRADE_PACKAGE) || null;
        // 只有判定为「可升级」才记 state；不可升级时保持 idle，按钮走旧的链接形态。
        const plan = upgradePlan({ service: pluginManager, hint: updateHint, bundle });
        if (!cancelled && plan.supported) setUpgradeState({ phase: 'idle', bundle, spec: plan.spec });
      } catch { /* 探测失败 = 没有一键升级，退回链接；不报错 */ }
    })();
    return () => { cancelled = true; };
  }, [pluginManager, updateHint]);

  // 挂载失败按 serverName 索引：既标到列表行上，也注入详情的错误区，避免「顶部报错但那一行看着正常」。
  // 挂载失败的汇总横幅用的就是这个列表；行与详情都读 Host 标在行上的 mountFailed。

  // 选中项可能来自项目列表或（项目 tab 下的）全局列表；后者标记为 foreign，详情区据此只读。
  const selectedServer = useMemo(() => {
    if (scope === 'global' || !globalOpen) return servers.find((row) => row.serverName === selected) || null;
    const shared = globalServers.find((row) => row.serverName === selected);
    return shared ? { ...shared, managed: false, foreign: 'global' } : null;
  }, [servers, globalServers, selected, scope, globalOpen]);

  // 默认选中第一个服务器：右侧详情是这一页的主体，空着等于把大半版面浪费掉，
  // 用户还得先猜「要不要点左边」。只在**当前没有选中项**时补选，绝不覆盖用户的选择；
  // 选中项被删掉后 selected 仍留着旧名（详情区自然变空态），此时也会补选到剩下的第一个。
  useEffect(() => {
    const rows = scope !== 'global' && globalOpen ? globalServers : servers;
    if (rows.some((row) => row.serverName === selected)) return;
    setSelected(rows[0]?.serverName || '');
  }, [servers, globalServers, globalOpen, scope, selected]);

  useEffect(() => {
    let cancelled = false;
    setTools([]);
    if (!selected) return () => { cancelled = true; };
    (async () => {
      try {
        // 项目 MCP 要带 wsPath 才能精确定位：serverName 的全 app 唯一性只在保存路径被校验，
        // 手工编辑 .dsh/mcp.json 能造出两个项目同名，光按名字问会拿到另一个项目的工具。
        const res = selectedServer?.scope === 'workspace' && scope !== 'global'
          ? await call('tools', { name: selected, wsPath: scope })
          : await call('tools', { name: selected });
        if (!cancelled && res?.ok) setTools(res.tools || []);
      } catch {
        if (!cancelled) setTools([]);
      }
    })();
    return () => { cancelled = true; };
  }, [selected, selectedServer?.scope, selectedServer?.toolRevision, scope, call]);

  /** 结果展示的**唯一**判据：宿主说了什么就说什么（`note`），没说才退回调用方文案。
   *  以前这里写死 `successMsg || res.note`，于是"写盘成功、运行中没生效"（`live: 'skipped'`）
   *  被报成"已保存"，正好把这条契约想告诉用户的那件事盖掉了。 */
  const resultMessage = (res, fallback) => res?.note || res?.liveReason || fallback
  /** `live: 'failed'` 是"盘上变了、运行中没跟上"，必须按错误显示，不能用普通成功色。 */
  const resultTone = (res) => (res?.live === 'failed' ? 'err' : undefined)
  const act = useCallback(
    async (method, args, successMsg) => {
      if (projectUnavailable) {
        flash(t('所选项目已不可用'), 'err');
        return false;
      }
      setBusy(true);
      try {
        const res = await call(method, args);
        if (res && res.ok) {
          flash(resultMessage(res, successMsg || t('{method} 成功', { method })), resultTone(res));
        } else {
          flash((res && res.error) || t('{method} 失败', { method }), 'err');
        }
      } catch (e) {
        flash(String((e && e.message) || e), 'err');
      } finally {
        setBusy(false);
        timer.timeout(load, 250);
      }
    },
    [call, flash, load, projectUnavailable, timer],
  );

  const toggleDeferOne = (s) => {
    if (busy || projectUnavailable || s.managed !== true) return;
    // 方向必须从**芯片显示的那个值**推出（组级默认）：若这里改读旧的 `defer`，用户点一颗写着
    // “延迟”的芯片、方向却是“再打开一次延迟”，结果就是点了没反应却提示成功。
    if (s.deferLocked) return;
    const next = (s.deferConfigured ?? (s.defer === true ? 'deferred' : 'resident')) !== 'deferred';
    // 乐观更新只动被点的那一行（不是整个作用域），再由 act 完成后的 load 校准。
    invalidate();
    setServers((prev) => prev.map((row) => (row.serverName === s.serverName && row.scope === s.scope ? { ...row, defer: next, deferConfigured: next ? 'deferred' : 'resident' } : row)));
    return act(
      'setDefer',
      s.scope === 'workspace' ? { name: s.serverName, wsPath: scope, defer: next } : { name: s.serverName, defer: next },
      next ? t('已把 {name} 的默认加载方式设为延迟', { name: s.serverName }) : t('已把 {name} 的默认加载方式设为全量', { name: s.serverName }),
    );
  };
  const onToggle = (s) => {
    if (busy || projectUnavailable || !s.managed) return;
    const next = !s.enabled;
    // 乐观更新：本地先翻转，操作完成后由 load 校准。
    invalidate();
    setServers((prev) => prev.map((x) => (x.serverName === s.serverName ? { ...x, enabled: next } : x)));
    if (scope === 'global') {
      return act(next ? 'enable' : 'disable', s.serverName, (next ? t('已启用 ') : t('已禁用 ')) + s.serverName);
    }
    // 项目层：写 disabled 字段到项目配置。
    const spec = { ...s, name: s.serverName, transport: s.transport === 'stdio' ? 'stdio' : 'streamable-http', disabled: !next };
    return act('updateWorkspaceServer', { wsPath: scope, spec }, (next ? t('已启用 ') : t('已禁用 ')) + s.serverName);
  };
  /**
   * 一键把 MCP 切到延迟/全量。两个作用域各走各的 RPC 载荷：
   *   全局 → { defer }             Host 改 <profile>/cordis.patch.yml
   *   项目 → { wsPath: scope, defer }  Host 改 <项目>/.dsh/mcp.json
   *
   * 乐观更新本地行的 defer 标记，再由 act 完成后的 load 校准。defer 是**下一轮模型请求**
   * 才生效的属性（工具清单每步重新组装），不需要额外刷新会话。
   */
  const setDeferAll = (next) => {
    if (busy || projectUnavailable) return;
    const inWorkspace = scope !== 'global';
    invalidate();
    setServers((prev) => prev.map((s) => (s.managed === true && (inWorkspace || s.scope !== 'workspace') ? { ...s, defer: next, deferConfigured: next ? 'deferred' : 'resident' } : s)));
    return act('setDeferAll', inWorkspace ? { wsPath: scope, defer: next } : { defer: next }, next ? t('已把全部 MCP 的默认加载方式设为延迟') : t('已把全部 MCP 的默认加载方式设为全量'));
  };
  const onReconnect = (s) => {
    // 项目连接也要有出口：mcp-client 的重连预算耗尽后会注销工具并停止，只能靠重载配置/重启宿主
    // 恢复（它的 README 明写），而项目 MCP 不是常驻服务 —— 所以「重连」在这里是必需的能力，
    // 不是可选装饰。这条路径 = 拆掉旧连接 + 按当前配置重建 + 对齐存活会话。
    if (s.scope === 'workspace') {
      return act('reconnectWorkspaceServer', { wsPath: scope, name: s.serverName }, t('已重连 {name}', { name: s.serverName }));
    }
    act('reconnect', s.serverName, t('已请求重连 {name}', { name: s.serverName }));
  };
  const onRemove = (s) => {
    const isWorkspace = s.scope === 'workspace';
    if (confirm(t('确认移除 MCP「{name}」？将从{scope}中删除。', { name: s.serverName, scope: isWorkspace ? t('项目配置') : t('当前 Web profile 配置') }))) {
      clearRevealed();
      // 不传 successMsg：宿主那句 note 才是权威结果（它会说明「还有几条同名条目没动、
      // 要重启宿主才会重连」）。传了 successMsg 就等于用一个泛化文案把它盖掉。
      if (isWorkspace) act('removeWorkspaceServer', { wsPath: scope, name: s.serverName });
      else act('removeServer', s.serverName);
    }
  };
  const onToggleExclude = (serverName, hidden) => {
    if (busy || projectUnavailable || scope === 'global') return;
    invalidate();
    setGlobalServers((prev) => prev.map((s) => (s.serverName === serverName ? { ...s, excluded: hidden } : s)));
    setExclude((prev) => (hidden ? (prev.includes(serverName) ? prev : [...prev, serverName]) : prev.filter((name) => name !== serverName)));
    // 屏蔽同样是"写盘即对齐"：Host 会立刻把新的 restrict 写进会话作用域，运行中的会话在**下一次
    // 模型请求**就不再见得到这些工具（工具清单是每步重新组装的，不是首轮定型）。
    act('setWorkspaceExclude', { wsPath: scope, serverName, hidden }, hidden ? t('已屏蔽 {name}，对运行中的会话立即生效', { name: serverName }) : t('已取消屏蔽 {name}，对运行中的会话立即生效', { name: serverName }));
  };
  const onCopy = useCallback((text) => {
    copyText(text).then((ok) => flash(ok ? t('已复制到剪贴板') : t('复制失败'), ok ? 'ok' : 'err'));
  }, [flash]);
  const onSubmit = async (spec, setFormError) => {
    if (projectUnavailable) {
      setFormError(t('所选项目已不可用'));
      return;
    }
    setBusy(true);
    const isWorkspace = scope !== 'global';
    try {
      const res = isWorkspace
        ? (editTarget
            ? await call('updateWorkspaceServer', { wsPath: scope, spec })
            : await call('addWorkspaceServer', { wsPath: scope, spec }))
        : (editTarget ? await call('update', spec) : await call('add', spec));
      if (res && res.ok) {
        // 同 act()：宿主说"已写入，重启后生效"时不能盖成"已保存"。
        clearRevealed();
        flash(resultMessage(res, editTarget ? t('已保存 {name}', { name: spec.name }) : t('已添加 {name}', { name: spec.name })), resultTone(res));
        setAddOpen(false);
        setEditTarget(null);
        timer.timeout(load, 1500);
      } else {
        setFormError((res && res.error) || (editTarget ? t('保存失败') : t('添加失败')));
      }
    } catch (e) {
      setFormError(String((e && e.message) || e));
    } finally {
      setBusy(false);
    }
  };
  const openAdd = () => { if (!projectUnavailable) { setEditTarget(null); setAddOpen(true); } };
  const openEdit = (s) => { if (!projectUnavailable) { setEditTarget(s); setAddOpen(true); } };
  const onImported = (res) => {
    clearRevealed();
    flash(res.note || t('已导入 MCP'));
    timer.timeout(load, 1200);
  };
  const onBuiltinsInstalled = (res) => {
    clearRevealed();
    flash(res.note || t('已安装所选 MCP'));
    timer.timeout(load, 1200);
  };
  // 复制写的是**另一个**工作区（不是当前标签页），这里刷新只为让结果尽快可见——
  // 「跳过 N 条同名」这类事实必须由 Host 的结果文案说出来，界面不猜。
  const onCopiedToWorkspace = (res) => {
    flash(res.note || t('已复制'));
    timer.timeout(load, 1200);
  };

  const dismissUpdateHint = () => {
    if (updateHint?.latest) { try { localStorage.setItem('dsh-mcp-manager-ui.updateHint.dismissed', updateHint.latest); } catch { /* 忽略：下次打开会再提示 */ } }
    setUpdateHint(null);
    // 升级完成的横幅不挂在 updateHint 上（那时它已经是 null），所以要把 state 也收掉，
    // 否则「关闭」按钮按下去横幅还在。
    setUpgradeState((current) => (current.phase === 'done' ? { phase: 'idle' } : current));
  };

  // 一键升级：探测官方 pluginManager → 读本插件那一行 → 判定 → 执行 → 按 application 分流。
  // 探测失败一律静默退回「查看更新方式」链接：老宿主 / 没这个 namespace 时按钮不该出现，
  // 更不该报错（这一整块是纯增值信息，与 updateHint 同一条纪律）。
  const [upgradeState, setUpgradeState] = useState({ phase: 'idle' });
  const runUpgrade = async () => {
    const svc = pluginManager;
    const plan = upgradePlan({ service: svc, hint: updateHint, bundle: upgradeState.bundle || null });
    if (!plan.supported) {
      // 只有「本地链接安装」值得明说：其余情况（宿主没提供、已是最新）按钮本来就不显示。
      setUpgradeState({ phase: 'blocked', reason: plan.reason });
      return;
    }
    setUpgradeState({ phase: 'running', version: plan.version });
    try {
      // 两个参数：installBundle(spec, options)。少传第二个会被 wire 直接拒绝
      // （client api: pluginManager/installBundle expected 2 argument(s), got 1）。
      const res = await svc[UPGRADE_METHOD](plan.spec, {});
      if (!res || res.ok !== true) {
        setUpgradeState({ phase: 'failed', text: (res && res.error && (res.error.message || res.error.code)) || t('调用失败') });
        return;
      }
      const r = res.value || {};
      if (r.application === 'failed' || r.application === 'cancelled') {
        // 三个参数：未知错误码时要靠 pnpm 的原文解释失败（见 upgradeFailureText）。
        setUpgradeState({
          phase: 'failed',
          text: upgradeFailureText(r.error, r.packageResult && r.packageResult.exitCode, r.packageResult && r.packageResult.output),
        });
        return;
      }
      // applied / restart-required / overridden 都算装上了。宿主代码在进程内执行，升级已存在的包
      // 时官方**无条件**返回 restart-required（installBundle 里 `if (Object.hasOwn(before, name))
      // return 'restart-required'`，与 HMR 开不开无关），所以这里必须告诉用户去重启。
      setUpgradeState({ phase: 'done', version: plan.version || updateHint?.latest || '' });
    } catch (e) {
      setUpgradeState({ phase: 'failed', text: String(e?.message || e) });
    }
  };
  const filtered = useMemo(() => {
    const q = (query || '').toLowerCase();
    return servers.filter((s) => {
      if (transportFilter !== 'all' && s.transport !== transportFilter) return false;
      if (statusFilter !== 'all') {
        const status = s.status || s.phase || 'waiting';
        if (statusFilter === 'connected' && status !== 'connected') return false;
        if (statusFilter === 'failed' && status !== 'failed') return false;
        if (statusFilter === 'disabled' && s.enabled) return false;
      }
      if (!q) return true;
      return displayValue(s.serverName).toLowerCase().includes(q) || displayValue(s.url || s.command || '').toLowerCase().includes(q);
    });
  }, [servers, query, transportFilter, statusFilter]);

  const visibleGlobalCount = useMemo(() => {
    const hidden = new Set(exclude || []);
    return globalServers.reduce((count, s) => (hidden.has(s.serverName) ? count : count + 1), 0);
  }, [globalServers, exclude]);

  const switchScope = useCallback((nextKey) => {
    const nextWorkspace = nextKey === 'global'
      ? null
      : workspaces.find((workspace) => workspaceScopeKey(workspace) === nextKey);
    if (nextKey !== 'global' && !nextWorkspace) return;
    const nextPath = nextKey === 'global' ? 'global' : nextWorkspace.path;
    if (nextKey === scopeKey && nextPath === scope) return;
    // 先让旧请求失效，再清掉旧作用域的视图数据。否则新 scope 已渲染、
    // 旧 servers 仍在树里，用户就会先看到「项目里有全局 MCP」，下一次刷新又消失。
    // 作用域数据那一半归 useMcpServers.resetScope()；这里只清组件自己的 UI 状态。
    resetScope();
    setScopeState({ key: nextKey, path: nextPath });
    // 作用域变了，之前那个「只看这台」的定位就过期了。
    setToolFocus(null);
    setTools([]);
    setSelected('');
    setQuery('');
    // 状态过滤在两种作用域下语义不同（项目 MCP 无连接态），切换时归零避免「空列表且控件已隐藏」。
    setTransportFilter('all');
    setStatusFilter('all');
    setGlobalOpen(false);
    setExportOpen(false);
    setCopyOpen(false);
    setAddOpen(false);
    setImportOpen(false);
    setEditTarget(null);
    clearRevealed();
    // 新作用域只由数据 hook 的 effect 拉取；这里的 load 仍捕获旧 scope。
  }, [scope, scopeKey, workspaces, clearRevealed, resetScope]);

  // 两层都由外壳渲染：能力层在标题栏，模式层在第二行，切面时不移动。
  // 深层链接：切到工具页并只看某一台服务器。scope 用**当前面板作用域**（不是服务器自己的）——
  // 项目作用域下看的正是“这台在本项目的覆盖”，全局页反而是另一个问题。
  const openToolPageFor = (server) => {
    if (!server?.serverName) return;
    setMode('manage');
    setToolFocus({ name: server.serverName, scope, nonce: Date.now() });
    setAbility('tool-loading');
  };
  // 技能面的作用域药丸（全部 + 每个实际存在的作用域组）。选择值就是组的 key，
  // 与列表分组同源（skillGroupKey），所以药丸上的数字和它筛出来的行数一定相等。
  const [scopeFilter, setScopeFilter] = useState('all');
  const [mcpSort, setMcpSort] = useState('default');
  const [skillSort, setSkillSort] = useState('default');
  // 技能服务可用性：**在 MCP 面也要能知道**。技能面没打开时 SkillsPanel 根本没挂载，
  // 所以外壳自己探一次；探针与面板摘要的归属由同一个 hook 管理。
  const [skillsService, onSkillsSummary] = useSkillsService(callSkills);

  // ⚠️ item.label 必须过 t()：两张表（ABILITY_TABS / SKILL_MODES）存的是**中文原文**，
  // 在这里翻而不是在建表时翻——建表发生在 apply() 拿到 locale 之前，那时翻等于把语言
  // 锁死在加载那一刻（真机表现：切 English 后页签仍是中文）。这里是**唯一**的分段控件
  // 渲染点，能力层与模式层都过它，所以翻这一处就够。
  const seg = (items, active, onSelect, label) => h('div', { className: 'dsh-mcp-seg', role: 'tablist', 'aria-label': label },
    ...items.map((item) => h('button', {
      key: item.id,
      type: 'button',
      role: 'tab',
      'aria-selected': active === item.id,
      className: 'dsh-mcp-btn' + (active === item.id ? ' sel' : ''),
      onClick: () => onSelect(item.id),
    },
      item.icon ? h('span', { className: 'dsh-mcp-nav-ico', 'aria-hidden': true }, h(Icon, { d: ICONS[item.icon], size: 15 })) : null,
      t(item.label),
      item.count === undefined || item.count === null ? null : h('span', { className: 'dsh-mcp-seg-count' }, String(item.count)),
    )),
  );

  // 能力层计数：技能的来自 SkillsPanel 回传的 list 结果（**行数**——已停用的技能也在列表里）。
  // MCP 面**不显示数字**——跨作用域总数外壳拿不到（list 只回答当前作用域那批），
  // 编一个出来比不显示更糟：用户会拿它当「一共有几个 MCP」。
  const abilityTabs = seg(
    ABILITY_TABS.map((tab) => ({ ...tab, icon: ABILITY_ICONS[tab.id], ...(tab.id === 'skills' ? { count: skillsService.count } : {}) })),
    ability,
    setAbility,
    t('能力层'),
  );

  // 悬浮窗外壳：**各能力面共用这一处**。
  // `.dsh-mcp-wrap` 只提供列布局与内边距；面板真正的外观（背景、圆角、阴影、遮罩、层级）
  // 全部来自 .dsh-mcp-panel-overlay / .dsh-mcp-panel。所以任何返回内容的出口都必须过这里，
  // 否则得到的是一个没有背景、没有定位的裸 div——页面其它内容会直接透过来。
  const wrapFloating = (content) => (floating
    ? h(
      'div',
      { className: 'dsh-mcp-panel-overlay', onClick: (e) => e.target === e.currentTarget && onClose && onClose() },
      h('div', { ref: panelRef, className: 'dsh-mcp-panel', role: 'dialog', 'aria-modal': true, 'aria-label': t('扩展中心'), tabIndex: -1, onKeyDown: (e) => { if (e.key === 'Escape' && onClose) onClose(); } }, content),
    )
    : content);

  // ── 第二行：模式分段 | 作用域药丸 | 连接状态 ────────────────────────────
  //
  // 这一条由**外壳**渲染，各能力面共用（工具面不渲染这一条，它自带作用域行；曾经技能面自己画一条 bar、MCP 面直接把作用域
  // 药丸当第二行，于是切面时这一行的形状与控件都换了）。
  //
  // 作用域只在**已安装**模式出现：市场是随宿主一起发下来的目录，没有作用域语义，
  // 留着它只会让人以为「筛选了市场」（原型同款处理：市场模式下这段 display:none、不留空档）。
  const skillsScopeTabs = skillsService.scopeTabs || [];
  // 「工具」与「上下文」两面都不吃第二行：它们管的是宿主全局注册的工具与会话，
  // 与当前选中哪个项目无关（工具页自带作用域行，上下文面只读一个最近活跃的会话）。
  const bareAbility = ability === 'tool-loading' || ability === 'compactor' || ability === 'context';
  const runtime = bareAbility
    ? null
    : ability === 'skills'
      ? (skillsService.state === 'down'
        ? { cls: ' err', icon: 'warn', text: t('skills 服务未就绪') }
        : skillsService.state === 'unknown'
          ? { cls: '', icon: 'info', text: t('正在连接 skills 服务…') }
          : null)
      : (error ? { cls: ' err', icon: 'warn', text: t('宿主 MCP 读取失败') } : null);

  // 工具页没有作用域：它管的是宿主全局注册的工具，与当前选中哪个项目无关。
  // 所以这一行在工具页只留右侧那句状态，模式与作用域两列都不渲染。
  const subRow = h('div', { className: 'dsh-mcp-sub' },
    bareAbility ? null : seg(SKILL_MODES, mode, setMode, t('模式')),
    h('div', { className: 'dsh-mcp-sub-scope' },
      bareAbility
        ? null
        : mode === 'manage'
          ? (ability === 'skills'
            ? (skillsScopeTabs.length > 1 ? h(ScopeTabs, { tabs: skillsScopeTabs, active: scopeFilter, onSelect: setScopeFilter }) : null)
            : h(ScopeTabs, { tabs: scopeTabs, active: scopeKey, onSelect: switchScope }))
          : null,
    ),
    runtime ? h('div', { className: 'dsh-mcp-runtime' + runtime.cls, title: runtime.text }, h(Icon, { d: ICONS[runtime.icon], size: 13 }), runtime.text) : null,
  );

  // ── 通知条 ──────────────────────────────────────────────────────────────

  const notices = buildNotices({
    skillsService, flash, error, mountErrors, scopeErrors, restrictError, scope, ability,
    workspaceStatus, workspacePaths, updateHint, upgradeState, runUpgrade, dismissUpdateHint,
    liveAgents, refreshing, load,
    selectedWorkspaceInvalid: projectUnavailable,
    sharedConfig: selectedWorkspace?.sharedConfig === true,
  });
  // 顺序固定：降级 → 读取失败 → 项目级故障 → 更新。前三条是「现在有问题」，
  // 更新是纯增值信息，所以它排最后（也最容易被忽略，但它本来就不该抢注意力）。

  // ── 各能力面共用的外壳 ────────────────────────────────────────────────
  //
  // ⚠️ 三个不变量，都有真机故障作依据：
  //
  // 1) **各能力面必须走同一个出口**（.dsh-mcp-panel-overlay → .dsh-mcp-panel → .dsh-mcp-wrap）。
  //    `.dsh-mcp-wrap` 只负责列布局与内边距，没有背景/定位/层级；裸返回会让面板被当成
  //    页面里的普通 div，设置页内容直接透过来（实测糊成一片、完全不可读）。
  //
  // 2) **标题栏与第二行必须同构**。切换能力层只该换「管什么」，不该换「怎么操作」。
  //    曾经技能面自己另起了一套（标题栏空着、模式切换另起一条 bar、关闭按钮画两遍），
  //    一按「技能」整个面板换了个样——用户的原话是「一切换换一套操作逻辑」。
  //    所以现在**只有一处** head + subRow，能力层与模式层都归外壳。
  //
  // 3) **只有 .dsh-mcp-d-body 滚**：head / 通知条 / subRow 全是 flex:none。
  //    通知条进流（而不是浮在头部之上）也是为了让 Tab 行的位置恒定——有没有通知都一样。
  // ── 左侧导航导轨（App-Shell Rail）+ 右侧内容区顶部栏 ──────────────────────
  //
  // 宽屏把 5 个一级能力面移入左侧 204px 导航导轨（窄屏 ≤900px 回落为顶部紧凑条），
  // 让右侧主画布的标题栏只承载「当前页面标识 | 页面操作 | 关闭」三列：
  //   · 不再把 12+ 个按钮挤在同一条横栏里导致中屏折行；
  //   · 仍保持同一外壳结构（.dsh-mcp-panel-overlay > .dsh-mcp-panel > .dsh-mcp-wrap）；
  //   · 关闭按钮继续作为 .dsh-mcp-head 的最后一个直接子元素钉在右上角，切面零漂移。
  const activeTabMeta = ABILITY_TABS.find((tab) => tab.id === ability) || ABILITY_TABS[0];
  const stageHeadingText = ability === 'compactor' ? t('输出精简') : t(activeTabMeta.label);
  const rail = h('aside', { className: 'dsh-mcp-rail', 'aria-label': t('扩展中心') },
    h('div', { className: 'dsh-mcp-brand' },
      h('span', { className: 'dsh-mcp-brand-mark', 'aria-hidden': true }, h(Icon, { d: ICONS.panel, size: 15 })),
      h('div', { className: 'dsh-mcp-title' }, t('扩展中心')),
    ),
    h('div', { className: 'dsh-mcp-rail-nav' }, abilityTabs),
    h('div', { className: 'dsh-mcp-rail-foot' }, h(EntryMenu, null)),
  );

  const head = h('div', { className: 'dsh-mcp-head' },
    h('div', { className: 'dsh-mcp-stage-title' },
      h('span', { className: 'dsh-mcp-stage-ico', 'aria-hidden': true }, h(Icon, { d: ICONS[ABILITY_ICONS[ability] || 'panel'], size: 16 })),
      h('span', { className: 'dsh-mcp-stage-name' }, stageHeadingText),
    ),
    // 页面操作列，右对齐。作用域由第二行药丸承载，这里只放当前页真正需要的动作。
    h('div', { className: 'dsh-mcp-head-actions' },
      ability === 'mcp' && mode === 'manage'
        ? h(Btn, { icon: 'refresh', onClick: () => load(true), disabled: refreshing, children: refreshing ? t('刷新中…') : t('刷新') })
        : null,
      ability === 'mcp' ? h(Btn, {
        icon: 'into',
        disabled: busy || projectUnavailable,
        onClick: () => setImportOpen(true),
        title: t('导入 MCP（{scope}）', { scope: scopeName }),
        children: t('导入 MCP'),
      }) : null,
      // 导出是导入的逆向动作（同一份整层 JSON 快照），紧挨着放在操作区：全局导的是 profile patch（求值后的实际值），项目导的是 .dsh/mcp.json。
      // 空列表时也常驻可见（导出空模板 `{ "mcpServers": {} }`），避免用户误以为导出功能缺失。
      ability === 'mcp'
        ? h(Btn, {
          icon: 'out',
          disabled: busy || projectUnavailable,
          title: scope === 'global'
            ? t('导出全局层的 MCP 配置（JSON，可备份或迁移）。注意：面板添加过的条目已是实际值，可能含明文凭据')
            : t('导出本项目的 MCP 配置（JSON，可备份、跨机器迁移或分享）'),
          onClick: () => setExportOpen(true),
          children: scope === 'global' ? t('导出全局') : t('导出'),
        })
        : null,
      ability === 'mcp'
        ? h(Btn, { cls: 'primary', icon: 'plus', disabled: projectUnavailable, onClick: openAdd, title: (scope === 'global' ? t('添加 MCP') : t('添加项目 MCP')) + t('（{name}）', { name: scopeName }), children: scope === 'global' ? t('添加 MCP') : t('添加项目 MCP') })
        : null,
    ),
    // 关闭按钮单独占最后一列，与能力面操作数解耦，切面位置恒定。
    onClose ? h(Btn, { cls: 'ghost', icon: 'x', onClick: onClose, children: t('关闭') }) : null,
  );

  // 统计取**当前看得见的那一批**（filtered），不是全量 servers。
  // 底栏就贴在列表下面：写着「25 个技能」而屏幕上只有 12 行，读起来像 bug；
  // 作用域的总量由上面那颗药丸自己带着（它写的就是 12），不必在这里再说一遍。
  //
  // 一键「全部延迟」：两个作用域都能用，各写各的文件。
  //   全局 → setDeferAll({defer})  改 <profile>/cordis.patch.yml
  //   项目 → setDeferAll({wsPath, defer})  改 <项目>/.dsh/mcp.json
  // **计数取当前作用域的全量行（servers），不是筛选后的 filtered**：Host 的 setDeferAll
  // 遍历 patch/项目配置里的全部 managed 条目，一次全改。按 filtered 算的话，一有筛选，
  // 按钮 title 写「所有 MCP（N 个）」而完成后 toast 写「已把 M 个服务器…」——同一次交互
  // 两个数，而用户没有任何理由知道该信哪个。项目作用域要打开 includeWorkspace，
  // 否则项目行全被滤掉、按钮永远禁用。
  const deferAll = deferAllState(servers, scope === 'global' ? {} : { includeWorkspace: true });
  const mcpListFooter = h(ListFooter, {
    text: mcpStatsText(filtered),
    sortKey: mcpSort,
    onSort: setMcpSort,
    onRefresh: () => load(true),
    refreshing,
    sortTitle: t('排序 MCP'),
  });

  // 「全部延迟」的**唯一**渲染处：列表的过滤器行（ServerList 的 toolbarAction）。
  // 曾经它同时出现在底栏，一屏放不下时用户根本看不到——现在是唯一入口，位置固定在第一屏。
  //
  // 它写的是每台服务器的**组级默认**，不是逐工具策略：所以 title 要说明「工具页的单独设置仍生效」——
  // 否则用户会以为按一下就全部归零。锁定（总开关 / 全部常驻方案）时只读并写清原因。
  const deferAllLocked = (servers || []).find((s) => s.managed === true && (scope !== 'global' || s.scope !== 'workspace'))?.deferLocked ?? null;
  const deferAllLockTitle = deferAllLocked === 'master-switch'
    ? t('ToolSearch 总开关生效中（所有工具常驻），服务器级开关不生效')
    : deferAllLocked === 'all-resident'
      ? t('当前整体方案为「全部常驻」（配置里写的），服务器级开关不生效')
      : null;
  const deferAllAction = {
    label: deferAll.all ? t('取消全部延迟') : t('全部延迟'),
    title: deferAllLockTitle || (deferAll.all
      ? (scope === 'global'
        ? t('把当前 Web profile 的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效', { count: deferAll.total })
        : t('把该项目的所有 MCP 的默认加载方式设为全量（{count} 个）；「工具」页的单独设置仍生效', { count: deferAll.total }))
      : (scope === 'global'
        ? t('把当前 Web profile 的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效', { count: deferAll.total })
        : t('把该项目的所有 MCP 的默认加载方式设为延迟（{count} 个）：模型通过工具搜索按需加载；「工具」页的单独设置仍生效', { count: deferAll.total }))),
    disabled: deferAll.total === 0 || busy || deferAllLockTitle !== null,
    onClick: () => setDeferAll(!deferAll.all),
  };

  const mcpBody = mode === 'market'
    ? h(McpMarketView, {
      call, busy, setBusy,
      onInstalled: onBuiltinsInstalled,
      scope, scopeName,
      scopeKey,
      scopeOptions: scopeChoices,
      onScope: switchScope,
      knownNames: servers,
      // 从表头按钮进来的一次性切换已经删掉，市场现在是模式层的一种，进来就加载。
      active: true,
    })
    : (scope === 'global'
      ? h(
        'div',
        { className: 'dsh-mcp-body' },
        // ⚠️ 这一层只允许「列表 + 详情」两个直接子元素。.dsh-mcp-body 是 display:flex，
        // 往里多塞一行动作就等于多出一列，列表与详情一起被挤窄——导出曾经就长在这里，
        // 现在它在标题栏（与「导入 MCP」成对）。动作行属于卡片**内部**，不属于面板主体。
        h(ServerList, {
          servers: sortServers(filtered, mcpSort),
          total: servers.length,
          selected,
          query,
          onQuery: setQuery,
          onSelect: setSelected,
          onToggle,
          onToggleDefer: toggleDeferOne,
          busy,
          transportFilter,
          statusFilter,
          onTransportFilter: setTransportFilter,
          onStatusFilter: setStatusFilter,
          footer: mcpListFooter,
          toolbarAction: deferAllAction,
          host,
        }),
        h(ServerDetailPane, {
          call,
          server: selectedServer,
          tools,
          onToggle,
          onReconnect,
          onEdit: openEdit,
          onRemove,
          busy,
          onReveal,
          revealed,
          onCopy,
          onOpenToolLoading: openToolPageFor,
        }),
      )
      : h(
        'div',
        { className: 'dsh-mcp-body' },
        // 两份来源共用左栏，切换只换列表，右侧详情始终保留。
        h('div', { className: 'dsh-mcp-ws-body', key: scope, 'data-ws-path': scope },
          h('div', { className: 'dsh-mcp-section local' },
            h('div', { className: 'dsh-mcp-source-tabs', role: 'tablist', 'aria-label': t('MCP 来源') },
              h('button', { type: 'button', role: 'tab', 'aria-selected': !globalOpen,
                onClick: () => { setGlobalOpen(false); setSelected(''); } },
                t('项目 MCP'), h('span', null, servers.length)),
              h('button', { type: 'button', role: 'tab', 'aria-selected': globalOpen,
                title: t('共享的全局 MCP'), onClick: () => { setGlobalOpen(true); setSelected(''); } },
                t('全局共享'), h('span', null, globalServers.length)),
            ),
            // 卡片内的动作行只放**项目专属**的「复制到…」：导出已经搬到标题栏与导入成对，
            // 同一个动作不该在两种作用域下住在两个地方。
            !globalOpen && servers.length > 0 ? h('div', { className: 'dsh-mcp-section-actions' },
              h(Btn, { cls: 'sm ghost', disabled: busy,
                title: t('把本项目的 MCP 复制到另一个已注册的工作区'),
                onClick: () => setCopyOpen(true), children: t('复制到…') }),
            ) : null,
            globalOpen ? h(React2.Fragment, null,
              h(GlobalServerList, { servers: globalServers, exclude, onToggleExclude, onSelect: setSelected, selected, busy, host }),
              h(ListFooter, { text: t('{visible}/{total} 可见', { visible: visibleGlobalCount, total: globalServers.length }),
                onRefresh: () => load(true), refreshing }),
            ) : h(ServerList, {
              servers: sortServers(filtered, mcpSort),
              total: servers.length,
              selected,
              query,
              onQuery: setQuery,
              onSelect: setSelected,
              onToggle,
              onToggleDefer: toggleDeferOne,
              busy,
              transportFilter,
              statusFilter,
              onTransportFilter: setTransportFilter,
              onStatusFilter: setStatusFilter,
              embedded: true,
              workspace: true,
              emptyHint: t('还没有项目 MCP。点上方「添加项目 MCP」，或去「发现市场」安装。'),
              footer: mcpListFooter,
              toolbarAction: deferAllAction,
              host,
            }),
          ),
          // 连接诊断：放在左栏底部（.dsh-mcp-ws-body 本来就是 column，零布局改动）。
          // 它回答的是单行视图回答不了的问题——`refs > sessions` 说明某条共享连接的引用
          // 卡住不归还，而那个泄漏**没有任何单行症状**：面板一直显示连接正常、工具可用，
          // 直到空闲回收永远不发生。
          h('div', { className: 'dsh-mcp-source-detail' },
            h(Btn, { cls: 'sm ghost', onClick: () => setDiagOpen((prev) => !prev),
              title: t('每条项目共享连接的引用与配置状态（排障用）'),
              children: diagOpen ? t('收起连接诊断') : t('连接诊断') }),
            diagOpen
              ? h('div', null,
                diagError ? h('div', { className: 'dsh-mcp-log' }, diagError) : null,
                !diagError && diagRows.length === 0 ? h('div', null, t('没有活动的项目连接')) : null,
                !diagError ? diagRows.map((row) => {
                  const anomaly = connectionAnomalyOf(row);
                  return h('div', { key: row.wsPath + '\u0000' + row.serverName },
                    h('span', null, connectionDiagText(row)),
                    anomaly ? h(Badge, { cls: 's-err' }, anomaly.text) : null);
                }) : null,
              )
              : null,
          ),
        ),
        h(ServerDetailPane, {
          call,
          server: selectedServer,
          tools,
          onToggle,
          onReconnect,
          onEdit: openEdit,
          onRemove,
          busy,
          onReveal,
          revealed,
          onCopy,
          onOpenToolLoading: openToolPageFor,
          excluded: exclude.includes(selected),
          onToggleExclude,
          emptyTitle: !globalOpen && servers.length === 0 ? t('此项目还没有 MCP') : undefined,
          emptyActions: !globalOpen && servers.length === 0 ? [
            h(Btn, { key: 'add', cls: 'primary', icon: 'plus', onClick: openAdd, children: t('添加项目 MCP') }),
            h(Btn, { key: 'market', onClick: () => setMode('market'), children: t('发现市场') }),
          ] : undefined,
        }),
      ));

  // workspaces 由 McpTab 传下去：它已经用**正确的** call（mcpManager）取到了列表，
  // 而 SkillsPanel 手上的 call 是 callSkills（skillsManager），自己取会静默失败。
  //
  // 模式 / 作用域药丸 / 排序都**由外壳持有**（它们是第二行与底栏的一部分），
  // 这里只把值传进去——SkillsPanel 因此只负责「技能面那具身体」。
  const skillsBody = h(SkillsPanel, {
    call: callSkills,
    workspaces: workspacePaths,
    workspaceRevision: workspaceStatus.revision,
    mode,
    scopeFilter,
    onScopeFilter: setScopeFilter,
    sortKey: skillSort,
    onSort: setSkillSort,
    onSummary: onSkillsSummary,
    // 技能面的行动作失败时要说出宿主的原话（见 SkillsPanel 里 act 的说明）——与 MCP 面共用这一条 flash。
    flash,
  });

  const inner = h(
    'div',
    { className: 'dsh-mcp-wrap' },
    rail,
    h(
      'div',
      { className: 'dsh-mcp-stage' },
      head,
      ...notices,
      bareAbility ? null : subRow,
      ability === 'skills'
        ? skillsBody
        : ability === 'compactor'
          ? h(CompactorFace, { call: callCompactor, flash })
        : ability === 'context'
          ? h(ContextFace, { call, connectionGeneration })
          : ability === 'tool-loading'
          ? h(ToolLoadingModal, {
            open: true,
            inline: true,
            onClose: () => {},
            call,
            scopes: toolScopeTabs,
            scope,
            onScope: switchScope,
            focus: toolFocus,
            onFocusConsumed: () => setToolFocus(null),
            onSaved: (_fresh, note) => flash(note || t('已保存工具加载策略')),
          })
          : mcpBody,
    ),
    h(AddEditModal, { open: addOpen, onClose: () => { setAddOpen(false); setEditTarget(null); }, onSubmit, busy, initial: editTarget, onRevealValue: revealValue, revealEpoch: revealGeneration.current, scope, scopeName }),
    h(JsonImportModal, { open: importOpen, onClose: () => setImportOpen(false), call, busy, setBusy, onImported, scope, scopeName }),
    // 更新提示也挂在面板的弹层列表里：面板一开它就挂载，向宿主问一次「这次变了什么」。
    h(WhatsNewModal, { call }),
    h(WorkspaceExportModal, { open: exportOpen, onClose: () => setExportOpen(false), call, scope, scopeName }),
    h(WorkspaceCopyModal, {
      open: copyOpen && scope !== 'global',
      onClose: () => setCopyOpen(false),
      call,
      busy,
      setBusy,
      onCopied: onCopiedToWorkspace,
      from: scope,
      fromName: scopeName,
      servers,
      workspaces,
    }),
    toast
      ? h('div', { className: 'dsh-mcp-toast ' + toast.kind }, toast.msg)
      : null,
  );

  return wrapFloating(inner);
};


// ── 右下角浮动按钮（shell.overlay 常驻，可拖拽 + 记忆位置）──────────────
// shell.overlay 是「叠加式」挂载层，DSH 不做多插件避让，所以按钮定位由本插件
// 自己负责：默认右下角，用户可拖动到任意位置，位置存 localStorage 跨会话还原。
//
// 跟手性要点（参考 dnd-kit / react-draggable / 社区 FAB 拖拽惯例）：
// - 拖拽期间直接写 DOM，不走 setState：pointermove 高频，每个事件都让 React 重渲染
//   会掉帧、不跟手；最终位置只在松手时提交一次。
// - Pointer Events + setPointerCapture 统一鼠标/触摸/笔，快速拖动不丢事件。
// - touch-action:none 是触摸下唯一可靠的滚动抑制手段（iOS Safari 尤其如此）。
//   本按钮是 position:fixed 的 50px 圆钮，脱离文档流，left/top 重绘成本可忽略，
//   故保留 left/top 定位以复用现有 :hover/:active 的 transform 缩放反馈。
const FAB_POS_KEY = 'dsh-mcp-manager-ui/fab-pos';
const FAB_SIZE = 48;
const FAB_EDGE = 22;
const DRAG_THRESHOLD = 5;

function fabViewport() {
  const w = typeof window !== 'undefined' ? window.innerWidth : 0;
  const h = typeof window !== 'undefined' ? window.innerHeight : 0;
  return { w, h };
}
function clampFabPos(x, y) {
  const { w, h } = fabViewport();
  return {
    x: Math.min(Math.max(x, 0), Math.max(0, w - FAB_SIZE)),
    y: Math.min(Math.max(y, 0), Math.max(0, h - FAB_SIZE)),
  };
}
function defaultFabPos() {
  const { w, h } = fabViewport();
  return { x: w - FAB_SIZE - FAB_EDGE, y: h - FAB_SIZE - FAB_EDGE };
}
function readFabPos() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FAB_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Number.isFinite 兜底：JSON 里 1e999 会解析成 Infinity，typeof number 挡不住，
    // 混进 clamp 会产出 NaNpx 让按钮凭空消失。
    if (!parsed || typeof parsed.x !== 'number' || typeof parsed.y !== 'number' || !Number.isFinite(parsed.x) || !Number.isFinite(parsed.y)) return null;
    return clampFabPos(parsed.x, parsed.y);
  } catch {
    return null;
  }
}
function saveFabPos(pos) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FAB_POS_KEY, JSON.stringify({ x: pos.x, y: pos.y }));
  } catch {
    // 存储不可用（无痕/禁用）：拖拽仍可用，只是不跨会话记忆。
  }
}

// ── 面板开合状态：悬浮按钮与左侧栏入口共享同一份 ──────────────────────────────
// 两个入口分属不同的 slot 子树（shell.overlay / sidebar.footer.action），没有公共
// React 祖先，因此用模块级订阅而不是 context。单一数据源：两个入口看到的开关状态
// 永远一致，不会出现「一个说开着、一个说关着」。
function createPanelVisibility() {
  let open = false;
  const listeners = new Set();
  return {
    isOpen: () => open,
    set(next) {
      if (open === next) return;
      open = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
const panelVisibility = createPanelVisibility();

const usePanelOpen = () => {
  const [open, setOpen] = useState(panelVisibility.isOpen());
  useEffect(() => panelVisibility.subscribe(() => setOpen(panelVisibility.isOpen())), []);
  return open;
};

// ── 入口显示偏好：两个入口都可关，但不能都关 ─────────────────────────────────
// 面板只能从这两个入口打开（右下角悬浮按钮 / 左侧栏底部「工具箱」）。所以「两个都关」是一
// 个必须**无法表达**的状态：真出现了，用户就再也打不开面板，只能手改 localStorage 回来。
// 这里因此不存两个 boolean，而是存一张「模式 → 入口可见性」表：非法组合在表里根本不存在，
// 不需要额外的守卫、禁用逻辑或「至少留一个」的提示文案。新增入口时，这张表的不变式
// （每一项至少一个入口可见）由 test/client-entry.test.mjs 直接对表断言。
const ENTRY_KEY = 'dsh-mcp-manager-ui/entry';
const ENTRY_VISIBILITY = {
  both: { fab: true, sidebar: true },
  fab: { fab: true, sidebar: false },
  sidebar: { fab: false, sidebar: true },
};
// 同 SCOPE_LABELS：存中文原文，渲染时翻。
const ENTRY_LABELS = {
  both: '悬浮按钮 + 侧栏入口',
  fab: '仅悬浮按钮',
  sidebar: '仅侧栏入口',
};
const ENTRY_DEFAULT = 'both';
const ENTRY_MODES = Object.keys(ENTRY_VISIBILITY);

// localStorage 是外部输入（旧版本写的、用户手改的）：不认识的值一律退回默认，
// 不半信半疑地拿去查表（查不到会得到一个 undefined 的可见性，等于悄悄关掉所有入口）。
function normalizeEntryMode(value) {
  return Object.prototype.hasOwnProperty.call(ENTRY_VISIBILITY, value) ? value : ENTRY_DEFAULT;
}
function readEntryMode() {
  try {
    if (typeof localStorage === 'undefined') return ENTRY_DEFAULT;
    return normalizeEntryMode(localStorage.getItem(ENTRY_KEY));
  } catch {
    return ENTRY_DEFAULT;
  }
}
function saveEntryMode(mode) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ENTRY_KEY, mode);
  } catch {
    // 存储不可用（无痕 / 被禁用）：本次会话内仍然生效，只是不跨会话记忆。
  }
}
function createEntryMode() {
  let mode = readEntryMode();
  const listeners = new Set();
  return {
    get: () => mode,
    set(next) {
      const normalized = normalizeEntryMode(next);
      if (normalized === mode) return;
      mode = normalized;
      saveEntryMode(mode);
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
const entryMode = createEntryMode();

const useEntryMode = () => {
  const [mode, setMode] = useState(entryMode.get());
  useEffect(() => entryMode.subscribe(() => setMode(entryMode.get())), []);
  return mode;
};

// shell.overlay 那个注册里到底渲染什么：面板挂载点与悬浮按钮是两件事——
//   面板：只要 open 就渲染。侧栏入口只改 panelVisibility，真正渲染面板的是这里，
//         所以把面板也用入口偏好门住 = 关掉悬浮按钮后侧栏入口点了没反应（把自己锁死）。
//   按钮：才看入口偏好，且只在面板没开着时占位。
// 抽成纯函数也是为了让这条不变式能脱离 React 被测：测试替身的 hooks 是空实现，组件本身
// 在 node 里渲染不起来（见 test/client-entry.test.mjs）。
function overlaySeats(mode, open) {
  return { panel: open, fab: !open && ENTRY_VISIBILITY[mode].fab };
}

// 入口偏好的开关就放在面板头部：它必须能从面板里改回来（关掉一个入口后用户还在面板里），
// 而面板本身只有这两个入口能打开——所以这个控件不能藏得更深。低频操作，用图标按钮 + 弹层，
// 不占 Tab（作用域 tab 讲的是「管哪一份配置」，与显示偏好无关）。
const EntryMenu = () => {
  const mode = useEntryMode();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!boxRef.current || !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [open]);
  return h(
    'div',
    { className: 'dsh-mcp-entry', ref: boxRef },
    h(Btn, {
      icon: 'entry',
      title: t('入口显示：{mode}', { mode: t(ENTRY_LABELS[mode]) }),
      onClick: (e) => { e.stopPropagation(); setOpen((value) => !value); },
      children: t('入口'),
    }),
    // 行用原生 <button> 而不是 div[role=menuitemradio]：menu 语义要求方向键 / Home / Esc /
    // roving tabindex 一整套键盘行为，不实现就等于这个设置对键盘用户不存在，还多了一句假声明。
    // 原生按钮免费给到 Tab 与 Enter/Space，状态用 aria-pressed 表达（与面板里那个眼睛开关同一个惯用法）。
    open ? h('div', { className: 'dsh-mcp-tab-pop dsh-mcp-entry-pop' },
      ENTRY_MODES.map((value) =>
        h('button', {
          key: value,
          type: 'button',
          'aria-pressed': mode === value,
          className: 'dsh-mcp-entry-item' + (mode === value ? ' sel' : ''),
          onClick: () => { entryMode.set(value); setOpen(false); },
        }, t(ENTRY_LABELS[value])),
      ),
    ) : null,
  );
};

// 左侧栏底部入口（sidebar.footer.action，DSH 0.1.5 起提供）：官方标准的发现入口。
// 点击打开的是同一个浮层面板——不切换主面板、不打断正在进行的会话。
const McpFooterAction = ({ wide }) => {
  const open = usePanelOpen();
  const mode = useEntryMode();
  // 文案层不在这里接线：迟到由 apply 的 `wireLocaleWhenAvailable`（cordis inject）负责，
  // 挂载阶段 register 词典会落在 React 提交窗口里（见 20-locale.js 的注释）。
  // 「仅悬浮按钮」模式：返回 null 就够了，不需要注销注册。list 型 slot 的每个条目直接渲染
  // 进侧栏的 .footerActions（display:flex、无 gap/padding），外层 outlet 锚点又是
  // display:contents，所以空子树不占任何布局、也不留空行。
  if (!ENTRY_VISIBILITY[mode].sidebar) return null;
  return h(
    'button',
    {
      type: 'button',
      className: 'dsh-mcp-footer-action' + (wide ? '' : ' rail'),
      title: t('工具箱面板'),
      'aria-label': t('打开工具箱面板'),
      'aria-expanded': open,
      onClick: () => panelVisibility.set(true),
    },
    // 与悬浮按钮同一个图标（四宫格），不再用 plug：宿主侧栏的「插件」已经用了 plug，
    // 两个入口都插头会让用户以为它们是同一个东西。
    h(Icon, { d: ICONS.panel, size: wide ? 16 : 18 }),
    wide ? h('span', { className: 'dsh-mcp-footer-name' }, t('工具箱')) : null,
  );
};

// ── 更新提示：升级后说一次「这次变了什么」────────────────────────────
// 为什么要有它：新能力只写在 README / release note 里，用户根本不会去找——面板头部的
// 「入口」开关就是这么被忽略掉的。所以升级后主动说一次，并指出它在哪。
// 内容真源在 lib/whats-new.js（宿主侧），这里只管「这次该不该说」：
//   - 记的是「上次确认过的版本」（与 updateHint 的 dismissed 同一个惯用法，确认才落盘）；
//   - 认得出上次那版 → 报它之后的全部（跨版本升级不漏）；
//   - 认不出（新装，或从还没有这个功能的版本升上来）→ 只报当前这一条。这两者从
//     localStorage 里分不辨，而后者正是要覆盖的人，所以偏向「说一次」，代价只是新装
//     用户看到一条本次更新。
const WHATS_NEW_SEEN_KEY = 'dsh-mcp-manager-ui.whatsNew.seen';

// ── 一键升级：借官方 pluginManager，不自己 spawn 包管理器 ──────────────
// 为什么能这么做：`@deepseek-ai/dsh-plugin-manager` 随 dsh-base / dsh-web-app 提供
// （人人都有，不依赖任何第三方市场插件），它把 installBundle 挂进共享的 ctx.remote。
// 官方 UI 自己不做升级（它的安装对话框会先拦「该插件已安装。如需升级，请卸载后重新安装」），
// 但那个拦截发生在 inspect()（仅按包名判重），而 installBundle 自己**不调 inspect**——
// 所以覆盖安装是它的既定能力，官方只是没在 UI 上开放。
//
// 为什么值得做：升级 = 改用户机器上的安装，而覆盖安装由官方完成版本校验与失败还原
// （executePluginCommand 失败时 restoreFiles 会回滚 manifest/lockfile）。自己 spawn pnpm
// 就要把 Windows 的 .cmd 外壳、pnpm 9/10/11 差异、跨平台 PATH 全部重做一遍。
const UPGRADE_NAMESPACE = 'pluginManager';
const UPGRADE_METHOD = 'installBundle';
const UPGRADE_PACKAGE = 'dsh-toolbox-ui';

/**
 * 这次升级能不能做、为什么不能——纯判定，便于单测。
 *
 * 三种「不能升」的来源各不相同，报给用户的话也必须不同：
 *   - 宿主没提供 pluginManager（老宿主 / 非 web 形态）→ 退回手动命令；
 *   - 插件不是 npm 装的（link:/file:/github:）→ 覆盖安装会把它换成 npm 包，不能做；
 *   - 当前版本不低于最新 → 无需升级。
 *
 * @param {object} input - 判定输入。
 * @param {object|null} input.service - 探测到的 pluginManager 命名空间（null = 宿主没提供）。
 * @param {object|null} input.hint - updateHint 的结果（current / latest / updateAvailable）。
 * @param {object|null} input.bundle - listBundles 里本插件那一行（source / installed / version）。
 * @returns {{supported: boolean, reason: string, spec: string|null, canRestart: boolean}} 判定结果。
 */
function upgradePlan({ service, hint, bundle }) {
  const hasMethod = !!service && typeof service[UPGRADE_METHOD] === 'function';
  if (!hasMethod) return { supported: false, reason: 'no-service', spec: null };
  if (!hint?.updateAvailable || !hint?.latest) return { supported: false, reason: 'up-to-date', spec: null };
  // 本地安装形态（link:/file:/github:/tarball）不归 installBundle 管：拿 npm spec 覆盖会把
  // 用户的本地开发链接换成 npm 包，那是破坏而不是升级。只认 registry 来源。
  const source = typeof bundle?.source === 'string' ? bundle.source : '';
  const isRegistry = source === '' || /^\d|^\^|^~|^latest$/.test(source);
  if (!isRegistry) return { supported: false, reason: 'not-npm', spec: null };
  return {
    supported: true,
    reason: 'ok',
    // 带 ^：与 profile 里已有的前缀风格一致（实测 pnpm 沿用原 spec 前缀，不会因这次调用
    // 把 `^1.4.2` 改成精确的 `1.4.2`，所以用户不会因此失去 `dsh plugin update` 的自动升级）。
    spec: `${UPGRADE_PACKAGE}@^${hint.latest}`,
    // 目标版本随判定一起带出来：升级完成后 updateHint 会被宿主刷成「已是最新」，
    // 那时就没有版本可显示了，必须在这里记住。
    version: hint.latest,
  };
}

/**
 * 从官方 `packageResult.output` 里挑出**pnpm 自己说的那句话**。
 *
 * 为什么不直接把 output 贴上去：它整段是 pnpm 的完整输出（进度行、`npm notice` 噪声、
 * 可能还有 ANSI 颜色码），几千字符贴进横幅等于没说话。这里只取"有信息量"的末尾几行。
 *
 * 为什么值得做：真机实测过一次失败，面板只显示「错误码 operation-error，pnpm 退出码
 * 3221226505」（那个退出码是 Windows 上的崩溃码），而 pnpm 原文写得很清楚：
 * `ERR_PNPM_NO_MATCHING_VERSION … The latest release of <包名> is "1.5.3"`。
 * 官方早就把这段放在 `packageResult.output` 里回给我们了，之前一直没用。
 */
function pnpmOutputTail(output, limit = 3) {
  const text = typeof output === 'string' ? output : '';
  if (!text) return '';
  const lines = text
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^npm (notice|warn)\b/.test(line) && !/^Progress:/.test(line));
  if (lines.length === 0) return '';
  // 从**最后一条报错行**起取（含它后面那几行）：pnpm 把结论写在报错行的紧后面——
  // `[ERR_PNPM_NO_MATCHING_VERSION] No matching version found for <包名>@1.6.0` 的下一行就是
  // `The latest release of <包名> is "1.5.3".`，那句才是用户最需要的。只挑含 error 的行会把它丢掉。
  // 没有报错行时取末尾几行（pnpm 同样把结论放在最后）。
  const errorAt = lines.reduce((found, line, index) => (/ERR_|error|Error|failed|ENOENT|ETIMEDOUT|ENOTFOUND|E404|EACCES/.test(line) ? index : found), -1);
  const picked = errorAt >= 0 ? lines.slice(errorAt, errorAt + limit) : lines.slice(-limit);
  const joined = picked.join(' ').replace(/\s+/g, ' ').trim();
  return joined.length > 300 ? joined.slice(0, 297) + '…' : joined;
}

/**
 * 升级失败时给用户看的话。
 *
 * 为什么不能只写「升级失败」：desktop 直接改当前 profile 且**没有自动回滚**（见
 * deepseek-harness 的 desktop-in-place-profile 决策），用户必须知道发生了什么、下一步做什么。
 * 这些码来自 plugin-manager 的 ManagementError.code，逐个给出可操作的解释；**未知码**则把
 * 码、退出码和 pnpm 的原文一起带出来——只写一个崩溃码，用户和我们都不无从查起。
 * @param {object|null} error - ChangeResult.error（{code, diagnostic?}）。
 * @param {number|null} exitCode - pnpm 退出码。
 * @param {string|null} output - ChangeResult.packageResult.output（pnpm 的原始输出）。
 * @returns {string} 中文说明。
 */
function upgradeFailureText(error, exitCode, output) {
  const code = error?.code;
  const known = {
    'incompatible-version': t('新版本与当前 DSH 不兼容，未升级。'),
    'not-bundle': t('该包没有声明组合包，不能作为插件安装。'),
    'invalid-spec': t('版本号不合法，未升级。'),
    'ambiguous-install': t('无法确定要升级哪个包，未升级。'),
    'unknown-plugin': t('在 profile 里找不到这个插件，未升级。'),
    'stop-profile': t('宿主正在停止，未升级；请重启后再试。'),
    'bundle-in-use': t('该包正在被使用，未升级。'),
    'stale-approval': t('构建授权已过期，未升级；请重试。'),
    'management-required': t('当前 profile 由应用托管，不允许在这里改动。'),
    'unaddressable': t('这一项无法被单独改动（随 DSH 提供）。'),
  };
  if (known[code]) return known[code];
  // 未知码不吞掉：把码和 pnpm 的退出码如实带出来，否则用户和我们都无从查起。
  const bits = [];
  if (code) bits.push(t('错误码 {code}', { code }));
  if (typeof exitCode === 'number' && exitCode !== 0) bits.push(t('pnpm 退出码 {code}', { code: exitCode }));
  const tail = pnpmOutputTail(output);
  // 已知码的解释已经说清了原因，就不再拿 pnpm 的输出淹没它；未知码才把原文接上。
  if (tail) return (bits.length ? t('升级失败（{bits}）：', { bits: bits.join(t('，')) }) : t('升级失败：')) + tail;
  return bits.length ? t('升级失败（{bits}）。', { bits: bits.join(t('，')) }) : t('升级失败。');
}

function renderInlineMarks(text) {
  const source = String(text ?? '');
  const parts = [];
  const pattern = /\*\*((?:(?!\*\*).)+)\*\*|`([^`]+)`/g;
  let last = 0;
  let match;
  let key = 0;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > last) parts.push(source.slice(last, match.index));
    if (match[1] !== undefined) parts.push(h('strong', { key: 'b' + key++ }, match[1]));
    else if (match[2] !== undefined) parts.push(h('code', { key: 'c' + key++, className: 'dsh-mcp-whatsnew-code' }, match[2]));
    last = pattern.lastIndex;
  }
  if (last < source.length) parts.push(source.slice(last));
  return parts.length ? parts : source;
}

function whatsNewFor(current, lastSeen, entries) {
  if (!current || !Array.isArray(entries) || entries.length === 0) return [];
  if (lastSeen === current) return [];
  const index = entries.findIndex((entry) => entry.version === lastSeen);
  return index >= 0 ? entries.slice(index + 1) : entries.filter((entry) => entry.version === current);
}

// 自带 RPC 与状态：面板只管「在这儿渲染一个」。它挂在面板里，就自然随面板挂载/卸载——
// 这正是「升级后第一次打开面板时弹一次」的触发点，不需要另外判开合。
const WhatsNewModal = ({ call }) => {
  const [notice, setNotice] = useState(null);
  const boxRef = useRef(null);
  const confirmRef = useRef(null);
  const bouncedRef = useRef(null);

  // 打开面板时问一次有没有「这次更新」要讲。RPC 失败 / 服务未连接时静默：与 updateHint
  // 同一条理由（纯增值信息，不允许影响面板可用性，也不该在控制台报错吓人）。
  useEffect(() => {
    let alive = true;
    call('whatsNew')
      .then((res) => {
        if (!alive || !res || !res.ok || !Array.isArray(res.entries)) return;
        let seen = null;
        try { seen = localStorage.getItem(WHATS_NEW_SEEN_KEY); } catch { /* 存储不可用：这次仍提示，只是下次还会提示 */ }
        const unseen = whatsNewFor(res.current, seen, res.entries);
        if (unseen.length) setNotice({ current: res.current, entries: unseen });
      })
      .catch(() => { /* 见上：提示失败不影响面板 */ });
    return () => { alive = false; };
  }, []);

  const dismiss = () => {
    try { if (notice?.current) localStorage.setItem(WHATS_NEW_SEEN_KEY, notice.current); } catch { /* 存储不可用：本次关闭有效，下次打开面板会再提示一次 */ }
    setNotice(null);
  };

  // 自己弹出来的东西，键盘可达性就是它自己的责任，而它比面板里那几个多一个坑：
  // 宿主应用会把焦点抢到自己的输入框，所以不能“延迟一点再 focus”——那是在赌对方的时序。
  // 这里用“焦点守卫”：任何落在弹框外的 focusin 都拉回来，同时记下对方本来想聚焦谁，
  // 关闭时还给它（不猜选择器，也不改应用的 DOM）。Esc 关闭；点击遮罩关闭已支持。
  // 依赖跟 notice 而不是空数组：没提示时不该装监听；也不跟 onClose，否则父组件每次重渲染
  // 都会把焦点反复抢回按钮。
  useEffect(() => {
    if (!notice) return undefined;
    confirmRef.current?.focus();
    const onFocusIn = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) {
        bouncedRef.current = event.target;
        confirmRef.current?.focus();
      }
    };
    // 捕获阶段 + stopPropagation：提示渲染在面板内部，而面板自己也有 Esc 处理器（关面板），
    // 不拦住的话按一次 Esc 会把面板和提示一起关掉。这样 Esc 只关最内一层，再按一次才关面板。
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      dismiss();
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKeyDown, true);
      const target = bouncedRef.current;
      // 尽力而为：对方可能在弹框期间重建了那个节点（实测过），那就让它留在插件自己的界面上，
      // 而不是去猜一个选择器把焦点塞回应用内部。
      if (target && document.contains(target) && typeof target.focus === 'function') target.focus();
    };
  }, [notice]);

  if (!notice) return null;
  return h(
    'div',
    { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && dismiss() },
    h(
      'div',
      { ref: boxRef, className: 'dsh-mcp-whatsnew', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('本次更新内容') },
      h('div', { className: 'dsh-mcp-whatsnew-head' },
        // 版本中性：首次打开（没有任何记录）与从旧版本升上来走的是同一个分支，
        // 写「更新到」会把前者的文案说错。
        h('b', null, t('v{version} 的更新', { version: notice.current })),
        h('span', null, t('这些变化你可能想知道')),
      ),
      h('div', { className: 'dsh-mcp-whatsnew-body' },
        notice.entries.map((entry) =>
          h('div', { key: entry.version, className: 'dsh-mcp-whatsnew-entry' },
            // 一次跳多个版本时每条自带版本号；只报一条时标题里的版本号就够了。
            notice.entries.length > 1 ? h('div', { className: 'dsh-mcp-whatsnew-ver' }, 'v' + entry.version) : null,
            entry.items.map((item, position) =>
              h('div', { key: position, className: 'dsh-mcp-whatsnew-item' },
                h('span', { className: 'dsh-mcp-whatsnew-dot', 'aria-hidden': true }, '·'),
                h('span', null,
                  renderInlineMarks(localized(item.text)),
                  item.where ? h('span', { className: 'dsh-mcp-whatsnew-where' }, localized(item.where)) : null,
                ),
              ),
            ),
          ),
        ),
      ),
      h('div', { className: 'dsh-mcp-whatsnew-foot' },
        h('button', { ref: confirmRef, type: 'button', className: 'dsh-mcp-btn primary', onClick: dismiss }, t('知道了')),
      ),
    ),
  );
};

// ── 技能能力面：管理（左列表 + 右详情）与市场（卡片网格）──────────────────
// 复用既有原子（Toggle / Badge / Btn / Icon / 空状态 / toast），不另造一套。

const SkillsEmpty = ({ text }) => h('div', { className: 'dsh-skills-empty' }, text);

/**
 * 让位提示（D15）：检测到**另一个** MCP 管理插件时，本插件不注册入口，只说明情况。
 *
 * 为什么是「让位」而不是「两个都装」：两个 MCP 管理面板同时在场时，它们的悬浮按钮、
 * 侧栏入口会互相遮挡，且都写同一份 profile 配置——用户看到的是两个都在、却不知该信哪个。
 * 所以后装的那个主动退出，只留一条可关闭的说明。
 *
 * 反过来「检测失败必须 fail-open」（SPEC 约束 10）：漏检最坏是两个入口并存（可自愈），
 * 误判则用户**完全打不开面板**——代价不对称，所以拿不准时照常注册（见 apply 的判定）。
 *
 * ⚠️ 它渲染在**面板之外**（入口被占的位置），所以走通知条原语时要自带定位：
 * .dsh-mcp-notice-dock 就是为这个场景加的，别在别处复用。
 */
const HandoverNotice = ({ conflict }) => h(
  'div',
  { className: 'dsh-mcp-notice warn dsh-mcp-notice-dock', role: 'status' },
  h(Icon, { d: ICONS.warn, size: 18 }),
  h('div', { className: 'dsh-mcp-notice-body' },
    h('b', null, t('已让位给另一个 MCP 管理插件')),
    h('span', null, t('检测到 {name} 已挂载，本面板不再注册入口，以免两个面板互相遮挡、同时改写同一份配置。', { name: conflict?.name || t('另一个 MCP 管理插件') })),
    h('span', null, t('卸载其中一个后重启 DSH 即可恢复。')),
  ),
);

/**
 * 管理模式的左列表一行。
 *
 * 作用域**不再出现在行内**：它由所在组的组头承载（见 skillGroups）。
 * 之前每行挂一条 `项目 xxx · .agents/skills` 的 badge，在 288px 侧栏里必然被裁断；
 * 分组之后行内腾出的宽度还给技能名，行只说「哪一份」该说的事：调用权限与同名遮蔽。
 */
const SkillRow = ({ row, selected, onSelect, onToggle, busy, shadowedBy, twins }) => h(
  'div',
  {
    // 与 MCP 面同一套行容器（.dsh-mcp-item）：状态点 + 主列 + 右侧开关。
    // 切换能力层时列表的视觉与操作位置因此不再跳动。
    className: 'dsh-mcp-item' + (selected ? ' sel' : '') + (row.enabled === false ? ' muted' : ''),
    onClick: () => onSelect(row),
  },
  // 状态点沿用 MCP 那套语义：停用 = stopped（灰），可用 = connected（绿）。
  // 三态：读不出文件时（enabled === null）用 loading 的灰点——不假装知道它是哪一种。
  h(Dot, { phase: row.enabled === false ? 'stopped' : row.enabled === null ? 'loading' : 'connected' }),
  h('div', { className: 'dsh-mcp-item-main' },
    rowSelectButton(row.name, selected, () => onSelect(row)),
    h('div', { className: 'dsh-mcp-item-sub' },
      // 作用域由**组头**承载，行内不再重复一条会被裁断的路径（这是分组的直接收益）。
      //
      // ⚠️ 两个调用面**各自**都可能被关掉，所以这里要按面各说一句——只标模型面的话，
      // 「仅模型可调用」（用户面关着）在列表上**看不出任何异常**，用户点进去才会发现
      // 自己没法用 /名字 调用它。顺序有讲究：停用是更强的结论（两个面都关了），先说它，
      // 否则停用的行会被说成「仅用户可调用」——用户会以为手动还能调用它，实际不能。
      row.enabled === false
        ? h(Badge, { cls: 's-off' }, row.migrated ? t('旧机制停用') : t('已停用'))
        : [
          row.modelInvocable === false ? h(Badge, { key: 'no-model', cls: 's-off', title: t('模型不会自动调用它') }, t('模型不用')) : null,
          row.userInvocable === false ? h(Badge, { key: 'no-user', cls: 's-off', title: t('你不能用 /名字 手动调用它') }, t('不可手调')) : null,
        ],
      shadowedBy
        // 被遮蔽时说出**生效的那份在哪**：原先只说「被遮蔽」，用户找不到另一份。
        ? h(Badge, { cls: 's-err', title: t('模型只会收到「{scope}」那一份', { scope: skillScopeLabel(shadowedBy) }) }, t('被遮蔽'))
        : (twins && twins.total > 1
          ? h(Badge, { cls: 's-off', title: t('另有 {names}', { names: twins.others.join(t('、')) }) }, t('同名 {count} 份', { count: twins.total }))
          : null),
    ),
  ),
  onToggle
    ? h(Toggle, {
      on: row.enabled !== false,
      disabled: busy || row.writable === false,
      label: row.name + (row.enabled === false ? t('：已停用') : t('：已启用')),
      title: row.writable === false ? t('内置技能只读') : (row.enabled === false ? t('启用') : t('停用')),
      onChange: () => onToggle(row, row.enabled === false),
    })
    : null,
);

/** 一个作用域组的组头：可折叠，整行显示作用域，右侧计数。 */
const SkillGroupHeader = ({ group, collapsed, onToggleCollapse }) => h(
  'button',
  {
    type: 'button',
    className: 'dsh-skills-group' + (collapsed ? ' collapsed' : ''),
    onClick: () => onToggleCollapse(group.key),
    // 完整根路径放 title：组头一行放不下时（超长项目名），这里是不丢信息的兜底。
    title: group.root ? group.label + ' — ' + group.root : group.label,
    'aria-expanded': !collapsed,
  },
  h(Caret, { open: !collapsed, cls: 'dsh-skills-group-caret' }),
  h('span', { className: 'dsh-skills-group-label' }, group.label),
  h('span', { className: 'dsh-skills-group-count' }, String(group.rows.length)),
);

/**
 * 「调用权限未知」到底是哪种未知——给用户一句**说得对**的原因。
 *
 * 为什么不能一律写成「frontmatter 读不出来」：那是把两种不同的事说成了一种，而且真机报告
 * 证明它会把用户引向错误的方向。技能目录是符号链接时根定位不到（`root === undefined`），
 * 文件本身完全合法、宿主也照常加载，用户却看到「frontmatter 读不出来（宿主会跳过这条技能）」
 * ——一句凭空的断言，照它去查 frontmatter 只会白费功夫。
 *
 * 这里能分开的是两种（行上有 root 与否就是面板掌握的全部线索）：
 *   · 根没定位到 → 面板根本不知道去哪读这个文件（定位问题，不是文件问题）；
 *   · 有根却读不出权限 → 文件没了/搬走了/没权限，或 frontmatter 本身有问题。
 * 第二种没法再细分：读取失败的原因在宿主侧（`invocationOf` 只把结果压成 null），
 * 面板拿不到更细的话，就不编一个——正文页会把真正的失败原文摆出来。
 */
function invocationUnknownReason(row) {
  if (typeof row?.root !== 'string' || row.root === '')
    return t('面板没能定位这条技能的目录（技能目录可能是符号链接），因此读不到它的调用权限——文件本身可能是好的');
  return t('SKILL.md 的 frontmatter 读不出来（宿主会跳过这条技能），无法判断它的调用权限');
}

/** 管理模式的右侧详情：元信息 + 正文 + 启停/删除（与 MCP 面同一张详情卡片）。 */
/**
 * 来源记录 → 一行人话（R14）。
 *
 * 版本可能为空串（上游不一定给）：那时只显示 slug 与页面链接，**不编造一个版本号**。
 * 纯函数是因为它要能真跑：客户端在本仓库跑不了 hook，但字符串拼装可以。
 */
const hubSourceLabel = (hub) => {
  const slug = String(hub?.slug ?? '');
  const version = String(hub?.version ?? '');
  return version ? slug + ' · v' + version : slug;
};

const SkillDetail = ({ row, shadowedBy, body, busy, onRetry, onToggle, onRemove, onModelInvocable, onUserInvocable, tab = 'overview', onTab }) => {
  if (!row) return h('div', { className: 'dsh-mcp-detail' }, h('div', { className: 'dsh-mcp-d-empty' },
    h('b', null, t('选择左侧的一个技能')),
    h('span', null, t('这里会显示它的位置与调用权限、SKILL.md 正文，以及遮蔽或校验失败时的诊断。'))));
  const disabled = row.enabled === false;
  // 三态：true / false / null（读不到文件时不知道两个调用面是否都关掉了）。
  const enabledKnown = row.enabled === true || row.enabled === false;
  const readonly = row.writable === false;
  // 调用权限的**三态**：true / false / 未知。未知是真实的一态——宿主对 frontmatter 非法的技能
  // 整条跳过，那时「能不能被模型调用」没有答案。此前它被渲染成「不可调用」，那是凭空的断言。
  const invocationKnown = row.modelInvocable === true || row.modelInvocable === false;
  const paneOff = (id) => detailPaneOff(tab, id);
  const tabBtn = (id, label, count) => detailTab(tab, onTab, id, label, count);
  // 「（加载中…）」只能出现在**真的在加载**的时候。之前失败也落到这句兜底文案上
  // （`content || t('（加载中…）')`），用户看到的就是「加载半天没反应」——
  // 失败没有终态，等于把错误伪装成等待。
  const bodyPane = body.status === 'loading'
    ? h('pre', { className: 'dsh-skills-pre' }, t('（加载中…）'))
    : body.status === 'error'
      ? h('div', { className: 'dsh-skills-risk' },
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k dsh-skills-blocked' }, t('读取失败')),
          h('span', { className: 'v' }, body.text || t('宿主未返回原因')),
        ),
        h(Btn, { onClick: onRetry, disabled: busy }, t('重试')),
      )
      : h('pre', { className: 'dsh-skills-pre' }, body.text || t('（无正文）'));
  return h(
    'div',
    { className: 'dsh-mcp-detail' },
    // 与 MCP 详情共用同一套头部原语（d-head / d-title / d-name / d-meta / d-actions）：
    // 切换能力层时「名字在哪、状态在哪、按钮在哪」不用重新学一遍，切面也不重排。
    h('div', { className: 'dsh-mcp-d-head' },
      h('div', { className: 'dsh-mcp-d-title' },
        h('div', { className: 'dsh-mcp-d-name' },
          row.name,
          readonly ? h(Badge, { cls: 's-lock' }, t('内置只读')) : null,
        ),
        h('div', { className: 'dsh-mcp-d-meta' },
          h(Badge, { cls: disabled ? 's-off' : shadowedBy ? 's-warn' : 's-on' },
            disabled ? t('已停用') : shadowedBy ? t('被遮蔽') : enabledKnown ? t('已启用') : t('状态未知')),
          invocationKnown
            ? h(Badge, { cls: row.modelInvocable ? null : 's-off' }, row.modelInvocable ? t('模型可调用') : t('模型不可调用'))
            : h(Badge, { cls: 's-off', title: invocationUnknownReason(row) }, t('调用权限未知')),
          invocationKnown && !row.userInvocable ? h(Badge, { cls: 's-off' }, t('用户不可调用')) : null,
          row.migrated ? h(Badge, { cls: 's-warn', title: t('这是旧版启停机制（改名成 .disabled）留下的条目；恢复后请用新的停用方式') }, t('旧机制残留')) : null,
        ),

      ),
      // 与 MCP 面同一套槽位：[主行为] + [次要行为] + [⋯ 更多]。
      // 与列表行那个开关同一动作、同一双向语义：已停用的技能在这里也能启用回来。
      // 技能面暂时没有次要行为可放（打开编辑器 / 复制副本都要新 RPC），所以次槽空着——
      // 空槽是契约的一部分：以后加动作进 ⋯，头部照样不换行。
      actionBar({
        primary: h(Btn, {
          cls: 'primary',
          icon: disabled ? 'play' : 'pause',
          onClick: () => onToggle(row, disabled),
          disabled: busy || readonly,
          title: readonly ? t('内置技能只读') : undefined,
          children: disabled ? t('启用') : t('停用'),
        }),
        more: [
          { key: 'remove', icon: 'trash', label: t('删除技能'), danger: true, disabled: busy || readonly, title: readonly ? t('内置技能只读') : undefined, onSelect: () => onRemove(row) },
        ],
      }),
    ),
    h('div', { className: 'dsh-mcp-tabs', role: 'tablist', 'aria-label': t('详情分区') },
      tabBtn('overview', t('概览')),
      tabBtn('text', t('技能正文')),
      tabBtn('diag', t('诊断'), shadowedBy ? 1 : 0),
    ),
    h('div', { className: 'dsh-mcp-d-body' },
      h('div', { className: 'dsh-mcp-card' + paneOff('overview') },
        row.description ? h('p', { className: 'dsh-mcp-d-description' }, row.description) : null,
        h('h4', null, t('技能属性')),
        h('div', { className: 'dsh-mcp-kv' },
          // 作用域与根目录合成一行：分组之后「哪一级」已由组头说过，这里只补完整路径。
          h('b', null, t('位置')), h('span', null, (row.root || t('（未报告）')) + t('（{name}）', { name: skillScopeLabel(row) })),
          // R14：外部源装进来的技能显示来源与版本；本机导入的没有来源（不显示这一行，
          // 而不是显示"未知"——"没有来源"与"来源读不出来"是两件事）。
          body.hub ? h('b', null, t('来源')) : null,
          body.hub ? h('span', null, hubSourceLabel(body.hub)) : null,
          body.hubError ? h('b', null, t('来源')) : null,
          body.hubError ? h('span', { className: 'dsh-mcp-d-err' }, body.hubError) : null,
          // 「停用」的落点是**文件内容**（frontmatter 的两个调用面字段），不是文件名——
          // 旧机制（改名 .disabled）只在迁移读取时才会出现在状态里，如实标出来。
          h('b', null, t('状态')), h('span', null,
            row.migrated
              ? t('旧机制停用（SKILL.md.disabled）——点「启用」把它改回来')
              : disabled
                ? t('已停用（disable-model-invocation: true + user-invocable: false）')
                : enabledKnown ? t('已启用') : t('未知（读不到这个文件）')),
          // 两个调用面**各自可写**：宿主支持的就是两个面，而「已停用」只是「两个都关」这一种组合。
          // 只给一个面开关的话，用户在面板里拨不回「仅手动可调用」那一档——只能去编辑文件。
          // 写在 SKILL.md 的 frontmatter 里，所以只在可写根上给开关；权限读不出来时不装懂
          // ——开关禁用并写明未知。
          h('b', null, t('模型自动调用')),
          h('span', null,
            h(Toggle, {
              on: row.modelInvocable === true,
              disabled: busy || readonly || !invocationKnown,
              label: t('{name}：允许模型自动调用', { name: row.name }),
              title: readonly
                ? t('内置技能只读')
                : invocationKnown
                  ? t('写入 SKILL.md 的 disable-model-invocation。宿主用文件监听盯技能根，改动约 0.25 秒就生效（实测中位数 246ms），不必重启')
                  : invocationUnknownReason(row),
              onChange: () => onModelInvocable(row, row.modelInvocable !== true),
            }),
            ' ',
            invocationKnown ? (row.modelInvocable ? t('允许') : t('禁止')) : t('未知'),
          ),
          h('b', null, t('用户可调用')),
          h('span', null,
            h(Toggle, {
              on: row.userInvocable === true,
              disabled: busy || readonly || !invocationKnown,
              label: t('{name}：允许用户手动调用', { name: row.name }),
              title: readonly
                ? t('内置技能只读')
                : invocationKnown
                  ? t('写入 SKILL.md 的 user-invocable：关掉后你就不能用 /名字 手动调用它（模型仍可自动调用）。与上面那个一起关掉就是「已停用」')
                  : invocationUnknownReason(row),
              onChange: () => onUserInvocable(row, row.userInvocable !== true),
            }),
            ' ',
            invocationKnown ? (row.userInvocable ? t('允许') : t('禁止')) : t('未知'),
          ),
        ),
      ),
      h('div', { className: 'dsh-mcp-card' + paneOff('text') },
        h('h4', null, t('技能正文')),
        bodyPane,
      ),
      h('div', { className: 'dsh-mcp-d-diag' + paneOff('diag') },
        shadowedBy
          ? h('div', { className: 'dsh-skills-risk' },
            h('div', { className: 'dsh-skills-risk-h' }, t('同名遮蔽')),
            h('div', { className: 'dsh-skills-risk-row' },
              h('span', { className: 'k' }, t('实际生效')),
              h('span', { className: 'v' }, t('来自 {scope}，模型只会收到那一份；本行是另一个作用域里的副本。', { scope: skillScopeLabel(shadowedBy) })),
            ),
          )
          : h('div', { className: 'dsh-mcp-d-note' }, t('未检测到跨作用域同名遮蔽，本份已进入模型目录。')),
      ),
    ),
  );
};

/** 技能详情页签的状态宿主。理由与 ServerDetailPane 相同：详情组件必须是纯函数，
 *  否则测试里以普通函数调用它会抛 "Invalid hook call"。 */
const SkillDetailPane = (props) => {
  const [tab, setTab] = useState('overview');
  const key = props.row ? props.row.name + ':' + (props.row.source || '') : '';
  // 被遮蔽 / 只读这类「需要解释」的行直接落到诊断页；正常行回概览。
  useEffect(() => { setTab('overview'); }, [key]);
  return h(SkillDetail, { ...props, tab, onTab: setTab });
};

/**
 * 外部源（skillhub.cn）的安装确认弹窗——市场只剩这一条来源，所以安装只走这里。
 *
 * ⚠️ 上游条目**没有 license 字段**，所以本插件在这里能做的只有披露：
 * 把上游唯二可信的东西摆出来（发布方企业认证、安全扫描结论）、把「本插件未核验」写在明处、
 * 要一次**显式确认**（服务端也校验 `acknowledged`，UI 只是它的界面）。
 * 判定归工具，决定归人——但工具不提供它没把握的判定：**不编一个许可判定**出来。
 *
 * 落点用同一套「安装到」，身份是 `(source, root)`（见 installTargetId）。
 */
const SkillInstallModal = ({ entry, scopeOptions, scope, onScope, onClose, onConfirm, busy, targetInvalid = false, external = {} }) => {
  const [ack, setAck] = useState(false);
  if (!entry) return null;
  const resolvedTarget = resolveInstallTarget(scopeOptions, scope);
  // 外壳沿用既有的 dsh-mcp-overlay 与 h3 标题、dsh-mcp-modal-actions 页脚——这是本仓库既有的
  // 模态约定（其它弹窗都这样）。**不要**另造 modal-h/-b/-f：那些类没有样式定义，
  // theme-contract 的「渲染出来的类都要有样式」会直接红（实测抓到过）。
  // 内层走共享的 Dialog 构造器，不手写 role/tabIndex/Escape：焦点契约（ref + 挂载即吸焦点 +
  // stopPropagation）就是那个构造器本身。手写一份的后果实测过——焦点留在面板里，按一次 Esc
  // 会把面板连着弹框一起关掉（侧栏入口形态下则是按了没反应），与 1.5.1 修掉的是同一个缺陷。
  return h('div', { className: 'dsh-mcp-overlay', onClick: (e) => e.target === e.currentTarget && onClose() },
    h(Dialog, { label: t('安装 {name}', { name: entry.name }), onClose },
      h('h3', null, t('安装 {name}', { name: entry.name })),
      h('dl', { className: 'dsh-skills-meta' },
        h('dt', null, t('来源')), h('dd', null, external ? 'skillhub.cn · ' + entry.source : entry.source),
        // 外部源没有许可字段——**不编一个许可**，如实写「未提供」。
        h('dt', null, t('许可')), h('dd', null, external ? t('上游未提供许可信息') : entry.license),
        external ? h('dt', null, t('上游页面')) : null,
        external ? h('dd', null, h('a', { className: 'dsh-skills-link', href: external.pageUrl, target: '_blank', rel: 'noreferrer' }, external.pageUrl)) : null,
      ),
      // 外部源披露：上游唯二可信的东西都摆出来，且**说清本插件没做什么**——
      // 「未做许可判定」比一个编出来的绿灯诚实。
      h('div', { className: 'dsh-skills-risk' },
        h('div', { className: 'dsh-skills-risk-h' }, t('外部源（skillhub.cn）')),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k dsh-skills-warn' }, h(Icon, { d: ICONS.warn }), t('本插件未核验')),
          h('span', { className: 'v' }, t('只做来源披露，不做许可判定、不做安全审查')),
        ),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k' }, t('发布方')),
          h('span', { className: 'v' },
            external.publisher?.verified
              ? t('已认证{suffix}', { suffix: external.publisher.certifiedName ? t('：{name}', { name: external.publisher.certifiedName }) : (external.publisher.name ? t('：{name}', { name: external.publisher.name }) : '') })
              : (external.publisher?.name || t('未提供认证信息')),
          ),
        ),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k' }, t('安全扫描')),
          h('span', { className: 'v' },
            external.security?.sanbu || external.security?.keen
              ? [external.security?.sanbu, external.security?.keen].filter(Boolean).map((scan) => scan.statusText || scan.status).join(' · ')
              : t('上游未提供扫描结论'),
          ),
        ),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k' }, t('运行前提')),
          h('span', { className: 'v' }, external.requiresApiKey ? t('需要 API Key') : t('不需要 API Key')),
        ),
      ),
      h('div', { className: 'dsh-skills-risk' },
        h('div', { className: 'dsh-skills-risk-h' }, t('它会带来什么')),
        // 「进入模型上下文」是无条件的，作为第一等披露项单独说明。
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k dsh-skills-warn' }, h(Icon, { d: ICONS.warn }), t('进入模型上下文')),
          h('span', { className: 'v' }, t('技能正文会作为指令注入会话')),
        ),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k' }, t('可执行片段')),
          // ⚠️ 不要在这里断言「无 scripts/ 目录」：上游条目**根本没有 scripts 字段**
          // （normalizeHubSkill 拿不到），所以 entry.scripts 恒为 undefined。
          // 真机实测抓到过反例——弹框写着「无 scripts/ 目录」，而落盘出来的技能带
          // scripts/ 与 hooks/*.py。把「没核验」说成「没有」正是这个弹框最不该犯的错，
          // 所以这里如实写「未提供 + 未核验」，把"有没有"留给装完的自己看。
          h('span', { className: 'v' }, external
            ? t('上游未提供清单，本插件未核验：正文可能引用 scripts/ 等可执行文件')
            : (entry.scripts ? t('含 scripts/ 目录') : t('无 scripts/ 目录'))),
        ),
        h('div', { className: 'dsh-skills-risk-row' },
          h('span', { className: 'k' }, t('工具权限')),
          // 同理：上游也不给工具权限清单，「未声明」会被读成「作者声明了没有」。
          h('span', { className: 'v' }, external
            ? t('上游未提供，本插件未核验')
            : ((entry.allowedTools || []).length ? entry.allowedTools.join(', ') : t('未声明'))),
        ),
      ),
      h('div', { className: 'dsh-skills-sec' }, t('安装到')),
      // 作用域候选来自**实际发现**的 source（约束 12），不是写死列表；
      // 且只列**可写**的那些——内置目录只读，列出来只会让人装进去然后困惑
      // （第一版就是这样：只读的内置排在前面，还成了默认目标）。
      // 容器复用 MCP 面的 .dsh-mcp-radio-row：技能面原先自造的 dsh-skills-list/-row
      // 两条规则已被当作死 CSS 删掉，弹窗里这一整块因此是裸的（label 堆叠、无 hover）。
      scopeOptions.length
        ? h('div', { className: 'dsh-mcp-radio-row' },
          ...scopeOptions.map((option) => h('label', { key: option.id, className: scope === option.id ? 'sel' : '' },
            h('input', {
              type: 'radio',
              name: 'dsh-skills-scope',
              checked: scope === option.id,
              onChange: () => onScope(option.id),
            }),
            h('span', null,
              option.label + (option.root ? t('（{name}）', { name: option.root }) : ''),
              // 目录还没建也要能选（宿主 importSkill 会 mkdir -p），但要说清楚——
              // 否则用户以为选了个不存在的坏位置。
              option.pending ? h('b', { className: 'dsh-skills-pending' }, t('　安装时创建')) : null,
            ),
          )),
        )
        : h(Notice, {
          tone: 'warn', icon: 'warn', title: t('没有可写入的技能目录'),
          children: t('宿主报告的作用域都是只读的（例如只有内置技能）。装不了任何位置——先确认 DSH 的用户级技能目录存在且可写。'),
        }),
      // 外部源恒需一次显式确认：它是本插件唯一可安装的来源，也是唯一没有许可信息的来源。
      h('label', { className: 'dsh-skills-ack' },
        h('input', { type: 'checkbox', checked: ack, onChange: (e) => setAck(e.target.checked) }),
        h('span', null, t('我知道这是外部来源、本插件未做核验，愿意自行承担安装后的风险。')),
      ),
      h('div', { className: 'dsh-mcp-modal-actions' },
        h(Btn, { onClick: onClose }, t('取消')),
        h(Btn, {
          cls: 'primary',
          onClick: () => onConfirm(entry),
          disabled: busy || !resolvedTarget || !ack,
          title: targetInvalid
            ? t('所选安装目标已不可用')
            : !scopeOptions.length ? t('没有可写入的技能目录') : (!ack ? t('先勾选上面的确认') : undefined),
        }, busy ? t('安装中…') : t('确认并安装')),
      ),
    ),
  );
};

/**
 * 外部源（skillhub.cn）的一张市场卡片：与内置目录卡片**同一个原语**（.dsh-mcp-mcard），
 * 只是把「许可红绿灯」换成上游真有的东西：发布方 owner、下载量、是否需 API Key、是否已认证。
 *
 * 为什么不做红绿灯：上游没有许可字段，用颜色表达一个不存在的判定就是编（约束 8 的闸门
 * 只对内置目录成立）。这里的每一枚徽章都能在上游响应里指到出处。
 */
const HubCard = ({ entry, installed, onInstall }) => h(
  'div',
  { className: 'dsh-mcp-mcard' + (installed ? ' installed' : '') },
  h('div', { className: 'dsh-mcp-mcard-top' },
    h('div', { className: 'dsh-mcp-mcard-icon tone-' + (installed ? 'ok' : 'violet') }, h(Icon, { d: ICONS[installed ? 'check' : 'navSkills'], size: 16 })),
    h('div', { className: 'dsh-mcp-mcard-main' },
      h('div', { className: 'dsh-mcp-mcard-name', title: entry.name }, entry.name),
      h('div', { className: 'dsh-mcp-mcard-meta' },
        h('span', null, entry.owner || t('未知发布者')),
        h('span', null, t('下载 {count}', { count: entry.downloads })),
      ),
    ),
  ),
  h('div', { className: 'dsh-mcp-mcard-desc', title: entry.summary || undefined }, entry.summary || t('（上游未提供说明）')),
  h('div', { className: 'dsh-mcp-mcard-tags' },
    entry.verified ? h(Badge, { cls: 's-on' }, t('已认证')) : null,
    entry.requiresApiKey ? h(Badge, null, t('需 API Key')) : h(Badge, { cls: 's-off' }, t('免密钥')),
    entry.version ? h(Badge, null, 'v' + entry.version) : null,
  ),
  h('div', { className: 'dsh-mcp-mcard-foot' },
    h('span', { className: 'dsh-mcp-mcard-stat' }, installed ? t('本地已有同名技能') : t('来自 skillhub.cn')),
    h('div', { className: 'dsh-mcp-mcard-actions' },
      h(Btn, { cls: 'primary sm', onClick: () => onInstall(entry), children: t('安装') }),
      h('a', {
        className: 'dsh-mcp-btn sm',
        href: entry.pageUrl,
        target: '_blank',
        rel: 'noreferrer',
        title: t('在 skillhub.cn 上查看'),
        children: t('页面'),
      }),
    ),
  ),
);

/**
 * 市场每页条数。上游 /api/skills 的 pageSize 上限就是 100（宿主侧会夹住），用满它：
 * 上游有 19 万条（实测 total=192936），按 48 一页要翻 4019 页，按 100 翻 1930 页。
 */
const HUB_PAGE_SIZE = 100;

/**
 * 市场条目的唯一性不变式：同一个 slug 只出现一次。
 *
 * 为什么必须全局去重（跨页 + 页内一起）：上游**同一页内**就会返回重复 slug——
 * 实测第 1 页（pageSize=100, sortBy=downloads）100 条里只有 88 个不同 slug
 * （agent-browser / anti-fraud 各出现 3 次，同一技能被不同发布者重复发布）。
 * 只按「与已加载页」去重挡不住页内重复：重复 key 进 React 后 reconciliation
 * 错乱，真机表现是卡片越滚越多、计数与实物不符（297 张卡 vs 计数 285）、
 * 搜索像没生效。 HubCard 的 key 是 slug，所以这条不变式同时是渲染正确性的前提。
 *
 * @param {object[]} items - 上游条目（已规范化的形状）。
 * @returns {object[]} 去重后的新数组（保持原顺序，不修改入参）。
 */
function dedupeHubSkills(items) {
  const seen = new Set();
  const unique = [];
  for (const item of items ?? []) {
    const slug = String(item?.slug ?? '');
    if (seen.has(slug)) continue;
    seen.add(slug);
    unique.push(item);
  }
  return unique;
}

/**
 * 技能能力面的入口组件：管理 + 市场。
 *
 * 数据全部走宿主 RPC（skillsManager），不依赖会话（SPEC 约束 14：官方的
 * ctx.remote.skills.list 需要真实 sessionId，会激活冷 Agent）。
 */
// ⚠️ 它**不接** onClose / floating / onMode：悬浮外壳（wrapFloating）与模式分段都归 McpTab，
// 面板只负责「技能面那具身体」。留着没人用的 prop 会让下一个人以为这里还能控制面板开关。
/**
 * 技能市场（外部源）的那一半：搜索、翻页、分类标签、披露详情。
 *
 * 为什么与 SkillsPanel 分开：这七个状态由一个**翻页状态机**串着，而它的三条规则都只能靠
 * 注释和"别动这里"维持——
 *   ① 关键字分草稿与已提交两份：依赖链把击键变成请求的话，就变成"每敲一个字打一次上游"；
 *   ② 在途闸必须是**同步** ref：state 要等下一次渲染+effect 才同步，双击/滚动连发会在
 *      那个窗口里并发打同一页，去重后第二次全是重复项 → 被误判成 done → 翻页提前终止；
 *   ③ 分类只随**语言**重取，不随关键字（否则每搜一次多打一次分类接口）。
 * 三条规则各自失效时症状都很轻（慢一点、少几页、多一次请求），所以散在 493 行里没人会
 * 同时看见它们。收进一个 hook 之后，翻页状态机只有一处可改。
 */
function useSkillsHub({ call, localeV }) {
  const [hub, setHub] = useState({ items: [], total: 0, page: 1, done: false, loading: false, loadingMore: false, error: '', kind: '' });
  // 滚动回调与「加载更多」按钮都在渲染之外触发，那里读不到本次渲染的 hub——ref 拿最新的一份。
  const hubRef = useRef(hub);
  useEffect(() => { hubRef.current = hub; }, [hub]);
  // 同步的在途标志：state 要等下一次渲染+effect 才同步进 ref，那之间的重复触发
  // （双击按钮、滚动事件连续 fire）会并发打同一页——去重后第二次响应全是重复项，
  // 会被误判成 done，翻页提前终止。所以这道闸必须是同步的。
  const hubInFlight = useRef(false);
  const searchGeneration = useRef(0);
  const detailGeneration = useRef(0);
  const [hubCategory, setHubCategory] = useState('');
  const [hubCategoryLabels, setHubCategoryLabels] = useState({});
  // 外部源条目被选中时的披露信息（点安装时按 slug 拉一次 detail）。
  const [hubDetail, setHubDetailState] = useState(null);
  // 市场的关键字分**草稿**与**已提交**两份。为什么要分开：
  // `searchHub` 是 useCallback，而挂载/切分类/提交都靠 `useEffect([call, searchHub])` 触发——
  // 把输入框直接绑到 searchHub 的依赖上，就等于「每敲一个字打一次上游」，
  // 与代码注释和文档都写着的「显式触发（回车 / 切分类）」正相反（依赖链与真机都能证实）。
  // 拆开之后：击键只改草稿，回车才把草稿提交成 hubKeyword，依赖不变就不会重发请求。
  // 顺带把两个面的输入框也分开——它们本来就是两个互不相干的搜索框，
  // 共用一份状态会让「管理面筛选词」出现在市场搜索框里，也会让两边互相触发。
  const [marketDraft, setMarketDraft] = useState('');
  const [hubKeyword, setHubKeyword] = useState('');
  useLayoutEffect(() => {
    return () => {
      searchGeneration.current += 1;
      detailGeneration.current += 1;
      hubInFlight.current = false;
    };
  }, [call]);

  const searchHub = useCallback(async () => {
    const generation = ++searchGeneration.current;
    hubInFlight.current = false;
    setHub((current) => ({ ...current, loading: true, error: '', kind: '' }));
    try {
      // page: 1 是**重置搜索**：换关键字/分类时整体替换，翻页态归零。
      const result = await call('skillHubSearch', { keyword: hubKeyword, category: hubCategory, page: 1, pageSize: HUB_PAGE_SIZE, locale: contentLocale() });
      if (generation !== searchGeneration.current) return;
      if (!result.ok) throw new Error(result.error || t('搜索失败'));
      setHub({ items: dedupeHubSkills(result.skills), total: result.total || 0, page: 1, done: false, loading: false, loadingMore: false, error: '', kind: '' });
    } catch (error) {
      if (generation !== searchGeneration.current) return;
      const message = String(error?.message || error);
      setHub({ items: [], total: 0, page: 1, done: false, loading: false, loadingMore: false, error: message, kind: classifyHubError(message) });
    }
  }, [call, hubCategory, hubKeyword]);

  // 加载下一页：**追加**而不是替换（替换就成了「永远只有第 1 页」）。
  const loadMoreHub = useCallback(async () => {
    const current = hubRef.current;
    // 没有更多就不发：done（上游该给新条目的页全是重复项）或已显示满 total。
    if (hubInFlight.current || current.loading || current.loadingMore || current.done || current.items.length >= current.total) return;
    const generation = searchGeneration.current;
    hubInFlight.current = true;
    setHub((prev) => ({ ...prev, loadingMore: true, error: '', kind: '' }));
    try {
      const result = await call('skillHubSearch', { keyword: hubKeyword, category: hubCategory, page: current.page + 1, pageSize: HUB_PAGE_SIZE, locale: contentLocale() });
      if (generation !== searchGeneration.current) return;
      if (!result.ok) throw new Error(result.error || t('搜索失败'));
      setHub((prev) => {
        // 一条不变式表达两种重复：拼接后整体去重，新增的尾部就是这一页的净增。
        // 跨页重复（排名漂移）与页内重复（多个发布者同一 slug）一次挡住；
        // 净增为 0 = 上游翻不出新东西了，再滚也是重复请求。
        const merged = dedupeHubSkills([...prev.items, ...(result.skills || [])]);
        return { ...prev, items: merged, page: prev.page + 1, loadingMore: false, done: merged.length === prev.items.length };
      });
    } catch (error) {
      if (generation !== searchGeneration.current) return;
      const message = String(error?.message || error);
      setHub((prev) => ({ ...prev, loadingMore: false, error: message, kind: classifyHubError(message) }));
    } finally {
      if (generation === searchGeneration.current) hubInFlight.current = false;
    }
  }, [call, hubCategory, hubKeyword, localeV]);

  // 还有没有下一页：一条派生值，按钮显隐、滚动触发、停止条件都读它——不各写一份判断。
  const hubHasMore = hub.items.length < hub.total && hub.done !== true;

  // 分类只随**语言**重取：它不随关键字变（放进搜索的 effect 里会每搜一次多打一次
  // 分类接口），但语言切换必须重取——上游每个分类给中英两份（name/nameEn），
  // 不重取就停在切换前的语言。locale 也一起传：宿主侧按它挑 nameEn。
  useEffect(() => {
    // try/catch 不能省，理由同上面的安装目标：RPC 抛错时没有它就会逃逸成
    // `Uncaught (in promise)`，而"取不到就用原始 key"只覆盖了 ok:false 那一条路。
    let cancelled = false;
    void (async () => {
      try {
        const result = await call('skillHubCategories', { locale: contentLocale() });
        // 分类只是显示层：取不到就用原始 key，不该因此让市场打不开。
        if (!cancelled && result.ok) setHubCategoryLabels(result.labels || {});
      } catch { /* 分类标签只是增强：保持空映射即显示原始 key，不该把市场带下去 */ }
    })();
    return () => { cancelled = true; };
  }, [call, localeV]);

  useEffect(() => { void searchHub(); }, [searchHub]);

  const setHubDetail = useCallback((next) => {
    detailGeneration.current += 1;
    setHubDetailState(next);
  }, []);

  const loadHubDetail = useCallback(async (target) => {
    const generation = ++detailGeneration.current;
    try {
      const result = await call('skillHubDetail', { slug: target.slug, locale: contentLocale() });
      if (generation !== detailGeneration.current) return;
      setHubDetailState(result.ok
        ? result
        : { pageUrl: target.pageUrl, publisher: null, security: null, requiresApiKey: target.requiresApiKey });
    } catch {
      if (generation !== detailGeneration.current) return;
      setHubDetailState({ pageUrl: target.pageUrl, publisher: null, security: null, requiresApiKey: target.requiresApiKey });
    }
  }, [call]);

  return {
    hub, hubCategory, setHubCategory, hubCategoryLabels,
    hubDetail, setHubDetail, loadHubDetail,
    marketDraft, setMarketDraft, hubKeyword, setHubKeyword,
    searchHub, loadMoreHub, hubHasMore,
  };
}


/**
 * 技能管理面的那一半：本地列表、详情正文、以及所有会改磁盘的动作。
 *
 * 为什么与市场面分开：这两半**没有共享状态**，只有一个交汇点——市场装了技能之后要收起
 * 披露弹窗。分开之前，16 个 useState 挤在一个 493 行的函数里，"改本地技能"与"翻市场页"
 * 的代码互相夹着，读一处必须跳过另一处。
 *
 * 收敛在这里的三条纪律（每一条单独失效时症状都很轻，所以必须写下来）：
 *   ① 工作区列表**由 props 传进来**：本组件的 call 是 callSkills（skillsManager），
 *      而列表在 mcpManager 上——自己问只会拿到 ok:false 且不报错，表现为"项目级技能永远不出现"；
 *   ② 安装目标只列**可写**的：内置 bundled 目录只读，让它成为默认目标会直接把技能写进内置目录；
 *   ③ 选中存**身份**（行 key）而不是行对象：存对象会留住上一次取数时的快照，启停之后详情
 *      仍渲染旧值（真机实测过）。
 */
function useSkillsManage({ call, workspaces, workspaceRevision, onSummary, flash }) {
  const [rows, setRows] = useState([]);
  // ⚠️ 选中存的是**身份**（行 key），行对象从当前 rows **派生**——不存对象本身。
  // 存对象会留住"上一次取数时的那个对象"：面板里刚启停一个技能后列表刷新，详情却还在渲染
  // 旧对象（真机实测：磁盘上已经是 .disabled，详情仍写「已启用」，点「刷新」也不变，只有重新
  // 选中那一行才对）。派生之后这个状态无法存在——没有旧对象可留。
  const [selectedKey, setSelectedKeyState] = useState('');
  const selectionRef = useRef('');
  const bodyRequest = useRef(null);
  const listSequence = useRef(0);
  const targetSequence = useRef(0);
  const workspacesRef = useRef(workspaces);
  const workspaceKey = Array.isArray(workspaces) ? workspaces.join('\u0000') : '';
  const scopeToken = useMemo(
    () => ({ call, workspaceKey, workspaceRevision: workspaceRevision ?? '' }),
    [call, workspaceKey, workspaceRevision],
  );
  const activeScope = useRef(null);
  useLayoutEffect(() => { workspacesRef.current = workspaces; }, [workspaces]);
  // 销毁、换调用源或换工作区快照时，列表、目标与详情请求同时失去归属。
  useLayoutEffect(() => {
    activeScope.current = scopeToken;
    return () => {
      if (activeScope.current === scopeToken) activeScope.current = null;
      listSequence.current += 1;
      targetSequence.current += 1;
      bodyRequest.current = null;
    };
  }, [scopeToken]);
  const [body, setBody] = useState({ status: 'idle' });
  useEffect(() => { bodyRequest.current = null; setBody({ status: 'idle' }); }, [scopeToken]);
  const setSelectedKey = useCallback((key) => {
    bodyRequest.current = null;
    selectionRef.current = key;
    setSelectedKeyState(key);
    if (!key) setBody({ status: 'idle' });
  }, []);
  const [busy, setBusy] = useState(false);
  const [entry, setEntry] = useState(null);
  const [scope, setScope] = useState('');
  // 宿主支持的**全部**落盘位置（含还没建的）。老宿主没有这个方法 → 空数组 → 退回发现集。
  const [targets, setTargets] = useState([]);
  const [targetsFailed, setTargetsFailed] = useState(false);

  const summaryRef = useRef(onSummary);
  useEffect(() => { summaryRef.current = onSummary; }, [onSummary]);

  const load = useCallback(async () => {
    // ⚠️ 工作区列表**由 McpTab 通过 props 传进来**，不能在这里自己问服务：
    // 本组件的 `call` 是 callSkills（打到 skillsManager），而 `listWorkspaces` 只在
    // **mcpManager** 上——问了也只会拿到 {ok:false}，且**不报错**，表现为「项目级技能
    // 永远不出现」。这个缺陷由「面板只调 skillsManager 真实存在的方法」用例抓出。
    // SPEC 约束 13：每个工作区各查一次 list({cwd}) 再合并（宿主传 cwd 时返回合并视图，
    // 所以按 source 过滤在宿主侧完成，客户端只负责把列表传下去）。
    const requestScope = scopeToken;
    const requestCall = call;
    const requestWorkspaces = Array.isArray(workspacesRef.current) ? [...workspacesRef.current] : [];
    const sequence = ++listSequence.current;
    const owns = () => activeScope.current === requestScope && listSequence.current === sequence;
    try {
      const result = await requestCall('list', { workspaces: requestWorkspaces });
      if (!owns()) return null;
      if (!result?.ok) {
        // 服务不可用：把原因与「一个技能都没有」分开——前者要一条降级提示，后者是空状态。
        summaryRef.current?.({ state: 'down', count: null, error: result?.error || '', scopeTabs: [] });
        return result;
      }
      // 宿主返回的是**一个**数组：停用不再是「在另一个数组里」，而是行上的派生态
      // （enabled = 两个调用面是否都关掉，见 lib/skills-registry.js 的 toView）。
      // 旧版是两个数组、停用件由宿主扫盘补一份——那套做法的代价见 SkillsManagerGateway.list。
      const next = skillRows(result.skills || []);
      setRows(next);
      // 计数就是行数：已停用的技能也是技能（面板里看得见、也点得动），
      // 只数可调用的会让「能力层写着 8、列表里有 11 行」这种自相矛盾出现。
      summaryRef.current?.({ state: 'ready', count: next.length, error: '', scopeTabs: skillScopeTabs(next) });
      return result;
    } catch (error) {
      if (!owns()) return null;
      const message = String(error?.message || error);
      summaryRef.current?.({ state: 'down', count: null, error: message, scopeTabs: [] });
      return { ok: false, error: message };
    }
  }, [call, scopeToken, workspaceKey]);

  useEffect(() => { void load(); }, [load]);
  // 切回这个标签页时重取一次列表：**宿主侧本来就已经自动发现**（它用 chokidar 监听技能根，
  // 新增/改名/删除技能无需重启即到达模型），所以面板缺的只是「知道自己该重取一次」。
  //
  // ⚠️ 为什么不是订阅 `skills/change` 做到推送式刷新：那个事件**不在**宿主的 Remote 转发
  // 白名单里，而白名单由 `dsh-api-remotes` 独占（`registerRemoteEvents` 只接受一个源，
  // 第二个注册直接抛 already registered）——第三方插件没有合法途径把它送到浏览器。
  // 这是契约没开这个口，不是我们偷懒；如实写在这里，免得下一轮有人又去试一遍。
  //
  // 也不轮询：技能变化远没有 MCP 连接状态那么频繁，而每次 list 都要扫全部技能根并逐个读文件
  // 解析 frontmatter。焦点重取的收益/成本比明显更好。
  useEffect(() => {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined;
    const onVisibilityChange = () => { if (document.visibilityState !== 'hidden') void load(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [load]);
  useEffect(() => {
    const requestScope = scopeToken;
    const requestCall = call;
    const requestWorkspaces = Array.isArray(workspacesRef.current) ? [...workspacesRef.current] : [];
    const sequence = ++targetSequence.current;
    const owns = () => activeScope.current === requestScope && targetSequence.current === sequence;
    // 安装目标同样只认最后一次请求：旧语言/旧工作区晚到时不能把已失效候选恢复出来。
    setTargets([]);
    setTargetsFailed(true);
    void (async () => {
      try {
        const result = await requestCall('skillTargets', { workspaces: requestWorkspaces });
        if (owns()) {
          setTargets(result?.ok ? (result.targets || []) : []);
          setTargetsFailed(result?.ok !== true);
        }
      } catch {
        if (owns()) {
          setTargets([]);
          setTargetsFailed(true);
        }
      }
    })();
  }, [call, scopeToken, workspaceKey]);

  const loadBody = useCallback(async (row) => {
    const requestScope = scopeToken;
    if (!row || activeScope.current !== requestScope || selectionRef.current !== row.key) return;
    const request = { key: row.key, call, scope: requestScope };
    bodyRequest.current = request;
    setBody({ ...request, status: 'loading' });
    try {
      const result = await call('detail', skillDetailRequest(row));
      if (bodyRequest.current !== request || activeScope.current !== requestScope) return;
      setBody(result?.ok
        ? { ...request, status: 'ok', text: result.skill?.content || '', hub: result.skill?.hub ?? null, hubError: result.skill?.hubError || '' }
        : { ...request, status: 'error', text: result?.error || t('宿主未返回原因') });
    } catch (error) {
      if (bodyRequest.current === request && activeScope.current === requestScope) {
        setBody({ ...request, status: 'error', text: String(error?.message || error) });
      }
    }
  }, [call, scopeToken]);

  const selectRow = useCallback((row) => {
    setSelectedKey(row?.key ?? '');
    void loadBody(row);
  }, [loadBody, setSelectedKey]);

  // 行动作的统一出口——与 MCP 面的 act 同一条纪律：**失败必须说出来**。宿主拒绝时给的是具体
  // 原因（「这个字段的值跨了多行，请手工修改这一行」这类），吞掉它就只剩「点了没反应」；而技能面
  // 的动作真的动用户的文件，那句原因正是用户唯一能据以修好的信息。成功才重新取数。
  // 返回 true = 成功，调用方据此决定要不要做后续（清选中、关弹窗）。
  const act = useCallback(async (method, payload) => {
    setBusy(true);
    try {
      const res = await call(method, payload);
      if (!res || res.ok !== true) {
        flash?.((res && res.error) || t('{method} 失败', { method }), 'err');
        return false;
      }
      await load();
      return true;
    } finally { setBusy(false); }
  }, [call, flash, load]);


  const toggleRow = useCallback(async (row, enable) => {
    // 双向：MCP 面每行都有启用/停用开关，技能面必须同样能**恢复**已停用的技能。
    const next = enable === undefined ? row.enabled === false : enable === true;
    // 只送**引用**（source + root + 项目路径 + 磁盘条目 + 形态），不送 writable：可写与否由服务端
    // 判定，客户端传什么不算数（否则「只读根不可写」只是客户端的礼貌）。
    await act('setEnabled', { ...skillDetailRequest(row), enabled: next });
  }, [act]);

  const toggleModelInvocable = useCallback(async (row, modelInvocable) => {
    // 「允许模型自动调用」的开关：写技能文件里的 disable-model-invocation（issue #5）。
    // 与启停同一条纪律：只送引用，可写与否由服务端判定。
    // 重新取数在 act 里：行上的权限来自**磁盘上的那个文件**（宿主侧从文件解析），刷出来的就是
    // 真正写下去的值；被拒绝时文件没变，开关如实停在原位，而原因由 act 说出来。
    await act('setModelInvocable', { ...skillDetailRequest(row), modelInvocable: modelInvocable === true });
  }, [act]);

  const toggleUserInvocable = useCallback(async (row, userInvocable) => {
    // 「用户可调用」的开关：写技能文件里的 user-invocable。
    // 它存在的理由与「停用」直接相关：停用 = 两个面都关，而只给一个面开关的话，
    // 用户在面板里拨不回「仅手动可调用」那一档（只能去编辑文件）。
    // 纪律与上面那个完全一致（只送引用、可写与否由服务端判定、失败要把原因说出来）。
    await act('setUserInvocable', { ...skillDetailRequest(row), userInvocable: userInvocable === true });
  }, [act]);

  const removeRow = useCallback(async (row) => {
    // 「删除技能」是**真删**（宿主 removeSkill：目录捆绑连目录、扁平删文件）。
    // 之前这个菜单项接的是 toggleRow —— 点删除只会把技能停用，还报成功。
    if (!confirm(t('确认删除技能「{name}」？{target}会从磁盘移除，不可撤销。', { name: row.name, target: row.kind === 'bundle' ? t('整个目录（含 scripts/references）') : t('该文件') }))) return;
    // 删成功才清选中：失败时那一行还在，清掉选中只会让用户面对一个空详情、还不知道为什么。
    if (await act('removeSkill', skillDetailRequest(row)) && selectionRef.current === row.key) setSelectedKey('');
  }, [act, setSelectedKey]);


  return {
    rows, selectedKey, body, busy, entry, setEntry,
    scope, setScope, targets, targetsFailed,
    load, loadBody, selectRow, act,
    toggleRow, toggleModelInvocable, toggleUserInvocable, removeRow,
  };
}


/**
 * 本机技能导入：浏览器选中文件 → `importSkill` 的 payload。
 *
 * 为什么是模块级函数而不是组件里的 useCallback：它的全部输入（file、落点、act、flash）
 * 都能从外部给，所以拆出来就能**真跑**（客户端在本仓库跑不了真实文件选择器，但可以传一个
 * 带 `text()` / `arrayBuffer()` 的假 file）。留在组件里只能靠源码正则间接证明。
 *
 * 两条边界写在参数里，不在这里重新判断：
 *   · 落点（source/root/projectPath）由调用方给，**不在这里拼路径**；
 *   · 归档格式由**宿主**按魔数判（客户端只按扩展名决定走 content 还是 archiveBase64）。
 */
async function importSkillFile({ file, target, act, flash }) {
  if (!file) return false;
  if (!target) { flash?.(t('没有可写入的技能位置'), 'err'); return false; }
  const name = String(file.name ?? '');
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const isText = TEXT_SKILL_EXTENSIONS.includes(extension);
  try {
    const payload = skillImportPayloadOf({
      name,
      // 文本读成字符串更直接；归档必须字节。
      text: isText ? await file.text() : undefined,
      bytes: isText ? undefined : new Uint8Array(await file.arrayBuffer()),
      target,
    });
    return await act('importSkill', payload);
  } catch (error) {
    // 读文件本身失败（权限/被移走）也要说出来：否则用户只看到“什么都没发生”。
    flash?.(String(error?.message || error), 'err');
    return false;
  }
}

const renderSkillsManageView = ({
  rows, visibleRows, groups, collapsedGroups, toggleGroup, selectedKey, selectRow, toggleRow,
  busy, shadowed, twinCounts, load, query, setQuery, statusFilter, setStatusFilter, onImportFile,
  selected, body, call, loadBody, toggleModelInvocable, toggleUserInvocable, removeRow,
  sortKey, onSort,
}) => {
  const detailBody = body.key === selected?.key && body.call === call
    ? body
    : { status: selected ? 'loading' : 'idle' };
  return h('div', { className: 'dsh-mcp-body' },
    h('div', { className: 'dsh-mcp-side' },
      h('div', { className: 'dsh-mcp-search' }, h(Icon, { d: ICONS.search }), h('input', { placeholder: t('搜索技能…'), value: query, onChange: (e) => setQuery(e.target.value) })),
      h('div', { className: 'dsh-mcp-filters' },
        h(Select, {
          value: statusFilter,
          'aria-label': t('按状态过滤'),
          options: [
            { value: 'all', label: t('全部状态') },
            { value: 'enabled', label: t('已启用') },
            { value: 'disabled', label: t('已停用') },
          ],
          onChange: (e) => setStatusFilter(e.target.value),
        }),
        h('label', { className: 'dsh-mcp-btn sm dsh-skills-local-import', title: t('从本机选择技能文件（.md 或压缩包）导入到当前落点') },
          t('导入本机技能'),
          h('input', {
            type: 'file',
            'aria-label': t('选择要导入的技能文件'),
            onChange: (event) => {
              const file = event?.target?.files && event.target.files[0];
              if (event?.target) event.target.value = '';
              if (file) onImportFile(file);
            },
          }),
        ),
      ),
      h('div', { className: 'dsh-mcp-list' },
        visibleRows.length === 0
          ? h('div', { className: 'dsh-mcp-empty-list' }, rows.length === 0 ? t('没有发现技能。检查宿主是否挂载了 dsh-skill 内置插件。') : t('没有匹配的技能'))
          : null,
        ...groups.flatMap((group) => collapsedGroups.has(group.key)
          ? [h(SkillGroupHeader, { key: group.key, group, collapsed: true, onToggleCollapse: toggleGroup })]
          : [
            h(SkillGroupHeader, { key: group.key, group, collapsed: false, onToggleCollapse: toggleGroup }),
            ...group.rows.map((row) => h(SkillRow, {
              key: row.key,
              row,
              selected: row.key === selectedKey,
              onSelect: selectRow,
              onToggle: toggleRow,
              busy,
              shadowedBy: shadowed.find((item) => item.key === row.key)?.shadowedBy,
              twins: twinCounts.get(row.key),
            })),
          ]),
      ),
      h(ListFooter, {
        text: skillStatsText(visibleRows),
        sortKey,
        onSort,
        onRefresh: () => void load(),
        refreshing: busy,
        sortTitle: t('排序技能'),
      }),
    ),
    h(SkillDetailPane, {
      row: selected,
      shadowedBy: shadowed.find((item) => item.key === selectedKey)?.shadowedBy,
      body: detailBody,
      busy,
      onRetry: () => void loadBody(selected),
      onToggle: toggleRow,
      onModelInvocable: toggleModelInvocable,
      onUserInvocable: toggleUserInvocable,
      onRemove: removeRow,
    }),
  );
};

const renderSkillsMarketView = ({
  hub, hubCategory, setHubCategory, hubCategoryLabels,
  marketDraft, setMarketDraft, hubKeyword, setHubKeyword,
  searchHub, loadMoreHub, hubHasMore, rows, installTarget, scope, setEntry, setScope,
  setHubDetail, loadHubDetail,
}) => h('div', {
  className: 'dsh-mcp-market-view', role: 'region', 'aria-label': t('技能发现市场'),
  onScroll: (event) => {
    const box = event.currentTarget;
    if (box.scrollTop + box.clientHeight < box.scrollHeight - 200) return;
    void loadMoreHub();
  },
},
  h('div', { className: 'dsh-mcp-market-toolbar' },
    h('div', { className: 'dsh-mcp-market-head' },
      h('div', { className: 'dsh-mcp-search' },
        h(Icon, { d: ICONS.search }),
        h('input', {
          value: marketDraft,
          placeholder: t('搜索 skillhub.cn（回车）'),
          'aria-label': t('搜索技能'),
          onChange: (event) => setMarketDraft(event.target.value),
          onKeyDown: (event) => { if (event.key === 'Enter') setHubKeyword(marketDraft); },
        }),
      ),
    ),
    h('div', { className: 'dsh-mcp-chips', role: 'tablist', 'aria-label': t('按分类浏览') },
      ...[['', t('全部')], ...Object.entries(hubCategoryLabels)].map(([key, label]) => h('button', {
        key: key || 'all',
        type: 'button',
        role: 'tab',
        'aria-selected': hubCategory === key,
        className: 'dsh-mcp-chip' + (hubCategory === key ? ' sel' : ''),
        onClick: () => setHubCategory(key),
      }, label)),
    ),
  ),
  h('div', { className: 'dsh-mcp-market-section' },
    h('b', null, t('skillhub.cn（外部源）')),
    h('span', null, hub.loading ? t('正在搜索…') : installTarget
      ? t('已显示 {shown} / 共 {total} 条 · 装入{scope}', { shown: hub.items.length, total: hub.total, scope: installTarget.scope === 'global' ? t('全局') : installTarget.label })
      : t('已显示 {shown} / 共 {total} 条', { shown: hub.items.length, total: hub.total })),
  ),
  hub.items.length === 0
    ? (hub.error
      ? (hub.kind === 'missing'
        ? h(Notice, {
          tone: 'warn', icon: 'warn',
          title: t('当前宿主进程还没有外部源接口'),
          children: t('面板已更新，但这个正在运行的宿主进程是在更新之前启动的，所以它不认识 skillHubSearch。重启宿主（dsh 进程）后即可使用。'),
        })
        : h(Notice, {
          tone: 'warn', icon: 'warn', title: t('连接 skillhub.cn 失败'), children: hub.error,
          actions: [h(Btn, { key: 'retry', cls: 'sm', disabled: hub.loading, onClick: () => void searchHub(), children: t('重试') })],
        }))
      : h(SkillsEmpty, { text: hub.loading ? t('正在搜索…') : t('没有匹配的外部技能。') }))
    : h('div', { className: 'dsh-mcp-grid' },
      ...hub.items.map((item) => h(HubCard, {
        key: item.slug,
        entry: item,
        installed: rows.some((row) => row.name === item.name || row.name === item.slug),
        onInstall: (target) => {
          setEntry(target);
          setScope(installTarget ? installTarget.id : scope);
          setHubDetail(null);
          void loadHubDetail(target);
        },
      }))),
  hub.error && hub.items.length > 0
    ? h(Notice, {
      tone: 'warn', icon: 'warn', title: t('加载更多失败'), children: hub.error,
      actions: [h(Btn, { key: 'retry-more', cls: 'sm', disabled: hub.loadingMore, onClick: () => void loadMoreHub(), children: t('重试') })],
    })
    : null,
  hubHasMore
    ? h('div', { className: 'dsh-skills-hub-more' },
      h(Btn, { cls: 'sm', disabled: hub.loadingMore, onClick: () => void loadMoreHub(), children: hub.loadingMore ? t('加载中…') : t('加载更多') }))
    : null,
  h('div', { className: 'dsh-skills-note' },
    h('b', null, t('外部源，本插件未核验。')),
    t('skillhub.cn 上的技能由任何人发布，条目里没有许可信息；安装前会把上游给的发布方认证与安全扫描结论摆出来，但那不等于本插件的审查结论。收录 ≠ 背书。')),
);

const SkillsPanel = ({ call, workspaces, workspaceRevision = null, mode = 'manage', scopeFilter = 'all', onScopeFilter, sortKey = 'default', onSort, onSummary, flash }) => {
  // 市场只有**一个**来源：skillhub.cn（直连上游、本插件只做披露）。
  // page/done 是翻页的真值来源：上游 total=192936（实测，深页有货），只取首页就会
  // 「计数写着 19 万、屏幕只有一页」——数字与实物对不上，用户以为下拉会刷新。
  // 语言版本：搜索与分类的 effect 依赖它——切语言要按新语言重拉
  // （上游描述中英两份、分类名中英两份，不重拉就停在切换前的语言）。
  const localeV = useLocaleVersion();

  // 市场面（外部源搜索 / 翻页 / 分类 / 披露）：七个状态 + 两个在途闸自成一体，
  // 与管理面（本地列表 + 技能文件读写）没有共享状态，只有 confirmInstall 一处交汇（留在组件）。
  const {
    hub, hubCategory, setHubCategory, hubCategoryLabels,
    hubDetail, setHubDetail, loadHubDetail,
    marketDraft, setMarketDraft, hubKeyword, setHubKeyword,
    searchHub, loadMoreHub, hubHasMore,
  } = useSkillsHub({ call, localeV });

  // 管理面（本地技能列表 + 技能文件读写）：数据、加载、写动作。confirmInstall 也在这里，
  // 但它的收尾要同时影响市场面的披露弹窗——那一处由 onInstalled 通知，不把两个面的 state 缠在一起。
  const {
    rows, selectedKey, body, busy, entry, setEntry,
    scope, setScope, targets, targetsFailed,
    load, loadBody, selectRow, act,
    toggleRow, toggleModelInvocable, toggleUserInvocable, removeRow,
  } = useSkillsManage({ call, workspaces, workspaceRevision, onSummary, flash });
  // 管理面列表的筛选词：只管**本地**那张表，不发任何网络请求。
  // 它刻意与市场的 marketDraft / hubKeyword 分开：两个面本来就是两个互不相干的搜索框，
  // 共用一份状态会让管理面的筛选词出现在市场搜索框里（反之亦然）。
  const [query, setQuery] = useState('');
  // 筛选只留状态。作用域**不在这里**：它是第二行那排药丸（外壳持有），由 scopeFilter 传进来。
  const [statusFilter, setStatusFilter] = useState('all');
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set());

  // onSummary 是外壳的回调，用来把「技能服务在不在 + 一共几个技能」报上去
  // （第二行的连接状态、能力层那个计数都读它）。用 ref 拿最新的一份，避免把它写进 load 的依赖。

  // 外部源的搜索：**显式触发**（挂载首屏 / 切分类 / 回车提交），不是每次击键都打网络。
  // 这条纪律靠**依赖**成立，不靠注释：searchHub 只依赖 hubKeyword（已提交的），
  // 而输入框改的是 marketDraft —— 所以击键不会让它换身份、也就不会有请求。
  // 远端目录不可用时只把错误留在结果区，面板照旧（约束 11 的降级纪律）。

  const scopeOptions = skillTargetOptions(targets, targetsFailed ? [] : skillScopeOptions(rows));
  // 安装目标 = 候选里**可写**的那些。内置目录（bundled）只读，既不该进候选、
  // 更不该像第一版那样因为排在前面而成为默认目标（真机实测：默认就指向内置目录，
  // 而 importSkill 不传 writable 时宿主按可写处理 → 会直接写进内置目录）。
  const installTargets = scopeOptions.filter((option) => option.writable !== false);
  // 摘要、弹窗默认选项与最终写入共用这一个目标；scope 是身份，作用域语义来自 option.scope。
  const installTarget = resolveInstallTarget(installTargets, scope);
  const installTargetInvalid = scope !== '' && installTarget === null;

  // 浏览器只能给内容：读字节/文本 → payload 的事在模块级做（可单测），这里只接线。
  // 落点用 installTarget——它是**渲染派生值**，所以这一步必须留组件（同 confirmInstall 的理由）。
  const onImportFile = (file) => { void importSkillFile({ file, target: installTarget, act, flash }); };

  // 安装是**两个面的交汇点**：落点由管理面派生（installTarget），装完要收起市场面的披露弹窗。
  // 所以它留在这里，不进任何一边的 hook —— 放进去就要么把两面的 state 缠在一起，
  // 要么把 installTarget 这个渲染派生值塞进 hook 的依赖里。
  const confirmInstall = useCallback(async (target) => {
    // 落点按**安装目标的唯一身份**（source + root）解析：两个工作区会有同一个 source，
    // 按 source `find` 会静默装进第一个（用户以为选了项目 B，实际写进项目 A）。
    if (!installTarget) {
      flash?.(t('所选安装目标已不可用'), 'err');
      return false;
    }
    const option = installTarget;
    // writable 是显式声明：宿主默认按可写处理，所以这里的 true 必须与
    // 「只列可写目标」这个前提一致，不能靠默认值蒙。
    //
    // 市场只有外部源这一条路：宿主下载上游 zip 再走**同一个** importSkill 落盘——
    // 落点因此仍然由面板选，而不是上游说了算。
    const ok = await act('skillHubInstall', {
      slug: target.slug,
      version: target.version,
      // 落点只送引用；`acknowledged` 是**服务端**要求的确认（UI 的勾选框只是它的界面）。
      source: option.source,
      root: option.root,
      projectPath: option.projectPath,
      acknowledged: true,
    });
    // 装失败时弹窗留在原地（用户要能看到失败原因、能重试），只有成功才收起来。
    // 装成功才收起弹窗：失败时留在原地，用户要能看到原因并重试。
    if (ok) { setEntry(null); setHubDetail(null); }
  }, [act, flash, installTarget, setEntry, setHubDetail]);

  const shadowed = shadowedSkills(rows);

  // 列表与详情共用筛选结果，不能继续操作已被作用域、状态或查询排除的行。
  const visibleRows = useMemo(() => sortSkills(rows.filter((row) => {
    if (scopeFilter !== 'all' && skillGroupKey(row) !== scopeFilter) return false;
    if (statusFilter === 'disabled' && row.enabled !== false) return false;
    if (statusFilter === 'enabled' && row.enabled === false) return false;
    const needle = query.trim().toLowerCase();
    if (needle === '') return true;
    return [row.name, row.description, skillScopeLabel(row), row.cwd]
      .some((value) => String(value || '').toLowerCase().includes(needle));
  }), sortKey), [rows, scopeFilter, statusFilter, query, sortKey, localeV]);
  const selected = selectedSkillRow(visibleRows, selectedKey);
  // 保留仍可见的选择；筛选排除它时补选第一行，无匹配时清空详情。
  // ⚠️ 这个 effect 必须留在组件：它读的是**视图派生值**（selected / visibleRows），
  // 而那两样依赖 query / statusFilter / sortKey / localeV —— 都是视图状态，不属于管理面的数据。
  useEffect(() => {
    if (selected) {
      if (body.call !== call) void loadBody(selected);
      return;
    }
    if (visibleRows.length) selectRow(visibleRows[0]);
    else if (selectedKey) selectRow(null);
  }, [selected, visibleRows, selectedKey, selectRow, body.call, call, loadBody]);

  // 加载某一行的正文。三态必须都落到 UI 上：失败没有终态，就会长得像「一直在加载」。

  // 选中的作用域在数据刷新后可能整个消失（工作区被移除），留着它会让列表永远空着、
  // 而药丸上已经找不到那个高亮项——用户没有任何办法退回去。
  useEffect(() => {
    if (scopeFilter === 'all') return;
    if (!rows.length) return;
    if (rows.some((row) => skillGroupKey(row) === scopeFilter)) return;
    onScopeFilter?.('all');
  }, [rows, scopeFilter, onScopeFilter]);
  // 分组在**过滤之后**算：搜索/筛选命中的行落在哪几组，就只显示那几组的组头。
  const groups = skillGroups(visibleRows);
  const twinCounts = skillTwinCounts(rows);
  const toggleGroup = useCallback((key) => {
    // 新 Set 而不是原地 add/delete：与这个仓库其余 state 一样走不可变更新，
    // 否则引用不变、组件不会重渲染，折叠点了没反应。
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }, []);

  return h('section', { className: 'dsh-skills-root', 'aria-label': t('技能面板') },
    installTargetInvalid
      ? h(Notice, {
        key: 'skill-install-target-invalid', tone: 'warn', icon: 'warn',
        title: t('所选安装目标已不可用'),
        children: t('所选项目已不在已登记列表中。不会自动改为全局，请重新选择安装目标。'),
      })
      : null,
    // ⚠️ 第二行**不在这里**：模式分段、作用域药丸、连接状态都由外壳（McpTab）渲染，
    // 这一层只负责「技能面这具身体」。技能面自己画第二行，正是当初「两套 UI」的来源
    // ——标题栏上会并排出现 MCP | 技能 | 管理 | 市场 四个标签，其中「技能」还是死按钮。
    mode === 'manage'
      ? renderSkillsManageView({
        rows, visibleRows, groups, collapsedGroups, toggleGroup, selectedKey, selectRow, toggleRow,
        busy, shadowed, twinCounts, load, query, setQuery, statusFilter, setStatusFilter, onImportFile,
        selected, body, call, loadBody, toggleModelInvocable, toggleUserInvocable, removeRow,
        sortKey, onSort,
      })
      : renderSkillsMarketView({
        hub, hubCategory, setHubCategory, hubCategoryLabels,
        marketDraft, setMarketDraft, hubKeyword, setHubKeyword,
        searchHub, loadMoreHub, hubHasMore, rows, installTarget, scope, setEntry, setScope,
        setHubDetail, loadHubDetail,
      }),
    // 关闭时**真的卸载**，而不是进到组件内部再 return null：
    // 许可确认的勾选必须随弹窗一起消失。复用实例会让「关掉再开同一个技能」
    // 时 ack 仍是 true——那等于闸门白设。key 保证换一张卡也必是新实例。
    entry ? h(SkillInstallModal, {
      key: entry.name + ':' + (entry.source || ''),
      entry,
      // 传**可写**目标：只读的内置目录不是安装位置（选了它等于把技能写进只读目录）。
      scopeOptions: installTargets,
      scope,
      onScope: setScope,
      onClose: () => { setEntry(null); setHubDetail(null); },
      onConfirm: confirmInstall,
      busy,
      targetInvalid: installTargetInvalid,
      // 外部源：披露块用详情接口拿到的发布方/安全扫描；未到位时先按列表字段说「未提供」。
      external: entry.source === 'skillhub'
        ? {
          pageUrl: hubDetail?.pageUrl || entry.pageUrl,
          publisher: hubDetail?.publisher || null,
          security: hubDetail?.security || null,
          requiresApiKey: entry.requiresApiKey === true,
        }
        : null,
    }) : null,
  );
};

// ── 输出精简面（「精简」能力层）──────────────────────────────────────────────
//
// 只经 outputCompactor RPC 命名空间读写宿主状态，不耦合 MCP / ToolSearch / Skills。
// 这是给普通用户的面：只展示模式、节省、趋势与原文回读。内部规则、评估器与估算器
// 仍由宿主提供并自动工作，不在界面上出现。
// 常量表只存中文原文，渲染点过 t()（满足 test/client-i18n.test.mjs）。

const COMPACTOR_MODE_OPTIONS = [
  {
    id: 'off',
    label: '关闭',
    description: '保持原始输出',
    about: '不处理工具输出，也不改写任何内容。',
  },
  {
    id: 'shadow',
    label: '只观察',
    description: '看看能省多少',
    about: '不改模型看到的输出，只记录预计能节省多少。',
  },
  {
    id: 'active',
    label: '开启精简',
    description: '自动精简并保留原文',
    about: '自动精简已支持的输出；需要时可按范围回读原文。',
  },
];

function formatCompactorBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1) + ' KB';
  return String(Math.round(bytes)) + ' B';
}

function compactorNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function formatCompactorTokens(tokens) {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens < 0) return '—';
  if (tokens >= 1000000) return (tokens / 1000000).toFixed(tokens >= 10000000 ? 0 : 1) + 'M';
  if (tokens >= 1000) return (tokens / 1000).toFixed(tokens >= 100000 ? 0 : 1) + 'K';
  return String(Math.round(tokens));
}

function formatCompactorShortDate(isoDate) {
  if (typeof isoDate !== 'string') return '';
  const parts = isoDate.split('-');
  return parts.length === 3 ? parts[1] + '-' + parts[2] : isoDate;
}

function compactorSavingsRate(rawBytes, savedBytes) {
  if (typeof rawBytes !== 'number' || rawBytes <= 0 || typeof savedBytes !== 'number' || savedBytes < 0) return null;
  const pct = Math.min(100, Math.round((savedBytes / rawBytes) * 100));
  return pct + '%';
}

function compactorSettingsSnapshot(value) {
  const recall = value?.recall;
  if (!value || !recall
    || typeof recall.enabled !== 'boolean'
    || !Number.isFinite(recall.ttlHours)
    || !Number.isFinite(recall.maxTotalBytes)
    || !Number.isFinite(recall.maxEntryBytes)) return null;
  return {
    mode: value.mode,
    recall: {
      enabled: recall.enabled,
      ttlHours: recall.ttlHours,
      maxTotalBytes: recall.maxTotalBytes,
      maxEntryBytes: recall.maxEntryBytes,
    },
  };
}

function useCompactorState({ call, flash }) {
  const [status, setStatus] = useState(null);
  const [settings, setSettings] = useState(null);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  const readSequence = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      readSequence.current += 1;
    };
  }, []);

  const load = useCallback(async (notify = false) => {
    const sequence = ++readSequence.current;
    if (typeof call !== 'function') {
      if (!mountedRef.current || sequence !== readSequence.current) return;
      setLoading(false);
      setError(t('输出精简服务未连接'));
      return;
    }
    setLoading(true);
    try {
      const [statusRes, settingsRes, statsRes] = await Promise.all([
        call('status'),
        call('settings'),
        call('stats'),
      ]);
      if (!mountedRef.current || sequence !== readSequence.current) return;
      if (!statusRes?.ok) throw new Error(statusRes?.error || t('读取输出精简状态失败'));
      if (!settingsRes?.ok) throw new Error(settingsRes?.error || t('读取输出精简配置失败'));
      if (!statsRes?.ok) throw new Error(statsRes?.error || t('读取输出精简统计失败'));
      setStatus(statusRes);
      setSettings(settingsRes.settings || null);
      setStats(statsRes);
      setError('');
      if (notify && flash) flash(t('已刷新输出精简状态'));
    } catch (err) {
      if (!mountedRef.current || sequence !== readSequence.current) return;
      setError(String(err?.message || err));
    } finally {
      if (mountedRef.current && sequence === readSequence.current) setLoading(false);
    }
  }, [call, flash]);

  useEffect(() => { load(false); }, [load]);

  const applySnapshotResponse = useCallback((res) => {
    if (res?.settings) setSettings(res.settings);
    setStatus((prev) => {
      if (!prev) return prev;
      const live = res?.liveSettings;
      const nextMode = live?.mode ?? res?.settings?.mode ?? prev.mode;
      return {
        ...prev,
        mode: nextMode,
        recall: live?.recall ?? res?.settings?.recall ?? prev.recall,
        effectiveSettings: res?.effectiveSettings ?? res?.settings ?? prev.effectiveSettings,
        liveSettings: live ?? prev.liveSettings,
        runtimeMismatch: typeof res?.runtimeMismatch === 'boolean' ? res.runtimeMismatch : prev.runtimeMismatch,
        recallToolRegistered: typeof res?.recallToolRegistered === 'boolean'
          ? res.recallToolRegistered
          : prev.recallToolRegistered,
      };
    });
  }, []);

  const applySettings = useCallback(async (patch, successMessage) => {
    if (typeof call !== 'function') return null;
    const expectedSettings = compactorSettingsSnapshot(settings);
    if (!expectedSettings) {
      const message = t('无法确认当前设置快照，请刷新后重试');
      setError(message);
      if (flash) flash(message, 'err');
      return null;
    }
    setSaving(true);
    setError('');
    try {
      const res = await call('updateSettings', { settings: patch, expectedSettings });
      if (!mountedRef.current) return null;
      if (!res?.ok) throw new Error(res?.error || t('保存输出精简配置失败'));
      applySnapshotResponse(res);
      const diag = Array.isArray(res.diagnostics) && res.diagnostics.length > 0 ? res.diagnostics[0] : '';
      if (flash) flash(diag ? t('{message} · 提示：{detail}', { message: successMessage, detail: diag }) : successMessage, diag ? 'warn' : 'ok');
      return res;
    } catch (err) {
      const raw = String(err?.message || err);
      const conflictMessage = raw === '输出精简设置已在其他窗口更新，请刷新后同步或切换'
        ? t('输出精简设置已在其他窗口更新，请刷新后同步或切换')
        : '';
      const conflict = conflictMessage !== '';
      if (conflict) await load(false);
      if (!mountedRef.current) return null;
      const msg = conflict ? conflictMessage : raw;
      setError(msg);
      if (flash) flash(msg, 'err');
      return null;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }, [call, flash, load, applySnapshotResponse, settings]);

  const setMode = useCallback((nextMode) => {
    if (!nextMode) return;
    const savedMode = settings?.mode ?? status?.effectiveSettings?.mode ?? status?.mode ?? 'off';
    const liveMode = status?.liveSettings?.mode ?? status?.mode ?? settings?.mode ?? 'off';
    if (nextMode === savedMode && nextMode === liveMode) return;
    const option = COMPACTOR_MODE_OPTIONS.find((item) => item.id === nextMode);
    applySettings({ mode: nextMode }, t('已切换为「{mode}」', { mode: t(option ? option.label : nextMode) }));
  }, [settings, status, applySettings]);

  const syncLiveSettings = useCallback(async () => {
    if (typeof call !== 'function') return null;
    setSaving(true);
    setError('');
    try {
      const res = await call('syncLive');
      if (!mountedRef.current) return null;
      if (!res?.ok) throw new Error(res?.error || t('同步已保存设置失败'));
      applySnapshotResponse(res);
      if (res.runtimeMismatch === true) throw new Error(t('同步已保存设置失败'));
      if (flash) flash(t('已同步运行设置'));
      return res;
    } catch (err) {
      if (!mountedRef.current) return null;
      const msg = String(err?.message || err);
      setError(msg);
      if (flash) flash(msg, 'err');
      return null;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }, [call, flash, applySnapshotResponse]);

  const clearSidecar = useCallback(async () => {
    if (typeof call !== 'function') return;
    setClearing(true);
    setError('');
    try {
      const res = await call('clearSidecar');
      if (!mountedRef.current) return;
      if (!res?.ok) throw new Error(res?.error || t('清理原文缓存失败'));
      if (res.sidecar) {
        setStatus((prev) => (prev ? {
          ...prev,
          sidecar: res.sidecar,
          ...(typeof res.recallToolRegistered === 'boolean'
            ? { recallToolRegistered: res.recallToolRegistered }
            : {}),
        } : prev));
        setStats((prev) => (prev ? { ...prev, sidecar: res.sidecar } : prev));
      }
      if (flash) flash(t('已清理 {count} 条原文缓存', { count: res.removed ?? 0 }));
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = String(err?.message || err);
      setError(msg);
      if (flash) flash(msg, 'err');
    } finally {
      if (mountedRef.current) setClearing(false);
    }
  }, [call, flash]);

  return {
    status,
    settings,
    stats,
    loading,
    saving,
    clearing,
    error,
    load,
    setMode,
    syncLiveSettings,
    clearSidecar,
  };
}

const CompactorFace = ({ call, flash }) => {
  const {
    status,
    settings,
    stats,
    loading,
    saving,
    clearing,
    error,
    load,
    setMode,
    syncLiveSettings,
    clearSidecar,
  } = useCompactorState({ call, flash });

  const liveSettings = status?.liveSettings ?? null;
  const savedSettingsView = settings ?? status?.effectiveSettings ?? null;
  const activeMode = liveSettings?.mode ?? status?.mode ?? settings?.mode ?? 'off';
  const savedMode = settings?.mode ?? status?.effectiveSettings?.mode ?? activeMode;
  const settingsSignature = (value) => value && typeof value === 'object'
    ? JSON.stringify({
      mode: value.mode ?? null,
      recall: value.recall ?? null,
    })
    : '';
  const runtimeMismatch = status?.runtimeMismatch === true
    || (liveSettings !== null && savedSettingsView !== null
      && settingsSignature(liveSettings) !== settingsSignature(savedSettingsView));
  const compactorModeLabel = (mode) => t(
    (COMPACTOR_MODE_OPTIONS.find((option) => option.id === mode) || { label: mode }).label,
  );
  const sidecar = stats?.sidecar ?? status?.sidecar ?? { count: 0, totalBytes: 0, directory: '' };
  const wasm = status?.wasm ?? null;
  const shadowView = activeMode === 'shadow';

  const statsData = stats ?? {};
  const totalCalls = compactorNumber(statsData.totalCalls);
  const replaced = compactorNumber(statsData.replaced);
  const shadowMatches = compactorNumber(statsData.shadowMatches);
  const recalled = compactorNumber(statsData.recalled);
  const rawBytes = compactorNumber(statsData.rawBytes);
  const savedBytes = compactorNumber(statsData.savedBytes);
  const shadowRawBytes = compactorNumber(statsData.shadowRawBytes);
  const shadowSavedBytes = compactorNumber(statsData.shadowSavedBytes);
  const shadowSavedTokens = compactorNumber(statsData.shadowSavedTokens);
  const recallBytes = compactorNumber(statsData.recallBytes);
  const recallRequestBytes = compactorNumber(statsData.recallRequestBytes);
  const recallCostBytes = recallBytes !== null && recallRequestBytes !== null
    ? recallBytes + recallRequestBytes
    : (recallBytes !== null ? recallBytes : null);
  const netSavedBytes = compactorNumber(statsData.netSavedBytes);
  const savedTokens = compactorNumber(statsData.savedTokens);
  const savingsPct = compactorSavingsRate(rawBytes, savedBytes);
  const shadowSavingsPct = compactorSavingsRate(shadowRawBytes, shadowSavedBytes);
  const auditErrors = (Number(statsData.auditReadErrors) || 0) + (Number(statsData.auditWriteErrors) || 0);

  const daily = Array.isArray(statsData.daily) ? statsData.daily : [];
  const todayEntry = daily.length > 0 ? daily[daily.length - 1] : null;
  const activeToday = compactorNumber(todayEntry?.savedTokens);
  const activeValues = daily.map((day) => compactorNumber(day.savedTokens)).filter((value) => value !== null);
  const activePeak = activeValues.length > 0 ? Math.max(...activeValues) : null;
  const shadowToday = compactorNumber(todayEntry?.shadowSavedTokens);
  const shadowValues = daily.map((day) => compactorNumber(day.shadowSavedTokens)).filter((value) => value !== null);
  const shadowPeak = shadowValues.length > 0 ? Math.max(...shadowValues) : null;
  const hasActiveDaily = daily.some((day) => day.observed !== false
    && ((compactorNumber(day.activeCalls) ?? 0) > 0
      || (compactorNumber(day.savedTokens) ?? 0) > 0
      || (Array.isArray(day.metrics?.activeEstimators) && day.metrics.activeEstimators.length > 0)));
  const hasShadowDaily = daily.some((day) => day.observed !== false
    && ((compactorNumber(day.shadowCalls) ?? 0) > 0
      || (compactorNumber(day.shadowSavedTokens) ?? 0) > 0
      || (Array.isArray(day.metrics?.shadowEstimators) && day.metrics.shadowEstimators.length > 0)));

  const renderDailyChart = () => {
    const peak = shadowView ? shadowPeak : activePeak;
    const hasValues = peak > 0;
    const today = shadowView ? shadowToday : activeToday;
    const valueOf = (day) => (shadowView
      ? (compactorNumber(day.shadowSavedTokens) ?? 0)
      : (compactorNumber(day.savedTokens) ?? 0));
    const tipOf = (day) => {
      if (day.observed === false) return t('{date}：未采样', { date: day.date });
      if (shadowView) {
        const tokens = compactorNumber(day.shadowSavedTokens);
        if (tokens === null) return t('{date}：未采样', { date: day.date });
        return tokens > 0
          ? t('{date}：预计可省 {tokens} token（命中 {shadow} 次）', {
            date: day.date,
            tokens: formatCompactorTokens(tokens),
            shadow: day.shadowMatches ?? '—',
          })
          : t('{date}：0 token', { date: day.date });
      }
      const tokens = compactorNumber(day.savedTokens);
      if (tokens === null) return t('{date}：未采样', { date: day.date });
      return tokens > 0
        ? t('{date}：节省 {tokens} token（精简 {replaced} 次 · {bytes}）', {
          date: day.date,
          tokens: formatCompactorTokens(tokens),
          replaced: day.replaced ?? '—',
          bytes: formatCompactorBytes(day.savedBytes),
        })
        : t('{date}：0 token', { date: day.date });
    };
    return h('div', { className: 'dsh-mcp-compactor-chart' },
      h('div', { className: 'dsh-mcp-compactor-chart-head' },
        h('div', { className: 'dsh-mcp-compactor-chart-title-wrap' },
          h('span', { className: 'dsh-mcp-compactor-chart-title' },
            shadowView
              ? t('每日预计节省 Token（近 {days} 天）', { days: daily.length })
              : t('每日节省 Token（近 {days} 天）', { days: daily.length })),
          h('span', { className: 'dsh-mcp-compactor-chart-legend' },
            h('span', { className: 'dsh-mcp-compactor-legend-item' },
              h('span', { className: 'dsh-mcp-compactor-legend-dot ' + (shadowView ? 'is-shadow' : 'is-active') }),
              shadowView ? t('预计节省') : t('实际节省'),
            ),
          ),
        ),
        h('span', { className: 'dsh-mcp-compactor-card-meta' },
          shadowView
            ? t('今日预计 {today} · 峰值 {peak}', {
              today: formatCompactorTokens(shadowToday),
              peak: formatCompactorTokens(shadowPeak),
            })
            : t('今日 {today} · 峰值 {peak}', {
              today: formatCompactorTokens(activeToday),
              peak: formatCompactorTokens(activePeak),
            })),
      ),
      h('div', {
        className: 'dsh-mcp-compactor-chart-bars' + (hasValues ? '' : ' is-empty'),
        role: 'img',
        'aria-label': shadowView
          ? t('近 {days} 天每日预计节省 Token 柱状图', { days: daily.length })
          : t('近 {days} 天每日节省 Token 柱状图', { days: daily.length }),
      },
        daily.map((day) => {
          const value = valueOf(day);
          const heightPct = hasValues && value > 0
            ? Math.max(8, Math.round((value / peak) * 100))
            : 0;
          return h('span', {
            key: day.date,
            className: 'dsh-mcp-compactor-bar-slot',
            title: tipOf(day),
          },
            heightPct > 0
              ? h('span', {
                className: 'dsh-mcp-compactor-bar-fill' + (shadowView ? ' is-shadow' : ''),
                style: { height: heightPct + '%' },
              })
              : h('span', { className: 'dsh-mcp-compactor-bar-empty' }),
          );
        }),
      ),
      h('div', { className: 'dsh-mcp-compactor-chart-axis' },
        h('span', null, formatCompactorShortDate(daily[0].date)),
        daily.length >= 6
          ? h('span', null, formatCompactorShortDate(daily[Math.floor(daily.length / 2)].date))
          : null,
        h('span', null, t('今天 ({date})', { date: formatCompactorShortDate(daily[daily.length - 1].date) })),
      ),
    );
  };

  return h('div', { className: 'dsh-mcp-compactor' },
    h('div', { className: 'dsh-mcp-compactor-head' },
      h('div', { className: 'dsh-mcp-compactor-title-wrap' },
        h('div', { className: 'dsh-mcp-compactor-title' },
          t('输出精简'),
          h(HintMarker, { text: t('在工具执行后精简输出，原始内容会保留，需要时可以按需回读。不改写命令，也不需要安装外部工具。') }),
        ),
      ),
      h('div', { className: 'dsh-mcp-compactor-head-right' },
        h(Btn, {
          cls: 'sm',
          icon: 'refresh',
          onClick: () => load(true),
          disabled: loading || saving,
          children: loading ? t('刷新中…') : t('刷新'),
        }),
      ),
    ),

    error
      ? h(Notice, {
        tone: 'err',
        icon: 'warn',
        title: t('输出精简状态不可用'),
        children: error,
        actions: [h(Btn, { key: 'retry', cls: 'sm', onClick: () => load(false), disabled: loading, children: t('重试') })],
      })
      : null,

    runtimeMismatch
      ? h(Notice, {
        tone: 'warn',
        icon: 'warn',
        title: t('运行状态与保存设置不一致'),
        children: activeMode !== savedMode
          ? t('当前实例仍按「{live}」执行，已保存设置为「{saved}」。请显式停用当前运行或同步已保存设置。', {
            live: compactorModeLabel(activeMode),
            saved: compactorModeLabel(savedMode),
          })
          : t('当前实例的运行设置与已保存设置不同。请显式同步已保存设置。'),
        actions: [
          activeMode !== 'off'
            ? h(Btn, {
              key: 'stop-live',
              cls: 'sm',
              disabled: saving || loading,
              onClick: () => setMode('off'),
              children: t('停用当前运行'),
            })
            : null,
          h(Btn, {
            key: 'sync-live',
            cls: 'sm',
            disabled: saving || loading,
            onClick: syncLiveSettings,
            children: t('同步已保存设置'),
          }),
        ],
      })
      : null,

    wasm?.degraded
      ? h(Notice, {
        tone: 'warn',
        icon: 'warn',
        title: t('暂时无法精简'),
        children: t('输出会保持原样，工具仍可正常使用。'),
      })
      : null,

    loading && !status
      ? h(Notice, {
        tone: 'info',
        icon: 'refresh',
        title: t('正在读取输出精简状态…'),
      })
      : null,

    auditErrors > 0
      ? h(Notice, {
        tone: 'warn',
        icon: 'warn',
        title: t('部分统计可能不准确'),
        children: t('有 {count} 次统计记录写入失败，保存的记录可能不完整。', { count: auditErrors }),
      })
      : null,

    h('div', { className: 'dsh-mcp-compactor-card' },
      h('div', { className: 'dsh-mcp-compactor-card-head' },
        h('div', { className: 'dsh-mcp-compactor-card-title' }, t('运行模式')),
        h('span', { className: 'dsh-mcp-compactor-card-meta' }, t('保存后立即生效')),
      ),
      h('div', { className: 'dsh-mcp-compactor-modes', role: 'radiogroup', 'aria-label': t('运行模式') },
        COMPACTOR_MODE_OPTIONS.map((option) => {
          const selected = activeMode === option.id;
          return h('button', {
            key: option.id,
            type: 'button',
            role: 'radio',
            'aria-checked': selected,
            title: t(option.about),
            className: 'dsh-mcp-compactor-mode' + (selected ? ' sel' : ''),
            disabled: saving || loading,
            onClick: () => setMode(option.id),
          },
            h('span', { className: 'dsh-mcp-compactor-mode-name' }, t(option.label)),
            h('span', { className: 'dsh-mcp-compactor-mode-desc' }, t(option.description)),
          );
        }),
      ),
      h('div', { className: 'dsh-mcp-compactor-note' },
        t('开启后会自动识别并精简受支持的命令、测试与构建输出，无需手动配置。')),
    ),

    h('div', { className: 'dsh-mcp-compactor-card' },
      h('div', { className: 'dsh-mcp-compactor-card-head' },
        h('div', { className: 'dsh-mcp-compactor-card-title' }, shadowView ? t('预计节省') : t('实际节省')),
        totalCalls !== null && totalCalls > 0
          ? h('span', { className: 'dsh-mcp-compactor-card-meta' }, t('共观察 {count} 次调用', { count: totalCalls }))
          : null,
      ),
      shadowView
        ? h('div', { className: 'dsh-mcp-compactor-stats-strip' },
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' }, formatCompactorBytes(shadowSavedBytes)),
            h('div', { className: 'dsh-mcp-ctx-stat-label' }, t('预计可减少')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' },
              shadowSavedBytes === null
                ? t('数据未知')
                : shadowSavingsPct
                  ? t('约可缩减 {rate} · 命中 {count} 次', { rate: shadowSavingsPct, count: shadowMatches ?? '—' })
                  : t('命中 {count} 次', { count: shadowMatches ?? '—' })),
          ),
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' }, formatCompactorTokens(shadowSavedTokens)),
            h('div', { className: 'dsh-mcp-ctx-stat-label' }, t('预计节省 Token')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' }, t('按输出文本估算')),
          ),
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' }, shadowMatches === null ? '—' : String(shadowMatches)),
            h('div', { className: 'dsh-mcp-ctx-stat-label' }, t('预计精简次数')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' }, t('未改动模型看到的输出')),
          ),
        )
        : h('div', { className: 'dsh-mcp-compactor-stats-strip' },
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' }, formatCompactorBytes(savedBytes)),
            h('div', { className: 'dsh-mcp-ctx-stat-label' }, t('实际减少')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' },
              savedBytes === null
                ? t('数据未知')
                : replaced !== null && replaced > 0
                  ? (savingsPct
                    ? t('缩减 {rate} · 精简 {count} 次', { rate: savingsPct, count: replaced })
                    : t('已精简 {count} 次', { count: replaced }))
                  : t('还没有精简过输出')),
          ),
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' }, formatCompactorTokens(savedTokens)),
            h('div', { className: 'dsh-mcp-ctx-stat-label' }, t('节省 Token')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' },
              savedTokens === null ? t('数据未知') : t('按输出文本估算')),
          ),
          h('div', { className: 'dsh-mcp-ctx-stat' },
            h('div', { className: 'dsh-mcp-ctx-stat-value' },
              netSavedBytes === null ? '—' : formatCompactorBytes(Math.abs(netSavedBytes))),
            h('div', { className: 'dsh-mcp-ctx-stat-label' },
              netSavedBytes !== null && netSavedBytes < 0 ? t('回读后多用') : t('回读后净节省')),
            h('div', { className: 'dsh-mcp-ctx-stat-note' },
              netSavedBytes === null
                ? t('数据未知')
                : recalled !== null && recalled > 0
                  ? (recallCostBytes !== null
                    ? t('回读 {count} 次 · 回读 {bytes}', { count: recalled, bytes: formatCompactorBytes(recallCostBytes) })
                    : t('回读 {count} 次', { count: recalled }))
                  : t('未回读原文')),
          ),
        ),
      daily.length > 0 && (shadowView ? hasShadowDaily : hasActiveDaily)
        ? renderDailyChart()
        : h('div', { className: 'dsh-mcp-compactor-note' }, t('还没有可显示的每日趋势')),
    ),

    h('div', { className: 'dsh-mcp-compactor-card' },
      h('div', { className: 'dsh-mcp-compactor-card-head' },
        h('div', { className: 'dsh-mcp-compactor-card-title' }, t('原文回读')),
        h('span', { className: 'dsh-mcp-compactor-card-meta' },
          t('已保留 {count} 条 · {bytes}', { count: sidecar.count ?? 0, bytes: formatCompactorBytes(sidecar.totalBytes ?? 0) })),
      ),
      h('div', { className: 'dsh-mcp-compactor-sidecar-meta' },
        h('span', null, t('已保留 {count} 条', { count: sidecar.count ?? 0 })),
        h('span', null, t('占用空间 {bytes}', { bytes: formatCompactorBytes(sidecar.totalBytes ?? 0) })),
        h(Btn, {
          cls: 'sm',
          icon: 'trash',
          disabled: clearing || loading || (sidecar.count ?? 0) === 0,
          onClick: clearSidecar,
          children: clearing ? t('清理中…') : t('清理缓存'),
        }),
      ),
    ),
  );
};
const McpOverlay = ({ remotes, timer, pluginManager, connectionGeneration }) => {
  const open = usePanelOpen();
  const mode = useEntryMode();
  const seats = overlaySeats(mode, open);
  const [pos, setPos] = useState(() => readFabPos() || defaultFabPos());
  const fabRef = useRef(null);
  const dragRef = useRef(null);
  const suppressClickRef = useRef(false);

  // 文案层**不在**这里接线：locale 迟到时由 apply 里的 `wireLocaleWhenAvailable`（cordis
  // inject）补接。挂载路径属于 React 提交阶段，那里 register 一次词典 = 往宿主的嵌套更新
  // 计数器上记一笔（见 20-locale.js / 90-contribution.js apply 的注释）。

  // 窗口尺寸变化时把按钮拉回可视区，避免记忆的位置因分辨率变化而出界。
  // 悬浮按钮被偏好关掉时不订阅：给一个看不见的按钮算位置只是白渲染。
  useEffect(() => {
    if (!ENTRY_VISIBILITY[mode].fab) return;
    const onResize = () => setPos((current) => clampFabPos(current.x, current.y));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [mode]);

  const handlePointerDown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    const el = fabRef.current;
    if (!el) return;
    // 起始位置取 state 的 left/top（而非 getBoundingClientRect），避免 :hover 的 scale
    // 微移左上角带来的几像素误差。
    dragRef.current = {
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: pos.x,
      startY: pos.y,
      live: { x: pos.x, y: pos.y },
      moved: false,
    };
    try { el.setPointerCapture(event.pointerId); } catch { /* 忽略不支持捕获的环境 */ }
  };
  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    const el = fabRef.current;
    if (!drag || !el) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.moved = true;
    drag.live = clampFabPos(drag.startX + dx, drag.startY + dy);
    // 跟手：直接写 DOM，不触发 React 渲染；松手时才 setPos 提交。
    el.style.left = drag.live.x + 'px';
    el.style.top = drag.live.y + 'px';
    el.style.cursor = 'grabbing';
  };
  const handlePointerEnd = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (fabRef.current) fabRef.current.style.cursor = '';
    if (!drag) return;
    if (drag.moved) {
      // 拖动收尾：吞掉紧随其后的 click，避免「拖动后误打开面板」；提交位置 + 落盘。
      suppressClickRef.current = true;
      setTimeout(() => { suppressClickRef.current = false; }, 0);
      setPos(drag.live);
      saveFabPos(drag.live);
    }
  };
  const handleClick = () => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    panelVisibility.set(true);
  };

  const style = { left: pos.x + 'px', top: pos.y + 'px', right: 'auto', bottom: 'auto' };

  return h(
    React2.Fragment,
    null,
    seats.panel ? h(McpTab, { remotes, timer, pluginManager, connectionGeneration, onClose: () => panelVisibility.set(false), floating: true }) : null,
    seats.fab ? h(
      'button',
      {
        ref: fabRef,
        type: 'button',
        className: 'dsh-mcp-fab',
        title: t('工具箱面板（可拖拽移动）'),
        'aria-label': t('打开工具箱面板'),
        'aria-expanded': false,
        style,
        onClick: handleClick,
        onPointerDown: handlePointerDown,
        onPointerMove: handlePointerMove,
        onPointerUp: handlePointerEnd,
        onPointerCancel: handlePointerEnd,
      },
      h(Icon, { d: ICONS.panel, size: 20 }),
    ) : null,
  );
};

function createTimer() {
  const timeouts = new Set();
  const intervals = new Set();
  return {
    timeout(fn, ms) {
      const id = setTimeout(() => {
        timeouts.delete(id);
        fn();
      }, ms);
      timeouts.add(id);
      return () => {
        clearTimeout(id);
        timeouts.delete(id);
      };
    },
    interval(fn, ms) {
      const id = setInterval(fn, ms);
      intervals.add(id);
      return () => {
        clearInterval(id);
        intervals.delete(id);
      };
    },
    dispose() {
      for (const id of timeouts) clearTimeout(id);
      for (const id of intervals) clearInterval(id);
      timeouts.clear();
      intervals.clear();
    },
  };
}

// strict codec 与 lib/typert.js 是同一份契约的两份产物：宿主 loader 校验 host 那份，
// typert-registry 的**浏览器半**校验这份，两边规则一致而两个渠道查不同的键——
//   0.1.5-rc.x（= 当时 latest/next，npx 默认装到的那条）查 `codec.schema.parse`；
//   0.1.6-alpha.2 起查 `typeof codec.create === 'function'` 并用它物化 schema。
// 所以两个键都写（少写一半就是「面板能加载、一调用就炸」或「加载即拒」）。
// 浏览器侧不需要 zod：宿主只要求 create() 返回带 parse 的 schema。两处必须一起改。
const ANY_VALUE_SCHEMA = { parse: (v) => v };
const STRING_SCHEMA = { parse: (v) => { if (typeof v !== 'string') throw new TypeError('Expected string'); return v; } };
function strictCodec(symbol, schema) {
  return { mode: 'strict', typeSymbol: 'dsh-toolbox-ui/typert#' + symbol, schema: schema, create: () => schema };
}
function mcpCodec(m) { return strictCodec(m, ANY_VALUE_SCHEMA); }
function mcpParam(name, sym) { return { name: name, wire: name, source: 'json', codec: strictCodec(sym, sym === 'String' ? STRING_SCHEMA : ANY_VALUE_SCHEMA) }; }
// skills 侧：id/service/namespace 三处都必须写 skillsManager，且必须与 lib/typert.js 的
// mvs() 逐字节一致（test/client-lifecycle.test.mjs 会 deepEqual 两侧）。
// 三个 Skills* 结果码复用 ANY_VALUE_SCHEMA：与 MCP 侧同一策略（宿主只要求 create() 返回带
// parse 的 schema，真正校验在宿主的 TYPERT 那份 zod 上）。
function skParam(name, sym) { return { name: name, wire: name, source: 'json', codec: strictCodec(sym, ANY_VALUE_SCHEMA) }; }
function sk(method, parameters, resultSym) {
  return {
    id: 'dsh-toolbox-ui#skillsManager/' + method,
    service: 'skillsManager',
    namespace: 'skillsManager',
    method: method,
    invocation: { kind: 'direct' },
    parameters: parameters,
    result: mcpCodec(resultSym),
  };
}
const MCP_CONTRIBUTION = {
  package: 'dsh-toolbox-ui',
  descriptors: [
    // <rpc-contract:begin> 由 scripts/rpc-contract.mjs 生成，勿手改
    { id: 'dsh-toolbox-ui#toolboxMcp/list', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'list', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('ListResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/status', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'status', invocation: { kind: 'direct' }, parameters: [mcpParam('name', 'String')], result: mcpCodec('StatusResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/enable', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'enable', invocation: { kind: 'direct' }, parameters: [mcpParam('name', 'String')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/disable', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'disable', invocation: { kind: 'direct' }, parameters: [mcpParam('name', 'String')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/reconnect', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'reconnect', invocation: { kind: 'direct' }, parameters: [mcpParam('name', 'String')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/tools', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'tools', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ToolsResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/builtins', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'builtins', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('BuiltinCatalogResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/installBuiltins', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'installBuiltins', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'BuiltinInstallPayload')], result: mcpCodec('BuiltinInstallResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/add', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'add', invocation: { kind: 'direct' }, parameters: [mcpParam('spec', 'Spec')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/update', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'update', invocation: { kind: 'direct' }, parameters: [mcpParam('spec', 'Spec')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/removeServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'removeServer', invocation: { kind: 'direct' }, parameters: [mcpParam('name', 'String')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/setDeferAll', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'setDeferAll', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'DeferAllPayload')], result: mcpCodec('DeferAllResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/setDefer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'setDefer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'DeferPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/toolSearchSettings', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'toolSearchSettings', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('ToolSearchSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/updateToolSearchSettings', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'updateToolSearchSettings', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ToolSearchSettingsPayload')], result: mcpCodec('ToolSearchSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/toolLoadingSettings', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'toolLoadingSettings', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('ToolLoadingSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/updateToolLoadingSettings', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'updateToolLoadingSettings', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ToolLoadingPayload')], result: mcpCodec('ToolLoadingSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/workspaceToolLoading', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'workspaceToolLoading', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ToolLoadingPayload')], result: mcpCodec('ToolLoadingSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/setWorkspaceToolLoading', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'setWorkspaceToolLoading', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ToolLoadingPayload')], result: mcpCodec('ToolLoadingSettings') },
    { id: 'dsh-toolbox-ui#toolboxMcp/reveal', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'reveal', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('RevealResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/previewImport', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'previewImport', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportPreview') },
    { id: 'dsh-toolbox-ui#toolboxMcp/importJson', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'importJson', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/scanImportSources', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'scanImportSources', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportSourcesResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/previewImportSource', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'previewImportSource', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportPreview') },
    { id: 'dsh-toolbox-ui#toolboxMcp/importSource', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'importSource', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/listWorkspaces', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'listWorkspaces', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('WorkspaceListResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/getWorkspaceView', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'getWorkspaceView', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('WorkspaceViewResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/addWorkspaceServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'addWorkspaceServer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/updateWorkspaceServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'updateWorkspaceServer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/removeWorkspaceServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'removeWorkspaceServer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/setWorkspaceExclude', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'setWorkspaceExclude', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/installWorkspaceBuiltins', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'installWorkspaceBuiltins', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'BuiltinInstallPayload')], result: mcpCodec('BuiltinInstallResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/previewWorkspaceImport', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'previewWorkspaceImport', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportPreview') },
    { id: 'dsh-toolbox-ui#toolboxMcp/importWorkspaceJson', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'importWorkspaceJson', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('ImportResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/copyWorkspaceServers', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'copyWorkspaceServers', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('WorkspaceCopyResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/previewWorkspaceCopy', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'previewWorkspaceCopy', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('WorkspaceCopyPreview') },
    { id: 'dsh-toolbox-ui#toolboxMcp/exportWorkspaceJson', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'exportWorkspaceJson', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('WorkspaceExportResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/exportGlobalJson', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'exportGlobalJson', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('WorkspaceExportResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/revealWorkspaceServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'revealWorkspaceServer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('RevealResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/projectConnections', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'projectConnections', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('ProjectConnectionsResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/reconnectWorkspaceServer', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'reconnectWorkspaceServer', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ImportPayload')], result: mcpCodec('NoteResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/updateHint', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'updateHint', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('UpdateHintResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/whatsNew', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'whatsNew', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('WhatsNewResult') },
    { id: 'dsh-toolbox-ui#toolboxMcp/contextReport', service: 'toolboxMcp', namespace: 'toolboxMcp', method: 'contextReport', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'ContextPayload')], result: mcpCodec('ContextReport') },
    sk('list', [skParam('payload', 'SkillPayload')], 'SkillListResult'),
    sk('detail', [skParam('payload', 'SkillPayload')], 'SkillDetailResult'),
    sk('setEnabled', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('setModelInvocable', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('setUserInvocable', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('removeSkill', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('importSkill', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('skillTargets', [skParam('payload', 'SkillPayload')], 'SkillTargetsResult'),
    sk('skillHubSearch', [skParam('payload', 'SkillPayload')], 'SkillHubSearchResult'),
    sk('skillHubDetail', [skParam('payload', 'SkillPayload')], 'SkillHubDetailResult'),
    sk('skillHubCategories', [skParam('payload', 'SkillPayload')], 'SkillHubCategoriesResult'),
    sk('skillHubInstall', [skParam('payload', 'SkillPayload')], 'SkillMutationResult'),
    sk('conflictingManager', [], 'SkillConflictResult'),
    { id: 'dsh-toolbox-ui#outputCompactor/status', service: 'outputCompactor', namespace: 'outputCompactor', method: 'status', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorStatusResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/settings', service: 'outputCompactor', namespace: 'outputCompactor', method: 'settings', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorSettingsResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/updateSettings', service: 'outputCompactor', namespace: 'outputCompactor', method: 'updateSettings', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'CompactorSettingsPayload')], result: mcpCodec('CompactorUpdateResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/stats', service: 'outputCompactor', namespace: 'outputCompactor', method: 'stats', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorStatsResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/startEvaluation', service: 'outputCompactor', namespace: 'outputCompactor', method: 'startEvaluation', invocation: { kind: 'direct' }, parameters: [mcpParam('payload', 'CompactorEvaluationPayload')], result: mcpCodec('CompactorEvaluationResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/stopEvaluation', service: 'outputCompactor', namespace: 'outputCompactor', method: 'stopEvaluation', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorEvaluationResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/syncLive', service: 'outputCompactor', namespace: 'outputCompactor', method: 'syncLive', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorUpdateResult') },
    { id: 'dsh-toolbox-ui#outputCompactor/clearSidecar', service: 'outputCompactor', namespace: 'outputCompactor', method: 'clearSidecar', invocation: { kind: 'direct' }, parameters: [], result: mcpCodec('CompactorClearResult') },
    // <rpc-contract:end>
  ].map((descriptor) => ({ ...descriptor, sourceLocation: { file: 'dsh-toolbox-ui/lib/typert.js', line: 7, column: 1 } }))
};
function associatedRemote(ctx, namespace) {
  if (typeof ctx?.get !== 'function') return null;
  // Cordis 4.2.2-alpha 起规范名是 remote:<namespace>，旧点号仍由宿主归一化；
  // 4.2.1 只认点号，所以这里先取规范名，再取兼容名。
  return ctx.get('remote:' + namespace) ?? ctx.get('remote.' + namespace) ?? null;
}
async function apply(ctx) {
  // 文案层接线**排在整个 apply 最前面**（早于 await，也早于任何组件注册）：
  //   · 早于组件注册：槽位一注册就渲染，渲染时 t() 已经在用 localeT 了——晚接线会让
  //     首帧显示中文、切换后才变英文（闪一下）；
  //   · 早于 await：`ctx.remote.$mount` 是一次 RPC，等它回来时宿主早已提交过若干次渲染。
  //     在那一刻才 register 词典，等于往 React 的提交窗口里塞一次语言 publish
  //     （→ 宿主的快捷键目录 store → 每个 outlet 的 revision 订阅者 forceStoreRerender）。
  //     启动期本来就有上百次语言注册，这笔额外的账我们不该在提交阶段付。
  // locale 服务不在时（没挂 dsh-client-locale）整段跳过，t() 退化成恒等，面板照常。
  //
  // ⚠️ 但「不在」可能只是**迟到**：桌面壳给 locale 插件的 apply 挂了原生桥
  // （`__DSH_LOCALE__.read()` 是异步的），它要先 await 才 provide；我们的 apply
  // 先跑完时 ctx.get('locale') 就是 null。真机表现：桌面版面板恒中文、在设置里
  // 切语言也不跟随（web 没有这座桥、同步 provide，所以 web 一直是好的）。
  // 不能改用 inject 声明依赖：宿主没有 locale 插件时 inject 会让 fiber 保持
  // inactive——整个面板直接不出现（见 docs/design.en.md 对 inject 的说明）。
  // 所以：apply 探一次；没探到就让 cordis 等那个服务（`wireLocaleWhenAvailable`）——
  // **绝不在组件挂载时补接**，那条路径发生在 React 提交阶段（见 20-locale.js 的注释）。
  if (!wireLocale(ctx)) wireLocaleWhenAvailable(ctx);
  const disposeMount = await ctx.remote.$mount(MCP_CONTRIBUTION);
  let disposeCss;
  let timer;
  let cleanupPromise;
  const cleanup = () => {
    cleanupPromise ??= (async () => {
      try {
        timer?.dispose();
      } finally {
        try {
          disposeCss?.();
        } finally {
          await disposeMount();
        }
      }
    })();
    return cleanupPromise;
  };

  try {
    // 让位检测（D15）放在**注册入口之前**：一旦注册了 slot，两个面板就会并存。
    // 检测失败一律视为「无冲突」（fail-open，SPEC 约束 10）——见 callSkills 的降级形态。
    let conflict = null;
    try {
      const svc = associatedRemote(ctx, 'skillsManager');
      if (svc && typeof svc.conflictingManager === 'function') {
        const probe = await svc.conflictingManager();
        const value = probe && probe.ok ? probe.value : probe;
        if (value && typeof value.name === 'string') conflict = value;
      }
    } catch {
      // 刻意吞掉：探测本身失败不得挡住面板（fail-open）。
      conflict = null;
    }
    // ⚠️ 必须**合并成一次**注入：__injectCss 的 id 与 data-plugin-css 写死为
    // 'dsh-toolbox-ui/mcp.css'，以同一 id 二次调用会复用同一个 <style> 标签并覆写
    // textContent——skills 样式会把 MCP 面板样式静默冲掉（不报错，只是面板变形）。
    // 合并同时也让 client-lifecycle 的 document.styles.length === 1 断言继续成立。
    disposeCss = __injectCss(MCP_CSS + '\n' + SKILLS_CSS);
    timer = createTimer();
    const createRemoteCall = (namespace, getOfflineMessage) => async (method, args) => {
      const svc = associatedRemote(ctx, namespace);
      if (!svc || typeof svc[method] !== 'function') return { ok: false, error: getOfflineMessage() };
      const r = args === undefined || args === null ? await svc[method]() : await svc[method](args);
      if (r && r.ok) return { ok: true, ...((r.value && typeof r.value === 'object') ? r.value : {}) };
      if (r && !r.ok) return { ok: false, error: (r.error && (r.error.message || r.error.code)) || t('调用失败') };
      return r;
    };
    // 统一 remotes 映射：各能力面各自连接独立命名空间，任一服务缺席只降级对应能力面。
    // MCP 服务名从生成段读（`lib/rpc-contract.js` 的 MCP_SERVICE），不在这里重复写死。
    const remotes = {
      mcp: createRemoteCall(MCP_CONTRIBUTION.descriptors[0].namespace, () => t('MCP 市场服务未连接（面板仍可用）')),
      skills: createRemoteCall('skillsManager', () => t('技能服务未连接（需要宿主挂载 dsh-skill）')),
      compactor: createRemoteCall('outputCompactor', () => t('输出精简服务未连接')),
    };
    // 一键升级要用官方 pluginManager，而它只在 apply 的 ctx 上取得到（面板组件拿不到 ctx——
    // 它的 props 来自 slot 的 inject）。所以在这里取好、随 inject 传进面板，与 call 同一手法；
    // 取不到就给 null，面板据此不显示按钮。
    if (conflict) {
      // 只渲染提示、不注册入口。样式仍要注入，否则提示没有排版。
      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'mcp-handover', order: 1000, label: () => t('工具箱') }, () => h(HandoverNotice, { conflict })),
      );
      return cleanup;
    }
    const pluginManager = associatedRemote(ctx, UPGRADE_NAMESPACE)
      || (ctx.remote && ctx.remote[UPGRADE_NAMESPACE])
      || null;
    // 同一个 Remote 和 call 可以跨物理重连；ContextFace 直接订阅公开的连接代次。
    const generation = typeof ctx.get === 'function' ? ctx.get('connection')?.generation : undefined;
    const connectionGeneration = typeof generation?.getSnapshot === 'function' && typeof generation.subscribe === 'function'
      ? generation : undefined;
    ctx.slots.inject('shell.overlay', () =>
      ctx.slots.register({ name: 'shell.overlay', id: 'mcp-fab', order: 1000, label: () => t('工具箱'), inject: () => ({ remotes, timer, pluginManager, connectionGeneration }) }, McpOverlay),
    );
    // 官方标准侧栏入口（sidebar.footer.action，0.1.5 起声明）：与悬浮按钮共享同一个
      // 面板和开关状态。用 inject 而不是直接 register：它声明感知，会等侧边栏把 slot 声明出来
      // （插件加载顺序不保证晚于侧边栏）。
    // ⚠️ label 就是侧栏里**看得见的那几个字**（slot 的 label 由外壳渲染）。这里从 'MCP' 改成
    // t('工具箱')：面板早就不是只有 MCP 了（还有技能面与技能市场），而 name/包名是 dsh-toolbox-ui
    // ——入口上写着 MCP、点开却是 MCP + 技能，用户第一眼就会问"名字怎么还是 MCP"。
    // ⚠️ label 必须写成 **thunk**（() => t('工具箱')）而不是求值好的字符串：宿主的 SlotLabel
    // 契约是「string | (() => string)」，侧栏每读一次条目就 resolveSlotLabel 一次（且订阅
    // locale 变化重解），thunk 才会跟着当前语言走；直接写 t('工具箱') 会把语言冻在插件加载
    // 那一刻，切语言后侧栏入口停在旧语言直到宿主重启。
    ctx.slots.inject('sidebar.footer.action', () =>
      ctx.slots.register({ name: 'sidebar.footer.action', id: 'mcp-manager', order: 100, label: () => t('工具箱') }, McpFooterAction),
    );
    return cleanup;
  } catch (error) {
    await cleanup();
    throw error;
  }
}
// 插件声明式依赖。局部名特意不叫 `inject`：所有分片拼进**同一个工厂作用域**，
// 顶层 `const inject` 会让 `ctx.inject(...)`（20-locale.js 的迟到 locale 补接）在
// 「分片依赖方向」扫描里被当成对后置分片的引用——那是属性名，不是这个模块的符号。
// inject 保留点号：它同时被 4.2.1 识别，并在新 Cordis 中被 normalizeServiceName 归一到
// remote:pluginManager；静态依赖无法同时声明两套名字，否则旧宿主会永久等一个不存在的服务。
const pluginInject = ['slots', 'remote', 'typert', 'remote.pluginManager'];
exports.apply = apply;
exports.inject = pluginInject;

		return module.exports;
	}
});


