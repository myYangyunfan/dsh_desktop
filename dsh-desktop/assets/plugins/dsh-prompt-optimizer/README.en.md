<div align="center">
  <img src="docs/assets/logo.svg" alt="dsh-prompt-optimizer" width="76" height="76" />

  <h1>dsh-prompt-optimizer</h1>

  <p>
    <strong>Prompt Optimizer Plugin for DeepSeek Harness</strong><br />
    One-click prompt diagnosis and rewriting right beside the composer — streamed live over SSE, context-aware, and undoable.
  </p>

  <p>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/releases/latest"><img src="https://img.shields.io/github/v/release/Y1X1n/dsh-prompt-optimizer?style=flat-square&label=Release&color=4D6BFE" alt="Release" /></a>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Y1X1n/dsh-prompt-optimizer/ci.yml?style=flat-square&label=CI" alt="CI" /></a>
    <a href="https://www.npmjs.com/package/@y1x1n/dsh-prompt-optimizer"><img src="https://img.shields.io/npm/v/@y1x1n/dsh-prompt-optimizer?style=flat-square&label=npm&color=cb3837" alt="npm" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License: MIT" /></a>
    <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/stargazers"><img src="https://img.shields.io/github/stars/Y1X1n/dsh-prompt-optimizer?style=flat-square&logo=github" alt="Stars" /></a>
    <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square" alt="PRs Welcome" /></a>
  </p>

  <p>
    <a href="README.md">简体中文</a> ·
    <strong>English</strong> ·
    <a href="README.simple.md">🐣 Beginner Guide (中文)</a>
  </p>

  <p>
    <a href="#quick-start">Quick Start</a> ·
    <a href="#features">Features</a> ·
    <a href="#screenshots">Screenshots</a> ·
    <a href="#configuration">Configuration</a> ·
    <a href="#how-it-works">How It Works</a> ·
    <a href="#compatibility">Compatibility</a> ·
    <a href="#faq">FAQ</a>
  </p>
</div>

<br />

<div align="center">
  <img src="docs/screenshots/optimize-panel.png" alt="Result panel: five-dimension diagnosis and rewritten prompt streamed live, with replace, undo, and copy" width="100%" />
  <p><sub>Full mode in action: type a draft → click <strong>✨ Optimize</strong> → five-dimension diagnosis and rewrite stream live over SSE with route and latency badge.</sub></p>
</div>

> [!TIP]
> **First time using DSH plugins?** Check out the [🐣 Beginner Guide (中文)](README.simple.md) — plain-language walkthrough, up and running in three steps.

---

## Why Use It

Jotting down a quick draft like *"Write me a leave request"* or *"Turn that passphrase into a catchy reminder"* often leaves the model guessing or asking follow-up questions. `dsh-prompt-optimizer` lives right inside the DeepSeek Harness composer — no popups, no tab switching, reusing your current session's model route by default — turning rough thoughts into crisp, faithful prompts:

| Scenario | Your Draft | Strategy & Outcome |
| --- | --- | --- |
| **Fresh session / No context** | `Help me write a leave request` | **Structured template rewrite**: fills in task goal, required fields, constraints, and output format; missing specifics (dates, names) are marked as `[TODO: …]` instead of invented. |
| **Multi-turn / With context** | `Turn that passphrase into a catchy reminder` | **Distill-intent + polish**: reads recent turns (e.g. an earlier passphrase), preserves your original framing without forcing a template, and never resurfaces directions you already rejected. |

---

## Quick Start

Check your host version first with `dsh --version`. The DSH `0.4.0-rc.1` npm CLI requires Node.js `^24.22.3 || >=26.13.1`. For the official Desktop app, use its bundled CLI and the `desktop` profile.

### 1. From npm (Recommended, simplest)

**Web (npm CLI)**

```sh
dsh plugin --profile web add @y1x1n/dsh-prompt-optimizer
```

