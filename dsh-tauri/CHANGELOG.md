# Changelog — DSH Pack（Tauri 版，主线架构 v0.5.0 起）

## [Unreleased]

### fix(shell)：便携版 DSH_HOME、临时目录回收、稳定窗口可配与 Tauri 升级（2026-12-31）

- **#215 便携版数据落盘**：便携模式在 `DSH_HOME` 未显式设置时，将其与壳 userData 一起重定向到
  exe 旁 `data/`；显式 `DSH_HOME` 优先。README / PRIVACY 中英同步。
- **#197 DSH_HOME 透传**：本地内核 spawn 显式设置 `DSH_HOME = DshPaths::resolve().dsh_home`。
- **#198 临时目录回收**：启动时清理 >24h 的 `dsh-tauri-pages-*`（跳过当前 pid）与 `dsh-update-*` 残留。
- **#193 稳定观察期**：新增 `DSH_SERVICE_STABLE_SECS`（0..=600，默认 45；非法/越界回落默认）。
- **#204 假死误杀**：CPU 忙环（Δ > 窗口 25%）不即时判死，按既有 3 个窗口上限 defer；incident 保留 CPU 取证。
- **#181 Windows 随机闪退**：tauri 升至 2.13.1、tao 0.38.1、wry 0.58.3；tauri 插件随升，
  sha2 0.11.3 / windows-sys 0.61.2 / windows 0.62；相关处按新 API 修正。
- Rust 全量测试：**610 passed / 0 failed / 3 ignored**。

### fix(stability)：安全模式按钮的 ACL 放行 + 生产者改回运行时路径（2026-11-11）

11-10 那批的三层修复有两处让整条链「静态全绿、真机照旧」：

- **`recovery_safe_mode` 没进 ACL**：命令在 `crates/bridge/src/commands.rs` 注册、垫片面也暴露了
  `recovery.safeMode`，但 `src/app/permissions/bridge.toml` 的 `bridge-phase1` 放行清单里没有它——
  远程 origin（`http://127.0.0.1` 内核页）调用会被 Tauri 直接拒，「以安全模式重启」按钮等于点了没反应。
  已补放行，并新增 Node 哨兵 `unit-bridge-acl-coverage`（页面侧出现的每个 command 名必须在 CHANNELS
  登记且在 ACL 放行；另有「已知缺口一旦补上必须从例外清单删掉」的反向用例）。
- **生产者不在运行时路径上**：`[client-boot]` 的注入点在 `dsh-client-web` 构建期源码里，服务端发的却是
  自包含的 `dsh-web-frontend/dist/assets/index-*.js`（整包 0 命中）。真正的生产者改为
  `kernel-web-boot-watchdog` 注入被服务的 `dist/index.html`：`[data-dsh-boot]` 卡片仍在 = 应用没挂载，
  卡片里出现 `_failed_` 连看两轮即经既有 `page_error` 通道上报 `[client-boot] FAILED`（壳侧 `page_error`
  认这个前缀转恢复页，逻辑未动），45s 只发 `NOTE` 不换页。判据由 `unit-client-boot-runtime-surface` 咬住。

Rust 源码未改（只改了权限清单），`bridge.toml` 变更不影响任何编解码或契约面。

### feat(stability)：客户端插件装配失败不再「静默 + 无出路」——恢复页 + 安全模式（2026-11-10）

1.0.9 用户反馈「插件加载失败后直接进入不了客户端，没有官方版的保底进入机制」。取证结论：
壳侧原本只有两条路进恢复页（`lib.rs:556` 内核装配失败、`lib.rs:820` 崩溃环），而
「内核健康、WebView 正常、心跳照跳」下的客户端插件装配失败**正好落在两条之外**——
`dsh-client-web` 的 `BootController.run` 只把失败条目画成 `Failed to load plugins` 卡片，
不抛错，于是 `page_error` 通道一条也收不到、`desktop.log` 连一行都没有，重载还是同一结果。

三层修复：

- **可见**：新补丁 `client-boot-failure-report` 在 `run` 里注入 `__dshBootReport`，三档分级——
  `catch` 报 `[client-boot] FAILED`；条目 failed 报 `NOTE`（只记日志，**不换页**：少一个 UI
  插件但能用，不该把用户踢到恢复页）；`await mountClient` 包成 15s `Promise.race` 超时报
  `FAILED`（`inject(['uiRenderer'])` 永不就绪是「真的进不去」的另一形态，无异常也无失败条目）。
  非 Tauri 宿主检测不到 `__TAURI_INTERNALS__` 就静默不发，全程 try 包裹，绝不反噬宿主。
- **可自救**：壳侧 `page_error` 认 `[client-boot] FAILED` 前缀转恢复页，`AppState.client_boot_failed`
  用 `swap` 做一次性（否则页面再被导航回内核 URL 会反复刷回恢复页、永远点不到按钮）。
- **保底进入**：恢复页新增「以安全模式重启」→ `recovery_safe_mode` 写 `<DSH_HOME>/safe-mode.flag`
  后复用 `recovery_restart`（事件路由不断链、端口复用）；boot 同步读标记把伴随插件在补丁层
  全部写成 `disabled` 并**消费标记**（一次性熔断，之后由用户在管理页逐个开回来）。

安全模式两条**不可省**的保留项：`dsh-builtin-manager`（管理页本身就是自救界面，全禁等于把死锁
从 boot 搬到设置页）与 `bili-compaction-gate`（禁掉后四个出厂预设的 `inject: [biliBasicCompactionPolicy]`
永久 pending，会话创建直接死）。

回归：`unit-safe-mode`（13 例）、`recovery_safe_mode_writes_flag_then_restarts_shape`、
`unit-patch-output-parsable`（注入体可编译）、`ta7-contract-audit` 18/18（新桥方法同入
`bridge-api.md` §2.8 与 `shim.rs` `REQUIRED_SURFACES`，46→47）、`ta6-registry-invariants` 20/20
（补丁 60→61）。契约：`ipc-commands.md` 增 `chrome:recovery-safe-mode` (2941)。

### chore(brand)：用户可见名 DSH Desktop → DSH Pack（2026-11-10）

- 只改**显示面**：窗口标题、托盘 tooltip、系统通知标题（含 ACP 通知）、托盘菜单与「关于」、
  更新窗与更新提示文案、启动页 / 恢复页 / PoC 页、日志指引 txt 正文、README 与 docs 里的产品名。
- **路径面一律不动**（稳定性优先）：`tauri.conf.json` 的 `productName`（决定 `DSH Desktop.exe`、
  安装目录 `C:\Program Files\DSH Desktop`、桌面与开始菜单快捷方式、NSIS 卸载项、更新资产名）、
  `identifier` `com.deepseek.dsh.desktop`、`%APPDATA%\DSH Desktop`、`%LOCALAPPDATA%\DSH Desktop\bin`、
  `Software\DSH Desktop` 注册表键、快捷方式常量 `SHORTCUT_NAME`、目录名 `dsh-desktop/`、包名、
  profile patch 文件头、`companion-profile.js` 的「description 含 DSH Desktop」清理判据、
  vendored 插件产物、CHANGELOG 历史条目。
- 所以安装身份仍是 DSH Desktop：改 `productName` 等于换产品（老用户数据不认、更新链断、双目录并存）。
- 回归：`ta16-golden` 四个金样按源码重写（`UPDATE_SNAPSHOTS=1`），差异全为 `DSH Desktop → DSH Pack`；
  `npm test` 2208 例 / pass 2199 / skip 9 / fail 0；`cargo check -p dsh-tauri-app --tests` 通过，
  `cargo test -p dsh-tauri-app --lib` 235 passed / 0 failed / 1 ignored。

### test(supervisor)：伴随插件自愈用例的受害样本换件（2026-11-08）

- `broken_companion_file_is_healed_by_sync` 原拿 `dsh-auto-compact` 当「写语法垃圾」的受害目录，
  而该插件已按用户要求退役（源目录已删）——`assert!(victim.exists())` 会退化成假红。
  样本换成仍在册、且同样有 `lib/index.js` 的 `dsh-change-review`，判据与流程一字未改。

### fix(ci)：`build-macos` 的 runner 标签 `macos-14` → `macos-15`（2026-11-07）

- **故障形态**：v1.0.9 发版 run `42363298028` 里 `macOS ARM64 (dmg)` **1 秒内 cancelled**
  （`started_at` 10:17:10 / `completed_at` 10:17:11、`runner_name` 为空、零 step 执行），
  注解 `The configuration 'macos-14-arm64-us-default' is not supported` —— 是队列期拒绝，
  不是构建失败。同一个 `runs-on: macos-14` 在 v1.0.8（run `40452948402`，10-27）还是绿的，
  所以不是本仓改动、也不是 `continue-on-error` 吞错。
- **判定**：一次性探针工作流（四标签矩阵，跑完即删分支 `probe/macos-runner`）实测
  **`macos-14` = cancelled（runner 为空）、`macos-15` 与 `macos-latest` = success** ——
  标签本身在 GitHub 侧失效，换标签即可。
- **改法**：`tauri-release.yml` 的 `build-macos.runs-on` 改 `macos-15`。产物三元组本就是
  显式 `--target aarch64-apple-darwin`（`targets: aarch64-apple-darwin`），与 runner 架构无关，
  dmg 文件名 `DSH-Desktop-<ver>-macos-arm64.dmg` 不变。
- **后果（发版闸门按设计生效）**：dmg 缺件 → `publish` 的 `Assert required assets` 判
  `degraded=true` → v1.0.9 以**预发布**形态创建（不进 `releases/latest`，更新器看不到）。
  补齐 dmg 后按 `.github/RELEASE_RUNBOOK.md` §5 dispatch 重建资产 + §8.2
  `gh release edit v1.0.9 --prerelease=false` 转正。

## [1.0.9] — 2026-11-07

壳层代码本版零功能改动：只把随包内核从 0.2.1-rc.4 换到 0.2.2-rc.1（内容见 `dsh-desktop/CHANGELOG.md` 同名节），另加 WSL e2e 就绪预算放宽。版本号三处同步至 1.0.9，供 `tauri-release.yml` 与 tag 做 fail-fast 比对。

### build(kernel)：随包内核换代 0.2.1-rc.4 → 0.2.2-rc.1（2026-11-07）

- **壳层代码零改动**：随包内核换代只动 `dsh-desktop/` 侧的 pin / vendor / 补丁层，`src-tauri/` 的
  Rust 源码唯一改动是 `supervisor.rs` 里 WSL e2e 测试的就绪预算（300s → 900s）：新内核家族 340 → 364 个包，
  真机 WSL（Ubuntu-24.04，profile 在 `\\wsl.localhost` UNC 上）实测 `repair` 54.7s + `sync` 182.5s 就把 300s
  吃掉，五步虽全过但 `KernelReady` 未到点即判红——是 UNC 同步体量，不是契约或逻辑变化。放宽后单跑 279.5s 通过。
- **Rust 实测**：其余 crate 71 + app lib 235 + app 集成 194 = **500 passed / 0 failed / 3 ignored**（19 个 target）。
  缺口是 `update_progress_window`（2 例）的测试 exe 被本机安全软件拒执行（`os error 5`），与 `kernel-process`
  集成 exe 同源环境限制，以 CI 为准。


## [1.0.8] — 2026-10-27

壳层代码本轮零改动：只把随包内核从 0.2.1-rc.2 换到 0.2.1-rc.4（内容见 `dsh-desktop/CHANGELOG.md` 同名节）。版本号三处同步至 1.0.8，供 `tauri-release.yml` 与 tag 做 fail-fast 比对。

## [1.0.7] — 2026-10-22

### fix(notify)：壳层「回合完成」通知下线，改由随包 `dsh-notify` 插件接管

- **下线面**：`session_notify.rs` 删除 `NotifyThrottle` / `should_notify` / `notification_text` /
  `fire_notification` / `request_main_window_attention` / `PENDING_JUMP` / `on_main_window_focused` /
  `JUMP_*` / `notify_gates` / `handle_turn_end` 与 `TurnEndLine`/`TurnEndEvent` 解析；
  `lib.rs` 删除主窗 Focused(true) 补发钩子；`menu.rs` / `lifecycle.rs` 删除 `toggle-notify` 动作与
  `notifyOnTurnEnd` 返回键；`shim.rs` / `dist/bridge-shim.js` 删除「会话完成通知」菜单行与 toggle 分支。
  `onNotificationJump` 方法位保留（页面侧兼容，注明壳层不再发射）。
- **保留面**：session watcher 的 spawn / 行协议 / 退避 / 收割与 `active_turns`（supervisor 假死判定，
  issue #159 的输入）；`tauri-plugin-notification` 初始化与 ACP / CrashLoop 两条独立通知（更新提示、
  连接反馈也仍走垫片 `shellNotify`）。
- **契约与测试**：`bridge-api.md` / `ipc-commands.md` / `wsl-backend.md` 同步「无生产者/已下线」语义；
  删除 3 个通知专属 Rust 套件（`ta1-notify-throttle-property` / `ta3-notify-pipeline` /
  `ta15-notify-race-matrix`），改写 `session_notify_boundary` / `ta10` / `ta9` / `time_logic_audit` /
  `rv7`；Node 侧 `ta7-contract-audit`（act 14→13）、`ta5-dom-behavior`（菜单点击改
  `toggle-close-to-tray`）、`unit-balance-config-entry` 键表与 TA16 金样（`shim-menu-text` /
  `error-messages` / `notifications`）随迁。
- **验证**：`cargo test -p dsh-tauri-app --target x86_64-pc-windows-gnu` → 431 passed / 0 failed /
  3 ignored；`cargo test -p bridge` → 30 passed；`cargo test --workspace` → 607 passed / 0 failed /
  4 ignored；`node --test sidecar/cli.test.js` → 21/21；
  `node --test ta7-contract-audit / ta5-dom-behavior / unit-balance-config-entry` 全绿。
- **已知限制**：`dsh-notify` 走渲染进程 Web Notification；Windows/WebView2 的系统通知 UI 与点击
  聚焦语义待真机复核，macOS/WKWebView 预计无 Notification API（设置卡会显示 unsupported）。

# DSH Desktop v1.0.6 — 已发布（2026-10-18 正式版；随包内核换代 0.2.1-rc.2，壳侧零改动）

## 🔁 只换内核与适配层：Rust / 契约 / sidecar 一处未动

> 本次改动全在 `dsh-desktop/` 的内核侧：pin、vendor、锁文件与补丁层。

- **pin 与 vendor**：`scripts/compat/kernel-pin.json` 改 `0.2.1-rc.2` / `dsh-v0.2.1-rc.2`；
  `vendor/dsh-kernel/` 换成 352 份离线 tgz（339 个 dsh 包 + 13 个框架件；rc.1 的 337 个 dsh 包
  全在，新增 `dsh-client-ui-deepseek-model-label-1017` 与 `dsh-web-deepseek-api`）。
  `package.json` 337 处依赖声明与 `package-lock.json` 同批重生成，`validate-pin` 绿。
- **补丁层 62 项不变，只重锚一条**：`patch-web-search-baseurl` 的设置页文案半边按 rc.2
  （设置页重写 + 新增 Search & Fetch API 字段）新字节重录；provider 半边锚点原位。
  首次 `npm ci` 写入 74 处 / 失配 1 项 → 重锚后增量写入 1 处 / 失配 0，合计 75 处全落地；
  `patch-surface` 重取 85 文件后 `verify` 复绿；`ta6-baseline-matrix` 按 rc.2 真跑重录，
  矩阵与 rc.1 逐项相同（43 changed / 14 root / 5 target-absent）。
- **门禁**：全量 Node **2277 例 / 0 fail / 0 cancelled**（pass 2268 / skip 9），`check-syntax` 通过；
  Rust **709 passed / 0 failed / 4 ignored**（本次壳代码零改动，属回归复跑）。
- **隔离实机**：boot 五步全绿（3.8s）、29 条内置插件在册、`web` 起服；真发一条消息过了提示词
  装配期（隔离 home 无密钥，止步于 `no API key for provider route "deepseek-official"`），
  `unknown prompt variable` / loader 静默隔离计数均为 0。
- **发布公告已随迁**：`tauri-release.yml` 的公告正文已整段重写为 v1.0.6 / 内核 `0.2.1-rc.2`
  口径（旧文案里的 `0.2.1-rc.1` 字样全部清除）。

# DSH Desktop v1.0.5 — 已发布（2026-10-18 正式版；补发 v1.0.4 的 Windows 资产）

## 🩺 壳进程闪退根治：事件循环 panic 的退出闸门、孤儿内核收割与会话退出标记

> 与 v1.0.4 的 Windows 资产补齐（同一份工作树里的 NSIS 路径门禁与 CI 期望集合门禁）同版发出。
> 本版不加新功能，内核仍是 `0.2.1-rc.1`、补丁层仍是 62 项。

- **用户报障（2026-10-18）**：「会话总是自动闪退重启，不是很频繁，大概 1-2 个小时左右会有一次」。
  取证面同时存在两条独立事件源：
  ① `desktop.log` 里内核 exit code **`-1073740791`（0xC0000409，Node fail-fast abort）** 出现过两次，
  supervisor 按「未成环」自动拉起新内核 + 整页换页——用户看到的就是「自己没了又回来」；
  ② 更早一次（2026-10-16）壳进程直接消失，`panics.log` 只留下 `runner.rs:371` 一行，
  没有线程名之外的任何调用链，`active.log` 的事件源已不可考。
- **壳侧根因（tao 0.35.3 的 panic 形态）**：窗口过程里的 panic 被 tao `catch_unwind` 捕获后
  **只是 latch**，下一次消息循环迭代才 `resume_unwind`——所以一次「对已 Destroyed 事件循环的触窗调用」
  可以活过几十分钟到几小时，再在任意一条无关消息上炸掉整个进程；而从 `.run()` 逃逸的 panic
  会跳过 `RunEvent::ExitRequested` / `Exit` 全部收尾：`sv.shutdown()` 不执行、watcher 不回收、
  单实例锁不释放，内核 node 成为**孤儿**继续监听旧端口。下次启动再拉一个新内核 = 双 web 实例
  （synapse「workspace 已被另一个 dsh web 实例修改」告警的壳侧来源之一）。
  对应地在原实现里，内核 ready 换页、重启抑制探针、心跳恢复梯、诊断探针、审批任务栏闪烁
  全都在后台线程直接触窗，没有任何退出闸门。
- **修法（六层，全部为窄改动 + 形态锁）**：
  1. **退出闸门 + panic 隔离**：新增 `is_exiting()` / `mark_exiting(reason)`（幂等，首次置位留一行
     `[boot] 退出闸门置位：…`）与 `guarded_window_op(label, f)`——**先闸门（退出中直接跳过），
     再 `catch_unwind`**。两层顺序是硬要求：latch 语义下事后 `catch_unwind` 兜不住主线程侧 panic，
     必须在调用前拦住。接线：`kernel_ready_navigate`（入口 + 探针线程两处）、
     `route_one_event` 的 KernelReady 诊断 eval/显示聚焦、CrashLoop 恢复页换页、
     `watch_renderer_heartbeat` 的整条恢复梯、`inject_diag_probe`、`session_notify` 的审批闪烁；
     `closeToTray=false` 在放行窗口销毁**之前**置位闸门（销毁到 ExitRequested 之间仍有在飞事件）。
  2. **事件循环 panic 应急收尾**：`.run()` 外包 `catch_unwind`，逃逸时走 `emergency_teardown`——
     与正常退出等价的收割（supervisor.shutdown / watcher / 单实例锁，逐项吞错、绝不再 panic），
     写 `clean=0` 会话标记，以退出码 70 结束。不再出现「内核变孤儿、锁不释放」的半死形态。
  3. **孤儿内核收割**（`kernel-process::stale_kernel`）：壳每次 spawn 后写
     `<app_data>/kernel.pid.json`（`pid=/exe=/port=` 三行，tmp+rename 原子落盘），内核退出/显式杀树时删除；
     下次启动在单实例锁之后、spawn 新内核之前读取并判定。判据是**记账 exe == 本次 node**，且
     （Windows）进程映像路径复核一致才杀——pid 复用误杀面被这两道挡掉；任一不成立一律不动并清记账。
     非 Windows 不做映像复核（孤儿随进程组终结，不按 pid 盲杀）。
  4. **会话退出标记**（`logs/last-session.txt`）：启动拿到单实例锁后写 `clean=0`，正常
     `ExitRequested` / `Exit` 改写 `clean=1`，事件循环 panic 写 `clean=0` + `reason=…`；
     下次启动把它打进 early log。这是 `panics.log` 之外唯一能区分「用户主动退出」与
     「客户端自己没了」的持久证据（第二实例不会覆盖在跑实例的标记）。
  5. **panic 完整栈**：panic hook 改用 `Backtrace::force_capture()`（不受 `RUST_BACKTRACE` 影响），
     `panics.log` 追加 `[panic-backtrace]` 段——下次现场能直接读出调用链，不再只有 location 一行。
  6. **托盘「一键重启」竞态**：旧实现 `cmd /C timeout /t 2` 在无控制台 / stdin 被重定向的 GUI 进程里
     当场报「Input redirection is not supported」exit=1，继任进程与旧进程抢单实例锁失败后静默退出
     ——用户侧就是「只退出不回来」。现改 PowerShell 轮询旧 pid 真正消失（≤60s）再 `Start-Process`，
     无 PowerShell 时回退 `ping -n 4`（同样不读 stdin）。
