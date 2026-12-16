'use strict';

// sync-companion-plugins.js CLI 的端到端测试（node --test，全部落在隔离临时
// 目录，绝不触碰真实 ~/.dsh）：
//   A. 空 DSH_HOME 首次同步：20 个配套包落盘、patch 条目/禁用块/bundle 登记
//      与共享实现一致；
//   B. 二次同步零写入（全树 size+mtime 不变）；
//   C. dry-run 零落盘；
//   D. --with-patches：对临时伪造的 dsh 包应用运行时补丁（闪跳 + keyed slot
//      兼容），二次运行幂等；补丁内容与 main.js 共用同一变换；
//   E. 用户手写 disabled 条目被尊重（不重复 insert）。
// 用法：node --test scripts/test/unit-sync-cli.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '..', '..');
const cli = path.join(repoRoot, 'scripts', 'sync-companion-plugins.js');
const {
  FLASH_OLD, FLASH_NEW,
  SLOT_KEY_COMPAT_OLD, SLOT_KEY_COMPAT_MARKER,
  SLOT_UNKEYED_COMPAT_OLD, SLOT_UNKEYED_COMPAT_MARKER,
} = require('../lib/runtime-patches');
const { COMPANION_PLUGINS } = require('../lib/companion-plugins');

function tmpdir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-sync-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCli(t, home, extraArgs = []) {
  // 输出不经过管道（沙箱限制），只断言落盘结果。
  // PATH 收口到 System32：CLI 的 findDshPackageDir 会经 PATH 探测 `dsh` 命令，
  // 环境 PATH 上的真实 dsh（如 harness 安装）会被当作配套件的 profile manifest
  // 对账目标——测试必须封闭，绝不触碰真实环境。System32 保证 where.exe
  // （commandLocations 用）可用。
  const res = spawnSync(process.execPath, [cli, home, ...extraArgs], {
    cwd: repoRoot,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    stdio: 'ignore',
    env: {
      ...process.env,
      DSH_HOME: '',
      PATH: process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32') : '',
    },
  });
  assert.strictEqual(res.status, 0, `CLI 应正常退出（signal=${res.signal}）`);
}

/** 全树 (relPath -> size:mtimeMs) 快照。 */
function snapshotTree(root) {
  const map = new Map();
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else {
        const st = fs.statSync(full);
        map.set(path.relative(root, full), st.size + ':' + st.mtimeMs);
      }
    }
  };
  walk(root);
  return map;
}

