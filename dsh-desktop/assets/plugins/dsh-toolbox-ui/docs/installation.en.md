# Install and Upgrade

[中文](installation.md) | **English**


This document distinguishes between a regular install and a local development install. For real use, prefer GitHub, npm, or a tarball; do not rely on a `link:` into a development directory long term.

## Requirements

- Version 2.5.0 admits DeepSeek Harness `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1` and its release matrix verifies `0.3.0-rc.5`, `0.4.0-rc.1` and `0.4.0-rc.2`. The matching toolchains are Cordis 4.2.1 / Loader·Include 1.2.1 and Cordis 4.3.0 / Loader·Include 1.3.0. The development baseline is `0.4.0-rc.1`. Later versions are no longer declared incompatible up front; runtime capability checks and drift tests keep checking compatibility.
- An initialized `web` profile
- Node.js and pnpm callable normally by DSH's plugin commands

The plugin declares the DSH host API as `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1` in both `peerDependencies` and `engines.dsh`; `@deepseek-ai/cordis` is `>=4.2.1` and `@deepseek-ai/cordis-plugin-loader` is `>=1.2.1`. `0.3.0-rc.4` and the 0.4.0 alpha/beta releases are outside admission; `0.4.0-rc.3`, stable 0.4.0 and later versions are no longer blocked up front by the version range. Published historical releases remain available for older hosts.

Historical loader regression notes (`0.2.0` / `0.2.1` are a **past** window, unsupported since this release; both adaptations below are still in the code because they are the facts of that history):

- **Startup-error propagation**: 1.0.3 throws from `Entry.update()` when `apply` fails, so `loader.create()` itself rejects; 1.0.6 only logs it, so `create()` always resolves and the error hangs off the fiber. The plugin waits on `fiber.await()` instead — otherwise adding a server that cannot connect would not roll the patch back.
- **What a dispose writes**: 1.0.3's unload handler had an `_disposing` early-return guard; 1.0.6 dropped it, so `fiber.entry.parent.tree.write()` really runs — for an include-subtree entry that is `Include.write()`, which writes the base config together with **every remaining patch row**. The plugin marks the entry `disabled` before removing it (the only remaining early-return criterion in that handler); otherwise removing one server would bake its siblings' patch rows into `cordis.yml`.