- **回归锁**：app 侧新增 7 条形态锁（闸门先于隔离、KernelReady 各触窗点全部走 `guarded_window_op`、
  心跳恢复梯有闸门且 `catch_unwind` 包住动作、诊断探针延迟后判退出、relaunch 用 pid 轮询且不含
  `timeout`、`.run()` 逃逸走 `emergency_teardown` 并带 backtrace、会话标记生命周期）+ logging
  往返行为测试 + supervisor 记账接线 + windows 关窗闸门；`kernel-process` 新增 `stale_kernel`
  4 例（记账往返、exe 不匹配不杀、映像复核失败不杀、路径归一化）；5 个 `#[path]` 集成测试
  harness 补 `is_exiting()` 垫片（测试进程恒 false，与既有 `AppState` / `file_log` 垫片同型）。

# DSH Desktop v1.0.4 — 已发布（正式版；Windows 资产缺失，由 v1.0.5 补齐）

## 🧱 发布拦截：v1.0.4 的 Windows 资产缺失，根因是 makensis 的**构建期**源路径墙（Rust 侧零改动）

- **发布现场（run 39056936067）**：`Windows x64 (NSIS)` 与 `Windows ARM64 (NSIS, experimental)`
  都失败在 `Build installer`、`Windows x64 Portable (zip)` 被跳过，而 `Publish Release` 成功——
  正式版 v1.0.4 上线即只有 6 条 Linux/macOS 资产，`releases/latest` 指向它，主平台用户点更新拿不到包。