Restart `dsh web` and refresh the browser — the **✨ Optimize** button appears beside the composer.

**Official Desktop App (Windows PowerShell example)**

After the desktop app initializes its `desktop` profile on first launch, **fully quit the app**, install with the app's bundled CLI, and relaunch (replace `E:\Deepseek-Harness` with your install path; on macOS/Linux use the CLI inside the app bundle — do not manage `desktop` with the npm CLI):

```powershell
& 'E:\Deepseek-Harness\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add @y1x1n/dsh-prompt-optimizer
```

### 2. From GitHub Releases (tarball, no build)

Download `y1x1n-dsh-prompt-optimizer-<version>.tgz` from the [Releases page](https://github.com/Y1X1n/dsh-prompt-optimizer/releases/latest), then run in the download directory:

```sh
dsh plugin --profile web add ./y1x1n-dsh-prompt-optimizer-<version>.tgz
```

<details>
<summary><strong>More installation options (GitHub source / Local build) & Uninstall</strong></summary>

#### From GitHub

```sh
dsh plugin --profile web add github:Y1X1n/dsh-prompt-optimizer
```

The package self-builds via `prepare` (Node only, no monorepo required). pnpm ≥10 blocks build scripts on first install — add the package name to `allowBuilds` in that profile's `pnpm-workspace.yaml` as prompted, then retry. Pinning a commit is recommended: `github:Y1X1n/dsh-prompt-optimizer#<sha>`.

#### From Local Source (tarball)

```sh
cd dsh-prompt-optimizer
npm install --legacy-peer-deps   # prepare hook builds lib/ automatically
npm pack                          # produces y1x1n-dsh-prompt-optimizer-<version>.tgz
dsh plugin --profile web add ./y1x1n-dsh-prompt-optimizer-<version>.tgz
```

> **Windows note**: `dsh plugin add ./directory` uses pnpm `link:`, which currently misparses Windows drive-letter colons as protocol separators and creates a broken symlink. Use the `.tgz` tarball above for local installs on Windows; directory links work on macOS/Linux.

#### Uninstall

```sh
dsh plugin --profile web remove @y1x1n/dsh-prompt-optimizer
```

Restart `dsh web` (or relaunch the Desktop app) and refresh the page after installing, upgrading, or removing.

</details>

---

## Features

### Native, Flow-Preserving Streaming UX
- **Embedded composer trigger**: Adds a **✨ Optimize** button to the right of the composer toolbar (disabled when empty, subtle breathing animation while running). Results stream into a dock panel above the input box over SSE with live stage indicators (waiting / analyzing / writing) and elapsed seconds.
- **Rewrite-first & fast default**: **Fast mode** is enabled by default (rewrite only — roughly half the output tokens and latency). In **Full mode**, the rewritten prompt streams first so you can copy it immediately, followed by a five-dimension diagnosis (goal clarity / context / constraints / structure / output spec).
- **Safe replace & one-click undo**: Actions for **Replace Input** (with **Undo**, automatically invalidated once you edit the replaced text), **Copy**, **Re-optimize**, and **Close**. The panel closes automatically when you send a message or clear the composer.
- **Cancel without losing work**: Press `Esc` while streaming to freeze and keep everything generated so far — review, copy, or re-optimize. Press `Esc` while idle to dismiss the panel.
- **Native polish**: Session-scoped isolation prevents cross-tab leaks; auto-follow scrolling pauses when you scroll up and resumes at the bottom; styled exclusively with Harness `--dsw-alias-*` tokens to follow light/dark themes and Chinese/English locales automatically.

### Dual-Strategy & Fidelity Engine
- **Context-aware dual strategy**: Empty sessions (or context disabled) use a **structured template** (role / task / constraints / output format). Ongoing conversations switch to **distill-intent + polish** — reading up to 8 turns / 1600 chars with a **guaranteed floor for user messages** (so verbose agentic tool steps never crowd out what you asked), keeping your framing, skipping already-answered questions, and honoring your **do-not-enter set** of rejected directions. The meta-prompt strictly forbids answering or continuing the conversation.
- **Fidelity discipline** (inspired by `Fishsb/dsh-prompt-enhancer`): Enforces semantic equivalence, marks inferences explicitly (*"unless otherwise specified / by default"*), and runs an element-by-element **fidelity self-check** that outranks length targets (under 500 chars for simple tasks; the rewrite *is* the prompt, with no chatter), backed by few-shot examples.
- **Lightweight memory chain**: Edit the optimized draft and click Optimize again, and the prior result rides along as continuity context (preserving confirmed decisions while adjusting around your edits). Same-text retries, cross-session calls, and degraded full-mode outputs never ride along; the chain resets on send or panel close and follows the context toggle.
- **Slash-command safe**: Drafts like `/goal help me …` optimize only the body and re-attach the command prefix on replace; bare commands with no body are rejected up front.

### Routing, Resilience & Model Compatibility
- **Dynamic routing & failover**: Reads the active session's `provider/model` live on every click, or pins a dedicated model in settings. Configure an optional **fallback model** for automatic failover on zero-output failures (the badge notes *"· fallback"* with hover diagnostics), plus a built-in **Test connection** probe (32 tokens / 20s cap).
- **Reasoning-model & long-draft friendly**: Clamps reasoning effort to the **lowest tier** by default (dramatically cutting pre-first-token stalls on reasoning models). **Adaptive output cap** scales max tokens with estimated input length (full ×2 / fast ×1.5, up to 32768), and real truncations still display partial output with a clear warning.
- **Format tolerance & watchdog**: Handles marker whitespace variants (e.g. `<<< ANALYSIS >>>`); fast mode treats single-section output as compliant even without markers — ideal for third-party or free models, streaming raw text live character by character. A client-side **timeout watchdog** (timeout + 5s margin) turns hung connections into clear errors.

---

## Screenshots

| DSH 0.4 Light Theme · Context-Aware Optimization | DSH 0.4 Native Settings & Live Probe |
| :---: | :---: |
| ![DSH 0.4 light theme context-aware optimization](docs/screenshots/dsh-040-rc1-optimize.png) | ![DSH 0.4 settings panel and connectivity test](docs/screenshots/dsh-040-rc1-settings.png) |
| **Dark Theme · Idle Composer Button** | **Dark Theme · Upstream Error Passthrough** |
| ![Idle composer with Optimize button](docs/screenshots/composer-idle.png) | ![Panel error state with one-click retry](docs/screenshots/panel-error.png) |

---

## Configuration

**Where to find settings**:
- **DSH 0.3 / 0.4**: Sidebar **Plugins → Installed → Prompt Optimizer**
- **DSH 0.2**: **Settings → Built-in plugins → Prompt Optimizer**
- **DSH 0.1**: **Settings → Plugins → Prompt Optimizer**

All fields are declared `.volatile()` for in-place updates — **changing settings never remounts the plugin**. The bottom bar includes a 20-step session undo history.

| Group | Setting | Default | Options / Range | Description |
| --- | --- | --- | --- | --- |
| **Model** | Optimizer model | Follow session | Any catalog route | Reads current session model per click when unset; supports `↻ Refresh` |
| **Model** | Fallback model | None | Any catalog route | Automatic failover when primary route fails with zero output |
| **Model** | Connectivity | — | Test connection | Sends a 32-token / 20s probe via the active route, reporting latency |
| **Parameters** | Output language | `中文` | `中文` / `English` | Language of the rewritten prompt (UI labels follow DSH locale) |
| **Parameters** | Mode | `Fast` | `Fast` / `Full` | Fast emits rewrite only (~half tokens & wait); Full adds 5D analysis |
| **Parameters** | Reasoning effort | `Lowest` | `Lowest` / `Follow session` | Clamps by intensity rank to reduce pre-first-token wait on reasoning models |
| **Parameters** | Max output tokens | `8192` | `1024`–`32768` | Base output cap per optimization call |
| **Parameters** | Timeout (seconds) | `120` | `10`–`600` | Per-call total timeout (client watchdog adds a 5s margin) |
| **Parameters** | Temperature | `0.2` | `0`–`2` | Low temperature keeps formatting tasks deterministic |
| **Context** | Include context | `On` | On / Off | Reads recent session turns (≤8 turns / 1600 chars) for intent-aware polish |
| **Context** | Adaptive output cap | `On` | On / Off | Raises output cap dynamically for long drafts (up to 32768) |

---

## How It Works

- **Host side** (`src/index.ts`): Registers `POST /dsh-prompt-optimizer/optimize` (SSE streaming) and `POST /dsh-prompt-optimizer/test-model` (probe), driving `ctx.llm`.
- **Client side** (`src/client/`): Mounts the trigger button in `conversation.input.right`, the result panel in `conversation.input.dock`, and the settings card across host versions automatically.

```mermaid
flowchart TD
    A["Click ✨ Optimize in Composer"] --> B["Client: Strip slash prefix · Read session model · Pull recent context"]
    B --> C["POST /dsh-prompt-optimizer/optimize (SSE)"]
    C --> D{"Host: Route Resolution & Strategy Fork"}
    D -->|"No context"| E1["Structured Template: Role / Task / Constraints / Format"]
    D -->|"Has context"| E2["Distill & Polish: User-first context · Respect rejected directions"]
    E1 --> F["ctx.llm.stream(): Low temp · Lowest effort · Auto fallback"]
    E2 --> F
    F --> G["SSE Live Stream: Rewrite first · Optional 5D Analysis"]
    G --> H["ResultDock: Replace (Undoable) · Copy · Memory Chain · Esc Keep Partial"]
```

---

## Compatibility

Declared range: `>=0.1.0-rc.7 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0` (latest release **v0.8.0**, type baseline pinned to DSH `0.4.0-rc.1` / Cordis `4.3` / Schemastery `3.20` / React `19`).

| DSH Series | Optimize & SSE | Settings & Model Catalog | Session Context | Auth & Key Notes | Details |
| --- | --- | --- | --- | --- | --- |
| **0.4.x** (`0.4.0-rc.1`) | ✅ Real-model Web E2E | ✅ Plugin details; prefers `remote:models` | ✅ Session event window | Owner login + origin fence | [0.4.0-rc.1 notes](docs/dsh-040-rc1-diff.md) |
| **0.3.x** (`rc.1`–`rc.4`) | ✅ Web E2E + fallback regression | ✅ Plugin details; falls back to `remote.models` | ✅ Session event window | Owner login + origin fence | [0.3.0-rc.4](docs/dsh-030-rc4-diff.md) · [rc.2](docs/dsh-030-rc2-diff.md) · [rc.1](docs/dsh-030-rc1-diff.md) |
| **0.2.x** (`0.2.0`–`0.2.2-rc.5`) | ✅ Web & Desktop verified | ✅ `settings.plugins.tab`; legacy RPC catalog | ✅ Session event window (v0.6.0+) | Origin fence + `--trusted-host` | [0.2.2-rc.5](docs/dsh-022-rc5-diff.md) · [rc.3](docs/dsh-022-rc3-diff.md) · [rc.1](docs/dsh-022-rc1-diff.md) |
| **0.1.x** (`0.1.0-rc.7`–`0.1.5`) | ✅ Web verified | ✅ `settings.plugin.item` / legacy settings API | Degraded (no `ctx.sessions`) | Origin fence | [v0.3.17](docs/release-v0.3.17.md) |

<details>
<summary><strong>Full per-release compatibility matrix (15 versions)</strong></summary>

| dsh version | Optimize route / model call | Settings (incl. GitHub entry) | Composer button / result panel | Session context |
| --- | --- | --- | --- | --- |
| **0.4.0-rc.1 (Web)** | ✅ Real streaming call, rewrite produced (32.5s) | ✅ Plugin details card, model dropdown & refresh, probe, GitHub link | ✅ Button, panel, replace, undo, Esc close & cancel | ✅ User & assistant messages |
| **0.3.0-rc.4 (Web)** | ✅ Real-model regression (4.2s) + fixture E2E | ✅ Plugin details & connectivity test | ✅ Replace, undo & Esc cancel | ✅ User & assistant messages |
| **0.3.0-rc.2 (Web)** | ✅ Local fixture, real SSE | ✅ Plugin details, pinning & probe | ✅ Replace, undo & Esc cancel | ✅ User & assistant messages |
| **0.3.0-rc.1 (Web)** | ✅ Local fixture, real SSE | ✅ Plugin details, persistence & probe | ✅ Replace & undo | ✅ User & assistant messages |
| **0.2.2-rc.5 (Web + rc.5 CLI)** | ✅ Verified live (rewrite produced) | ✅ Verified live (tab + read/write + probe) | ✅ Verified live | ✅ Contract-verified |
| **0.2.2-rc.3 (Web + desktop runtime)** | ✅ Verified live in v0.6.5 | ✅ Verified live (tab + read/write) | ✅ Verified live | ✅ Contract-verified |
| **0.2.2-rc.1 (Web + desktop runtime)** | ✅ Verified live in v0.6.4 | ✅ Verified live (tab + read/write) | ✅ Verified live | ✅ Contract-verified |
| **0.2.1-rc.5 (Web + desktop runtime)** | ✅ Verified live (rewrite produced) | ✅ Verified live (tab + card) | ✅ Verified live | ✅ Contract-verified |
| **0.2.1-rc.3 (Web + desktop runtime)** | ✅ Verified live (route/SSE/error state) | ✅ Verified live (tab + read/write) | ✅ Verified live | ✅ Contract-verified |
| **0.2.1-rc.2 (Web + official desktop)** | ✅ Artifact-verified | ✅ Artifact-verified (slot guard fix) | ✅ Artifact-verified | ✅ Available |
| **0.2.0-rc.2 (Web + official desktop)** | ✅ Verified | ✅ Verified (volatile config + native card) | ✅ Verified | ✅ |
| **0.1.5-rc.2 / 0.1.5-rc.1** | ✅ Verified | ✅ Verified | ✅ Verified | Degraded (no `ctx.sessions`) |
| **0.1.2-rc.1 / 0.1.2-alpha.5** | ✅ Verified | ✅ Verified | ✅ Verified | Degraded (no `ctx.sessions`) |
| **0.1.1-rc.2 and below (0.1.0-rc.7+)** | ✅ Verified | ✅ Verified | ✅ Verified | Degraded (no `ctx.sessions`) |

</details>

<details>
<summary><strong>Cross-version engineering & architecture notes</strong></summary>

- **DSH 0.4 colon-separated service key (v0.8.0)**: Prefers `ctx.get('remote:models')`, falls back to `remote.models`, and only calls legacy `session/modelCatalog` RPC when both are absent. Per-session model selection continues to use `ctx.modelDirectories.directoryFor(sessionId).load()`.
- **DSH 0.2+ volatile config & isolated slot guards (v0.4.0 / v0.6.0)**: All config fields use `.volatile()` for in-place updates without plugin remounts. Each settings slot (`plugins.bundle.config`, `settings.plugins.tab`, `settings.plugin.item`) registers in its own `slots.inject` guard so removed slots never throw uncaught errors.
- **Session event window (v0.6.0)**: Reads `ctx.sessions.binding(sessionId).eventSource` via an optional inject to extract up to 4 recent user messages + 4 assistant replies; gracefully degrades on 0.1.x.
- **Close-on-send semantics (v0.6.4)**: Hooks into DSH 0.2.2's `InputState.phase === 'sending'` so the panel dismisses immediately on send while preserving older host behavior.
- **opencode session header guarantee (v0.4.0 / v0.5.0)**: Stamps `GenerateOptions.sessionId` with the real session id (or synthetic `prompt-optimizer-one-shot` when omitted by the host) so `opencode-go`'s `x-opencode-session` requirement is always satisfied.
- **HTTP carrier & reverse proxies**: Dynamically waits on both `webServer` and `httpServer` via `ctx.inject` without blocking Harness boot; uses relative fetch paths to honor `--public-url`; configure `dsh web --trusted-host <domain>` and forward original `Host` and cookies behind reverse proxies.
- **Matching Host & Client versions**: The SSE schema is a private contract — always restart `dsh web` and refresh the page after upgrading.

</details>

---

## FAQ

<details>
<summary><strong>Clicked "Optimize" and nothing happened?</strong></summary>

Open the browser console and look for `[dsh-prompt-optimizer]` logs. Usually no model provider is configured yet (**Settings → Models**), or the composer slot hasn't finished mounting (refresh the page).
</details>

<details>
<summary><strong>"No usable model found"?</strong></summary>

Neither the current session nor the settings card has a routable model selected. Pick one in either place, or click **Test connection** in settings to verify routing.
</details>

<details>
<summary><strong>Model catalog failed to load?</strong></summary>

Ensure you are logged into DSH and Host/Client versions match. On DSH 0.3 / 0.4, `models/catalog` is provided by `dsh-api-settings-controller` (custom profiles must include it). Click **↻ Refresh** after fixing.
</details>

<details>
<summary><strong>Output got truncated?</strong></summary>

The panel displays a truncation warning. Adaptive output cap is enabled by default; if a very long draft still hits the limit, raise **Max output tokens** in settings (up to `32768`).
</details>

<details>
<summary><strong>Switching the session model didn't take effect?</strong></summary>

Each click queries the session model live. Make sure **Optimizer model** in settings is set to *Follow current session* (a pinned model overrides session selection). Otherwise check the console for a `session model query failed` warning.
</details>

<details>
<summary><strong>Occasional timeout or RATE_LIMIT errors?</strong></summary>

Transient retries are handled by the host at the **provider layer** (DSH 0.1.1+ retries `RATE_LIMIT / SERVER / TIMEOUT / TRANSPORT / EMPTY_RESPONSE` by default). Tune retries and backoff under **Settings → Models → Provider** rather than raising the plugin's per-call timeout.
</details>

<details>
<summary><strong>opencode (opencode-go) still complains about a missing header?</strong></summary>

Requires plugin **v0.5.0+** on DSH **0.2+** so the pi-ai adapter injects `x-opencode-session` from `GenerateOptions.sessionId`. Verify with `dsh plugin --profile <profile> list`, upgrade, and restart the host.
</details>

<details>
<summary><strong>Can't find settings, or button remains after uninstall?</strong></summary>

- **Settings location**: DSH 0.3 / 0.4: **Plugins → Installed → Prompt Optimizer**; DSH 0.2: **Settings → Built-in plugins**; DSH 0.1: **Settings → Plugins**.
- **Changes not applied**: Installing, upgrading, or removing a plugin requires **restarting `dsh web`** (or fully relaunching Desktop) — a browser refresh alone is not enough.
</details>

---

## Verification & Testing

### Latest End-to-End Verification (v0.8.0)
- **DSH `0.4.0-rc.1` Web (real model, 17/17 checks passed)**: Verified in an isolated temporary `DSH_HOME` with headless Chrome — `remote:models` catalog (70 entries), model pinning & refresh, live connectivity probe, streaming optimization, session context injection (request capture confirmed prior `user`/`assistant` turns), replace/undo, Esc close & stream cancel, GitHub link `href`, plus unauthenticated `401`, cross-site `403`, and empty-text `400`; zero plugin warnings and zero console errors.
- **DSH `0.3.0-rc.4` Web (real-model regression, 7/7 passed)**: Confirmed the same v0.8.0 tarball falls back seamlessly to `remote.models` and completes the full optimization flow.
- Full report and screenshots: [DSH 0.4.0-rc.1 adaptation notes](docs/dsh-040-rc1-diff.md).

### Automated Test Suites (5 suites / 106 checks, CI on Ubuntu & macOS)

| Suite | Checks | Coverage |
| --- | :---: | --- |
| `test/smoke.mjs` | 38 | Host routes, 0.3/0.4 owner auth, routing priority & fallback, SSE streaming & error isolation, concurrency `429`, truncation/timeout, reasoning clamp, origin fence & `trustedHosts` |
| `test/prompt.test.mjs` | 25 | Dual-strategy meta-prompts, marker variants & dual-order parsing, think-block stripping, live preview & buffer compaction, CJK token estimation, context budgets & memory chain |
| `test/controller.test.mjs` | 29 | Client state machine, SSE frame parsing & fault tolerance, undo lifecycle, slash-prefix preservation, cancel-keeps-partial, watchdog timeout, user-first context sampling, close-on-send |
| `test/slot-guard.test.mjs` | 6 | Real upstream `SlotCore` verification across 0.1 / 0.2 / 0.3 / 0.4 slot isolation and single-mount guarantee |
| `test/upstream-contract.test.mjs` | 8 | Version pinning for 24 type packages + `dsh-llm`, composer / plugin-details / session-window contracts, and `remote:models` → `remote.models` → RPC fallback order |

<details>
<summary><strong>Historical E2E verification archive (v0.3.9 – v0.7.2)</strong></summary>

- **v0.7.2** (DSH `0.3.0-rc.4` Web / Edge): Verified plugin details, probe, streaming, replace/undo, Esc cancel, close-on-send, and session context against a local model fixture ([notes](docs/dsh-030-rc4-diff.md)).
- **v0.6.7** (Reverse proxy + `--trusted-host`): Verified live HTTP origin fence admitting declared hosts (producing real rewrites), blocking undeclared hosts & cross-site origins (`403`), and normalizing redundant `:443` ([notes](docs/release-v0.6.7.md)).
- **v0.6.3 – v0.6.6** (DSH `0.2.1-rc.5` / `0.2.2-rc.1` / `0.2.2-rc.3` / `0.2.2-rc.5`): Live Web E2E producing real rewrites (2.6s–13.4s), settings persistence to `cordis.patch.yml`, zero console errors ([0.2.2-rc.5](docs/dsh-022-rc5-diff.md) · [rc.3](docs/dsh-022-rc3-diff.md) · [rc.1](docs/dsh-022-rc1-diff.md) · [0.2.1-rc.5](docs/dsh-021-rc5-diff.md)).
- **v0.6.2** (DSH `0.2.1-rc.3`): Desktop runtime CLI E2E covering slots, settings persistence, and SSE error passthrough ([notes](docs/dsh-021-rc3-diff.md)).
- **v0.3.9 – v0.4.0** (DSH `0.1.0-rc.8` – `0.2.0-rc.2` + markerless third-party free models): Full-chain live verification plus macOS automated test verification.

</details>

---

## Security Notes

- **Authentication**: Both endpoints can incur model charges. DSH 0.3 / 0.4 enforces authenticated owner access on both routes (older hosts lack this check).
- **Origin fence (CSRF & DNS rebinding protection)**: Browser POST requests carrying an `Origin` header must match `Host`, and `Host` must be loopback, a local interface address, or declared via `--trusted-host` — otherwise rejected with `403`. CLI requests without `Origin` are unaffected.
- **Reverse proxies & public deployments**: Declare custom domains with `dsh web --trusted-host <domain>`, protect the login link, enforce TLS, and apply proxy-level auth & rate limiting.
- **Concurrency & keep-alive**: The optimize endpoint caps in-flight calls at **3** (returning `429` beyond that) and emits `: ping` SSE comment heartbeats every **15s** to keep proxies/tunnels alive.
- **Zero key storage**: The plugin holds no API keys; every request routes through Harness's configured `ctx.llm`.

---

## Development

```sh
npm install --legacy-peer-deps   # install deps and run prepare build
npm run sync:types               # sync DSH client type packages
npm run typecheck                # TypeScript check (tsc --noEmit)
npm run build                    # emit lib/{index,client,prompt,controller}.js
npm test                         # run all 5 suites (106 checks)
```

<details>
<summary><strong>Development details (sync:types, prompt probe & directory layout)</strong></summary>

#### Live Prompt Probe

Run `node scripts/prompt-probe.mjs 0` to send a real optimization request to a running instance (set `PROBE_ROUTE=provider/model` to pin a route). On DSH 0.3 / 0.4, temporarily export `PROBE_WEB_URL` to the login URL printed by `dsh web`, clear it afterwards, and never commit or log it.

#### About `sync:types`

Only part of the upstream `@deepseek-ai/*` monorepo is published publicly (the rest is `publishConfig: restricted`), so transitive client type dependencies cannot be resolved directly by npm. `scripts/sync-types.mjs`:
1. `npm pack`s the 24 pinned published packages and extracts them directly into `node_modules`;
2. Scans `.d.ts` imports for unpublished packages (such as `dsh-type-meta`) and generates minimal resolvable stubs.

These packages are type-checking only; at runtime `react` and `@deepseek-ai/*` are supplied by the Harness host.

#### Directory Layout

```text
dsh-prompt-optimizer/
├── package.json                 # dsh.bundle + dsh.client dual manifest
├── cordis.patch.yml             # composition layer: registers Host plugin
├── locale/                      # zh/en package metadata copy
├── src/
│   ├── index.ts                 # Host plugin: Config schema + HTTP routes + llm routing/fallback
│   ├── prompt.ts                # meta-prompts, dual strategies, marker parser, token estimator
│   └── client/
│       ├── index.tsx            # Client entry: cross-version slot registration
│       ├── controller.ts        # shared button/panel state machine & SSE consumer (unit-testable)
│       ├── host-faces.ts        # minimal structural host service faces
│       ├── settings-face.ts     # unified settings adapter (configForms / settingsScope)
│       ├── i18n.ts              # zh/en UI dictionary following DSH locale
│       ├── OptimizeButton.tsx   # composer ✨ button
│       ├── ResultDock.tsx       # dock result panel above composer (streaming + undo)
│       ├── SettingsCard.tsx     # native-style settings card (Model / Params / Context)
│       ├── SparkleIcon.tsx      # hand-drawn twin four-pointed star ✨ icon
│       └── GitHubIcon.tsx       # footer GitHub repository link icon
├── scripts/
│   ├── build.mjs                # esbuild: Host ESM + Client lazy-CJS + test bundles
│   ├── sync-types.mjs           # upstream type baseline sync
│   └── prompt-probe.mjs         # live prompt evaluation probe
└── test/                        # smoke / prompt / controller / slot-guard / upstream-contract
```

</details>

---

## Contributors & Acknowledgements

Thanks to everyone who contributed to this project (see the [contributing guide](CONTRIBUTING.md)):

- [@mazongYY](https://github.com/mazongYY) — DSH 0.4.0-rc.1 model catalog service key & version range adaptation ([#25](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/25))
- [@ruijiaang-lab](https://github.com/ruijiaang-lab) — Contributing guide and macOS CI verification ([#2](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/2), [#3](https://github.com/Y1X1n/dsh-prompt-optimizer/pull/3))

Fidelity discipline design inspired by [Fishsb/dsh-prompt-enhancer](https://github.com/Fishsb/dsh-prompt-enhancer).

## License

[MIT](LICENSE)