The development baseline tracks `0.4.0-rc.1` (Cordis 4.3.0 / Loader·Include 1.3.0) and mirrors every peer dependency (plus a test-only `@deepseek-ai/dsh-typert-loader`, see [Design and Limitations](design.en.md#how-the-version-range-is-chosen-and-what-it-does-not-cover)); after upgrading DSH, run `pnpm install && npm test` to verify.

## Install

> Starting with v2.4.3, installation admission is forward-open and keeps three verified matrix legs (`0.3.0-rc.5`, `0.4.0-rc.1`, `0.4.0-rc.2`). Later versions pass the version gate when their host capabilities remain compatible; if Desktop reports a capability mismatch, please attach the diagnostic and host version to an issue.

Installing via npm is recommended: the `^2.x` range in the package lets a later `dsh plugin update` upgrade minor versions automatically.

```sh
dsh plugin --profile web add dsh-toolbox-ui@^2.5.0
```

You can also pin a GitHub release tag (useful when you need to lock a specific version):

```sh
# 固定 release tag
dsh plugin --profile web add github:Imzl-zl/dsh-toolbox-ui#v2.5.0

# 或固定某个 commit
dsh plugin --profile web add github:Imzl-zl/dsh-toolbox-ui#<commit>
```

Both approaches give **exactly the same code and runtime behavior** (the package ships a prebuilt `lib/`, so there is no need to run `prepare` or configure `allowBuilds`); the only difference is upgrades: a `^2.x` range can be advanced automatically by `dsh plugin update`, whereas a tag/commit is an immutable spec and `update` only re-resolves the same spec.

If you previously installed from a local development directory or with a different spec, remove the old dependency first:

```sh
dsh plugin --profile web remove dsh-toolbox-ui
```

After the install completes, restart the Web Host:

```sh
dsh web
```

## Verify the install

Check the profile's effective configuration:

```sh
dsh --profile web --dump-config
```

The output should contain:

```yaml
id: mcp-manager-ui
name: dsh-toolbox-ui
```

After opening DSH Web, the MCP management button should appear in the lower right corner. The panel can read the MCPs in the current profile and enable/disable, edit, reconnect, and delete the manageable entries.

On DSH 0.3, setting built-in `cua_run_code` to "On demand" also delays the long Computer Use API guidance. After `tool_search` discovers CUA, the next top-level model request receives the Host's original instructions. Desktop authorization and approval are unchanged.

On DSH 0.3, setting a global/profile MCP server to "On demand" also withholds its server instructions until one of that server's tools is discovered; resident servers and project connections are unaffected. In PTC, a same-program discovery is followed by a call before the next request carries the instructions.

Installing the plugin or starting the Web Host does not automatically install the bundled MCPs. When needed, open the panel, click "Bundled MCPs", select Exa, Tavily, Firecrawl, Chrome DevTools, or Playwright, and then confirm the install. Configurations of the same kind that already exist in the current profile, in another bundle, or in an Agent preset are shown as "configured" and skipped; they are not overwritten. The first three use the official no-key quota endpoints by default; Chrome DevTools and Playwright are launched via the local `npx` and require the corresponding Node.js/browser prerequisites.

## Upgrade

```sh
dsh plugin --profile web update dsh-toolbox-ui
```

Restart `dsh web` after upgrading.

The behavior differs depending on the spec used at install time:

| Install spec | Effect of `update` | How to cross versions |
|---|---|---|
| `dsh-toolbox-ui@^2.5.0` (npm, recommended) | Automatically upgrades to the latest minor version within `^2.x` | Already automatic |
| `github:...#v1.4.0` (tag) | Re-resolves the same tag, **does not move** | Switch to a new tag and `add` again: `... #<new tag>` |
| `github:...#<commit>` | Same as above, pinned to the commit | `add` again with a new commit/tag |
| `github:...#main` (branch) | Pulls the latest main | Already automatic; but not recommended for production (no release gate) |
| `link:<local dir>` (development) | Not applicable | `git pull` in the checkout and restart `dsh web` |

Why a tag does not cross versions automatically: `dsh plugin` is a thin forwarder for `pnpm`, and `update` is just "re-resolve once according to the spec in package.json", while a git tag is an immutable spec with no range semantics (`pnpm update --help`: "Updates packages to their latest version **based on the specified range**").

The panel has a built-in update notice and one-click upgrade (it checks the **latest of this package** on the npm registry, at most once a day, can be turned off, and never acts on its own; it only installs when you click "Upgrade"). Users who installed from npm can also upgrade with the command-line `update`; the two are equivalent. Every release is published to both npm and GitHub Releases, and the two versions match.

## Release process (maintainers)

npm and GitHub Releases must be **updated in the same release**: users upgrade from npm, and the panel's update notice asks precisely for the latest of this package on npm. If the two versions disagree, you get "the notice says there is a new version, but `update` does not fetch it". Both are handled by `.github/workflows/release.yml` on a tag push. Publishing requires CI to pass on that exact commit, including all supported hosts, and the tag to match the `package.json` version. A manual `workflow_dispatch` only validates the workflow; there is no publish switch that bypasses the tag check.

### One-time setup (do this once)

1. **The first publish must be done locally and interactively**: npm requires a 2FA challenge for publishing, and the package must already exist before you can configure a trusted publisher in the package settings.

   ```sh
   npm login    # 会话 token 有效期 2 小时，发布时会弹 2FA 挑战
   npm publish
   ```

2. On npmjs.com, go to that package's Settings → **Trusted Publisher** → GitHub Actions, and fill in: organization/user `Imzl-zl`, repository `dsh-toolbox-ui`, workflow filename `release.yml` (an environment may also be specified).
   ⚠️ The repository here is the **GitHub repository name**, and it must match the repository's current slug — the repository was renamed from `dsh-mcp-manager-ui`, and if you rename it without updating this entry, `npm publish` is rejected (the repository name is what the OIDC credential carries). Failure is safe: that CI step turns red and no Release is created.
3. Afterwards, optional but recommended: set the package's Publishing access to **Require two-factor authentication and disallow tokens** — trusted publishing is unaffected by this restriction (it uses OIDC, not a token), and long-lived write credentials thus become entirely unusable.

### Every release

```sh
# 1) 改版本：package.json + README/docs 里的版本与 tag 引用 + lib/whats-new.js 的更新条目
#    + .github/release-notes/v<新版本>.md（后面两项缺一项，下面的 npm test 就会红）
npm test

# 2) 真机过一遍（触发条件见下），**必须在打 tag 之前**
dsh web    # 打开面板点一遍

# 3) Prefer a short-lived branch; contributors use a PR, while repository administrators may use the main ruleset bypass
git switch -c release/vX.Y.Z
git add -A && git commit -m "chore(release): X.Y.Z"
git push -u origin release/vX.Y.Z
gh pr create --base main

# Once the version commit is on the latest main, tag it (CI verifies tag/version)
git switch main && git pull --ff-only
git tag -a vX.Y.Z -m "dsh-toolbox-ui X.Y.Z" && git push origin vX.Y.Z
```

The `Protect main` ruleset requires contributors to use PRs and pass the required checks; repository administrators have a bypass, so a solo maintainer may push commits directly to `main`. A PR is a collaboration/review convention, not a Git requirement, and the author does not need to approve their own PR. CI runs on every push to `main` and on every tag; publishing still happens only from a version tag.

Pushing a version tag runs CI on that commit. The pack job builds one tgz. The three-platform CLI flow and three-host matrix download and unpack that same artifact, then run their real commands and complete test suites. Only after all checks pass and the tag matches `package.json` can the job run `npm publish` and `gh release create`. A manual run only verifies the candidate.

Pack the candidate once, record its SHA-256 and pass the same file to all three verified hosts with `node scripts/host-matrix.mjs --host <version> --artifact <tgz>`. Through `DSH_RELEASE_PLUGIN_ROOT`, the matrix and three-platform CLI flow point real session, workspace, skill, Slim and Tool Search entry points at the unpacked artifact. Repository source is only test-driver code and is not used as a fallback when the artifact is missing files.

The release channel is decided by the tag version, in exactly one place: a prerelease containing `-` (such as `2.0.0-rc.1`) publishes to npm's `next` and creates a GitHub pre-release; only a stable version without `-` goes to `latest` and creates a normal Release. `latest` previously served users still on 0.2.1 and earlier hosts through `1.16.4`, so a prerelease must never overwrite it.

**When the real-machine check in step 2 is mandatory**: the client half is tested against a stand-in — the component cannot be rendered in node (see [Design and Limitations](design.en.md#how-the-version-range-is-chosen-and-what-it-does-not-cover)), so an all-green CI still does not prove that the panel displays. Therefore **whenever the change touches `lib/client.js` or advances the DSH baseline, you must do it**: start `dsh web`, confirm that the sidebar entry opens the panel and that the floating button is in place, then click through import / preview / enable-disable once each.

Why this cannot be delegated to CI: the symptom of this class of failure is a **blank panel**, and it does not turn any test case red (the registration contract is fine; it simply fails to render). A host changing a slot is the typical change of this kind — the `0.1.6-alpha.2` release notes contain "客户端 Session 会话支持多实例共存，相关 API 及 slot 有变化", and advancing the baseline to `0.1.7-rc.1` on 2026-09-24 and to `0.1.7-rc.2` on 09-28 also falls into this class, which is why it is fixed as a checklist item rather than left to memory. Pure Host-side changes (`lib/index.js`, `lib/workspace-*.js`, etc.) can skip this step.

**Release notes are mandatory**, with the draft in `.github/release-notes/vX.Y.Z.md` (do **not** put it in `docs/`, since docs are published to npm with the package); if a draft exists it is used, otherwise it falls back to `--generate-notes`. Even when a version change is merged through a PR, generated notes can still be sparse, and the panel's update notice points users to that release page. `test/package-contract.test.mjs` catches "version bumped but no draft written", so it turns red locally before you push the tag.

**The in-app "Update to vX" notice is a separate matter**: its source of truth is `lib/whats-new.js` (published with the package; the host's `whatsNew` RPC forwards it directly), and before releasing you must write the entry for the current version into it — `test/whats-new.test.mjs` catches "version bumped but no update content written". One entry is enough; it need not match the GitHub Release notes word for word.

### Do not bypass CI locally

There is one release path: once the version commit is on `main`, push a `vX.Y.Z` tag and let `release.yml` reuse CI on that commit, verify the version, and publish. Administrators can update `main` through the `Protect main` bypass, but publishing is still gated by the tag workflow. `npm publish` does not run a build (the package already contains `lib/`, and there is no `prepare`/`prepublishOnly`), so a local publish can easily upload uncommitted input, code that did not pass the matrix, or files that do not match the tag; do not bypass the three-host matrix or the tag/version checks.

## Uninstall

```sh
dsh plugin --profile web remove dsh-toolbox-ui
```

Uninstalling the plugin does not automatically delete the existing `@deepseek-ai/dsh-mcp-client` entries in the current profile.

## Local development install

Only local development uses a directory install:

```sh
cd C:\path\to\dsh-toolbox-ui
pnpm install
dsh plugin --profile web add C:\path\to\dsh-toolbox-ui
```

After changing Host code you need to restart `dsh web`; whether the browser bundle hot-reloads depends on the current DSH's client HMR status.

## Troubleshooting

### `Remote package ... is already registered`

The plugin has been assembled more than once. Confirm that there is only one `mcp-manager-ui` entry across the bundle, the profile patch, Agent presets, and any extra `--patch`.

### `file access denied under workspace-write mode`

An older version incorrectly wrote the profile through the session filesystem. The current version uses a Host atomic write with a fixed target and does not require switching to `danger-full-access`. Upgrade the plugin and restart the Web Host.

### The panel is visible, but changes revert immediately

First look at the error message on the page, then confirm that the profile file is not being edited concurrently by another process. The plugin uses a content version check and refuses to overwrite when an external modification is detected.

### A project MCP shows "mount failed" or "scope fault"

These are not the same class of failure, and the banner at the top of the panel and the marker on the row tell you which one it is:

- **Mount failed**: this plugin failed to mount during the **session mount phase** (the `agent/created` serial listener) (`${VAR}` evaluating to empty, startup failure under `failOnStartupError: true`, tool registration rejected, etc.). Open the row's details to see the specific reason.
- **Scope fault**: the connection itself is fine, but the tools are not in the shared scope layer (they landed in the global layer). The cause is that `@deepseek-ai/dsh-scope` resolves to two module instances between the host and the plugin (scope tags are Symbols inside the module). Check two things first:
  1. Whether the profile's `pnpm-workspace.yaml` still has the shape the official tooling writes — it must carry **`autoInstallPeers: false`**, otherwise pnpm installs the 9 `@deepseek-ai/dsh-*` peers into the profile's own `node_modules`, and the plugin resolves a second copy of the host packages (this is exactly what the official comment says to avoid).
  2. Whether there is only one copy of `@deepseek-ai/dsh-scope` in the installed dependency tree.
  Once fixed, restart `dsh web` to recover.

Multiple sessions on the same project do not collide on `serverName` due to concurrency: a project MCP shares one connection per `(project, serverName)` (since 0.1.5, `mcp-client` deduplicates by registration scope), so this error does not appear just because "two sessions are open on the same project".