- **壳侧代码一行未改**：炸点在打包器读载荷的方式，不在 Rust。两条失败 job 的日志同一行
  `installer.nsi:33251` `File: failed opening file "…\dsh-experimental-inspector\lib\devtools\
  models\issues_manager\descriptions\federatedAuth…Accounts.md"`；同一目录里 258 字符的邻居文件
  正常进包，260 字符的中断——`makensis` 拿到的是 `tauri.conf.json` → `bundle.resources`
  的 from 串**未归一化**的字面量（`D:\a\dsh_desktop\dsh_desktop\dsh-tauri\src-tauri\src\app\..\..\..\package-payload\dsh-desktop\`，
  94 字符），`..\..\..\` 不折叠，Windows MAX_PATH 260 就地生效。
- **本机为何复现不出来**：本机 staging 前缀 55 字符（`D:\workspace\dsh\…`），同一棵树最长 229，
  短 39 个字符——**本地打包永远撞不到这条墙**（这也是 repack-0004 的 195,643,131B 包能出、
  而 CI 出不来的全部原因）。v1.0.2/v1.0.3 同一条流水线能出 Windows 包，是因为 rc.2 的
  `dsh-experimental-inspector` 里没有 `issues_manager/descriptions/` 这一层（实测 tarball 0 命中），
  0.2.1-rc.1 新增 236 条 DevTools 议题文本才把最长名顶到 268。
- **壳侧改了什么**：只加接线，不加逻辑——`stage-payload.sh` 末尾与 `tauri-release.yml` 五个架构
  staging 的末尾各调一次新增的 `dsh-tauri/scripts/stage-nsis-path-gate.mjs`（判据与剪除清单都在
  `dsh-desktop/scripts/lib/payload-plugin-deps.js`，完整取证见
  [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `fix(release)` 条目）。
  位置是硬要求：必须在 `node_modules` 镜像与 compat 注入之后——原先的 `stage-plugin-gate.mjs`
  跑在 assets 镜像之后，那时 payload 里还没有内核树，管不到这条墙；这条位置要求由
  `unit-payload-plugin-deps` 的接线用例与三种漏接变异咬住。
- **实测**：`node dsh-tauri/scripts/stage-nsis-path-gate.mjs dsh-tauri/package-payload/dsh-desktop`
  打在现有 82 574 文件的真 payload 上 → 剪除 5 条越线文本、最长安装路径 215（< 240）、exit 0、2.6s。
- **待验证**：Windows 包的补齐只能在 CI 上跑出来；本机短路径既证不了失败也证不了修复。
  随包 `smoke-installed.sh` 与 `stage-payload.sh` 的门禁读数不变（补丁层仍是 62 项）。

## 🔀 与 GitHub 侧 v1.0.3 合流：吸收 macOS 设置写入根治（补丁层 61→62，壳侧零改动）

- **为什么壳侧不动**：那条修复是内核侧 Node 补丁（`appboot-bootstrap-singleton`，
  把 `dsh-app-boot` 的 `bootstrapIncludes` 提升为 `globalThis` 单例），全部活在
  `dsh-desktop/scripts/`；Rust 侧一行未改，`sidecar/cli.js` 读的还是同一份 `patch-registry`。
- **分叉与合流**：本地线自 `4f11af31e` 起未推，`github/main` 期间发了 v1.0.3（mac「任何设置都
  存不了」根治 + 版本 bump）。`git push github main` 被 non-fast-forward 拒是正确行为——
  强推会抹掉 mac 用户已拿到的修复，故合并吸收；11 处冲突的逐项判据见
  [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `merge(main)` 条目。
- **随包 payload 的形状变化**：补丁层由 61 回到 **62**（root 14 + file 48，cli:true 26）。
  `stage-payload.sh` 的 `[payload-patches]` 门禁与 `smoke-installed.sh` 都**不钉数字**（现场读
  `patch-registry`），所以两处脚本一字未改，变的只是日志里那句「共 62 项」的读数；
  `patch-surface` 快照 marker 家族 84→85。
- **实测**：新鲜 `npm ci` → 写入 75 处 / 失配 0 / 失败 0 / 共 62；计数与漂移四组哨兵
  （`ta6-registry-invariants` / `unit-patch-registry` / `ta6-heal-rollback-audit` /
  `ta6-transform-contract`）+ `unit-appboot-singleton-patch` 共 37 例绿；
  `ta3-boot-chain` 与 `ta6-baseline-matrix` 5 例绿（含 pristine 真跑 83.9s）。

## 🐛 随包修复：文件—资源管理器打不开文件（HTTP 405），随包内置插件两件跨代适配

> 配套 Node 侧（根因、修法、第七道静态扫、隔离实机逐条路由证据）见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名条目。

- **壳侧为什么看不见这条坏**：405 来自内核 webServer 的 SPA 兜底，与 Rust 侧无关——桥命令、契约表、
  `preview-server`、supervisor 转发链一字未改。`closeToTray` 的壳常驻内核继续跑，所以「客户端开着、页面正常、
  只有文件树报错」是这套架构下最坏的一类分布：崩溃面与取证面都不在这里。
- **随包 payload 的形状变化**：`dsh-better-sidebar` 0.24.1 → **0.24.2**、`dsh-basics-panel` 0.4.1 → **0.4.2**
  （两件宿主半边 `inject` 由已下线的 `webRuntime` 改 `connection`；`stage-payload.sh` 的 src↔payload
  目录计数门禁与 `stage-plugin-gate.mjs` 的最长路径校验按实值走，在册仍 29 条）。
- **冒烟判据随迁**：`smoke-installed.sh` 的插件加载断言面不变（`Failed to load plugins` /
  `missed the module table` 即 FAIL），但今后读 boot 日志看到 `pending (waiting for <X>)` 时
  **不再按噪声放过**——AGENTS.md 已把那条「headless 必然噪声、别当回归」的旧判语作废改写，
  静态侧由新增的 `unit-plugin-inject-services`（判据 G）兜住。

## 🔁 随包内核换代 0.2.0-rc.2 → 0.2.1-rc.1（壳侧零改动，补丁层 62→61）

> 配套 Node 侧（pin/vendor/锁三线换血、8 处锚点随迁、`pi-ai-opencode-go-models` 退役、
> `dsh-reasoning-effort` 撤装与四处台账 30→29、两道基线锁重录）见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名两条。

- **壳侧为什么可以不动**：内核侧 Node 逻辑全在 `dsh-desktop/scripts/`，`sidecar/cli.js` 只是薄封装；
  boot 五步（repair / sync / patches / compat-pin / preflight）读的是同一份 `patch-registry`，
  换代只改数据源不改接线。
- **随包 payload 的形状变化**：`assets/plugins` 由 30 个目录降到 **29**（`dsh-reasoning-effort` 撤装，
  `stage-payload.sh` 的 src↔payload 目录计数门禁按实值走，不钉数字）；`vendor/dsh-kernel/` 换成
  0.2.1-rc.1 的离线 tgz，`kernel-pin` 与 tarball 由 `validate-pin.js` fail-closed 咬住。
- **换代后复跑的门禁（2026-10-17 实测）**：`npm test` 全量 **2238 例 / 0 fail / 0 cancelled**（pass 2229 / skip 9）、
  `check-syntax.js` 通过、`validate-pin.js` → `✓ dsh-v0.2.1-rc.1（0.2.1-rc.1，offline-tarball）`、
  `patch-surface.js verify` → **85 文件无漂移**；Rust 侧 `cargo test --workspace --target x86_64-pc-windows-gnu`
  （与 `RUSTUP_TOOLCHAIN` 配对）**693 passed / 0 failed / 4 ignored（36 个 target）**，契约审计
  `no_extra_commands_beyond_contract_and_poc` 与 `every_uncut_contract_command_is_registered` 单跑复核亦绿。
- **重打包与安装布局冒烟（换代那轮，壳侧代码零改动，只随 payload 换代）**：
  `stage-payload.sh` 门禁「内置线形态 —— payload 带 29 个插件源（与仓库源同数）」、
  `[payload-patches] OK: 核 52 个靶文件 / file 规格 47 项 / 滞后 0 / 无靶 0 / 已退役 0`；
  `tauri build --target x86_64-pc-windows-gnu` 出包 **195,610,689 B（186.55 MiB）**，
  sha256 `130acb5f…4af51742`；`smoke-installed.sh`（`TARGET_DIR` 指 gnu 产物、`SMOKE_DIR` 全新临时目录，
  **不跑真安装器**）**PASS**：boot 五步全 OK、`补丁应用汇总: 写入 0 / 失配 0 / 失败 0 / 降级 0 / 告警 0 / 共 61`、
  sync 行逐名 29 条且**无 `dsh-reasoning-effort`**、`✓ 内置插件随包：29 个插件源在安装布局内`、
  `✓ 插件加载零致命错误`（无 `Failed to load plugins` / `missed the module table`）、page-error 总数 0、
  杀壳后残留监听 0。冒烟布局内另核三项换代专项：`node_modules/@deepseek-ai/dsh` 版本 = **0.2.1-rc.1**、
  本轮浏览器坏形源头 `dsh-api-remotes/lib/client.js` 经 `node --check` 语法 OK、
  `assets/plugins/dsh-workspace-anchor` = 0.1.1 且 `interpolate: false` 在位。
- **405 修复后的第二次重打包（22:27 出包）**：**195,643,131 B（186.58 MiB）**，sha256
  `36def038…57bb8e31`（git bash `sha256sum`、`certutil -hashfile`、PowerShell `Get-FileHash` 三实现
  同值后才写边车）；换代那轮包移入 `superseded/repack-0004/`，**只移不删**。
  新 payload 逐字节核到修复在位：`assets/plugins/dsh-better-sidebar/lib/index.js` 的
  `const inject = ["webServer","sessions","connection","tools"]`、两件 `webRuntime` 计数 0、
  `package.json` = 0.24.2 / 0.4.2、插件源目录 29 个、内核 0.2.1-rc.1。
- **新 payload 的安装树端到端实测（走 sidecar，不起 GUI 壳）**：手拼布局 958MB 后
  `sidecar/cli.js boot --app-dir <布局>/resources/dsh-desktop --home <布局>/home` →
  boot 五步全 OK（repair 54 / sync 3945 / patches 167 / compat-pin 133 / preflight 176 ms）、
  `补丁应用汇总: 写入 0 / 失配 0 / 失败 0 / 降级 0 / 告警 0 / 共 61`、插件按名镜像进
  `home/profiles/web/node_modules`；再以布局自带 node 起 `web --no-open --host 127.0.0.1 --port 3199`，
  stderr **零 `pending (waiting for`**，逐条打路由：`POST /sidebar/api/fs.trees` → **400 带插件自己的
  envelope** `{"ok":false,"error":{"code":"bad-request","message":"missing or invalid \"sessionId\""}}`
  （换代那轮这条是**空体 405**，400+envelope 就是「路由已挂」的最硬证据，它只能来自插件的 dispatch），
  `POST /basics/api/nope` → **404 带插件 envelope**；关掉自己起的内核后 3199 无 LISTENING 残留。
- **GUI 壳那一层本轮没跑成，原因不是缺陷**：`smoke-installed.sh` 的实例守卫在启动前检测到
  本机正在运行的 DSH Desktop（`D:\app\DSH Desktop`）就 **ABORT**——单实例守卫会让冒烟壳让位
  （boot 永不就绪、冒烟误判 FAIL），而收尾强杀会误杀用户实例。因此 page-error 计数与
  「杀壳后残留监听 0」两项断言留待用户退出应用后补跑；上面两条已覆盖插件加载与路由面。

## 🗑️ 壳侧：⋯ 菜单「显示余额/本轮费用」退役（死开关根治，开关迁到 dsh-balance 插件设置条目）

> 配套 Node 侧（dsh-balance 0.1.4 Config 导出、四处台账随迁、回归套件）见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名条目。

- **死开关定性**：菜单写壳侧 settings.json 的 `showBalanceDock`，插件读内核设置条目
  （profile 条目 id `balance` 的 config 块）——互不相通，且插件从未导出 Config、该条目
  在内核设置 `describe()` 里根本不出现。自设置子系统迁到内核 SettingsForms（rc.2）起
  就是死开关：点了没反应、也不报错。
- **壳侧改动面**：`crates/bridge/dist/bridge-shim.js`（menuState 摘键 / menuItemHtml 摘行 /
  toggle 三分支并臂）、`commands/menu.rs`（match arm + `toggle_key` 映射收缩 + 两条测试改写）、
  `commands/lifecycle.rs`（`app_init` 摘返回键）、`crates/bridge/src/shim.rs`（菜单测试摘
  toggle-balance marker + 增两条防回潮字符串断言）、`contracts/bridge-api.md` §2.3 act 枚举
  15→14（退役注记）与 `contracts/ipc-commands.md` §2.4 后续追记。通道号与命令名不复用。
- **防回潮**：`ta16-golden` 菜单文案快照重取（-1 项）；`ta5-dom-behavior` mock 摘键；
  `ta7-contract-audit` TA7-1a（15→14）/ TA7-1d（三开关形态感知负断言）；
  `unit-balance-config-entry.test.js` 新增（Config 形态 + 字段名三方一致 + 兄弟开关反证）。

# DSH Desktop v1.0.2 — 预发布版（2026-10-11，GitHub prerelease）

## 🚀 重点：v1.0.2 预发布版发布（全平台 · 不进 releases/latest）

- **本版交付（壳侧一件 + Node 侧四条）**：壳侧只有 `run_sidecar_boot` 的 stderr 转出（见下条）；
  Node 侧带 profile 别名链接根因修复（`fix(companion)`，mac 端 9 插件 `failed to load` + 首启
  「未能保存设置」的**真根因**）、两条静默诊断补丁（`feat(diag)`）、CI 两处断链根治（`fix(ci)`）、
  patch-surface 快照重收敛（`fix(compat)`），逐条见
  [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[1.0.2]` 段。
- **发布形态＝预发布**：`tauri-release.yml` 顶层新增 `RELEASE_PRERELEASE` 开关，本版置 `'true'`
  → publish 用 `gh release create --prerelease`，标题带「（预发布）」。**副作用是刻意的**：
  GitHub `releases/latest` 跳过 prerelease，所以壳侧更新器（轮询 `releases/latest`）看不到本版，
  存量用户不会被自动推到这包——根因修复只经 mac 现场取证 + 本机单测闭环，未经多平台实机复验。
  下一版恢复正式发布的姿势：把开关改回 `'false'`；若要把本版转正，人工
  `gh release edit v1.0.2 --prerelease=false` 即可（流水线只在 release 不存在时写元数据，
  不会回头覆盖）。
- **发布后核验的读法随迁**：`verify-update-sources.mjs --expect-version 1.0.2` 的
  「latest tag == 期望版本」判据在 prerelease 下**必然落空**，那是开关的预期结果，不是发版缺陷；
  判据取 GitHub 侧「资产逐个在位 + 边车格式合法 + 边车哈希与 API `digest` 交叉核对一致」三段。
  详见 `.github/RELEASE_RUNBOOK.md` §8.2。
- **发布时实测基线（2026-10-11，`RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu` 与
  `--target x86_64-pc-windows-gnu` 配对、退出码直取不经管道）**：
  `cargo test --workspace --target x86_64-pc-windows-gnu` → **692 passed / 0 failed /
  4 ignored（36 个 target，exit 0）**，较 v1.0.1 的 689 正好多出本版新增的 3 例
  `sidecar_boot_log_lines` 单测；告警面是存量（unused fn、`Atomic::fetch_update` 弃用等），
  无 error。Node 侧同口径复跑：`npm test` 2063 例 / 0 fail / 0 cancelled（192 个测试文件）、
  `sidecar/cli.test.js` 21/21、`check-syntax` / `validate-pin`（✓ dsh-v0.2.0-rc.2）/
  `patch-surface verify`（✓ 68 文件）/ `verify-balance-dock.cjs` 全绿。
  公告模板已本地干跑核对（heredoc 渲染 109 行、反引号 0 处、`${VERSION}` 六处展开正确），
  `--prerelease` 分支用桩 `gh` 反证过四态（true / false / 开关缺失 / release 已存在时零调用）。
- **发布后实测（run `38073333753`，2026-10-11）**：五个构建 job + Publish 全绿，
  `Mirror Release to Gitee` 按 `if: false` skipped；release 元数据
  `isPrerelease=true / isDraft=false`，标题「DSH Desktop v1.0.2（预发布）」，正文 110 行与
  本地干跑同源；14 个资产（7 主 + 7 边车）逐个通过流水线的大小一致断言，边车内容哈希与
  GitHub API `digest` 七个全部交叉一致（mac dmg = `10581367bc43a5d5…`）。
  runner 侧真实执行到预发布分支（日志行 `RELEASE_PRERELEASE=true —— 以预发布形态创建`）。
- **顺带查出一条与更新链有关的事实**：`releases/latest` 现在回的是 **v1.0.0**，不是 v1.0.1——
  v1.0.1 的 tag 还在（`ce5b3c0ef`）但 **release 已被删除**（`gh release view v1.0.1` = 404，
  release 列表 v1.0.2 → v1.0.0 → v0.6.5 直接跳过它）。叠加本版是 prerelease，当前状态是
  **在线更新通道对存量用户一律显示「无更新」**：拿到 1.0.2 只能给预发布页直链手动安装，
  不能承诺「等着自动更新」。读法已写进 runbook §8.2 与 AGENTS 已知坑。

## 🔍 壳侧一件：`run_sidecar_boot` 成功路径不再丢弃 sidecar stderr

- **症状（不是崩溃，是查不到）**：mac 端 v1.0.0/v1.0.1 首启 9 个伴随插件
  `failed to load — auto-isolated` + 「未能保存设置」两轮排查无果。Node 侧真因
  （rc.2 起插件导入失败只进 cordis 内存环形缓冲、非核心条目不再抛 StartupError）
  由 `loader-import-failure-report` / `prompt-admission-reason-report` 两条补丁解决，
  见 [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) `[1.0.2]` 同名条目。
  **壳侧是第二重盲**：`run_sidecar_boot` 用 `.output()` 收全 stderr，却只在
  退出码非 0 时透出尾部 10 行——boot 五步（repair/sync/patches/compat-pin/preflight）
  在成功路径上写的日志一行都进不了 `desktop.log`。
- **丢的是什么（实测真形，一次 boot = 115 行 / 15.4KB）**：
  `补丁应用汇总: 写入 0 处 / 失配 0 项 / 失败 0 项 / 降级 0 项 / 告警 0 项 / 共 60 项`
  ——补丁到底有没有落到盘，只有这一行能证明；以及
  `宿主组合关键服务自检: 已修复 profile 模块 fallback 链接（@deepseek-ai/dsh-credentials-local）
  ——不修复的话保存 API key 会报 credentials service is absent`
  这类自愈行（名字直接点名被修坏的包）。失配非零的现场过去只能从崩溃里捞。
- **改法（朴素：全量转出 + 有界）**：`.output()` 之后、状态判定之前逐行 `log_line`
  转出，成功/失败两条路径同源；纯函数 `sidecar_boot_log_lines(stderr, cap)` 做
  trim/去空行/保序，上限 `SIDECAR_BOOT_LOG_CAP = 400` 行，超出**保留末尾**（死因在
  末尾判据与 `tail_lines` 一致：V8 fatal/abort 报告总是最后才出）并在首行显式注明
  「共 N 行 / 仅转出末尾 M 行 / 丢弃前 K 行」——绝不静默丢行，本次修的正是静默丢整段。
- **契约随迁两处**（`contracts/data-flow.md`）：§3 补「boot 通道 stderr 逐行进壳层
  日志（含退出码 0）」口径与实测体积；顺手校正 §3 时序图里 [3] patches 的陈旧计数
  「22 个文本手术」→「PATCH_SPECS 现 60 项 = 45 file + 15 root」（与
  `ta6-registry-invariants` / `ta6-baseline-matrix` 计数锁同源）。桥命令/通道表/错误码
  一律未触（`E_SIDECAR_EXIT` 语义不变），`lib.rs` 契约审计与 ta7 哨兵均无随迁需求。
- **验证（退出码直取，不经管道——本仓库踩过 `| tail` 掩盖 `$?` 的坑）**：
  新增 3 例 Rust 单测（全量保序 / 超上限留末尾且注明截断量 / 空输入不刷行）；
  `cargo test -p dsh-tauri-app --target x86_64-pc-windows-gnu --lib supervisor`
  → **49 passed / 0 failed**（exit 0）；整目标 `--lib` → **235 passed / 0 failed /
  1 ignored**（exit 0，152.5s）。Node 侧同口径复跑：`npm test` 2054 例 0 fail、
  `sidecar/cli.test.js` 21/21、`ta7-contract-audit` 18/18、`ta3-boot-chain` 在 pristine
  源上跑生产 `applyAll(60)` 一条龙绿。仅剩既有两条 warning（`Atomic::fetch_update`
  弃用、`fetch_sidecar_sha256` 未使用），与本改动无关。
- **构建姿势（本机踩过一次「假绿」**：默认 host 是 `stable-x86_64-pc-windows-msvc`，
  只给 `--target x86_64-pc-windows-gnu` 不够——build script 仍在 msvc host 上链接，
  会撞 Git Bash 的 `link`（`link: extra operand`）。必须
  `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu` 与 `--target` 配对。
- **随本版发（原「未发版」条兑现）**：mac 现场捕获已到位——2026-10-11 只读体检脚本逐 bundle
  真跑 `import()` 拿到 `SyntaxError: The requested module '@deepseek-ai/cosmokit' does not
  provide an export named 'createVolatile'`，真根因是 profile 里 pnpm `npm:` 别名链接劫持
  scoped 解析，修复在 Node 侧（`healProfileAliasLinks` 接进 boot `repair` 步），壳侧零改动。

# DSH Desktop v1.0.1 — 补丁版（2026-10-10 正式发布）

## 🐛 重点：首启「未能保存设置」toast + 9 插件 failed to load 根治（壳侧零改动）

- **发布形态**：推 `v1.0.1` tag → `tauri-release.yml` 三平台云端构建（Windows x64 NSIS + 双便携 zip、
  Windows ARM64 实验性、Linux x64 AppImage+deb、macOS ARM64 dmg），publish 逐主资产生成 `.sha256`
  边车并过版本一致性四道闸——与 v1.0.0 同形态；`mirror-gitee` 维持 `if: false` 停用，无流程变更。
- **壳侧零改动**：修的是 Node 侧伴随插件同步链（`dsh-desktop/scripts/lib/companion-profile.js`）——
  五契约、`generate_handler!`、`CHANNELS`、补丁注册表计数、NSIS 钩子一律未触（桥命令未增删 →
  `lib.rs` 契约审计测试无随迁需求）；Rust 工作区未改一行，`Cargo.lock` 仅随 workspace 版本号 bump。
- **修的是什么**（macOS v1.0.0 实机报障 + 部分 Windows 用户同症，本机 Windows 沙箱逐字复现）：
  首启弹「未能保存设置，请重试。」且点重试无效，日志里 settings / better-sidebar / conversation-tweaks /
  quest-ui / side-session / openclaw-bridge / dsh-subagent-lens / reasoning-effort / basics-panel
  共 9 条 failed to load — auto-isolated。根因：profile 的 `@deepseek-ai/schemastery` 是旧装配期遗留的
  符号链接/junction 落点、指向残缺副本（缺 `lib/index.mjs`），rc.2 解析路由对 profile 内候选
  statSync 命中即直达、无可用性回退 → 设置服务缺席。旧同步实现撞链三种坏法：顶层抛错被吞进不落盘的
  boot 日志、嵌套悬空 junction 触发 cpSync 原生崩溃（status 3221226505，JS 层不可 catch）、嵌套有效
  junction 静默写穿。修复：复制前按源树形状摘除全部链接落点（含悬空、不递归穿透），摘除失败跳过本次
  复制并落日志（绝不让 cpSync 以原生崩溃收场）；插件落点与 `lib/` 单点先摘链重建。完整内容见
  `dsh-desktop/CHANGELOG.md` 的 `[1.0.1]` 与回归套件 `unit-companion-link-dest.test.js`（10 例）。
- **发布时实测**：`dsh-tauri/sidecar/cli.test.js` **21/21 / 0 fail**（2026-10-10 本机现跑）；Node 全量
  `scripts/test/` 190 文件 / **2043 例 / 0 fail**（9 条 skip 逐条是环境缺料）；`check-syntax`、
  `validate-pin`（✓ dsh-v0.2.0-rc.2）、`patch-surface verify`（✓ 67 文件无漂移）全绿。Rust 面本版
  零改动，沿用 **689 passed / 0 failed / 4 ignored**（2026-10-08 实测，gnu 链 + `--target x86_64-pc-windows-gnu`）。

# DSH Desktop v1.0.0 — 纯净线（2026-10-09 正式版）

## 🚀 重点：v1.0.0 正式版发布（纯净线首版 · 全平台，本版起不镜像 Gitee）

- **发布形态**：推 `v1.0.0` tag → `tauri-release.yml` 三平台远端构建——Windows x64（NSIS 安装包 +
  便携版 zip + 轻量便携版 zip）、Windows ARM64（实验性，`continue-on-error`）、Linux x64（AppImage + deb）、
  macOS ARM64（dmg）。publish job 逐主资产生成同名 `.sha256` 边车（自动更新链校验取首段 hex），
  并过版本一致性四道闸：强制检出 `refs/tags/v<ver>`、`tauri.conf.json` version 与 tag fail-fast 比对、
  产物文件名内嵌版本断言（含 Info.plist）、publish 汇总断言（全部资产含版本号 + 体积 >50MB + 上传核对）。
- **交付口径变更（本版）**：`mirror-gitee` job 整条 `if: false` 停用，实现原样保留、恢复姿势写在
  注释里（**没有**写成 `false && <原条件>` 那类复合短路式——退役的 `release.yml` 踩过「假短路」）；
  代码与资产都不推 Gitee，`verify-update-sources.mjs` 的双源核验相应只剩 GitHub 单源有意义。
- **发布公告模板同轮重写**：`Generate release notes` 的 heredoc 此前硬编码「覆盖 v0.6.1 + v0.6.2」，
  且 v0.6.5 也是带着这份旧公告发的（模板与实装不同源的历史形态）；本版按实际内容重写，并把三条
  已知问题如实写进公告（dsh-synapse 重启/切会话时历史回填空档、win-arm64 的原生模块仍是 x64 prebuild、
  两个便携包都不含内置 node.exe）。
- **发布后资产实测（2026-10-09，run 37910747727 = Success / 34m39s）**：`api.github.com` 在本机仍 502，
  改用 `github.com` 的 HTML/Range 探测核验——7 个主资产与 7 份 `.sha256` 边车逐个 HTTP 200
  （Setup win-x64 183,736,553B / Setup win-arm64 179,992,730B / 便携 zip 与轻量便携 zip 各
  261,149,074B / dmg 277,456,617B / AppImage 321,329,656B / deb 266,636,774B），边车格式 `<sha256>  <文件名>`。
  **核出交付缺口**：两个便携包体积逐字节相同、中央目录条目数同为 39,097，包内
  `resources/dsh-desktop/vendor/node/` 只剩空目录条目（同层 `vendor/npm/`、`vendor/dsh-kernel/*.tgz` 在位）
  —— 即「完整便携版」与「Lite 版」是同一份 payload，`build-portable` 的 lite 分支（删 node.exe）无从生效。
  同一形状在 v0.5.7 / 0.6.0 / 0.6.3 / 0.6.5 同样成立（0.6.5 两包同为 179,115,706B），**非本版回归**；
  根因是 N1 门禁「降级为告警（非 exit 1）」把缺件吞了 4 个版本。本机 PS 5.1 用真 91MB node.exe 复现过
  `Compress-Archive`，条目正常在位，所以吞文件者不是压缩步骤；`Download vendor node` / Stage payload /
  robocopy 哪一环出事需要 run 日志才能钉死（匿名 `/checks/<id>/logs/N` → 404，需 GitHub 加速恢复后读）。
  安装包是否内置 node.exe **未能核验**（NSIS 尾部无明文文件名，本机真装会静默卸载现有版本）。
  本版按裁定只改文案不重发；「N1 改 fail-closed + 下载后断言 node.exe 体积 + lite 必须显著小于 full」
  留待后续版本，核对姿势已记入 `AGENTS.md` 已知坑。
- **壳侧在本版内的净变化**（上方两节 🗑️ 的收口）：Electron 余额遗留线与伴随插件批量退役两组裁撤
  落地——`bridge-api.md` §2 方法总表 55 → 47 → 46 项（断号不复用）、`ipc-commands.md` §2 通道表
  45 → 39 → 38 条、`generate_handler!` 46 → 40 → 39、`CHANNELS` 45 → 39 → 38（34 invoke + 4 send）、
  `REQUIRED_SURFACES` 47 → 46；`E_IMAGE_PASTE` 按「只追加不复用」留占位。四数一致由 `contract_audit`
  机器核，反向锚点 `retired_plugin_surfaces_absent`（现 13 项）拦已退役面复活。
- **Node 侧随本版交付的内容**（壳侧零改动，逐条见 `dsh-desktop/CHANGELOG.md` 的 `[1.0.0]`）：28 条
  内置插件随安装包分发、在册 28 条逐条对 rc.2 的更新判定与兼容修复、better-sidebar 0.24.1 迁入
  VSCode 式文件体验、`settingsScope` 幽灵服务退役 + 设置子系统改内核真实 API、dsh-balance 0.1.3
  价目对齐官网、prompt-custom 回归套件重建（host 16 + client 10 例）。
- **发布时实测**：`dsh-tauri/sidecar/cli.test.js` **21/21 / 0 fail**（2026-10-09 本机现跑）；
  Node 全量 `scripts/test/` 189 文件 / **2033 例 / 0 fail**，`check-syntax`、`validate-pin`
  （✓ dsh-v0.2.0-rc.2）、`patch-surface verify` 全绿。Rust 面自余额遗留线拆除后本轮未再改动，
  现值 **689 passed / 0 failed / 4 ignored**（2026-10-08 实测，gnu 链 + `--target x86_64-pc-windows-gnu`；
  本版每个 build job 会在云端重跑一遍）；安装布局冒烟 `smoke-installed.sh` PASS（28/28 内置插件
  随包并镜像进 profile，插件加载零致命错误，同日前述实测）。

## 📦 重点：交付口径反转 —— 28 条内置插件随安装包分发（内置线）

> 2026-10-08 裁定「装进去：真内置 28 条」，推翻 v1.0.0 立项时的「插件源不进安装包」口径。
> 装完首次开机由 boot 的 sync 步把 payload 里的插件整树镜像进 profile，开箱可用。

- **三层闸反转 + 一层新门禁**（`dsh-tauri/scripts/stage-payload.sh`）：assets 镜像不再 `//XD plugins`、
  镜像后不再 `rm -rf "$DST/assets/plugins"`，收尾从「payload 里必须不存在」改成「**源目录数 = payload
  目录数**」的数量门禁；必需件清单加回 `assets/plugins`。`.github/workflows/tauri-release.yml` 五个架构
  的 staging 同步同口径（否则出现「本地带插件、CI 不带」）。
- **两条必须保留的防线**：`//XD .pnpm` + 镜像后 `find … -name .pnpm -prune -exec rm -rf`（robocopy 跟
  junction 展开成真实路径后，NSIS 的 `File` 指令在 >260 字符处 `failed opening file` 直接中断建包，
  实错 installer.nsi:15383）；**不得对 assets 一刀切排除 `node_modules`**（dsh-pocket 的 392 个 git 跟踪
  正件依赖会被一起杀掉）。两条都由 ta12 哨兵的反证变异咬住。
- **新风险与新判据**：插件进包后 dev 树的本机 install 残留（历史实测 433MB）会原样进安装包。交付面
  改用与同步面同一份声明式数据源 —— 新增纯函数 `dsh-desktop/scripts/lib/payload-plugin-deps.js`
  （`residueNodeModules` / `overlongFiles` / `longestInstallPath`）+ 编排器
  `dsh-tauri/scripts/stage-plugin-gate.mjs`：只保留声明了 `shipsNodeModules` 者的内层 `node_modules`，
  `.pnpm` 在位即 FATAL，按最坏安装前缀算超长（阈值 240，留 20 字符余量）即 FATAL 并列 top8。
  2026-10-08 实测最长安装路径 143 字符，判据当前不咬红。
- **随迁的锁**：`ta12-stage-payload-sentinel`（10 例，judge 从「必须剔干净」翻成「必须整树随包 +
  四层闸逐层反证」）、`unit-pure-bundle-line` → `unit-bundled-plugin-line`（5 例，git mv + 重写：bundle
  件走 manifest 因而**不出现在 `cordis.patch.yml`**，非 bundle 有源件才补 insert 行且幂等）、
  新增 `unit-payload-plugin-deps`（7 例，含「恰好 240 放行 / +1 判红」边界与「换更长前缀必须从不判变成
  判红」的防恒真夹具）。
- **冒烟随迁**（`dsh-tauri/scripts/smoke-installed.sh`）：安装布局插件数必须等于仓库源数；开机后端到端
  断言 profile `node_modules` 里 ≥5 个包（轮询 6×5s），失败即打印树并结束进程判红——把「payload 带了源
  但同步链没跑通」这类只在装完之后才暴露的代价前移到冒烟。
- **壳侧仍零改动**：五契约、`generate_handler!`、`CHANNELS`、补丁注册表计数、NSIS 钩子一律未触；
  改的是 Node 侧交付面与文档口径（AGENTS / CONTRIBUTING / README 中英 / dsh-desktop README /
  `development.md` §5 / inventory §一 §二 / `companion-plugins.js` 头注释 / THIRD_PARTY_NOTICES §4 与新增 §4.2）。
- **2026-10-08 全链实测（第三版 1.0.0 包）**：`stage-payload.sh` 打
  `[gate] OK: 28 个插件目录 / 1160 个文件进包，最长安装路径 143 字符（< 240），剪除残留 node_modules 0 处`，
  payload 892MB；gnu 链 build 出包 **189,866,310 字节（181.07 MiB）**（上一版 176.6MB → +4.5MB，
  插件正文只有 1160 个文件），SHA256 `553617de1c30fe53535cc09019c3b5df5505f9b62f5e7bbd58d8d9cfb7a07eb5`。
  冒烟 PASS：`✓ 内置插件随包：28 个插件源在安装布局内`、`✓ 内置插件已镜像进 profile`，
  按 `COMPANION_PLUGINS` 逐名核对沙箱 profile 落点 **28/28 未缺失**，插件加载零致命错误 / page-error 0 /
  杀壳残留 0。门禁复跑：Node 1990 例 / 1983 pass / 0 fail / 7 skipped，`ta12-stage-payload-sentinel` 10/10，
  `sidecar/cli.test.js` 21/21，Rust 689 passed / 0 failed / 4 ignored，`check-syntax` /
  `validate-pin`（✓ dsh-v0.2.0-rc.2）/ `patch-surface verify`（✓ 67 文件无漂移）全绿。

## 🔌 重点：在册 28 条内置插件逐条对 rc.2 宿主的更新判定与兼容修复（壳侧零改动）

> 全部改动在 Node 侧与插件产物（peer 区间、better-sidebar 整包换代到 0.24.1、更新通道机器化 +
> 三把收口锁、`.gitignore` 的 dist 入口例外），完整台账见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名条目与
> [`dsh-desktop/docs/builtin-plugins-inventory.md`](../dsh-desktop/docs/builtin-plugins-inventory.md) §四 §五。
> **（注记：本节立项时写的「better-sidebar 图标跨代回落」已整条作废——上游 0.24.1 换用自己的
> `src/client/icons.tsx` + react-icons，`primitives-icons.ts` 垫片与 112 处 `?? Icon*Regular`
> 回落都不存在了；壳侧同样零改动这条结论不变。**）

- **壳侧为什么可以不动**：这轮修的是「插件挂不上宿主 / 挂了静默失效」两类，走的是
  `peerDependencies` 区间与产物内的命名空间取用，都在 sidecar 驱动的 `dsh-desktop/scripts/`
  与 `assets/plugins/` 里发生；五契约、`generate_handler!`、`CHANNELS`、补丁注册表计数、
  NSIS 钩子一律未触（桥命令未增删 → `lib.rs` 契约审计测试无随迁需求）。
- **交付面口径复核**：⚠️ 本条结论已被下方的「📦 内置线」整条反转——写这条时 `stage-payload.sh`
  与 `tauri-release.yml` 仍整目录剔除 `assets/plugins`（v1.0.0 纯净线：插件留在仓库，不进安装包），
  所以当时那轮插件产物改动不改变 payload 形状、`ta12-stage-payload-sentinel` 无需随迁。
  2026-10-08 改判「真内置 28 条」后，payload 形状与那把哨兵都随迁了，见下方条目。
- **更新判定现在是机器判据而不是抄录**：新增纯函数面 `dsh-desktop/scripts/lib/plugin-channels.js`
  （版本分桶 + `identityVerdict` 四值 + `actionable` 双条件）与复算器
  `dsh-desktop/scripts/compat/scan-plugin-channels.mjs`（d-pack 走本机克隆的 git 树，离线可重放；
  npm 走 `/latest` 判身份）。2026-10-08 重算：d-pack 侧等版 20 / 我们更高 5 / 他们更高 1 / 无此件 2，
  npm 侧命中 9（`same 4 / foreign 1 / unverifiable 2 / unknown 2`），**两条通道唯一的机器候选是
  `synapse`**（按裁定只出差量报告，报告在台账 §5.5：它把立项写的「分叉件不可直更」更正成两个相反事实——
  d-pack 0.3.1 就是本机 0.3.0 的换皮，npm/upstream 0.4.2 才是另一条功能线；顺手抓到本机 0.3.0 在 rc.2 上
  读已下线的 `session.events` 致回填静默归零，属壳侧零改动、本轮不动产物）。三把收口锁进 `dsh-desktop/scripts/test/`：
  `unit-plugin-channels`（11 例）、`unit-hub-registry` 的 §5.2 判定表逐行重放（结构四列 + 七个兼容实测数）、
  以及 loader id ↔ 插件 `cordis.patch.yml` insert 命中审计（27/28，例外走显式点名名单）。
  better-sidebar 换代随迁的两把锚点锁 `unit-plugin-kernel-anchor`（8 例）与 `unit-plugin-tab-host`（5 例）
  现在锁的是 **0.24.1 的 tag 形态**，与 `unit-better-sidebar-diff-surface`（21 例）合计 34 例。
- **两条待入库的入口产物（下次提交的硬缺口，不是可忽略差量）**：
  `dsh-prompt-optimizer/dist/client.js`（本轮补了 `!assets/plugins/dsh-prompt-optimizer/dist{,/**}`
  例外，现在 `git status` 可见）与 `dsh-reasoning-effort/lib/client/`（0.8.1 把 `./client` 换成
  目录形入口，同批还有旧 `lib/client.js` 的删除）。二者只影响「全新 clone 后同步链能否装出可用
  插件」，与安装器无关。
- **本轮未跑的壳侧门禁（如实记录）**：`cargo test --workspace` 与 `sidecar/cli.test.js` ——
  无 Rust/sidecar 改动，且本机 gnu 工具链与仓库外 target 的组合上一批已实测过；
  `stage-payload` / `build` / `smoke-installed` 按「先只改文件，不重建」裁定整批未跑。

## 🗑️ 重点：Electron 余额遗留线整体拆除（轮询环 + sidecar 子命令 + 桥命令 + 垫片转发）

> 配套 Node 侧（`dsh-desktop/balance.js` / `balance-scheduler.js` 删除、存量测试改指
> 插件 ESM 产物、反向守卫 `unit-balance-legacy-retire` 与人为复活反证）见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名条目。

- **契约先行（先改契约再改码，审计测试咬合）**：`contracts/bridge-api.md` §2 方法总表
  47 → 46 项（`refreshBalance` 原编号 3 断号不复用，§2 头部断号说明同步补一行）、
  §3 事件面去掉 `balance-changed`；`contracts/ipc-commands.md` §1 命名规则行改指现役
  两条事件面（`notification-jump` / `window-maximized`）、§2 通道表 39 → 38 条、
  §2.4 新增裁撤台账行（通道号 3173 与命令名不复用，并明确 `menu_action` 的
  `toggle-balance` / 设置项 `showBalanceDock` 不在裁撤范围）；`contracts/data-flow.md`
  §4 数据流图的事件行去掉余额推送；`contracts/plugin-contract.md` 的 window
  CustomEvent 说明改为「本壳已无派发方」。五份契约里的余额令牌此后**只能出现在
  裁撤说明段**，这条由 Node 侧守卫机器核。
- **壳侧实现删除**：`src/app/src/commands/balance.rs` 整模块（`start_balance_loop` /
  `BalanceState` / `balance_refresh` / `trigger_fetch*`，含 7 例单测）、`commands/mod.rs`
  的声明与重导出、`lib.rs` 的 AppState 余额字段 + KernelReady 后起轮询环 +
  `generate_handler!` 条目（40 → 39）、`menu.rs` toggle 分支的 `balance::trigger_fetch`、
  `session_notify.rs` 的 turn-end C2 挂点、`src/app/permissions/bridge.toml` 的
  `balance_refresh` 授权行。
- **桥与垫片**：`crates/bridge/src/commands.rs` 的 `CHANNELS` 39 → 38（invoke 35 → 34、
  send 4 不变，计数哨兵 `channel_count_matches_contract` 同步下调）；
  `crates/bridge/dist/bridge-shim.js`（dist 即源，`include_str!` 进二进制）删
  `refreshBalance()` 面与 `balance-changed` → `dsh-balance-changed` 转发；
  `shim.rs` 的 `REQUIRED_SURFACES` 47 → 46，并把「垫片源不得含 `balance-changed` /
  `refreshBalance` 字面量」写成反向 marker 断言——已退役的面被重新注入即判红。
- **sidecar**：`sidecar/cli.js` 的 `case 'balance-fetch'` 删除；`cli.test.js` 原
  「单轮取数 stdout 末行 JSON」用例换成反证用例「`balance-fetch` 已退役：未知子命令
  exit 2」——若有人重新登记该子命令，用例会从 exit 2 变 exit 0 而判红。
- **Rust 测试随迁（−24 例，逐项对账，不是「删测试就绿」）**：
  `commands/balance.rs` 的 7 例随模块删除；`src/app/tests/ta15-balance-four-way-race.rs`
  （6 例）整体删除——四路竞态的现役等价覆盖在插件侧 `assets/plugins/dsh-balance/test/`
  与 Node 的 `unit-balance-scheduler*`；`ta4_balance_throttle_ttl_suppressible.rs`
  `git mv` 为 `ta4_ttl_sweep_suppressible.rs`（删 2 例余额节流形态锁，保留
  `ttl_sweep_strict_boundary_shape` 与 `suppressible_joint_predicate_shape` 两件套，
  全仓无文件名引用故重命名安全）；`ta10_time_window_matrix.rs` 删 `pub mod balance`
  替身与 `BALANCE_SRC` 源码锚点（banner 顺次重编）；`ta3-notify-pipeline.rs` 的
  「C2 挂点在位」正判据改反向断言（不得复活 `trigger_fetch` / `balance::`，
  `handle_turn_end` 序以 quitting 为首道）；其余 4 例（`time_logic_audit` 的余额窗口
  审计）已在上一批随形态退役移出，本轮不再重复计。
- **验证**：`cargo test --workspace --target x86_64-pc-windows-gnu --no-fail-fast`
  （gnu 链，本机无 MSVC；`CARGO_TARGET_DIR=C:\dsh-tauri-build`，TEMP 指仓库内
  `.tmp-rust-tmp`）→ 36 个测试二进制 / **689 passed / 0 failed / 4 ignored**，
  `CARGO_EXIT=0`；上一批基线 37/713 的差额 −24 逐项对账见上条，树内 `#[test]` 计数与
  689 一致（排除「没跑起来的绿」）。`node --test sidecar/cli.test.js` **21/21**、
  其余 sidecar 六文件 **69/69**（跑法同上一批：`vendor/node` 临时 junction 到仓库外副本，
  跑完还原）。

## 🗑️ 重点：伴随插件批量退役的壳侧收口（专属命令与契约面同步裁撤）

> 配套 Node 侧（清单 39 → 28、回收机器、补丁面收窄）见
> [`dsh-desktop/CHANGELOG.md`](../dsh-desktop/CHANGELOG.md) 的 `[Unreleased]` 同名条目。

- **拆 6 条桥命令**：宠物窗四通道 `pet_window` / `pet_close` / `pet_move_to` /
  `pet_set_auto_open`（harness-pet）、`image_paste_save`（dsh-image-paste）、
  `file_revert`（dsh-client-file-changes）。四处同步：`lib.rs` 的
  `generate_handler!`（实测 46 → 40）、`crates/bridge/src/commands.rs` 的 `CHANNELS`
  （45 → 39）、`src/app/permissions/bridge.toml` 放行清单、`capabilities/default.json`。
- **拆专属实现**：`windows.rs` 的宠物窗分支（`build_pet_window` / `open_pet_window` /
  `PET_MODE_SCRIPT` / `PET_WATCHDOG_SCRIPT` 与最小化自动弹窗）、`commands/file.rs` 的
  粘贴图落盘与变更回滚、`lib.rs` 末段的拖放预处理实现（`DropPrecheck` /
  `precheck_drop_paths` / `drop_ext` / `drop_kind` / `route_drag_drop`——唯一消费方是
  已退役的 dsh-file-drop，原生 `DragDropEvent` 自此无接收方），及测试件
  `src/app/tests/file_drop.rs`。`drag_drop_enabled` 仍保持 tauri-utils 默认，注释就地说明。
- **`E_IMAGE_PASTE` 常量移除**：按 `contracts/error-codes.md` §6.1「只追加不复用」，
  码值在契约里保留占位、无生产方。
- **契约随迁（先改契约再改码，审计测试咬合）**：`bridge-api.md` §2 方法总表
  55 → 47 项（编号留断号，含 `pet-state` 与拖放转发两条事件面）；`ipc-commands.md`
  §2 通道表 45 → 39 条（溯源面仍是 main.js 提取的 43，注明 2026-10 批量裁撤移出 6 条）。
  `shim.rs` 的 `REQUIRED_SURFACES` 47 与 §2 逐一对齐，计数哨兵
  `assert_eq!(REQUIRED_SURFACES.len(), 47)` / `channel_count_matches_contract`（35 invoke
  + 4 send）同步下调——四数一致由 `contract_audit` 机器核，不是口头承诺。
- **垫片与防复活锚点**：`crates/bridge/dist/bridge-shim.js`（dist 即源，`include_str!`
  进二进制）两处 `window.__DSH_PET__` 分支删除（主窗判定 `:417`、拖放提示层 `:868`），
  只留 `__DSH_FLOAT__` 判据；`shim.rs` 的窗体作用域 marker 表去掉 `__DSH_PET__`，
  同时把它连同 `drop_hint` / `DROP_HINT_ID` 一起进 `retired_plugin_surfaces_absent`
  锚点表（现 13 项）——已退役的面若被重新注入，测试直接红。
- **Node 侧测试随迁**：`ta15-shim-mainwindow-interleave` 真值表去宠物窗态并补降级契约
  （只带 `__DSH_PET__` 的 main 窗按主窗处理）；`ta5-dom-behavior` 的浮窗拒收用例改为
  「撤销旗标即放行」（证明身份无锁存）；`ta4-shim-onevent-dual-form` 头注记录
  `pet-state` / 拖放转发两条事件下线，现存 5 类事件面由 `ta13-soak-bridge-shim` 守；
  `rv9-hotpath-smoke` 的拖放用例正判据改为「无复活面」反证。
- **验证**：`cargo test --workspace --target x86_64-pc-windows-gnu --no-fail-fast`
  （gnu 链，本机无 MSVC）→ 37 个测试二进制 / **713 passed / 0 failed / 4 ignored**，
  `CARGO_EXIT=0`；`sidecar/cli.test.js` 以系统 node 副本 **23/23**（本机 `vendor/node/node.exe`
  在仓库路径内，受机器级写入策略限制无法写 `%TEMP%` 沙箱 → EPERM，与本轮改动无关，
  已用探针单独取证）。README 的通道数（43 → 39）与两份契约表述对账随迁。

# DSH Desktop v0.6.5 - 2026-09-22

## 🚀 重点：0.6.5 正式版发布

- **内置会话迁移插件 `dsh-zcode-migrate`**：
  - 一键从本地 zcode 导入历史会话，自动建立工作区对应关系并转换原生 session 格式。
  - 修复严格模式工具调用 Schema（移除内部 boolean required，兼容主流大模型接口规范）。
- **知识中心与图谱记忆默认软禁用（按需启用）**：
  - 默认关闭 `dsh-cardian` 与 `graph-memory`，避免未经配置时自动创建卡片库文件与长期对话杂乱注入。
- **内核升级至 0.1.6-alpha.1**：
  - 同步最新内核能力与插件补丁体系。
- **便携版双轨发布**：
  - 全平台自动化流水线同时构建并发布包含自带 Node 运行时的完整版及超轻量 Lite 便携版。

# DSH Desktop v0.6.3 — 开发中

## 🛰 重点：外部用户日志（260908 三份）反哺的五项根治

> 取材：rizhi（0.5.5→0.6.2 升级崩溃环）、aoxuanheng（Gitee 单源卡死 +
> 假死 + 插件错配）、jntmh（0.4.1 双源全断卡死旧版）三份实机日志。

- **更新通道根治：Gitee 分片镜像 + 壳侧分片下载**（aoxuanheng/jntmh 类）。
  实爆链：win-x64 安装包 ~110MB 超 Gitee 100MB/附件限 → mirror-gitee 跳过
  上传（「回落 GitHub」）→ GitHub 不可达的国内用户 Gitee 源查无资产 →
  「已查 [\"Gitee\"]，均无 windows/x86_64 可用安装包」永久卡死。修三层：
  ① workflow mirror-gitee 对超限资产改按 `<原名>.part1/.part2/…` 分片
  镜像（每片 ≤80MiB、片号 1 起无补零、≤9 片；Verify 步改为分片套完整性
  校验：缺片/残片均拒发）；② 更新器（updater_client.rs）识别分片套装
  （`find_part_set`：base 过平台 rank + 片号连续），合成整资产并登记
  PartsPlan，下载链逐片顺序拼接后按 `<原名>.sha256` 边车整文件校验
  （哈希锚优先序：digest 缓存 → 同源分片边车 → 跨源 GitHub 边车；Gitee
  fail-closed 拒下载无锚链不变）；③ verify-update-sources.mjs 同步升级
  （分片覆盖/连续性/逐片 HEAD 汇总 == GitHub size 核对 + 自检 4 条）。
  Rust 新增 5 测（解析形态/套装命中/单源回落/直连优先/断片拒绝）。
- **单实例二次启动：唤起主窗 + 静默退出，不再 panic**（aoxuanheng 实爆：
  09-07 三次双击全在 panics.log 留「Failed to setup app: DSH Desktop 已
  在运行」，用户零可见反馈）。文件锁失败路径改为：写 `focus-request`
  请求文件（`<pid> <millis>`）→ `exit(0)`；首实例 1.5s 轮询发现即
  show/unminimize/set_focus 主窗后删文件（millis 去重；唤窗 panic 隔离；
  退出态停摆）——覆盖 tauri-plugin-single-instance 管道在首实例启动窗口期
  未就位的缝隙。shell-core 新增 3 测。
- **dsh CLI shim 写入降级**（rizhi 实爆：`写 shim 失败: 拒绝访问 (os error 5)`
  ——安装目录只读/杀软锁写）：安装根写失败（任一 io 错）自动降级
  `%LOCALAPPDATA%\DSH Desktop\bin`，PATH 追加目标随 shim 实际落点；新增
  降级目录形态与写入幂等 2 测。
- **内核假死取证**（aoxuanheng 实爆：×1..×7 反复重置后 kill -1，只有「端口
  通、HTTP 无响应」一条线索）：探活环每个假死 tick 采样内核进程 CPU 时间
  增量（OpenProcess+GetProcessTimes，Windows；非 Windows/WSL 模式标注缺席），
  日志定性「忙环形态（事件循环被同步长任务独占）」vs「阻塞/挂起形态」；
  健康 tick 复位基线。判死仍走回合感知阈值，取证仅定性。新增采样/换算 2 测。
- **回滚后重打补丁（升级崩溃环的崩溃环）**（rizhi 实爆：cardian 崩 → 回滚
  复活旧 node_modules（未打隔离补丁的旧 loader）→ float-window 缺包被旧
  loader re-throw 成整树 fatal → 崩溃环转恢复页）：sidecar 新增
  `patches-apply` 单步命令（与 boot 同款后端解析/集成装配，失败容忍），
  supervisor 回滚层接线 guard-restore → guard-repair → **patches-apply** →
  三次拉起——缺包容错交还给 loader 树级隔离，回滚不再被旧拷贝反咬。
  sidecar 新增幂等契约测。

### 同批加固（第二轮）

- **openclaw-bridge 设置注入缺失修复**（两份用户日志共有的
  `settings section unavailable (cannot get property "settings" without
  inject)` 根因）：内置 0.8.0 打包时 inject 数组遭截丢 `"settings"`
  （0.7.1 源码有）——设置页永久读不到/写不进 ClawBot 配置，只能靠环境
  变量。补回注入 + 两级 register 降级（旧格式存储解析不过时空 base 重试，
  热更链路恢复而非永久降级）；源码仓同步。
- **假死事故报告**：两处假死强杀点（阈值判定 / defer 封顶）落 incident
  （`zombie-restart` / `zombie-restart-deferred`），携 CPU 定性证据链
  （最近 6 tick 忙环/阻塞标签）与回合计数——用户反馈一份报告即携带完整
  定性依据，不再需要现场翻 desktop.log。
- **Gitee 分片随发 merge.bat**：超限资产分片镜像时同步生成并上传
  `<原名>.merge.bat`（CRLF+ASCII，copy /b 拼接 + certutil 哈希核对）——
  GitHub/Gitee 双源都不通的老壳用户（0.4.x 实爆形态）纯手动路径也能
  自证完整性。更新器 BadManifest 错误文案附手动下载指引（含 Gitee
  Releases 地址与 merge.bat 用法）。
- **旧产品残留检测**：sidecar boot 检测 DSH_HOME 指向改名前 Deepseek
  Harness X 目录时告警（双装共存导致会话/插件在两套 home 间漂移的实爆
  形态），只告警不自动迁移。
- **定期重检更新**：启动 15s 一次改为 6h 循环重检（分段睡眠 ≤6s 退出
  响应；emit panic 隔离；退出态停摆）——常年挂机用户当天即被新版敲门。

## 🐛 重点：思考行折叠态空白（contain:size 回归）

- **症状**：「思考」行在折叠状态显示为一条空白文本框（标题与首行摘要不可见），展开后正常。
- **根因**：dsh-client-ui-chat「思考」行折叠态 CSS 用了 `contain:size layout`——size
  containment 让浏览器把元素宽度按「内容为空」计算；与第三方主题（如 maid-atelier）
  给助手消息内容区加的 `align-self:flex-start`（宽度随内容收缩）叠加后，折叠行宽度
  被计算成 0px，只剩一条 24px 高的空白条。
- **修法**：新增 boot 补丁 `reasoning-row-collapse-width`（order 400，靶
  `dsh-client-ui-chat/lib/client.js`）：去掉清空宽度的 size containment、保留 layout
  containment，显式 height 继续锁折叠高度——无主题用户零可感知差异。临时探测服务
  DOM 实测：折叠行宽 0px → 614.8px、「思考」标题与首行摘要恢复可见。
- **兼容性**：锚点含 CSS modules 哈希类（`.t2QtNG_root`）——靶是 compat-pin 锁版的
  vendored 固定字节，哈希即稳定锚；全文件唯一出现（探针实测）。
- **补丁注册表 58→59**（file spec，cli:false）；ta3 boot 链 / ta6 矩阵·审计·契约
  计数基线同步；新增单测 8 用例（pristine 唯一性 / changed·幂等 / 锚变异失配安全 /
  产物注释配对与语法 / dev 树收口）。

## 🐛 重点 2：跨版本 session 日志未知事件把老对话整个判死

- **症状**：更新/降级版本后打开老会话报「历史加载失败: … contains event type
  \"slice/digest\" (seq 387) unknown to this harness … refusing to interpret the log」——
  一条新版 harness 写入的事件让整个会话拒绝加载。
- **根因**：dsh-session-persistence 的 `assertEventsSupported` 对「未知且未标
  ignorable」的事件 fail-closed（上游防误读损坏日志的有意设计）——但历史会话
  以读为主，一条未来事件就连坐整个会话打不开，代价过重。
- **修法**：新增 boot 补丁 `session-unknown-event-tolerance`（order 401，靶
  `dsh-session-persistence/lib/index.js`）：整方法替换为「收集未知事件 + 跳过 +
  `[dsh-unknown-event-tolerance]` 前缀一次性告警（列类型@seq，前 5 条），诚实说明
  若新版写入了语义事件渲染可能有缺口」；`assertVersion` 的格式版本拒绝仍
  fail-closed（真正不兼容的日志照旧拒载）。跳过在每次读取时一致发生，重建语义自洽。
- **行为验证（vm 实跑产物方法体）**：未知事件被跳过并告警（slice/digest@387 在列）、
  ignorable/已知类型正常放行、全部已知时零告警。**补丁注册表 59→60**；计数基线
  同步（ta3 / ta6 全家 / file transform 42→43）；新增单测 10 用例。

## 🎨 重点 3：深色 UI 颜色治理（第一批）

- **全盘审计**：以内核权威色板（`--dsw-alias-*` 语义别名 + `--dsw-static-*` 色阶，
  413 个变量）为基准，扫描全部配套插件的硬编码颜色面（hex/rgba vs var 使用比），
  产出 227 条嫌疑规则清单并逐类甄别。
- **会话地图（dsh-synapse）深色适配修复（最大不协调源）**：上游 dark 样式挂在
  `[data-theme="dark"]` 属性上，而内核深色标志是 `body[data-ds-dark-theme]`——
  属性从未被设置，深色宿主下画布恒浅色渲染（大白块）。现以主题桥镜像属性并
  跟随切换，上游全部 dark 规则（约 60 条）真正生效。
- **会话管理（dsh-session-manager）**：「删除」类危险按钮的红改为主题错误色
  `var(--dsw-alias-state-error-primary)`，与全局按钮体系对齐（原硬编码 #c43f50
  在深浅主题下均为同一色调）。
- **甄别结论（不动的部分）**：各插件 `var(--dsw-alias-*, #fallback)` 形态为正确
  写法（深色由内核自动切换），不计入问题；`dsh-mini` 的 gui/ 为手机端快照页面，
  与桌面主题无关；宠物浮窗（harness-pet）浅色自成一体、终端 ANSI c30 色板与
  quest 模式 iframe 主题注入三项列入后续批次。

## 🎨 重点 4：失效 CSS 变量引用治理（深色「文字看不见」的真根因）

- **根因**：多个插件引用了内核**不存在**的变量名（凭记忆写的幻觉别名，如
  `state-info-*`/`state-warning-*`/`bg-elevated`/`bg-page`/`fill-*`/`stroke-*`/
  `border-secondary` 等共 29 种）——CSS `var()` 查不到定义时**静默走 fallback**，
  而 fallback 多为浅色值 → 深色下文字/控件不可见或刺眼，且深浅切换完全失效。
- **修法**：以内核 78 个 `--dsw-alias-*` 语义别名清单为准，把 33 种幻觉名批量
  正名（94 处 / 13 文件）：信息蓝→`state-business-primary`、警告琥珀→`state-warn-*`、
  强调→`brand-primary`、三级填充→`interactive-bg-hover`、描边/分隔→`border-l2`、
  浮层→`bg-layer-2`、反白字→`label-primary-inverted` 等——修复后全部跟随主题
  深浅自动切换。剩余 24 种失效名为插件自有变量（设计内 fallback）、运行时注入
  变量（JS setProperty）或深度分叉包内部变量（better-sidebar 系），列入后续
  批次单独处理。
- **佐证**：治理前后双源审计（内核定义 413 项 ∪ 各插件自定义 vs 全部 var() 引用），
  全部改动文件语法核验零失败。

## 🔍 重点 5：远程控制（手机连接）功能全面检修

- **体检方式**：新增 LAN 网关端到端集成测试（11 用例，起真实 0.0.0.0 网关 +
  loopback 上游桩 + 模拟手机来源）——此前该链路仅有纯函数单测，鉴权/反代/
  GUI 静态/WS 下推的完整链路零覆盖。
- **修复 1（安全）**：网关 RPC 面（`/api/gateway/config`、`/api/gateway/token/reset`）
  缺少 loopback-only 约束——已配对的手机可以改网关配置（端口/上传限额/公网
  模式）甚至轮换 LAN 钥匙，与主端口同一操作的 loopback-only 口径不一致。已
  对齐：非本机直连来源一律 403（e2e 断言覆盖）。
- **修复 2（深色）**：dsh-mini 桌面设置浮层的 4 处幻觉变量名（`accent-primary`、
  `line`）正名为 `brand-primary` / `border-l2`（第三案失效变量治理的一部分）。
- **体检通过项（未发现问题，记录在案）**：token 恒时比对（防侧信道）、日志
  token 掩码、`body[data-ds-dark-theme]` token 体系、publicMode 外网拦截（含
  同机隧道 Host 头识破）、路径穿越防护、RPC 信封错误结构、SSE/WS 下推协议
  对齐官方 api-proxy、网关监听失败降级（EADDRINUSE 不外发 URL）。
- **验证**：网关 e2e 11/11 绿（含 LAN 来源 token 换会话、反代盖章头、上游 401
  透传、config 改动 403、WS 基线帧）；既有 dsh-mini 单测 15/15 绿。

## 🐧 重点 6：dsh 命令暴露——终端直接安装插件/skill

- **什么变了**：DSH 启动自检会在安装根写入 `dsh.cmd`（指向 vendored node +
  内核 CLI，免系统环境依赖），并把安装根**幂等追加到用户 PATH**（保留未展开
  变量形态）。之后在任何终端：

  ```
  dsh plugin --profile web add <package>   # 安装插件
  dsh profile list                          # profile 管理
  dsh dump-config                           # 导出配置诊断
  ```

- **幂等**：shim 内容一致不重写、PATH 已含安装根不重复追加；失败仅日志告警
  不阻断启动；开发态（debug 构建）不写入，避免污染开发机。
- **验证**：cargo check 通过；`shim_content_shape` 单测覆盖 shim 形态
  （vendored node 路径/参数透传/引号成对）。
- 该能力同时打通 skill/插件的手动安装链路（issue #180 的根解之一）。

## 🍎 重点 7：macOS ⋯ 悬浮球两修（图标遮挡 + 菜单错位）

- **遮挡侧边栏（无可视入口）**：mac 原生标题栏形态下 ⋯ 悬浮球固定在
  `top:10 right:10`、z-index 顶格——正好叠在内核 web UI 右上角的侧边栏开关
  等图标上，点击被球截胡。**球挪到右下角**（`bottom:14 right:14`，常见悬浮
  球位），web UI 顶栏图标恢复可点。
- **菜单内容「跨屏幕」观感**：球形态下面板仍按条形态的 `top` 定位——面板
  与球分离两处，观感即「菜单内容跑到别处」。**面板改为锚球向上展开**
  （`bottom:52px` 对齐球），并加视口兜底（`max-width/max-height + 滚动`），
  任何窗口尺寸下面板都完整落在窗口内。
- 条形态（Windows 全宽条）的菜单定位不受影响（覆盖规则只挂在球下）。
- **验证**：bridge-shim.js 语法核验过；ta13 shim 完整性 soak 测试 1/1 绿；
  shim.rs 形态断言锚（injectMenuBall/BALL_ID 等）全部保留。
- 若多屏缩放切换后仍有 fixed 层错位（WKWebView 合成层怪癖），请截屏反馈——
  那条线需要换原生窗口菜单方案（已备案）。

## 📚 重点 8：知识中心打开时开始新对话 → 面板自动收起

- **此前**：知识中心面板展开时点「新对话」，新会话已创建但被铺开的面板盖住，
  需要手动再关一次面板。
- **现在**：知识中心订阅会话列表（`sessions.list` 的 current 变化，与侧边栏
  插件同一订阅面）——**开始新对话或切换会话时面板自动收起**，新对话即刻可见；
  面板内主动操作不受影响。
- 会话服务不可达时静默降级（面板手动关闭仍可用）。

## 📝 重点 9：侧边栏编辑器「按变更查看 diff」

- **什么变了**：右侧编辑器打开被 agent 改过的文件时，工具条出现「≡ 变更历史」
  钮（紧邻已有的 ± diff 高亮开关）——展开后**按变更倒序列出每一次改动**：
  组头为 `#序号 · 操作徽标 · 时间 · +N −M` 统计，展开即该次改动的 diff 行，
  行首提示符 `+`（绿，新增）/ `−`（红，删除）/ `±`（黄，成对修改）/ 空白（上下文），
  行背景按类型着色（全部走 DSH 色令牌，深浅主题跟随）。
- **数据零新链**：与「文件」视图同一官方投影（会话日志持久化的 tool/result
  meta.diffs），store 仅增量暴露 `queryFileChanges(sessionId, path)` 查询；
  diff 引擎与「文件」视图同源（splitLines/diffRows/diffStats 同仓复制，语义一致）。
- **验证**：新增单测 6 用例（三分类/成对 mod/空串边界/统计折算/接线形态）全绿；
  better-sidebar 既有 editor/chunk 测试 42/42 无回归。

## 🗑️ 重点 10：知识中心（cardian）内置卸载

- **什么变了**：`dsh-cardian`（知识中心）不再随包分发——同步链不再安装，
  已安装实例升级后自动移除其目录与 patch 行；
- **数据不受影响**：知识库（Obsidian vault）与记忆数据都在用户目录，与插件
  生命周期解耦；需要恢复时从 git 历史（本仓库 `assets/plugins/dsh-cardian`）
  或上游（myYangyunfan/dsh_cardian）重装即可；
- **同期对 cardian 的其它投入**（会话联动收起、深色适配）随源码一并归档。

## 🔁 重点 11：托盘「一键重启」修复（安装版点了只退出）

- **根因**：`AppHandle::restart()` 的时序是「spawn 新实例 → 本进程 exit」——
  旧进程存活期间，**single-instance 插件把 spawn 出的新实例判为重复启动直接
  退出** → 净效果只剩退出（安装版用户实测；主程序运行检测只查主 exe，
  查不到内核 node 子进程的残留锁是另一个独立问题，已在安装器侧清理）。
- **修复**：托盘重启改为**游离 cmd 进程延迟 2 秒拉起**（`CREATE_NO_WINDOW`
  防黑窗）——旧实例先退出、单实例锁释放后新实例才启动；EXITING 闸门与
  内核树 shutdown 顺序不变。
- **v2 勘误（beta.2 实测）**：cmd 复合命令作为单一参数时，Rust 的 MSVCRT
  转义会把 `start ""` 的引号写成 cmd 不认识的形态，路径被引号残渣污染
  （实测弹「Windows 找不到文件」）。改为**原子 args**（每个 token 独立
  传参，空标题以裸 `""` 到达 cmd，exe 由 Rust 按需加引号）——零转义残留；
  形态测试同步加防回退锚（复合串标志物禁现）。
- **验证**：restart 形态测试更新为新契约（延迟拉起 + exit(0) + 禁止回退
  `app.restart()`），Rust 全量 550 测试通过。

## 🌉 重点 12：WinInet 系统代理桥接（「只开系统代理」开箱即用）

- **背景**：国内个人用户最常见形态是只开 Windows「系统代理」（WinInet，
  注册表）——它对 Node 完全不可见，且父环境无 `HTTPS_PROXY` 等变量时，
  beta2 的内核白名单透传也无从透传 → 内核直连 googleapis 等被墙域必超时
  （2026-09-08 内置 node 四组对照实测实锤：仅 `HTTPS_PROXY` 不生效，
  `HTTPS_PROXY`+`NODE_USE_ENV_PROXY=1` 组合才通）。
- **修复**：壳 spawn 内核前探测 WinInet 系统代理（`ProxyEnable`/
  `ProxyServer`，支持单地址与分协议两种形态），仅在用户环境**缺失**代理
  变量时注入 `HTTPS_PROXY`/`HTTP_PROXY`（用户显式配置优先）、
  `NO_PROXY=localhost,127.0.0.1,::1`（本机回环不进代理）与
  `NODE_USE_ENV_PROXY=1`（Node 24 全局 fetch 走环境变量代理）；
  注入动作落 `desktop.log` 可查。非 Windows 不生效。
- **验证**：解析三形态 + 用户变量优先级 + 注入在位形态锚点测试；
  Rust 全量 551 测试通过。

## 🔧 重点 13：工具名点号形态归一化（千问套餐 unknown tool 修复）+ v1 勘误

- **现象**：千问模型按说明文档的点号形态调用插件工具（`cardian.memory_get`），
  注册名实为下划线（`cardian_memory_get`）→ `unknown tool` 报错；
- **修复（host 解析层 v2 兜底，所有插件受益）**：`resolveExecution` 首查 miss
  且名字含点号时，按「`.→_` / `_→-`」形态重试；与 v1（`¬` 噪音形态）独立
  共存，对已分发实例可升级补装；
- **v1 勘误**：单测运行行为实测发现 v1 注入块对 `const tool` 赋值必抛
  `Assignment to constant variable`（即 v1 从未真正生效）——补丁同步把锚行
  `const` → `let`，重试赋值、`collapses` 检查与返回语义原样成立；
- **验证**：新增单测（双注入/升级/幂等 + vm 真执行：点号命中、¬ 命中、
  正常名零开销、真不存在仍抛错）6/6 通过。

## 🧾 重点 14：cardian 工具 schema 修复（Vertex/Gemini 400）

- **现象**：Gemini/Vertex 全量工具请求 400：`value at properties.ref must be
  a list`——cardian 工具的参数 schema 在**属性定义内部**写了 `required: true`
  （非法 JSON Schema；`required` 只能是对象级的字符串数组），完整 schema
  直传给 Gemini 时被其严格校验拒绝（内核 4xx dump 实锤 128 处内嵌布尔）。
- **修复**：cardian 的 `str` 参数工厂与 `data` 属性定义剥除内嵌
  `required: true`——必填语义已由对象级 `required: ["ref", ...]` 数组表达，
  模型侧行为不变；
- **澄清**：裸属性映射形态（`parameters: { uuid: { required: true } }`，
  better-sidebar/super-injector 惯例）由内核规范化器提升为数组，合法无需改。
- **诊断路径**：内核 LLM 4xx dump（`~/.dsh/llm-4xx-dump.log`）直接定位病灶
  schema 片段。

## 🧭 重点 15：目录栏推挤式布局适配 + 对话节点导航条移除

- **现象**：打开资源管理器目录栏时，右缘的官方消息导航条消失——官方在
  对话区宽度不足时会**响应式隐藏**它（非遮挡），单纯挪动面板位置无效；
- **修复（推挤式适配）**：目录栏打开时，官方 AppFrame 真实收缩让出面板
  宽度（`--dsh-official-push` 变量实时联动面板开合与拖拽宽度）——对话区、
  消息导航条整体左移，与目录栏**并排显示**；面板收起时布局完全还原；
- **@vlln/dsh-navbar 移除**：社区「对话节点导航条」与官方消息导航条功能
  重复且悬浮层互相干扰，按用户要求移除（dev 源保留，恢复只需回加清单）。

# DSH Desktop v0.6.2 — 全平台

> 本版本两条主线：① 单项根治「多模态模型说我发不了图片」——设置页模型卡新增
> 逐行「支持图片输入」勾选（boot 链运行时补丁 `model-image-input`，补丁注册表
> 57→58）；② 内核 composer（输入区）换代漂移整族修复——Lexical contenteditable
> 取代旧 textarea/草稿坐标后，9 个依赖旧 DOM/props 契约的配套插件静默失效，
> 全部迁移到新契约并新增契约新鲜度守卫；顺带根治 sync CLI 把本机残留依赖树
> 整树分发导致的同步卡死。

## 🐛 重点：多模态模型发图被拒（MODEL_DOES_NOT_SUPPORT_IMAGES）

- **根因**：靶包 `dsh-client-ui-settings-models` 的模型编辑区只暴露 contextWindow /
  maxTokens 两格，**没有任何模态控件** → `llm-pi-ai.providers.<route>.models[]` 里
  永远不写 `input` → pi-ai 解析 `declaredInput(entry.input) ?? base?.input ??
  [...request.defaultInput]` 恒回落 `DEFAULT_INPUT = ["text"]`，并以「已声明」形态
  回报 `inputModalities`。两道连锁：① 会话控制器门槛直接抛
  `MODEL_DOES_NOT_SUPPORT_IMAGES`（UI 文案「当前模型不支持图片」）；② 即便绕过，
  `dsh-llm` 的 `projectImagesForTextModel` 会把图片替换成文字占位，模型遂答
  「我看不到图」。上游的保守默认是有意设计，不能放宽全局 defaultInput——那会让
  真正的纯文本模型收到图片并吃 4xx。
- **修法**：新增 root 补丁 `model-image-input`（order 248，靶
  `dsh-client-ui-settings-models/lib/client.js`），在模型卡 grid 追加第三格 checkbox：
  勾选写显式 `input: ["text", "image"]`、取消写显式 `input: ["text"]`（刻意不删键，
  避免「继承上游声明」的语义歧义）。写回链路零改动——pathOps 是通用 key 级 diff、
  整组 models 一次 set，不裁未知字段。顺带修 `adopt()`：该字段白名单原本把端点在
  「获取模型」里自报的模态静默丢弃，现保留 image，从目录挑选即自动勾上。
- **为什么只有「图片」没有「视频」**：pi-ai 的 `MODALITIES` 枚举仅 `text` / `image`，
  写 `video` 会被 zod 校验直接拒，故不提供视频勾选（避免做出一个存不上的开关）。
- **兜底路径**：`dsh-vision` 插件在网关侧把图片转述为文字，适合「不想逐个勾选」或
  该模型确实不支持视觉输入的场景。

## 🐛 重点 2：composer 换代漂移整族修复（9 插件静默失效）

- **根因**：内核输入区从 textarea/草稿坐标换代为 Lexical contenteditable，且槽位
  props 面收敛为只下发 hooks（useSession/useInput/useChat）——此前一批插件读取的
  `props.session` / `props.input` 快照恒为 undefined、textarea 原型 setter 打不中
  节点，全部静默失效（无报错、功能直接消失）。同一根因在 9 个插件上各炸各的，
  本版本全部迁移到新契约（每处均对修复前 HEAD 做交叉验证，证明确有捕获力）：
- `dsh-message-rewind`「编辑并回退」：useChat 优先 + useSession 旧形状回退，
  两个 hook 无条件调用保 hook 顺序（修复前只能弹 message context unavailable）；
- `dsh-input-history`：同族迁移（useChat/useInput）；
- `dsh-file-drop`：useInput 镜像 + contenteditable 注入 + 草稿坐标系重锚；
- `dsh-image-paste`：textarea 原型 setter 打在 contenteditable 上、降级通道静默
  死 → 改注入路径；
- `dsh-navbar`：行枚举改锚 `[data-chat-flow-kind]`（保留旧属性优先）；
- `dsh-conversation-tweaks`：摘掉 4 个哈希类，全改属性契约；
- `dsh-input-fold`：收起按钮宿主垫 userRow 词元（内核侧新增 2 条用例）；
- `dsh-offpeak`：高峰拦截两代修复（输入面/读草稿/清草稿三助手）；
- `dsh-vision`：件引用覆盖用户草稿（input 快照不再下发）修复。

## 🐛 重点 3：sync CLI 把本机残留依赖树整树分发（同步卡死数分钟）

- **根因**：`syncCompanionFiles` 的同步子目录清单含 node_modules——dev 树上插件
  目录里 pnpm/npm install 留下的 gitignored 残留（如 dsh-better-sidebar 的 1.3 万
  文件 junction 巨树）会被整树拷进目标 profile：单次同步烧数分钟，配套插件同步
  与 WSL/Linux 侧 CLI 全部受害。与打包侧 stage-payload 的残留剔除同族缺陷，
  当时只守了打包面、同步面漏防。
- **修法**：判据改声明式——配套插件唯一数据源新增 `shipsNodeModules` 标志，仅
  git 跟踪的正件依赖树（dsh-hub / graph-memory / billion-context-dsh）随同步
  分发，其余插件源里的 node_modules 一律视为本机残留。git 探针方案被否决并记录：
  收口环境下 git 探测 ENOENT 会让判据静默回退「宁同步」，防线形同虚设——
  环境依赖探针不可靠，用声明式标志。

## ✅ 验证

- 新增单测 `unit-patch-model-image-input.test.js`（13 用例）：pristine 夹具锚点唯一性 /
  changed→already 幂等 / UI 双锚点半失配不落半成品 / 半补丁补全 / locale 末行尾逗号
  事故回归位 / `imageInputOf` 与 `adopt()` 真值表（含字符串与数字脏值不致误判或抛错）/
  dry-run 零落盘。
- TA6 基线矩阵、TA3 boot 链（applyAll 总量）、TA6 回滚审计（root 应用器数 16→17）
  计数同步至 58；dev 树落盘 changed=1、二次幂等 changed=0、产物 `node --check` 通过。
- composer 漂移族：契约新鲜度守卫 8/8 绿（对 HEAD 交叉验证红 5 处，证明有捕获力）；
  槽位 props 契约对账守卫（含夹具自证）、「编辑并回退」端到端实测（分叉子会话、
  前缀完整、重发编辑件语义正确）。
- sync CLI 残留防线：配套插件同步 5/5 绿（每用例 5 分钟超时 → 约 7 秒）；companion
  族 33/33；修复前红片组合并发复验 65/65；两条反向契约用例锁新语义。
- 工程侧：测试套件卡死根治（属性行变换用例 56 分钟→17 秒，体内自计预算替代对
  同步函数无效的 `{timeout}` 选项）；8 枚历史退役补丁函数逐枚定性并规范【休眠】
  标注，新增守卫钉住「写了但永远跑不到」的死补丁类。

# DSH Desktop v0.6.1 — 全平台

> 本版本聚焦「历史对话完整回溯」这一核心能力的两项主诉根治，均为 boot 链运行时
> 补丁（runtime-patch，补丁注册表 56→57），不改装配语义 / 协议热路径 / 去重逻辑。

## 🐛 重点 1：历史对话完整回溯（BUG1，A 档三补丁同链叠加）

- **h1 分页容量 50→200**（`history-page-size`）：客户端首屏 open 与向上翻页 loadOlder 的
  每页条数放大至 200，服务端 `DEFAULT_MAX_MESSAGES` 同步 200（仅校验正整数、无上限夹取，
  故请求 200 即得 200 条）。直击「历史仅加载约三分之一 / 到顶仍不全」的容量瓶颈。
- **h3 journal 断头续读**（`journal-prepend-continuity`）：删除 gateway `RemoteJournalStream.prepend()`
  遇不连续历史页即置 `hasMore:false` 并 throw 的锁死分支，改走正常续读，历史可持续向更早处翻页。
- **h2 到顶自动翻页**（`chat-scroll-autoload-older`）：向 ChatView 消息流列顶部注入 IntersectionObserver
  哨兵，滑动到聊天顶部即复用现有 loadOlder 自动翻页，不再需手动点「加载更早」。
- 三者同处一条 boot 链叠加生效：h1/h3 打通「取回更早历史」的数据通路，h2 让到顶即触发翻页，
  把「进度条到头但早期对话未真正加载」的体验缺口一并补齐。

## 🐛 重点 2：会话装配「可观测化 + 自愈」（BUG2 吞消息）

- 新增 `conversation-assembly-resilience`（order 390，靶 `dsh-client-ui-conversation`
  `BoundConversation.accept`）：装配器对 dup-start / non-appended / update-before-start 一律 throw，
  抛错冒泡到 client-store `notifySubscribers` 被 console.error 静默吞 → 快照不再前进，事件已在
  durable journal（后台有轨迹）界面却不渲染。
- **自愈**：接住增量装配（prepend / append）或整体 replace 抛出的异常，改从 durable 的完整连续
  窗口 `window.entries`（权威真相）安全重建——瞬时竞态（某条消息的起始项稍后随翻页补齐）一次
  重建即恢复、节点重新出现。
- **可观测**：若连重建都无法装配，不再静默，输出带固定前缀 `[dsh-assembly-resilience]`、按错误
  内容去重一次的 console.error，并保持 feed 存活（不递归、不卡死）。对话拆分 / 多版本迭代 +
  历史窗口不全时最易命中，本补丁为该场景提供韧性防线。

## ✅ 验证

- TA6 元测试（契约三态 / 回滚审计 / registry 不变量 / 基线矩阵）与 TA3 boot 链断言同步更新至
  57 项；端到端 applyAll 三副本（runtime-local）落盘 changed=3 → 二遍幂等 changed=0、产物 node --check 通过。

# DSH Desktop v0.6.0 — 全平台

> 本版本是 **0.5.7 之后的首个正式版本（GA）**：vendored 内核 alpha.1→alpha.5 全量
> 更替（兼容层 M1/M2 收官）、dsh-cardian 知识中心插件内置 + 工具名净化补丁落地、
> 第三方供应商模型消失根治、跨内核覆盖安装 boot 失败自愈、macOS 原生窗口按钮、
> safe-boot 补 import 形态识别。详细根因链见
> [docs/release-notes/v0.6.0.md](docs/release-notes/v0.6.0.md)。

## ⚠️ 重点 1：兼容层 M1/M2 收官——vendored 内核 alpha.1→alpha.5 全量更替

- kernel-pin 清单 + fail-closed 校验器（`scripts/compat/validate-pin.js`）：boot 链
  新增 `compat-pin` 步，壳/内核版本不匹配直接 boot FAIL（替代静默带病启动）
- patch-surface 快照机制：51 处运行时补丁的目标文件/锚点全量登记，内核升级时
  增量复核锚点漂移（alpha.3 收口实测 6 处漂移全部重靶、零遗留）
- vendored 内核 0.1.2-alpha.1 → 0.1.2-alpha.4 逐级激活：红区/黄区逐项重靶、
  search-rail 原生化退役（补丁 51→50）、8 插件 settings 新契约迁移、CI pin/surface
  双校验门禁
- **alpha.4 → alpha.5 收口**：官方 tag `dsh-v0.1.2-alpha.5` 源码构建（清理 alpha.1
  遗留 4 个孤儿包目录后成功），242 tarball 整体替换 vendor；kernel-pin/install-kernel/
  generate-kernel-lock 的 KERNEL_VERSION + package.json 243 处全量 bump、lock 重算
  integrity；patch-deps 重施 50 补丁写入 61 / 失配 0 / 降级 0 / 告警 0，patch-surface
  重快照 verify 无漂移

## ⚠️ 重点 2：第三方供应商模型消失根治（boot 链自愈）

- llm-pi-ai 的 `apply()` 对 providers 做全量校验，一家供应商条目非法 → 整个插件
  启动失败 → 全部第三方模型消失。新增 boot 链自愈步（`pi-ai-settings-heal.js`）：
  非法供应商条目自动降级为禁用注记并写回合法配置，官方模型与其余第三方供应商
  全部恢复

## ⚠️ 重点 3：safe-boot 补 import 形态识别（5.4→5.6 反复弹错缺口）

- `parseFailedLoaderIds` 此前只认 `failed to apply loader entry` 形态；内核 alpha.x
  模块表严格化后的 `failed to import loader entry … missed the module table`（如
  旧版 @linxin666/dsh-desktop-launcher 依赖已移除的 @dsh-client-runtime）从未触发
  自动禁用 → 用户每次启动都被同一坏插件弹错。补齐 `(?:apply|import)` 两期形态，
  import 失败同样进入 overlay 自动禁用闭环

## ⚠️ 重点 4：跨内核「覆盖安装」boot 失败根治（vendor 陈旧内核 tarball 自愈）

- **现象**：跨内核版本覆盖安装后 app 起不来（恢复页），`desktop.log` 铁证
  `compat-pin FAIL: kernel-pin 与 vendored 内核不一致` → `sidecar-boot FAIL`。
- **根因**：NSIS 覆盖安装只做「增/覆盖」不做「删」——旧 `vendor/dsh-kernel` 里的
  上一版内核 tarball 不被清除，与新版叠加成版本混装；compat-pin 按文件名含
  `packageVersion` 判定，任何非 pin 版本 tgz 即 fail-closed 拒启（发布包本身干净，
  仅覆盖安装态触发，每次内核升版覆盖安装都会复发）。
- **根治**：新增 `scripts/lib/vendor-kernel-heal.js`，在 boot 链 repair 步（先于
  compat-pin）把非 pin 版本 tarball 移出到 `vendor/_dsh-stale-kernel-quarantine/`
  sibling 隔离目录（非破坏、可回退、幂等、全容忍不阻断；无匹配版本时绝不剪），
  覆盖安装后首 boot 即自愈无需重装；新增 5 项单测。连带补 `stage-payload.sh` 与
  CI 五平台 stage 清单遗漏的 `vendor/dsh-kernel` 全量镜像。

## 🧩 dsh-cardian 知识中心插件内置

- RepoWiki / 知识卡片 / 记忆三合一，全部落地本地 Obsidian 仓库（cardian-vault），
  兼容层适配内核（92/92 测试通过）
- **工具名净化补丁首次真正落地（双前缀 bug）**：`DS_LLM_DEEPSEEK_PKG_REL` 曾误含
  `@deepseek-ai` 段与 `mkAi()` 自带 scope 叠加成双前缀 → sanitize/device-auth 两块
  补丁 0 命中；收口为不含 scope 后运行时 `dsh-llm-deepseek/lib/index.js` 实证含 2 个
  dsh-desktop 标记，cardian `ds.*` 工具名含非法字符 `.` 触发 400 的顽疾根治

## 🪟 macOS 原生窗口按钮（红绿灯 + 全屏绿钮）

- 主窗 decorations 平台门扩为 `any(linux, macos)`：mac 用户拿回原生关闭/全屏按钮；
  Windows 维持自绘控制条；mac/Linux 下 bridge-shim 降级为右上 ⋯ 菜单悬浮钮
  （保住更新检查/通知开关/退出等功能面，防双份标题栏破坏布局）

## 🎨 其它

- 侧边栏编辑器三特性：括号配对高亮 + 缩进折叠 gutter + 查找替换面板；右侧面板
  宽度上限为中央会话列保留 280px（根治拖宽盖满整页）
- 壳层稳定性三修 + ACP 托管切为自检 + 配置导出（Zed 等外部编辑器接入）
- dsh-openclaw-bridge 0.7.1：alpha.4 settings 新契约迁移
- 内置 dsh-cardian 0.13.0；侧边栏存量测试漂移修复（boot 六步契约 ×3 + WSL
  presets 路径）

# DSH Desktop v0.5.7 — 全平台

> 本版本是 **0.5.6 之后的修复 + 功能恢复版本**：删除/归档对话功能回归（含必炸根因
> 修复）、侧边栏交互全面 VSCode 化、spawn 环境净化根治外部注入崩溃环、内置 8 个
> 社区预设（署名齐全）。详细根因链见 [docs/release-notes/v0.5.7.md](docs/release-notes/v0.5.7.md)。

## ⚠️ 重点 1：删除/归档对话功能回归（v0.5.6 退役功能的重生）

- 宿主 RPC 重靶到 api-workspace-controller / api-remotes / session / workspace /
  client-ui-workspace（7 锚点全命中、增量幂等，存量副本启动自动拿修复）
- 「点击删除无任何反应」根因修复：cordis `static inject` 缺 `agents` 等服务声明 →
  `without inject` 抛错 → commandError → alert 在 GUI 子系统 stderr 蒸发。配套把
  `page_error` 双写 desktop.log，诊断盲区根治

## ⚠️ 重点 2：spawn 环境净化根治（NODE_OPTIONS 泄漏崩溃环）

- 全部执行 DSH JS 的 node spawn 走 `sanitized_node_command`（env_clear + 白名单 +
  TMPDIR/USER/LOGNAME/SHELL/TERM/DSH 变量），覆盖 9 处 spawn 点；balance 显式回传
  代理变量。根治外部环境（WorkBuddy 的 safe-delete shim）注入内核 → boot 崩溃环
- 顺带根治 sidecar 回落真实 APPDATA 误写 `safe-boot.overlay.yml` 禁用健康插件的事故链

## 🎨 侧边栏（dsh-better-sidebar）与插件

- 文件树点击语义对齐 VSCode（左键分栏预览 / 右键「预览」全预览区）
- 聊天流文件名点击统一进侧边栏预览（实锤旧拦截器在新内核从未生效）
- 修复并排布局回归（预览区被树挤到 0）
- 插件管理新增「无效条目体检 + 一键清理」；settings-models 半补丁幂等修复；
  识图 apiKey 占位提示；冒烟脚本单实例前置守卫

## 📦 内置 8 个社区预设（署名齐全）

router-standard（flash）/ anchored-standard 系（pro）/ v4-flash-godmode-opencode-go
（OpenCode Go · flash）/ warmupbetter 系（OpenCode Go · pro）。逐上游核对结论与许可
注记当时记录在 `dsh-desktop/docs/agent-presets.md`（该文档与随包预设子系统已随 v1.0.0
纯净线一并删除，全文见 git 历史）。

# DSH Desktop v0.5.6 — Tauri 2

> 本版本是 **0.5.5 之后的大版本**：内核升级 + 全模型适配根治 + 大量体验优化。
> 修复了此前最顽固的「发送对话后 400/413 上下文超限」系列问题（真实根因是工具定义
> 校验，与上下文长度无关）。

## ⚠️ 重点 1：内核升级到 0.1.2-alpha.1（GitHub 源码构建）

内核家族从 `0.1.1-rc.2` 平移到 `0.1.2-alpha.1`（上游 **1079 个提交**的架构重构，包拆分/
新增/删除）。本版本把桌面壳的 56 个运行时补丁全部重靶到新内核，并做了：

- **退役 12 个已被新内核原生实现的补丁**（prompt 暴露 / 图片发送 / vision 开关 /
  api-gateway 指引 / skill 汉化 / 会话管理 / 历史加载 / code preset 等）——壳更薄、更快
- **离线化部署**：内核以 241 个 tarball 随包分发，`npm ci` 离线可装，不再依赖 npm 发布节奏
- **插件去重**：退役 `dsh-session-manager` / `dsh-float-window`（新内核已原生覆盖或被移除），
  老用户升级自动清理残留（不再报 `slot not declared` / `Failed to load plugins`）
- **瘦身**：安装包从 ~253MB 降到 **~97MB**（排除 Codex/Claude 原生 CLI 二进制，懒加载无影响）

## ⚠️ 重点 2：所有模型适配根治（DeepSeek / 网关 / GLM / Qwen / Kimi）

**背景**：此前「发送对话 → 长期思考 → 本轮运行失败 400/413 上下文超限」被多次误判为
上下文超限，实际是**工具定义不被端点校验通过**。

**根因链（逐字抓包实证）**：
1. OpenAI SDK 流式模式把网关错误体吞成「无响应体」→ 旧补丁误译成「上下文超限」
2. 工具 schema 存在三处违规：**属性级 `required: true/false`**（JSON Schema 非法位置）、
   **函数名含 `.` 等非法字符**、**空 `required: []` 数组**——DeepSeek 系列端点严格校验
   直接拒整请求，GLM/Qwen/Kimi 端点不校验所以能用
3. 官方 `deepseek-official` 路由走独立适配器（`dsh-llm-deepseek`），与 pi-ai 是两条路径，
   需分别打补丁
4. 最隐蔽一层：净化函数用 `delete` 改原对象，而内核 schema 是 **deepFreeze 冻结**的——
   delete 抛错被静默吞掉 → 净化失效。改为纯函数重建后生效

**结果**：新增 `pi-ai-tool-schema-sanitize`（#49）+ `ds-tool-schema-sanitize`（#50）两个
运行时补丁，在出口净化工具定义（名字规范化 + schema 修正 + 回映射还原原名），
**DeepSeek 官方 / 第三方网关 / GLM / Qwen / Kimi 全部可正常对话**。

## ✨ 新增

- **自定义桌面图标**：设置里选 PNG/ICO，替换窗口标题栏 + 任务栏/alt-tab + 托盘 +
  **桌面快捷方式 + 开始菜单**（重写 .lnk + 刷新图标缓存，恢复默认一键还原），持久化
- **思考强度全 7 档**：`off/minimal/low/medium/high/xhigh/max` 可调（自定义模型开箱即用）
- **skill 目录识别**：自动扫描 `~/.claude/skills` + `~/.codex/skills`（Claude Code/Codex CLI
  装的技能直接在面板可见）；`DSH_SKILL_DIRS` 环境变量可加自定义目录
- **侧边栏三处 UI 增强**（better-sidebar）：
  - 文件树按类型**图标着色**（TS 蓝 / Markdown 绿 / JSON 黄 / CSS·HTML 橙 / 图片紫 / 文件夹铜，明暗自适应）
  - **markdown 阅读主题**（标题分栏 / 引用色块 / 代码块卡片 / 表格斑马纹，DSH token 自适应明暗）
  - **文件树 + 预览并排**（VS Code 式，不再来回切 tab）
- **dsh-navbar 升级 0.4.0**：对话节点导航「加载更早历史」
- **400/413 诊断落盘**：再遇「无响应体」错误时，`~/.dsh/llm-4xx-dump.log` 会记录完整请求
  （model / baseUrl / 全部参数），一次复现即可定位真实拒因
- **Codex/Claude 本地二进制**：`CODEX_BIN` / `CLAUDE_BIN` 环境变量（或 PATH）指向本地
  安装的 `codex` / `claude` 即可直接调用（瘦身移除了内置二进制，这是配套能力）
- **输入提示词折叠**：超长用户提示（>400 字或 >8 行）默认折叠为前几行，点击展开/收起，
  短消息零侵入
- **命令历史回溯**：会话输入框 ↑/↓ 终端式回溯历史命令（空草稿才触发、按会话隔离）
- **任务栏图标闪烁**：任务完成 / 权限申请时，窗口未聚焦则任务栏 DSH 图标闪烁提醒
- **窗口三优化**：首次启动默认窗口更适中；关闭时记忆窗口位置/大小（物理↔逻辑像素
  口径修正）；macOS 点击 Dock 图标重开主窗

## 🔧 修复

| 反馈 | 修复 |
|------|------|
| 发送对话后 400/413「上下文超限」 | 工具定义三处违规净化（#49/#50），所有模型适配 |
| 插件加载失败 `Failed to load plugins` / `slot not declared` | float-window/session-manager 退役清理路径 |
| 自定义图标只在托盘生效 | WM_SETICON ICON_BIG + 快捷方式重写 + 图标缓存刷新 |
| messageTokens 负数崩溃 | token-meter 防御性下限夹取 |
| 第三方模型思考强度不生效 | 手声明默认全 7 档 |
| 任务完成/权限申请无感知 | 未聚焦时任务栏 DSH 图标闪烁 |
| 自动更新「点了没反应」 | 显式确认面板 + 已是最新不再误报 |
| 打开子代理/历史加载卡死 | 历史加载去「整文件遍历」——头部只读 + 尾部增量解压（dsh-mini） |
| 白屏重启 | 恢复梯误触发修复（休眠唤醒守卫 + 豁免全量复位）|
| Linux 白屏 + 图标糊 | undecorated 首帧渲染 + 32×32 图标放大糊 |
| 市场插件安装/更新/卸载失败（#164） | 桥接插件漏传 `--profile` 修复 |
| 系统 node 旧版内核起不来（#163） | `--use-system-ca` 兼容处理 |
| 启动崩溃只见「无可回滚快照」，真实报错要翻日志深挖 | 恢复页与 boot-failed 事故自带内核报错尾行（dsh-web.log 自本次瀑布偏移提取，不混入上次运行残留） |

## 📦 安装包

| 平台 | 格式 |
|------|------|
| Windows x64 | `DSH-Desktop-Setup-0.5.6-win-x64.exe`（安装版，~97MB）/ `DSH-Desktop-Portable-0.5.6-win-x64.zip` |

## 🔄 升级说明

1. 完全退出当前 DSH Desktop（托盘右键 → 退出）
2. 下载对应平台安装包并运行
3. 安装器自动检测旧版并装回原目录（**数据不丢失**）
4. 首次启动自动清理已退役插件残留 + 同步全部补丁

> 若自定义图标之前设置过且升级后快捷方式未变，重新在 ⋯ 菜单「恢复默认图标」→
> 「自定义图标…」应用一次即可。

## 📚 详细变更

完整逐条见 [CHANGELOG.md](https://github.com/myYangyunfan/dsh_desktop/blob/main/dsh-tauri/CHANGELOG.md)

---

## [0.5.5] — 2026-08-25

### 修复（用户实测反馈驱动）
- **文件以附件形式进对话（拖入/选中不再塞进输入框）**：`dsh-file-drop` 非图片文件从「读内容注入输入框」改为「附件 chip」（文件名+大小+×移除），发送时才物化——小文本（≤256KB 非二进制）内容随消息发送、大文件/二进制/桥层路径载荷给完整路径让 agent 读；`pendingBySession` 按会话隔离 + 包装 `inputActions.submit` 发送前物化（内核 setDraft 同步状态机，时序安全）+ 无槽位环境回退旧合并路径提示注入。图片仍走内核原生附件栏不受影响
- **一键加载全部历史（K24）**：`Session.loadAllHistory()/cancelLoadAllHistory()` 分批自动加载完整个历史（每批 400、批间让帧、10000 保护上限、可取消、按 seq 去重）+ UI「加载全部历史」按钮/进度「已加载 N 条」/上限提示
- **session 分组手动排序失效（K25）**：React 18 批处理下 `drag.active` 旧帧早退 → `onDragOver/onDrop` 未 preventDefault → 拖拽无效；`onDragStart` 注入 `flushSync` 同步提交 drag 状态（只改会话行、不动排序/持久化）
- **思考中页面被历史折叠拉回底端（K22）**：`session-event-bound` 增加 running 门控——流式期间暂停 trim（不滚动到底端打断阅读）
- **打开小窗白屏+卡死（K23）**：`open_float_window/open_pet_window` 的 `build()+show()` 移入独立线程，根治 WebviewWindowBuilder 死锁
- **历史加载三问题根治（K8/K14）**：loadOlder 竞态/重置/运行中不加载——`session-event-bound` v4（loadOlder 请求期间暂停 trim + baseSeq 不动 + trimSuppressedFloor 动态上限 + 按 seq 去重，顺带根治 tool-call 重复边界事件）+ dsh-mini `readAllLogEvents` 全量重读改增量读（mtime+size+帧索引缓存）
- **内核假死误杀 #159（K18）**：`probe_loop` 假死判定加 agent 回合感知——`session_notify` ACTIVE_TURNS 计数 + `should_restart_zombie(zombie, active_turns)=zombie>=20 && active_turns==0`（有回合豁免 + ZOMBIE_DEFER_MAX 兜底，真死内核仍能杀）
- **closeToTray 假开关 #160（K19）**：CloseRequested 读 `closeToTray` 设置（默认 true 关到托盘、显式 false 放行真退出），不再无条件 prevent_close+hide
- **市场插件无法更新 #161（K20+K21）**：新市场迁移丢失更新链路——桥补 updatePlugin/rollbackPluginUpdate + 宿主补 checkUpdates/previewUpdate/executeUpdate（含回滚）+ 客户端「更新」按钮/确认弹窗/错误映射，installations 路由合并 updateAvailable
- **点外链白屏/没反应（K15，#149/#162）**：`bridge-shim.js` 全局点击委托拦截 `target=_blank` http(s) 外链 → `openExternal` 系统浏览器，余额 dock 点击跳官网
- **空工具名 unknown tool ""（K11）**：`empty-tool-name` 防御补丁，空工具名给带指引报错（适配器协议/中转网关/模型输出）替代裸 unknown tool ""
- **文件改动无 diff 记录（K26）**：dsh-client-file-changes 3-way diff（diffRows/diffStats/diffKindClass）+ ChangeRecord 历史 + 三色高亮（add/mod/del）
- **diff 高亮看不到（K28）**：diff 高亮内嵌侧边栏文件预览——window store 单例 + CodeMirror 行装饰（绿 add / 黄 mod / 红 del 计数），与其他 agent 观感一致
- **命令全英文（K27）**：skill 命令汉化（工具名机器 key 逐字不变）

### 新增
- **dsh-basics-panel 内置（K10）**：MCP/skills/rules 面板 + 空态「新建」按钮定制
- **better-sidebar v0.15.2（K13）**：上游新功能（侧边对话/文件树/上传/mermaid）+ 移植保留 F1/H4/W2 修复
- **自动更新置顶进度窗（K12）**：下载进度条 + 百分比，独立事件名不干扰菜单
- **文件附件 chip**：拖入/选中文件小内容+大路径，发送时物化

### 工程
- 补丁计数对账：spec 53→54（`manual-sort-drag-fix`）+ `WORKSPACE_PKG_REL` 收口（`workspace-search-rail-fix` 移出内联白名单）+ order 撞序修复
- 门禁：cargo FAILURES:0；node 全套 1665 pass / 0 fail；file-drop 52/52、syntax-scan 46/46

### 已知限制（内核上游，本期不改）
- **自定义多模态模型读不到图片**：内核 `dsh-llm-pi-ai` 对未显式声明 `input` 的自定义模型回落 `DEFAULT_INPUT=["text"]`。绕法：`settings.yaml` 的 `llm-pi-ai` 给模型手动加 `input: [text, image]`。已反馈上游。

## [0.5.4] — 2026-08-23

### 修复（用户实测反馈驱动）
- **多 agent 客户端卡顿/白屏根治（本次硬门禁）**：根因链=内核 UI `Session.events`/`conversation.inputs` 无上限累积 → WebView2 渲染进程 OOM → 白屏。三层收口：①**治本** `session-event-bound` 补丁——events 有界保留（2000 封顶、turn 对齐裁旧、复用 replaceWindow 同时封顶 inputs/contexts）+ `Session.dispose()` 实装（切/删会话释放内存）；②崩溃自愈三级梯（eval reload → CoreWebView2.Reload → 浏览器进程级 Navigate，重生死渲染进程）；③ reload 无限循环熔断（连续 navigate 救不活 → 升级到内核重启逃生梯）。压测：8 Session×4000 事件下内存斜率趋平（此前线性堆积）
- **会话崩溃双修（子代理 OOM + 历史加载失败）**：①打开子代理 → `listArtifacts` 全量扫描 291 会话文件逐个 zstd 解压 header 顶爆内核 node OOM → `session-header-scan-guard` 补丁（header 按 (size,mtimeNs) 缓存零解码 + `readFirstZstdLine` 累积缓冲 256KB 封顶）；②对话中「本轮运行失败」→「历史加载失败」→ 崩溃，根因源码定论=自动压缩是**纯追加不重写**、真因是**加载路径缺损坏降级**（列表能跳过、加载必炸）→ `session-load-graceful` 补丁（`readZstdPrefix` 解码/校验失败降级「加载到最后一个完整帧」，header 损坏仍致命、告警保留）
- **快速双击偶发双实例（ta15 并发实测）**：单实例锁 `create_new` 空文件 + `writeln` 写 PID 之间微秒窗口被并发者误判陈锁回收 → 双持有者 → 陈锁回收前加 5×10ms 空文件收敛窗口
- **v0.5.3 后对话报「registration.adapter.prepareCall is not a function」**：真因=内核 rc.7→rc.2 引入 `adapter.prepareCall` 契约，openclaw-bridge 的 `OpenAiCompatAdapter` 依赖基类方法，profile fallback junction 陈旧指向旧内核时原型链缺方法 → 裸抛。`adapter-prepare-call-guard` 补丁：缺失时回落基类语义 + 升级/重装指引告警，不再崩整轮
- **#154/#155 崩溃环四根因**：EADDRINUSE 4311 端口竞态（wait_port_free + 换随机端口）· safe-boot overlay 裸 `@` 包名引号化（幂等修既有脏文件）· 杀软 EBUSY 有限重试 + 可读错误 · 前端 45s 看门狗兜底出口（不再无限转圈）
- **WSL 后端五问题根治（用户反馈）**：内核 spawn 缺 `--expose-internals`（双处补齐：本地 node_args + WSL server_cmd）· npm install OOM（`NODE_OPTIONS=--max-old-space-size=8192` export 形态 + env -u 不再误清）· file_open 无 WSL 分支（Linux 路径 → `\\wsl.localhost\<distro>` UNC + xdg-open 回落）· 目录选择器误判 zenity（WSL 环境强制 browse）· 配套插件裸包名解析（随 expose-internals 自动恢复）。**实机验证通过**（内核 wsl.exe spawn + 零安装秒进）
- **WSL 首装进度提示（安装体验）**：首次切 WSL 后端 npm install 内核 agent（600+ 依赖数分钟）期间 UI 误显「正在重启内核」——install_cmd 首行 `echo WSL_INSTALL_STARTED` 立即触发 BootStep + 页面中文标签「安装内核 agent（首次需几分钟）」
- **第三方模型思考强度不生效（F4）**：自定义供应商从不写 `reasoningEfforts` 字典 + pi-ai 对无字典路由恒 `reasoning:false` → `pi-ai-reasoning-defaults` 补丁回落标准档 {low/medium/high}（未选不发字段，严格网关安全），mock 端点三协议 wire 实测通过
- **#156 pnpm 锁死回归**：v0.5.3 把 34 个内置件写 profile dependencies 锁死 pnpm——写入口径彻底删除，改只删不写的 `cleanLegacyProfileDependencies`（配套件名∧精确 semver∧非插件中心更新位形，绝不误删用户自装），升级即自愈
- **侧边栏文件查看三连修**：fsRead 失败终态无重试 + 重点击同文件被 dedupe 吞掉 + chunk 失败无兜底 → 指数退避重试/重可见重拉/内联 `<pre>` 预览；顺带修返回按钮双入口漂移（lib/client.js vs client-registry.js）
- **synapse 画布拖累主对话**：三态按需激活（不点开零轮询零渲染零事件）+ 热路径收敛（rAF 合帧/节流/扇入/process 120 上限）
- **拖拽图片 ≠ 粘贴**：统一走 `createDraftImages`+`inputActions.addImages` 同一 ingest（零剪切板污染），魔数嗅探 + 白名单 + 限额
- **offpeak 周末误判高峰（#158）**：isPeak 补星期维度（北京日历日，周末全天空闲），不溯及既往
- **插件保护中心读面（G1 迁移补齐）**：guard:action 从「裁撤」改实装——status/check/incident/resolve-incident 四查询（写动作仍走守护瀑布自动面防竞态）

### 新增
- **dsh-reasoning-effort 插件内置**（上游 HanaAyane/dsh-reasoning-effort v0.6.2，MIT）：Codex 风格「模型+推理强度」滑块，档位读模型目录 reasoning.efforts（只读诊断自定义 provider 给 copy-ready 指引）；退役脆弱的 dsh-third-party-thinking（fake 档位注入旁路）
- **dsh-community-market 替换 dshmarket**：3 目录源适配器 + npm 完整性校验 + 失败回滚；桥接插件补 4 壳层服务；旧市场退役链（特征门防误删用户自装）
- **智能 Node 三级解析链**：系统 node≥22 → 内置 vendor → 清晰报错转恢复页（便携版「打不开」兜底）+ CI 便携 node.exe 在位门禁
- **dsh-vision 默认关闭**（设置页可开）、**宠物窗最小化自动弹出**接线（设置持久化后真正生效）

### 工程
- 20+ 子代理 review 大军：18 路核对 + 补丁面/壳生命周期/跨平台/契约/迁移/模块化 6 路深度审查，缺陷全收口（dry-run 落盘、fs-atomic 丢错误码、quotePatchScalarValues 误伤 flow 定界符、probe_loop 误杀新内核、ta15 跨平台门控等）
- 契约对齐：bridge-api 49→53 方法、ipc-commands 43 通道、error-codes 内核三码语义澄清、seam 三角色标注规划态
- 门禁：cargo 649 全绿 + node 全套 1645 全绿；补丁计数 49/35/18 对账

### 已知限制（内核上游，本期不改）
- **自定义多模态模型读不到图片**：内核 `dsh-llm-pi-ai` 对未显式声明 `input` 的自定义模型回落 `DEFAULT_INPUT=["text"]`，视觉模型被误判纯文本、图片被 `MODEL_DOES_NOT_SUPPORT_IMAGES` 拒绝（上游能力缺口，设置页无 input-modalities 字段）。用户侧绕法：`settings.yaml` 的 `llm-pi-ai` 给该模型手动加 `input: [text, image]`。已反馈上游。

## [0.5.3] — 2026-08-22

### 修复（用户实测反馈驱动）
- **「安装时不会检查我之前的安装目录」（NS1 定论+补漏）**：用户症状对上 v0.5.0 发行线（5376c35a 置空 PREINSTALL 后、23802d38 补检测前打包）——该线 Electron 旧目录识别整体缺席，老用户升级默认装 `%LOCALAPPDATA%\DSH Desktop` 出双目录。本机三包实测定论：0.5.0 exe（08-21 14:00 构建）复现症状；0.5.2 exe 原生升级检测（Tauri 键）与 Electron 识别（安装键/uuid 卸载键含引号剥离）均正常——唯一漏网是 0.3.x 老线主程序名 `dsh-desktop.exe` 不在标记集，标记校验拒绝采纳。修复：`DSH_DETECT_LEGACY_INSTALLDIR` 标记集补 `dsh-desktop.exe` 与 `Uninstall DSH Desktop.exe`（electron-builder 官方卸载器空格版兜底），仍全只读（ReadRegStr/FileExists，零交互零等待，无 /SD/超时悬挂面）；makensis 全量实编译 0 error/0 warning + 重打包三场景静默实测（原生复用/旧目录采纳/无标记回默认）全过
- **graph-memory 模板注入瘫会话（G1）**：图记忆 DB 里的字面量 `{{state.gold}}` 被内核 prompt 插值器当变量引用硬抛——双层修复：插件侧 ZWJ 打断（recall 全文 defuse，存量 DB 免手术）+ 内核 `prompt-context-literal` 补丁（name 非法→字面透传+warn；unknown-variable 保持硬抛）
- **凭据服务偶发缺席「credentials service is absent」（K1/K2）**：根因=半套 profile fallback 树（heal 单名失败整轮中止 × loader 静默降级）。三层补丁（heal 逐名容错/首读瞬时重试/报错带修复指引）+ compositionPreflight 自愈（悬空 junction 重建）+ 插件管理页「后端服务健康」卡
- **设备未授权英文死谜语**：DeepSeek 服务端 403 风控原文透传——`device-auth-guidance` 补丁追加中文可操作指引（换令牌而非重装）
- **v0.5.2 打不开（缺 D3DCOMPILER_47.dll）（B1）**：PE 导入表定证为 WebView2 传递依赖——DLL 随包旁路分发（NSIS+便携+CI 三道断言），`check-imports.mjs` 门禁
- **日志消失（B2/C3）**：进程第一行即写 boot-early.log（含 panic hook）、desktop.log/dsh-web.log 4MB 轮转落盘、凭据脱敏（sk-/Bearer/Authorization/api_key）、旧 Electron 目录指路文件
- **Win 浮窗白屏（FW1）**：双层根因（导航无活性探测 + 插件先藏后挂竞态）——壳层 3s 看门狗（reload 一次→错误卡）+ mount-then-hide + 错误卡重试
- **加载页「undefined 0ms：失败」与失败文案闪现（Q1+信封修复）**：Tauri 事件信封 `{event,payload}` 裸读根因修复（pages+垫片双解包，事件链全通）+ 失败显示 1.8s 防抖 + 步骤失败分级 + 新尝试自动复位计数
- **rc.1 resume 变砖存量用户**（W1 `agent-preset-fallback`）：未知预设 id 优雅回落（minimal-win→minimal），A=B 目录一致性已核
- **dsh-balance 冷启动竞态**（slot not declared）：裸 register→inject 包装（对齐一方包姿势），旧宿主缺 inject 时降级
- **synapse 画布详情跳顶（C1）**：事件洪水重渲染三层防御（滚动锚定+defer 门+sessionStorage 重载恢复）；睡眠唤醒偷锁（pid 活不按龄偷+EPERM 视为存活）
- **会话删除孤儿进程**（C2 `session-orphans`）：deleteSession 走内核杀梯（cancel+jobs/terminals disposeOwned）
- **better-sidebar「client module system unavailable」变砖（W2）**：指数退避自动重试+visibilitychange poke，内核回来零干预自愈
- **托盘左键直接唤起主窗（T1）**：Win/Linux 左键唤起、mac 保持菜单惯例；⋯菜单复制按钮溢出（T2）
- **更新链安全与稳健（U1-U3+终审修复）**：GitHub digest/sha256 边车校验 fail-closed、Gitee 单源无哈希锚拒绝下载（防镜像投毒）、HashMismatch 跨源换源重试（镜像漂移救回）+双源失败摘要、下载 URL 白名单、临时目录 TTL 清扫、进度事件节流
- **崩溃环强化（C2 便签三件）**：慢环熔断（boot 世代自动重启计数≥5）、假死重启同计、重启风暴渲染抑制（90s 窗内轻量探针；URL 漂移必换页）
- **WSL deadline 睡眠误杀（S2 配方→X1）**：QPC deadline 改中断时钟分片扣减——30min 安装窗内合盖不再杀健康安装

### 新增
- **客户端自动更新全链（U1/U2/U3，C4 ✓）**：右上⋯「检查客户端更新」——双源 GitHub/Gitee releases 并发探测（资产级回落/防降级）、就地回显下载百分比、Windows NSIS `/S /R /UPDATE` 静默升级保数据、启动 15s 静默检查+通知+「自动安装」开关；CI sha256 边车+mirror-gitee job+`verify-update-sources.mjs`；旧 npm 内核检查退役
- **会话完成通知全链（C1+C2 ✓，N1/N2 验收）**：watcher 行协议→Electron 保真门控（开关/聚焦/当前会话）→30s/会话+15s 全局限流→系统通知；60s 新鲜度窗回前台跳转会话（主窗定向）；turn-end 即刷余额（30s 节流）
- **文件上传（F1/F2）**：拖拽（Rust DragDrop→`client-file-drop`→悬停提示层）+ 📎 选择按钮进内核原生附件栏（3.5MB/2000px 白名单前置）+粘贴让位
- **子代理活动快视（W3 新插件 dsh-subagent-lens）**：Task 委派行展开命令清单/文件清单（可点击打开）+会话头聚合条
- **WSL 后端 Rust 半边（X1/X1b 验尸验收）**：wsl-backend crate（spawn/ensure_installed 原子切换/三层收割绝不 wsl --terminate/SliceBudget）+ supervisor WSL 模式 + wsl_config_save 三通道；与 X2 JS 半边六接口对接 ✓（真机清单待用户重启开虚拟化）
- **托盘左键唤起**（见修复）
- **测试与工程资产**：run-all-tests 总执行器、补丁 36×2 基线矩阵、契约哨兵（7 面双向）、金样快照、混沌/时钟/soak/竞态/升级路径/跨平台/工具自测 16 线测试大军（今日新增 500+ 用例）、ta8-ci-lint、check-imports

### 工程
- 内核家族 0.1.1-rc.1 → 0.1.1-rc.2（19 pin；纯重发布字节级零差，compat 零改动）
- 契约同步：bridge-api.md（act 表/返回形态）、error-codes.md（E_UPDATER_* 新语义/E_NO_HOST 登记）、README×3（minisign 失真更正）
- 哨兵测试 pristine 源策略：改读 .tmp-rc2-stage（dev 树=在跑实例 boot 链战场不可依赖）
## [0.5.2] — 2026-08-22

### 修复（用户实测反馈驱动）
- **频繁重启 + 白屏四根因根治**（14179788）：恢复页「重启内核」事件断链（内核就绪页面仍卡 loading）· 崩溃环冷却期仍后台反复拉起内核 · 假死探活重启后不重布+旧环补刀杀新内核 · KernelReady 双发与换页前无热探（chrome-error 页假健康）。真机复现前后对照：崩溃环后零后台拉起、恢复页重启 5 步上屏成功换页、二次假死均 60s 自愈
- **设置页读取不到 opencode-go 的 DeepSeek V4 Flash Vision Exp**（a3e73ae2）：pi-ai 内置模型目录落后于线上端点——runtime-patch 克隆同族条目补齐 image 输入，幂等、上游收录后自动退役
- **内存泄漏两处**：心跳监测线程随内核重启无限叠加（bf6c673 代数守卫）· 桥垫片控制条自愈重注样式叠注+订阅泄漏（6ad20af）；真机长时实测（菜单/赞助窗/设置/reload/压测/静置）裁定健康
- kill 目标 pid≤1 防御（68826305）

### 功能
- **Electron 余额生态全量收口**（cccedf27）：数据生产链接线（3min 轮询/可见性暂停/恢复回放）——此前 dock 恒走降级态；pr-107 代理隧道/mtime 缓存/暂停门移植；toggle 即时刷新
- **壳层预设全集迁移**（60d6f884）：boot 链 presets 步，8 预设含 router-standard 与 v4-flash-godmode-opencode-go（router 定性=reasoning 四档任务路由预设）

## [0.5.1] — 2026-08-21 发布（0.5.x 预览线；初定本地打包，后改判 CI 发布）

> 紧随 v0.5.0 的收敛版：内核家族随官方 deepseek-harness 1.1rc 平移，
> 并根治 v0.5.0 实测暴露的赞助窗、WSL、测试基建与假死误杀问题。
> **后改判经 CI 流水线发布**（0.5.x 预览线；发布链三跑修三坑——
> e7fe9a60 / 878d149d / fdb02ab0，六资产版本/体积校验全过。0.5.2 所修的
> 「频繁重启 + 白屏」用户实测反馈即来自本版。release notes 草稿见
> `docs/release-notes/v0.5.1-draft.md`）。

### Windows：0.4.x Electron → Tauri 升级「无法识别旧版安装目录」根治

- **现象**：v0.5.0 NSIS 安装包升级安装时目录页默认 `%LOCALAPPDATA%\DSH
  Desktop`，认不出 Electron 线（0.3.x/0.4.x）的安装目录 → 老用户装出
  双安装（本机取证：Electron 在 `D:\app\dsh\DSH Desktop`，v0.5.0 装到
  `D:\app\DSH Desktop`）。
- **根因**：Tauri 模板 `RestorePreviousInstallLocation` 只认 Tauri 自写的
  `HKCU\Software\deepseek\DSH Desktop` 键；Electron 线写的是
  `Uninstall\62276e9d-c5f3-5091-b4ee-c7144d6db450`（appId v5 UUID）与
  `HKCU\Software\DSH Desktop`（INSTALL_REGISTRY_KEY），互不相识。
- **修复**：vendor NSIS 模板 `installer-template.nsi`（基线 tauri-cli
  v2.11.4，经 `nsis.template` 挂载，与上游 diff 仅一处守卫式挂载点）+
  `installerHooks.nsh` 新增 `DSH_DETECT_LEGACY_INSTALLDIR` 宏——Tauri
  自身键为空时只读探测上述两键 `InstallLocation`，归一化并校验旧目录
  标记（`DSH Desktop.exe` / `resources\node\node.exe` /
  `Uninstall_DSH_Desktop.exe`）后预填 `$INSTDIR`。**只读**：
  ReadRegStr/StrCpy/LogicLib/DetailPrint 以外零调用（v0.5.0 五轮安装器
  卡死的铁律），绝不移动/删除旧目录内容，不影响用户在目录页手改。
- **验证**：82k 行完整 installer.nsi 实编译 0 错 0 警；注册表场景夹具
  6/6（含 Tauri 键优先/无标记拒绝/兜底键）；passive 端到端装机落点与
  注册表记录均断言通过，且卸载器对旧目录残留文件零触碰。
- **v0.5.0 双安装用户**：数据不受影响（`~/.dsh`、`%APPDATA%\dsh-desktop`
  两版共用），手动卸掉两份安装之一即可（详见 upgrade-guide.md §5）。

### macOS 包完全无签名问题（v0.5.0 报「已损坏」且 xattr 无效的根因）

- **定性**：Tauri v2 在未配置 `signingIdentity` 且无 `APPLE_CERTIFICATE`
  环境变量时会**静默跳过整个 codesign 阶段**——v0.5.0 的 .app 内
  `_CodeSignature` 完全缺失（无 bundle 级密封），仅主二进制带 rustc/ld
  在 arm64 上自动打的链接期 ad-hoc 签名。Apple Silicon 内核强制代码签名
  + macOS Sequoia 起 Gatekeeper 对 quarantine 应用收紧，两重作用下系统
  报「已损坏，建议移到废纸篓」，且 `xattr -cr` 与右键打开均无效
  （右键绕过在 Sequoia 已被 Apple 移除）。此前 f8a5437 的指引只覆盖
  quarantine 型，对这型无效。已用 UDIF/HFS+ 解剖 v0.5.0 DMG 证实。
- **修复（构建配置显式化）**：
  1. `tauri.conf.json` 显式 `bundle.macOS.signingIdentity: "-"`（ad-hoc），
     由 Tauri 在打 DMG 前按由内向外顺序对 .app 做正规签名——payload 资源
     本就全部走 `bundle.resources` 通道在签名前打入，密封从此完整；
  2. CI mac job 新增 `Verify ad-hoc signature` 步骤：`codesign --verify
     --deep --strict` 校验，失败即回退 `codesign --force --deep --sign -`
     重签并重打 DMG——绝不再发出无签名 mac 包；
  3. 排障手册 macOS 专章改为先分型（`codesign --verify`）再对症：
     隔离属性型（xattr 可解）vs 签名缺失/密封破坏型（必须本机重签），
     README 提示同步。
- **用户侧过渡方案**（修复版本发布前）：本机执行
  `sudo codesign --force --deep --sign - "/Applications/DSH Desktop.app"` 后
  再 `sudo xattr -cr` 同路径即可救活 v0.5.0。
- **附带发现（发布卫生）**：线上 `DSH-Desktop-0.5.0-macos-arm64.dmg` 由
  09:01 的 workflow_dispatch 补传 run 重建，其时分支 `tauri.conf.json`
  版本已 bump——该「0.5.0」包内 Info.plist 实标 0.5.1（解剖所见）。后续
  补传应从对应 tag 的提交构建，避免版本错标。
- **长期**：取得 Apple Developer ID 后做正式签名 + 公证，下载即开。

### 内核家族平移：0.1.0-rc.8 → 0.1.1-rc.1

对齐官方 release（github.com/deepseek-ai/deepseek-harness 1.1rc）：
`dsh-desktop/package.json` 的 19 个 `@deepseek-ai/dsh-*` 依赖整体平移。

- **dsh-file-changes 伴随插件适配投影 API v2**：`schema` → `stateSchema`、
  `view` → `wire:{viewSchema,view}`（内核投影契约变更，插件侧同步改写）。
- **supervisor 版本断言放宽**：`starts_with("0.1.")`——rc 通道内小版本
  迭代不再阻断启动（此前精确锚定单一 rc 版本，平移即拒启）。
- **已知降级（有意接受）**：billion-context 插件的 contextPressure 快照
  优化依赖的键在 rc.1 compaction 中已被移除；插件自身有 `typeof` 守卫，
  会优雅降级（不崩溃、不报错，仅失去「剩余上下文预估值」这一层优化）。

### 赞助窗三零依赖根治（eefc787）

「无图 / 卡死 / 关不掉」三症同源修复：`WebviewUrl::App` 编译期内嵌资产
（**零 file://、零本地端口、零磁盘写**——不再向 `%TEMP%\dsh-sponsor\` 落盘，
也不再借本地静态服务），独立线程建窗（避开主线程装配时序），
`initialization_script` 注入 data URI 二维码，无 `on_window_event`
（默认关闭即 destroy，规避 CloseRequested 内 destroy 的 UI 线程死锁）。
顺带根治 tauri 上游 #13419（测试 exe manifest 崩溃）在本项目的触发路径。

### WSL 双修

- **#132 pnpm 结构误判**（7f95f6b/c6c3b7c）：`resolveViaPnpmStore` 回落 +
  `realpathSync` 解析 + WSL UNC 路径 unverifiable 时登记防误删（解析受限
  保留 + 告警，不再当 UNRESOLVABLE 隔离）+ 历史误隔离自愈。
- **WSL 后端「假开关」根治**（061a8ba）：Tauri 版暂未实装 WSL 后端，
  设置项诚实提示「暂未实装」，不再呈现可切换的假状态。

### 测试基建修复（2f8bd5d）

T1 发现的 4 处测试基建 bug：smoke wait 死等（无超时）、shell.pid 取
winpid 口径错误、edge-client 沙箱 setTimeout 误用、两个过时 Electron
测试改锚（对齐壳退役后的现状）。

### 假死探活阈值 15s → 60s（8d19404）

上下文压缩（compaction）期间内核事件循环被占 20-30s 属正常形态，
15s 阈值会把正在工作的内核误判假死并杀掉重启——放宽至 60s。

### v0.5.0 tag 之后主干追加（随本版出包）

- **安装器卡死残余根治（$R9 双角色冲突）**：用户对 v0.5.0 安装包再次实测
  「安装卡住」——`$R9` 同时承担「模式（choose/purge）」与「信号（重扫/继续）」
  两个角色，第一个键处理完后两者互相覆盖 → choose/purge 逻辑互串空转死循环。
  修：信号改用 `$0`（`$R9` 专职模式，仅 ProcessLegacyDSH 写入）。
  makensis 编译 rc=0 验证通过。
- CI：Linux/macOS 构建修复（icon.png + 宠物窗 transparent() 平台条件编译）。

### 版本链

`tauri.conf.json` / Cargo workspace / `dsh-desktop/package.json` 统一
0.5.1；安装包产物 `DSH.Desktop_0.5.1_x64-setup.exe`（本地打包形态记录；对外发布为 CI 流水线产物，0.5.x 预览线）。

## [0.5.0] — 2026-08-19 定稿 / 2026-08-21 发布 —— 首个 Tauri 对外测试版

0.1.0 的全部能力（Phase 0-4 实装 + 两轮 Review + 升级适配 + 启动稳定性 +
NSIS 打包链）之上，本轮聚焦实测缺陷根治与体验收敛：

- **三 bug 根治 / issue 扫荡**：实测驱动的缺陷修复（含内核版本错配
  （rc.7/rc.8 双形态锚点）、「客户端必须能打开」加固、幽灵环境变量等，
  详见 0.1.0 各节）+ 本轮新增：
- **关窗 → 托盘保活（语义变更）**：主窗 ✕ / Alt+F4 / 任务栏关闭 = **隐藏
  窗口留托盘**（后台常驻，内核继续跑，会话不中断）；托盘「退出」= 真退出
  （supervisor 杀树 + 单实例锁释放）。实现：`window_control close` 分支与
  `CloseRequested`（`api.prevent_close()`）统一走 `hide_main_to_tray`
  （隐藏前保存窗口状态）；renderer 心跳监测对不可见主窗不计失联
  （既有 `is_visible` 守卫，隐藏页垫片心跳照发、且不可见永不触发自动重载）。
- **沉浸标题栏**：bridge-shim 注入式标题栏（拖拽/最小化/最大化/关闭，
  loading/recovery 壳页与浮窗/宠物窗各有专属条不重复注入）。
- **装回旧目录**：NSIS 安装回 Electron 版同目录布局（注册表定位 +
  静默卸载保数据 + userData 零迁移直读，详见 0.1.0「升级适配」节）。
- **GUI 起 console 子进程全线抑制终端窗**（用户实测「启动后到处弹终端」）：
  `run_sidecar`（每个桥命令都走）、supervisor `run_sidecar_boot`（启动
  主源）、shell-core 陈锁回收 `tasklist`——全部补 CREATE_NO_WINDOW
  （explorer 为 GUI 程序无需）。
- 版本链对齐：`tauri.conf.json` 与 Cargo workspace 统一 0.5.0
  （安装包产物 `DSH Desktop_0.5.0_x64-setup.exe`；sidecar
  DSH_TAURI_VERSION 兜底同步 0.5.0-tauri）。
- **实测缺陷扫荡（issue #98/#104/#116/#124/#125/#128/#131/#134 等）**：
  agent 更新检查实装（exit→close + 重试 + npm registry latest 语义化比对，
  防镜像滞后降级误报）；image_paste_save 实装（剪贴板位图，U2 缺口）；
  插件更新流双修（registry 环境变量 + dsh.plugin.json 更新后丢失自愈）；
  farm 预设挂载失败去材料化；会话地图双层壳根治（iframe 守卫拦截壳注入）；
  内核页窗口控制条注入（拖拽/缩放/最大最小关全恢复）；内核假死探活
  （端口通、HTTP 无响应的 zombie 形态）；boot 步骤异常分级（「启动受阻」
  横幅根因之一）；会话删不掉双根因（ACL 端口通配 + 原生 dialog polyfill）。

### 发布链落地与 v0.5.0 发布

- **Electron 壳退役**：纯 Electron 壳文件（main.js / preload.js / updater.js /
  electron-builder 配置等）全面清理，仓库主线全面转向 Tauri 架构；
  `dsh-desktop/` 保留 scripts/ assets/ vendor/ 作为共享脚本层与内核 payload 源
  （sidecar 零重写复用）。
- **Tauri 三平台发布流水线**（`.github/workflows/tauri-release.yml`）：推 `v*`
  tag → 云端构建（Windows NSIS / Linux AppImage+deb / macOS dmg）→ 自动汇总
  发布 Release。关键纪律：三平台 vendor node 统一 v24.15.0、走完整
  stage-payload.sh（fail-fast 校验）、client-compat 构建失败即断（不再 WARN
  放行）。
- **v0.5.0 已发布**（2026-08-21，GitHub Release）：CI 产出
  `DSH.Desktop_0.5.0_x64-setup.exe`（win-x64 NSIS，LZMA ~87 MB）。Linux /
  macOS 产物流水线已接、本轮未产出，待后续版本。Gitee 镜像暂停留在
  Electron v0.4.1，Tauri 包暂未同步。

### 发布前四缺陷根治（实测驱动）

1. **安装器卡死（NSIS 三重修）**：
   - D1 代码走查（#134「卡在开始不动」，3 人复现）：LegacyHandleEntry
     出入口 Push/Pop 序列 off-by-one——Pop 恢复的是字符串而非索引 → 索引
     重置同键无限重扫（纯 CPU 空转无弹窗无进度）。修：彻底弃栈传值，
     改全局寄存器信号（每次迭代前清零）。
   - T3 实测复现（12 分钟真实安装器挂起取证）三修：LegacyStripQuotes
     「取尾字符」bug（`StrCpy $R3 $R3 1 -1` → `-1`）；handler 内误清模式
     变量致 choose 扫描全部执行 purge 逻辑；MessageBox 补 `/SD IDCANCEL`
     静默防御（/S 静默安装时 NSIS 默认返回 IDRETRY → 无限重试无 UI）。
   - V3 全量编译验证：`/SD` 参数必须在 MessageBox 文本串**之后**（NSIS
     语法），此前位置导致 makensis 编译阻断——修复后 makensis 完整编译
     （全宏展开 + 双 handler + 扫描循环）**0 错误 0 警告**。
2. **启动受阻（三修）**：① CI vendor node 版本漂移（v22.14 vs 本地 v24.15）
   → 三平台统一 v24.15.0；② client-compat 构建失败曾被 WARN 放行 → CI
   产物无 compat → 插件全灭——改 fail-fast；③ **P0 阻断回归**：updater.js
   随 Electron 壳退役删除后 sidecar 仍 require 致 boot 全断——sidecar 容错
   兜底。另加 **boot 链 5 分钟看门狗**：vendor node 被 AV/SmartScreen 拦到
   半死时 boot 线程永挂 loading 页（连恢复页都不出现）——超时且状态仍非
   Ready/Recovery 则转恢复页。
3. **赞助窗终修（关闭卡死 + 无图双根因）**：关闭卡死 = CloseRequested 回调
   内调 destroy() 导致 UI 线程死锁——移除自定义关闭处理器（默认关闭即
   destroy）；无图 = file:// 页引相对路径图片被 WebView2 拦、整页 data URL
   导航又受限——改「HTML 内联 data URI 图片写 `%TEMP%\dsh-sponsor\` 后
   file:// 加载」组合方案。原生标题栏（decorations+closable）+ 单例复用。
4. **高级设置栏目空白（三级回落链）**：根因链 = rc8 renderer 只导出
   apply/inject + 插件解构 undefined 不进 catch（回落是死代码）→
   useScope(undefined) 抛错 → 条目退位 → dead cell（「栏目在、点开空白」）。
   修：六插件三级回落 `renderer.useSyncExternalStoreWithSelector →
   web-react.bindSnapshotSelector → react 原生 useSyncExternalStore`；compat
   补 `--define:process.env.NODE_ENV=production`（静态消除 process 分支）+
   具名 re-export。浏览器实证（用户完整 profile 镜像）：自定义提示词
   0→153 字符、思考强度 0→328、识图 0→471，console 零错误。

### 万无一失检测（发版闸门，5/5 全过）

| # | 检测路 | 结果 |
|---|--------|------|
| 1 | Rust 全量 `cargo test --workspace`（18 套件，含瀑布破坏性实测与契约审计） | 142/142 ✅ |
| 2 | sidecar `node --test sidecar/cli.test.js`（沙箱 home 真机流程） | 13/13 ✅ |
| 3 | 共享 Node 脚本回归 `scripts/test/unit-*`（69 文件；3 挂为 Electron 壳退役后壳文件引用残留，非 Tauri 线缺陷） | 899 过 ✅ |
| 4 | NSIS 钩子 makensis 全量编译（全宏展开 + 双 handler + 扫描循环，安装器卡死类缺陷的静态防线） | 0 错 0 警 ✅ |
| 5 | 安装态冒烟 `smoke-installed.sh`（手拼安装布局 + 环境隔离 + 监听 PID 差集 + Job Object 零残留） | PASS ✅ |

### 验证

- Rust：**18 套件 142 过 0 挂 0 警告**（CI 环境跳过 4 个环境依赖集成用例后 138）
- sidecar：**13/13**（120s，沙箱 home 真机流程）
- 共享脚本：**unit 69 文件 899 过 3 挂**（3 挂均为 Electron 线壳文件引用测试，
  待随壳退役清理）
- 万无一失检测：**5/5 全过**（见上表）
- 端到端：loading → boot → 内核就绪换页真实 Web UI；端口稳定化两轮一致

## [0.1.0] — 2026-08-19

### Phase 0（契约 + 骨架 + 三 PoC）
- `contracts/` 五份契约单一来源（bridge-api 48 方法 / ipc-commands 43 通道 / data-flow / plugin-contract / error-codes）
- 7 crate 骨架（不依赖 tauri 运行时）+ 垫片 JS（48 方法，远程页注入）
- PoC-A/B/C 全部实测通过（详见 docs/migration-roadmap.md Phase 0 实测记录）

### Phase 1-4 全量实装（本日完成）
- **supervisor**：sidecar boot（repair→sync→patches→preflight）→ 安全端口（记忆
  复用，origin 稳定）→ 内核 spawn（`--no-open` 版本门控 + 环境白名单 +
  `DSH_DESKTOP_SUPERVISED`）→ 就绪行解析 → 主窗换页 → TCP 探活 → 崩溃环 →
  恢复页 + 系统通知 → 原地重启（代际号防旧任务复活）
- **sidecar/cli.js**：boot / 插件管理六通道 / 诊断备份族 / WSL，全部复用
  `dsh-desktop/` 纯 Node 模块（integration、plugin-manager-*、desktop-*、updater），零逻辑重写
- **桥命令全量**：43-2 通道注册（唯一裁撤 guard:action）；契约审计测试固化防漂移
- **多窗**：浮窗（同会话复用 + 上限 4 + localStorage 预置 + 24px 浮条）、宠物窗
  （透明置顶 + 模式注入）、赞助窗（二维码 base64）
- **托盘 + 通知**（显示/日志/退出；崩溃环通知）
- **围栏**：file_open/file_revert 限 dsh home（穿越拒绝）；preview-server 静态服务
  （`..` 组件 403）
- **窗口状态记忆** + 导航围栏（仅 127.0.0.1）
- **updater**：tauri-plugin-updater 接入（minisign 签名链，fail-closed；
  发版流程见 docs/release-keys.md）

### Review #1（功能/契约对照）
- 抓到并修复 `file_open` 命令名漂移（注册名与契约/垫片不一致会导致 404）；
  新增 3 个契约审计测试（注册面 ↔ 契约表机器核对）
- 垫片 vs preload.js 机器 diff：39/39 通道方法 + 4/4 事件 + 1/1 本地方法
- sidecar 实动：boot 4 步 / 插件 37 / set-enabled 可逆往返 / 诊断三连 / 备份导出
- 端到端两轮实跑（含 PoC 回归 10/10）

### Review #2（安全/边界/并发）——发现并修复 5 项
1. `open_external` 的 `cmd /C start` 参数注入面 → PowerShell `Start-Process`
   单引号转义
2. `file_open` 路径 shell 元字符拒绝
3. sidecar 跨进程并发竞写 `cordis.patch.yml` → 全局串行锁
4. 单实例锁 `forget` 不释放 + 强杀残留死锁 → 进程级生命周期 + 陈锁 pid
   检测回收（+2 测试）
5. **强杀孤儿内核**（实测端口泄漏）→ Windows Job Object
   `KILL_ON_JOB_CLOSE`（+1 测试；实测 taskkill /F 强杀壳后端口零残留）
   另：`RunEvent::Exit` 兜底杀树

### 功能测试补强（全项目）
- Rust **18 套件 93 测试全绿 0 警告**（自 65 补至 93）：
  - supervisor 真机集成 ×3（boot 链沙箱建档 / boot→内核→就绪→TCP 全链 15s / 代际号）
  - commands 纯逻辑 ×7（b64 RFC 向量 / 日期算法 / 原子写 / 备份择新 / file_revert 围栏+幂等+越界拒绝 / sponsor）
  - windows ×5（label 消毒注入样本 / 浮窗预置脚本 JSON 转义 / 模式脚本标记 / urlencode / parse_url）
  - pages ×2（loading/recovery 契约标记）+ lib 窗口状态 roundtrip+坏数据钳制
  - fence 多根/消解返回/空围栏 + preview-server 查询串剥离/POST 405/%2e%2e 编码穿越 + session-watcher 配额语义
- sidecar CLI **node --test 8 测试全绿**（31.5s，沙箱 home 真机流程：boot 建档 / list 形态 / set-enabled 可逆往返 / diag 报告结构 / backup 导出→token→篡改拒绝→恢复 roundtrip / 用法错误码 / 未知插件容错）
- 测试过程中实证修正 3 处测试期望（base64 RFC 向量、epoch 天数、日期长度）并确认 1 处实现语义（dsh_home=<home>/.dsh 围栏边界）正确

### 验证
- `cargo test`：**18 套件 93 过 0 挂 0 警告**
- 端到端：loading → boot（3.2s）→ 内核（5.6s 就绪）→ 换页真实 Web UI（截图确认）
- 端口稳定化实测：两轮启动同端口 63283（localStorage 偏好不丢）

### 升级适配（Electron → Tauri 无痛升级，docs/upgrade-guide.md）
- **零迁移设计**：全部用户数据同路径同 schema 直读（~/.dsh / settings.json /
  window-state.json / logs / 便携版 data/），无 copy/convert 步骤
- window-state.json 双向兼容（Tauri 保存也写 Electron schema——回退不丢窗口位置）
- 裁撤键（kernelUpdate/客户端更新键）识别后忽略、绝不删除（可安全回退）
- NSIS 升级链：进程占用检测 + 旧版注册表定位 + 静默卸载保数据
  （/S /KEEP_APP_DATA --updated）+ appId/快捷方式对齐
- 运行时对齐：koffi 预检 + picker 降级 overlay + safe-boot 坏插件禁用 overlay
  全部经 sidecar 复用 Electron 逻辑并注入内核 --patch
- 便携版 PORTABLE_EXECUTABLE_DIR → data/ 重定向；首启迁移报告（只读）
- shell-core upgrade.rs（数据契约表）+ 4 单测；升级场景测试 ×3（旧窗口状态
  verbatim 恢复 / 裁撤键不删 / roundtrip）+ sidecar 4 测试（koffi/picker 逐行
  一致/safe-overlay 幂等）；端到端实测首启报告双行输出

### 启动稳定性（坏插件也永远能打开 dsh——用户诉求：可用 dsh 第一位）
- **守护瀑布**（对齐 Electron plugin-guard guardedBoot，经 sidecar 复用零重写）：
  ```
  guard-snapshot → 首次拉起(120s) ─成功→ 换页 + 45s 稳定落定为「最后良好」
        └失败→ 重跑 boot 链（sync 修复 node_modules 损坏——自愈主力）
              + guard-repair 体检修复 + safe-overlay 禁用坏插件 → 二次拉起(90s)
                └失败→ 回滚最后良好快照（restore，先留 pre-restore 反悔快照）
                      + 再清遮蔽 → 三次拉起(90s)
                        └失败→ 事故报告落盘 + 恢复页（重启全链重走瀑布）
  ```
- **renderer 心跳监测**（RendererRecovery 语义）：换页后 60s 宽限，可见主窗
  连续 ~40s 心跳零增长 → location.reload()（内核活着但页面白屏/JS 死循环兜底）
- **关键洞察固化**：guard 快照只含 4 个配置文件（GUARD_FILES），node_modules
  损坏的自愈主力是 boot 链 sync 重新同步——瀑布二层先重跑 sync 再 repair
- sidecar 新增 guard-* 子命令族（snapshot/mark-good/health/repair/lastgood/
  restore/incident——薄封装 createGuard，DI 对齐 ensureGuard）
- **破坏性测试实证**（stability_tests，16s）：伴随插件入口写语法垃圾 → sync
  覆盖修复 → 照常就绪；package.json 写坏 → 瀑布自愈 → 照常就绪

### 内核版本错配修复（用户实测：Failed to load plugins / dsh-session-manager 加载失败）
- 根因：tauri 线 package.json 声明 rc.7 而 node_modules 实际 rc.8——rc.8 将
  dsh-client-web-react 溶入 minified dist（包不存在），rc.7 形态的伴随插件
  require 不到模块表 → 插件加载失败、会话管理 UI 缺失
- 修复：kernel/dsh-rc8（Electron 线 rc.8 全量适配：双形态锚点 + 补丁重锚定 +
  dual-form 断言，当时 630 测试过）merge 进 main（deb3e8e，三处冲突手工语义
  合成：patch-adapters 取 rc8 探测+main 的 loader-isolation markers；
  integration-runner 取 main 架构+rc8 dual-form 断言套件；CHANGELOG 双段保留）
- tauri/modular rebase 后实跑验证：**插件加载失败零行**、invoke 三通道全通、
  UI 完整（会话列表/聊天/composer 截图确认）

### 「客户端必须能打开」加固（任何不兼容形态都不退出）
- **内核目录定位多级回退**：DSH_TAURI_REPO_ROOT 显式覆盖 → 开发态
  CARGO_MANIFEST_DIR 向上 → **打包态 exe 所在目录向上**（含 resources/
  子布局两种产物形态）。此前打包态只有编译机绝对路径，用户机必然找不到
  内核 → `?` 直接退出不开窗。
- **装配失败 → 恢复页而非退出**：setup 中 supervisor 装配（find_repo_root /
  Supervisor::new / spawn_boot）抽出为 start_supervisor，失败仅记录
  boot_error 并把主窗导航到恢复页；恢复页展示 no-kernel 状态与原因，
  「重启内核 / 重新加载」按钮重新装配（用户补齐安装产物后无需重启应用）。
- **托盘初始化失败降级**：日志告警即止，不影响主窗。
- **静态页服务启动失败降级**：data: 内嵌提示页（percent-encode，无 IPC），
  保住开窗底线。
- 语义对齐 Electron 瀑布原则：内核起不来时 App 仍可见、可进日志、可重试。
- 测试：locate_repo_root 候选命中/无效、env 覆盖（合法命中 + 非法报错）、
  percent-encode（ASCII 保留 + 中文 UTF-8 三字节）——workspace **106/0 零警告**。

### 「兼容性不报错」第二层加固（panic 面 + 坏配置自愈）
- **锁中毒容忍**：全量 `lock().unwrap()` → `unwrap_or_else(into_inner)`（80 处）
  ——任何线程持锁 panic 后其余命令照常工作，不再级联变僵尸（窗开着但全报错）。
- **全局 panic hook**：panic 落盘 `logs/panics.log`（无依赖时间戳）+ stderr，
  不再静默消失；进程存活优先。
- **关键线程 panic 隔离**：boot 瀑布线程整体 catch_unwind → 异常转恢复页
  （enter_recovery_tx 兜底）；route_events 逐事件隔离，单事件路由异常不终结
  路由线程。
- **settings.json 损坏自愈**：坏 JSON / 顶层非对象 → 隔离 `.broken` 保留现场
  后从空配置继续（此前 set 的读-改-写会永远静默失败，lastWebPort 持续丢失）。
- **第二实例拉起**：tauri-plugin-single-instance（注册在最前）——双击图标而
  应用已在跑时聚焦既有主窗，不再报错退出；shell-core 锁文件保留为兜底。
- JS 垫片层审计确认已全程防御（try/catch + fire-and-forget 静默）。
- 测试：settings 自愈契约重写 2 例（隔离现场 + set/get 恢复；顶层非对象）、
  format_unix_secs 已知时间戳 3 断言、panic_payload_str 三形态——
  workspace **108/0 零警告**（build+test 双模式）。

### win-x64 安装包落地（NSIS）+ 安装态三缺陷修复（实测驱动）
- **打包链**：`scripts/stage-payload.sh`（内核 payload 暂存，排除 dist/
  devDeps electron 三件/unix node，约 500MB）→ resources 三映射
  （sidecar/ui/dsh-desktop → `<安装根>/resources/`）→ `npx @tauri-apps/cli
  build`（targets=["nsis"]，currentUser + 保数据 installerHooks）→
  `DSH Desktop_0.1.0_x64-setup.exe`（LZMA ~79MiB）。图标与 Electron 版
  build/icon.ico 逐字节一致（md5 相同）。
- **NSIS 钩子语法修正**：`${If} ${ProcessExists}` 是臆造宏（模板无此定义，
  makensis 报 _If 参数数错）→ 改用模板同款 `nsis_tauri_utils::FindProcess`
  + LogicLib 数字比较；本版 exe 的运行检测交给模板自带
  CheckIfAppIsRunning（紧随钩子执行）。
- **sidecar_cli 双布局解析**：曾只认开发检出 `<repo>/dsh-tauri/sidecar/`，
  安装布局（`resources/sidecar/`）下 node 秒退 Cannot find module → 瀑布
  终态恢复页且全程零 stderr（最难排查的静默故障）。现 dev/installed 两
  布局自动择一；run_sidecar_boot 失败路径补 eprintln 落痕。
- **幽灵环境变量修复（shell-core paths）**：DSH_HOME /
  DSH_TAURI_USERDATA 此前只有 Node 侧（sidecar）生效，Rust 侧
  DshPaths::resolve 根本不读——**便携版 userData 重定向在 Rust 侧从未
  生效**（冒烟实测：隔离 ud 为空、Rust 仍读真实 %APPDATA%）。现与
  sidecar resolveHome/resolveUserData 同口径：根目录直接替换；测试
  ENV_LOCK 串行化（并行用例互见实测）。
- **payload 根级脚本缺失修复**：暂存曾只带 package.json/main.js，而
  scripts/integration 经 `require('../../profile-manifest')` 直引根级
  运行时脚本（electron-builder files 白名单那批）——缺一件 boot 链即断。
  现全量 `*.js` + package.json。
- **find_repo_root 顺序修正**：exe 相对布局优先（编译机=测试机场景曾会
  用仓库检出遮蔽安装目录，实装验证失真）；CARGO_MANIFEST_DIR 降为兜底。
- **冒烟脚本** `scripts/smoke-installed.sh`：手拼安装布局（绝不跑真安装
  器——PREINSTALL 会静默卸载本机真实 Electron 版）、环境全隔离、
  LISTENING 端口 PID 差集判定（防本机正式版 node.exe 污染）、杀壳后
  差集归零验证 Job Object 收割。
- 全量验证：workspace cargo test **109/0 零警告**（新增生产覆盖通道
  用例）；冒烟 PASS 判据 = 隔离 profile 建立 + preview+内核双监听 + 杀壳
  零残留。

### 已知限制（v0.5.0 发布后，2026-08-21 更新）

- 平台覆盖：v0.5.0 仅产出 Windows x64 NSIS 安装包；Linux / macOS 产物与
  便携版、MSI 等形态随后续版本产出（CI 流水线已接，见 tauri-release.yml）
- Gitee 镜像仍为 Electron v0.4.1，Tauri 包暂未同步（国内用户暂走 GitHub）
- 客户端自更新（tauri-plugin-updater）：签名链已就绪（fail-closed），但
  更新源 endpoint（DSH_UPDATER_ENDPOINT/PUBKEY）尚未随发版配置注入——
  菜单「检查客户端更新」当前明确报 E_UPDATER_CONFIG 而非静默失败
- agent 更新：菜单为最简版本比对（本地 vs npm registry latest，就地展示
  hasUpdate），完整下载/替换链后续迭代
- backup-export 2MB 上限为上游 desktop-backup.js 原生行为（与 Electron 版一致）
- balance_refresh 为探活触发（数据仍由内核事件下行——单一投递契约保持）
- WSL 完整托管后续；当前三通道为配置存取 + 探活
- 备份/诊断导出为固定目录（文档/日志），系统对话框待接 tauri-plugin-dialog
- macOS 版未签名：Apple Silicon 首次打开需右键→打开或 `xattr -dr
  com.apple.quarantine`（与 Electron 线一致）
- 共享脚本 unit 套件 3 挂（Electron 壳退役后 preload.js/package.json 壳文件
  引用残留），属 Electron 线测试债待清理，不影响 Tauri 线