test('sync CLI: 空 DSH_HOME 首次同步落盘正确（包/条目/禁用块）', (t) => {
  const home = tmpdir(t);
  runCli(t, home);
  const profileDir = path.join(home, 'profiles', 'web');
  const nm = path.join(profileDir, 'node_modules');
  // 全部配套包落盘
  for (const p of COMPANION_PLUGINS) {
    assert.ok(fs.existsSync(path.join(nm, p.name, 'package.json')), '包应落盘: ' + p.name);
  }
  // manifest 不凭空创建（交给 dsh 首次启动初始化）
  assert.ok(!fs.existsSync(path.join(profileDir, 'package.json')), 'CLI 不得凭空创建 profile manifest');
  // patch：非 bundle 插件 insert 条目；bundle 插件不写 insert
  const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
  for (const p of COMPANION_PLUGINS) {
    const isBundleDeclared = (() => {
      const pkgPath = path.join(repoRoot, 'assets', 'plugins', p.name.includes('/') ? p.name.slice(p.name.indexOf('/') + 1) : p.name, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      return !!(pkg && pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch);
    })();
    if (isBundleDeclared) {
      assert.ok(!patch.includes(`- insert:\n    - id: ${p.id}\n`), 'bundle 插件不得写 insert: ' + p.id);
    } else {
      assert.ok(patch.includes(`- insert:\n    - id: ${p.id}\n      name: '${p.name}'`), '非 bundle 插件应写 insert: ' + p.id);
    }
  }
  // harness-pet 的默认禁用块（PET_DISABLE_BLOCK）随该伴随件 v1.0.0 退役一并从
  // sync CLI 与 patch-surgery 拆除，故此处不再断言其写入。
  // billion-context（2026-11-09 取代 billion-context-dsh）在 2026-11-23 之前是「默认启用、
  // 同步器不写禁用行」；用户报障后改为**默认关闭**——只写 bili-native 一条禁用行，且
  // bili-compaction-gate 必须留在启用态（否则四个出厂预设的 inject 永久 pending）。
  // 旧 compaction-acp 禁用行仍须已被 RETIRED_COMPANIONS 撤账。
  assert.ok(!patch.includes('- id: compaction-acp'), '旧 compaction-acp 禁用行必须已被撤账');
  assert.ok(patch.includes('- id: bili-native\n  disabled: true'), 'billion-context 默认关闭：必须写 bili-native 禁用行');
  assert.ok(!/(?:^|\n)\s*-?\s*id:\s*bili-compaction-gate\b/.test(patch), 'bili-compaction-gate 不得被禁用（会话创建会永久 pending）');
  assert.ok(patch.includes('只禁本条目：bili-compaction-gate 必须保持启用'), '禁用块内必须保留 gate 约束注释');
});

test('sync CLI: 二次同步零写入；dry-run 零落盘', (t) => {
  const home = tmpdir(t);
  runCli(t, home);
  const before = snapshotTree(home);
  runCli(t, home);
  const after = snapshotTree(home);
  assert.deepStrictEqual(after, before, '二次同步必须零写入（全树 size+mtime 逐文件一致）');
  // dry-run：全新目录零落盘
  const dryHome = path.join(tmpdir(t), 'dry-home');
  runCli(t, dryHome, ['--dry-run']);
  assert.ok(!fs.existsSync(dryHome), 'dry-run 不得创建任何目录');
});

test('sync CLI: --with-patches 应用闪跳与 slot 兼容补丁且幂等', (t) => {
  const home = tmpdir(t);
  // 0.1.2-alpha.1：dsh-client-runtime 分解为 dsh-api-session-controller，闪跳
  // 修复（mergeOrderedBaseline 保留本地新会话）落点迁至 session-controller。
  const runtimeFile = path.join(home, 'profiles', 'node_modules', '@deepseek-ai', 'dsh-api-session-controller', 'lib', 'client.js');
  // 0.3.0-rc.2：ui-slots 的 register 实现从 lib/index.js 迁到 lib/client.js（exports './client'）。
  const slotsFile = path.join(home, 'profiles', 'node_modules', '@deepseek-ai', 'dsh-client-ui-slots', 'lib', 'client.js');
  const runnerFile = path.join(home, 'profiles', 'node_modules', '@deepseek-ai', 'dsh-cordis-client-runner', 'lib', 'client.js');
  fs.mkdirSync(path.dirname(runtimeFile), { recursive: true });
  fs.mkdirSync(path.dirname(slotsFile), { recursive: true });
  fs.mkdirSync(path.dirname(runnerFile), { recursive: true });
  fs.writeFileSync(runtimeFile, `const x = ${JSON.stringify('prefix ' + FLASH_OLD + ' suffix')};\n`);
  fs.writeFileSync(slotsFile, 'before\n' + SLOT_KEY_COMPAT_OLD + '\nafter\n');
  fs.writeFileSync(runnerFile, 'before\n' + SLOT_UNKEYED_COMPAT_OLD + '\nafter\n');
  runCli(t, home, ['--with-patches']);
  const runtime = fs.readFileSync(runtimeFile, 'utf8');
  assert.ok(runtime.includes(FLASH_NEW) && !runtime.includes(FLASH_OLD), '闪跳修复应落盘');
  const slots = fs.readFileSync(slotsFile, 'utf8');
  assert.ok(slots.includes(SLOT_KEY_COMPAT_MARKER) && slots.includes('options={...options,key:options.id}'), 'keyed slot 旧 id 兼容补丁应落盘');
  const runner = fs.readFileSync(runnerFile, 'utf8');
  assert.ok(runner.includes(SLOT_UNKEYED_COMPAT_MARKER) && runner.includes('env.pkg.pluginId || env.pkg.packageId'), 'keyed slot 无 key 兼容补丁应落盘');
  // 幂等：二次运行字节级不变
  const r1 = fs.readFileSync(runtimeFile);
  const s1 = fs.readFileSync(slotsFile);
  const u1 = fs.readFileSync(runnerFile);
  runCli(t, home, ['--with-patches']);
  assert.deepStrictEqual(fs.readFileSync(runtimeFile), r1, '闪跳补丁二次运行不得改写');
  assert.deepStrictEqual(fs.readFileSync(slotsFile), s1, 'keyed slot 旧 id 兼容补丁二次运行不得改写');
  assert.deepStrictEqual(fs.readFileSync(runnerFile), u1, 'keyed slot 无 key 兼容补丁二次运行不得改写');
});

test('sync CLI: 尊重用户手写 disabled 条目，不重复 insert', (t) => {
  const home = tmpdir(t);
  const profileDir = path.join(home, 'profiles', 'web');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'),
    '# 用户配置\n- id: balance\n  disabled: true\n');
  runCli(t, home);
  const patch = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
  assert.strictEqual((patch.match(/id: balance/g) || []).length, 1, '用户禁用的插件不得再 insert');
  assert.ok(patch.includes('disabled: true'), '用户禁用条目原样保留');
  // 「其它插件照常注册」不能写死名字：file-changes 自 v1.0.0 远端更新起改为自己声明
  // dsh.bundle.patch（内核直接装载它随包的 cordis.patch.yml），profile 层不再出现它的
  // insert 行——那是「首个同步」用例已单独锁住的正确形态。这里从清单现算一个
  // 仍需 CLI 代写登记行的非 bundle 配套件。
  const nonBundle = COMPANION_PLUGINS.find((p) => {
    const dir = p.name.includes('/') ? p.name.slice(p.name.indexOf('/') + 1) : p.name;
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'assets', 'plugins', dir, 'package.json'), 'utf8'));
    return !(pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch);
  });
  assert.ok(nonBundle, '清单里应仍有非 bundle 配套件（否则本断言失去意义）');
  assert.ok(patch.includes(`- id: ${nonBundle.id}`), '其它插件照常注册: ' + nonBundle.id);
});

test('sync CLI: 卸载标记（removed: true）的配套 bundle 从 manifest 移除，且不进隔离记录', (t) => {
  const home = tmpdir(t);
  const profileDir = path.join(home, 'profiles', 'web');
  fs.mkdirSync(profileDir, { recursive: true });
  // 预置 manifest：核心 + 已卸载的 balance 配套（残留登记，包目录已被删）
  fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web', private: true, dependencies: {},
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-balance'] } },
  }, null, 2) + '\n');
  // 卸载标记（插件管理写入的形态）
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'),
    '# dsh web profile patch（由 DSH Desktop 维护）\n- id: balance\n  removed: true\n');
  runCli(t, home);
  const manifest = JSON.parse(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'));
  assert.ok(!manifest.dsh.profile.bundles.includes('@deepseek-ai/dsh-balance'), '已卸载的配套 bundle 应从 manifest 移除');
  assert.ok(manifest.dsh.profile.bundles.includes('@deepseek-ai/dsh-base'), '核心登记不得受影响');
  assert.ok(!fs.existsSync(path.join(profileDir, 'dsh-desktop.broken-bundles.json')),
    '卸载属用户主动意图，不得写入隔离记录');
  // 幂等：二次运行 manifest 不再改动（已移除的登记不得被重新加回）
  const afterFirst = fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8');
  runCli(t, home);
  assert.strictEqual(fs.readFileSync(path.join(profileDir, 'package.json'), 'utf8'), afterFirst, '二次同步 manifest 零写入');
});
