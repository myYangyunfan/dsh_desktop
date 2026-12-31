# Design and Limitations

[中文](design.md) | **English**


This document answers "why is it designed this way, and where are the boundaries". For everyday use, see [README](../README.en.md), [Installation and Upgrade](installation.en.md), and [JSON Import](json-import.en.md).

- [The shared connection model for Project MCP](#the-shared-connection-model-for-project-mcp)
- [Connection state semantics](#connection-state-semantics)
- [Entry display preference](#entry-display-preference-why-you-cannot-turn-off-both)
- [Update notice](#update-notice-why-what-changed-this-time-is-written-locally)
- [Known limitations](#known-limitations)
- [Compatibility and dependency details](#compatibility-and-dependency-details)
- [The boundary of workspace copy and export](#the-boundary-of-workspace-copy-and-export)
- [Design constraints](#design-constraints)
- [Package structure](#package-structure)

## The shared connection model for Project MCP

Multiple sessions of the same project **share one** project MCP connection:

- Each `(project directory, serverName)` starts exactly **one** `mcp-client` instance across the entire `dsh web` process, so `serverName` is registered only once and **concurrent sessions do not collide on names** (concurrent connection setup and release/rebuild are both serialized: the connection promise enters the table first, and release keeps a placeholder until the connection is fully destroyed).
- The tools that this connection registers are projected into **the tool layer of each session belonging to that project**, so every such session can see and call them; sessions of other projects cannot (isolation is preserved — invisible by default, explicitly projected, not dependent on "blocking after the fact").
- Reference counting manages the lifecycle: the project's first session establishes the connection, and it is released after the last session ends; both session destruction and plugin unload wait for the connection to actually close.
- **Reference ownership is handed entirely to cordis**: each reference is held uniquely by one `agentCtx.effect()`. Consequently, neither boundary case needs this plugin to build its own liveness determination: when a session is destroyed while the connection is being established (`dsh-agent-loop`'s `raceAbort` discards the setup but does not cancel it), `effect()`'s `assertActive()` throws on the spot and the reference is returned on the spot; when a session ends normally, cordis runs the disposer, and because it is an async disposer it is awaited by `Fiber._unload`. Plugin HMR unload is a different fiber's fact (plugin generation), judged by its own token, and it does not share the same table as session liveness.
- **Why sharing is mandatory**: `serverName` is simultaneously the process-wide unique registration name and the prefix of the model-visible tool name `mcp__<serverName>__*`. "One instance per session" would both collide on names and cannot be worked around by "a different name per session" — renaming is renaming the tools, and historical tool calls and prompt caches at session resume would all be invalidated.

### Relationship to the MCP spec (stated clearly by version)

- The **2026-07-28** revision of the spec added a Statelessness section: servers **MUST NOT** rely on prior requests on the same connection for context, **SHOULD** be prepared to handle requests from multiple tasks/threads/sessions, and clients **SHOULD NOT** treat a single task/session as the lifecycle boundary of a stdio process. Under this version, shared connections plus concurrent multiplexing are exactly the encouraged shape, while "one subprocess per session" is discouraged.
- However, the `@modelcontextprotocol/sdk` distributed with DSH currently negotiates **2025-11-25**, and that version **has no** Statelessness section; instead it has Lifecycle Management (including session control). That is to say: **a server implemented against 2025-11-25 may perfectly reasonably maintain connection-level session state**, and that is not a defect on its part.
- Concurrency safety at the transport layer is guaranteed: a single `Client` instance's request ids are monotonically unique (the SDK's `_requestMessageId++`), responses are routed by id, and stdio writes whole frames in one `write`, so multiple sessions interleaving calls on the same connection do not cross wires. DSH is single-process, multi-session, so it does not need the shim/broker/socket and request-id remapping of the proxy solutions in the ecosystem.

### Servers that are unsuitable for sharing (important: this plugin offers only the shared tier)

Servers that implicitly bind session identity to the connection/process (browser automation, SSH sessions, editor buffers, per-connection indexing, and so on) will cross state when shared across multiple sessions.

Proxy solutions in the ecosystem usually offer a three-tier switch of `shared / isolated / session-aware` (such as [mcp-mux](https://github.com/thebtf/mcp-mux), [jasonwarta/mcp-mux](https://github.com/jasonwarta/mcp-mux), [punt-labs/mcp-proxy](https://github.com/punt-labs/mcp-proxy)). **This plugin currently offers only the `shared` tier** (one shared connection per `(project, serverName)`).

Regarding `isolated`: on DSH `0.1.0-rc.7`/`rc.8` it genuinely could not be done — at that time `serverName` was process-wide unique, so per-session isolation required a per-session rename, and renaming would in turn rename the model-visible tools. But **the underlying support has existed since DSH 0.1.5**: `mcp-client` deduplicates by registration scope, and the same `serverName` can be mounted once per session scope without conflicting (this plugin's project-level shared scope is exactly what consumes that capability). So to add the `isolated` tier, all that is missing is the plugin's tier switch and UI — it is no longer a Host limitation. Until then, treat such servers as **unsupported** and use the following approaches instead:

- Such servers **are not supported under project scope**. Moving them to global scope does not help either (that only turns "shared by all sessions of this project" into "shared by all sessions of all projects", which is worse isolation); spinning up another `serverName` inside the project is equally ineffective (`serverName` distinguishes servers, not sessions).
- Workable approaches: make the server use `streamable-http` and partition state by request parameters itself, or use an external proxy (the projects above) to do the isolation outside DSH.
- The spec's correct answer is `session-aware`: state that spans requests is referenced by an explicit identifier the request carries (2026-07-28's "State that needs to span multiple requests MUST be referenced by an explicit identifier the client passes on each request"; in practice this means carrying a session id in `_meta`, which is exactly what mcp-mux's `_meta.muxSessionId` does). The current `dsh-mcp-client` does not inject any per-request `_meta`, so a shared connection is **anonymous** as far as the server is concerned; this tier can only be added once upstream supports injecting a session identifier per call.

Comparable problems and same-direction practice in the ecosystem: the memory pressure caused by Claude Code starting a process per session ([claude-code#28860](https://github.com/anthropics/claude-code/issues/28860), Anthropic's shared-daemon proposal, closed as duplicate), and Serena's duplicate instances and concurrent-write problems when multiple clients open the same project ([serena#1235](https://github.com/oraios/serena/issues/1235); Serena's own advice for multi-agent scenarios is to switch to HTTP/SSE). DSH is single-process, multi-session, so it can share directly inside the process without a daemon or proxy.

## Connection state semantics

`@deepseek-ai/dsh-mcp-client` exposes connection state through an official structured status handle (on 0.3 the handle returned by `McpClientHost`; on 0.2.2 `connectionStatusOf(fiber)`; both have the same shape: `{ current(), onChange(cb), closure() }`). The panel's phase is derived directly from the handle's `current()` (state / reason / toolCount) plus mount/scope diagnostics (`mcp-observability.deriveMcpPhase`); logs only fill the failure-reason wording and never drive the determination.

- **connected**: the handle's `current().state === 'connected'` means connected (the tool count comes separately from the catalog/connection view; "tool count > 0" is no longer used to infer that the handshake succeeded). When there is no handle (older host or not yet active) it shows unknown rather than guessing.
- **failed**: the handle state is `failed` (including the host's `reason`, such as `gave-up` / `reconnect-disabled` / `load` / `cleanup`). The specific reason comes from the host status's reason / lastError and mcp-client's latest logs (subscribed via `ctx.logger.exporter` and filtered by `mcp-client(<serverName>)`), for example `connection attempt failed: ECONNREFUSED`, `giving up after 10 consecutive failed reconnect attempts`; when no logs are available it honestly says "no tools registered".
- **loading**: transitional states `connecting` / `reconnecting` / `waiting-credentials` / `waiting-authorization`. Neither success nor failure is guessed.
- **stopped/disabled**: `closed` / `disabled`, or no handle/fiber (globally the entry is not loaded; in project context it means "this shared connection has not been established yet"), and the panel displays "connection not yet established (auto-mounted by a new session)".

The close result likewise comes from the official handle's `closure()`: it returns `{ closeConfirmed, cleanupError? }`. Only `closeConfirmed === true` with no `cleanupError` counts as a confirmed close; `undefined` means only "no connection was ever registered"; when a handle exists but no valid confirmation is available it is always treated as unconfirmed — keep the record, mark it `blocked`, refuse replacement, and manual reconnect is the only exit (`projectConnectionsView` reports `state: "blocked"` and `blockReason` faithfully).

Global and project rows use the **same determination function** (`mcp-observability.deriveMcpPhase`) and the same value domain; only the wording differs. **Project rows deliberately state two independent things separately** instead of fusing them into one state:

- **Whether the connection exists** — given by the determination above: `Connected` / `Connecting…` / `Connection failed` / `Connection not yet established (auto-mounted by a new session)`. Connections are retained according to the idle policy (see "Effective-time semantics table"), so "no session is using it right now" is not displayed as "not connected".
- **How many sessions are using it** — `refs`: `Connected · N sessions using it · M tools` / `Connected · no session currently using it (connection retained, ready for next use)`.

Earlier wording compressed the two into a single sentence, "awaiting session mount", which users read as "not connected yet / queued", when the truth was often "the connection is there, there is just no session using it right now" — that is precisely why it was changed (the wording derivation is now the module-scope pure function `wsSub`, directly asserted by `test/client-behavior.test.mjs`). **Three kinds** of failure are reported separately, not lumped together:

- **Mount failure** (`mountFailed`): this plugin fails to mount at the **session mount stage** (the serial `agent/created` listener) (a `${VAR}` in the config evaluates to empty, startup fails under `failOnStartupError: true`, `serverName` is occupied, tool registration is rejected, and so on). There is only one accounting rule: **when the official fiber rejects, its original error is carried verbatim** (`recordWorkspaceMountError` is the only place this text is formed); the panel banner gives the first reason, and the row and detail view give the full text of each — our own wording is used only as a fallback for "the reason really is unavailable".
- **Connection failure** (`status === 'failed'`): mcp-client's business. The Host marks the two separately, so the client no longer reverse-infers a mount failure from "lastError exists".
- **`serverName` occupied** has only one source within mount failures, and it is **already blocked structurally**: the official deduplication key is `scopeOf(ctx) ?? ctx.root` (`mcp-client`'s serverName effect), and the scope label is a **module-internal Symbol** — as soon as `@deepseek-ai/dsh-scope` has two instances in the dependency tree, the labels no longer recognize each other, the owner degrades to the whole app's root, `serverName` therefore becomes process-wide unique, and same-named entries of two projects occupy each other (the first project works as usual, the second project's whole batch fails to start). This plugin therefore, in addition to the isolated scope, also makes this **fallback key** unique per connection (`createSharedConnection`: `scoped.ctx.extend({ root: scoped.ctx })`): when the label is recognizable, `??` short-circuits and it is never read at all (behavior is verbatim identical to before the fix); when the label is not recognizable, what the official code receives is still an owner belonging only to this connection. On real hardware (replacing dsh-scope with a second instance to simulate that installation): before the fix the second project's whole batch "failed to mount to the session", after the fix both connections are ACTIVE. The remaining case that genuinely reaches this error text is a host that does not deduplicate by registration scope at all (older mcp-client hung the registry on the whole process) — in that case the text is completed with "which name it collides with" (a global entry / another project's path) and this root cause; the same shape is pinned by cases in both `test/real-host-integration.test.mjs` (real host) and `test/workspace-runtime.test.mjs` (stand-in injection rejects).
- **Scope failure** (`scopeFailed`): the connection is fine, but the tools are not in the shared scope layer — the tools landed in the global layer, which means `@deepseek-ai/dsh-scope` resolved into two module instances between the Host and the plugin (the scope label is a module-internal Symbol). This is the most insidious failure shape: when `tools.schemas(scopeKey)` does not recognize the label, it **falls back to the global layer**, so the panel shows "N tools connected" while the tools are in fact visible to all sessions and all projects. The determination therefore directly compares against the global view (tools with the same name prefix appearing in the global view ⇒ they do not belong to this scope), and writes the reason on the `scopeFailed` row and on `mcpManager/projectConnections`'s `scopeError`. The determination is deliberately conservative: it only asserts when "there is no same-named global entry and no other project using the same name", otherwise it cannot be distinguished from "the tools of someone else's same-named instance"; each connection is judged only once (the conclusion is cached on the connection, not recomputed on every poll, to avoid repeated overhead).

A project MCP's tools are registered in its own shared scope layer, which the global tool view does not see, so the panel enumerates by that scope (it does not go through the global `tools.schemas()`).

## Effective-time semantics table

When each kind of change to a project config takes effect follows a single rule: **takes effect on write** (`reconcileWorkspaceConnections` is the only synchronization point for "config → connection set → session projection").

| Change | Effective time | Mechanism |
|---|---|---|
| Add a server | **Immediately** (including running sessions) | After the write, reconcile → acquire the connection for live sessions and project the tools |
| Remove a server | **Immediately** (including running sessions) | The connection is retired immediately, and sessions pointing at it have their whole projection withdrawn (no zombie tools left behind) |
| Change an existing server's config | **Immediately**, reloaded in place | If the fingerprint changed, the old connection is destroyed and rebuilt from the new config, and all sessions' slots are repointed to the new connection |
| Block / unblock (`exclude`) | Immediately | Recompute `restrict` and write it into the session scope |
| Hand-editing `.dsh/mcp.json` | At the next session mount | The mount path performs the same alignment itself (there is no file watcher, so it is not "immediately") |

"Changing config reloads in place" is not a tradeoff of our own invention but the host's existing semantics for config entries (`dsh-mcp-client` README: *"Editing the configuration entry reloads the server connection in place, and unchanged names stay unchanged"*), and it is safe: **the tool name is a pure function of `(serverName, rawName)`**, so names do not change after a reload, and session history and permission rules are unaffected. The old implementation chose "reuse the old connection + mark the panel `config pending` + wait for all sessions to end", at the cost that users changed the config and saw no change — that path has been deleted.

**The connection's lifecycle follows the config, not the session**: the last session ending only returns the reference and starts an idle timer (`idleTimeoutMs`, default 5 minutes, `0` = never reclaimed), while the connection and the stdio subprocess stay alive and are reused directly by the next session. This both matches the MCP spec's timing for closing a session ("no longer needed (e.g., the user is leaving the client application)") and avoids repeatedly starting and stopping processes (the community's "each reconnect leaks a process" class of problem). Real destruction happens only on: config deletion/change, the panel's "Reconnect", plugin unload, or idle timeout.

### Project-level proprietary fields (writable per server in `.dsh/mcp.json`)

These two keys are **this plugin's policy** and do not belong to mcp-client's config schema (`toMcpClientConfig` does not pass them down; passing them down would be rejected as unknown fields). They are numbers in milliseconds, and `0` is a meaningful value rather than "unset":

| Field | Default | Semantics | Boundary |
|---|---|---|---|
| `idleTimeoutMs` | `300000` (5 minutes) | How long the connection is retained after the last session ends; it is really destroyed only when the timer fires | `0` = never reclaimed automatically (resident). Upper bound `2147483647` (same convention as the host's other timers) |
| `readyTimeoutMs` | `5000` | The **shared total budget** for waiting for this connection to be ready at mount time; if it becomes ready within the budget, the tools make it into the declaration before the first turn | `0` = do not wait for readiness (back to purely asynchronous, tools are filled in by `tools/change`). A single mount takes only the maximum of the per-server upper bounds, not their sum |

Both are carried back verbatim by the panel's edit form (the form rebuilds the spec, so fields it does not render must be preserved explicitly), and both go through the same validation in `normalizeEntry` (non-negative safe integer, not above the upper bound). `idleTimeoutMs` in particular **must not** enter `MANAGED_CONFIG_FIELDS` — that set decides which fields get written into the global profile patch, and this one is a project-level policy.

### Read-only diagnostic interface (for troubleshooting)

Each panel row can only answer "what is wrong with this server of this project". Process-level questions (how many shared connections there are in total, whether any reference is stuck and never drops to zero) are answered by a read-only RPC:

```
mcpManager/projectConnections → { connections: [{ wsPath, serverName, state, refs, sessions, toolCount, fiberState, configStale, configError, duplicateOwners, scopeError }] }
```

- `state`: `ready` (ready) / `connecting` (connecting, no connection state readable yet) / `disposing` (releasing, placeholder not yet cleared). Being stuck in one of the latter two states is the shape that most needs troubleshooting, so they appear faithfully in the list too.
- `refs` and `sessions` are **two independent facts**: the former is the reference count, the latter is the number of live sessions that actually hold it. When healthy the two are equal; `refs > sessions` means a leaked reference (the session was destroyed but the reference was not returned), whose consequence is that the connection is never released and the config can never be refreshed. The interface does not fuse the two into a single "healthy" boolean; interpretation is left to the user.
- `configStale` being `null` means it cannot be determined (the connection is not established yet, or the server is no longer in the config); it does not fabricate `false`. When reading the config fails, the reason is in `configError`.
- A non-empty `scopeError` means the scope view is unavailable (the tools landed in the global layer, see the scope failure above): this is the only visible evidence of "the tools are visible to all sessions while the panel looks perfectly normal".
- Read-only throughout: it does not change reference counts, does not touch fibers, and does not trigger connection setup or release. The panel does not wire it up at present; it is an interface kept for troubleshooting.

## Entry display preference (why you cannot turn off both)

The panel has only two entries: the floating button in the bottom-right corner (`shell.overlay`) and "Toolbox" at the bottom of the left sidebar (`sidebar.footer.action`, declared since 0.1.5). Both can be turned off individually, but **they cannot be turned off at the same time** — if both really were off, the panel could never be opened again (you would have to hand-edit localStorage to get it back).

This is guaranteed not by UI disabling logic but by the **data model**: the preference stores a three-valued enum (`both` / `fab` / `sidebar`), not one boolean per entry. The combination "both off" does not exist in the type, so there is no need for a guard, a greyed-out button, or a "keep at least one" hint; `test/client-entry.test.mjs` asserts directly against that visibility table that "at least one entry is visible for each item", so a future new entry goes red there first instead of waiting for a user to lock themselves out.

Two implementation points are worth writing down, because both were pitfalls actually stepped on:

- **The panel's mount point and the floating button are the same slot registration** (`shell.overlay`), so "turn off the floating button" can only mean not rendering that button — the registration must stay. The sidebar entry only changes `panelVisibility`; it is this component that actually renders the panel. Gating the whole component behind the preference too = the sidebar entry does nothing when clicked and the user is simply locked out. The render decision was extracted into the pure function `overlaySeats()` precisely so that this can be tested without React (the component cannot render in node, and the test stand-in's hooks are empty implementations).
- **Hiding the sidebar entry uses "render null", not unregistering**: the host's list-type slot renders each entry's component directly into the sidebar's `.footerActions` (`display:flex`, no gap/padding), and the outer outlet anchor is `display:contents`, so an empty subtree occupies no layout and leaves no blank row (confirmed against 0.1.5-rc.2's `dsh-client-ui-renderer`). Unregistering would mean managing one more lifecycle, and buys no observable difference.

The preference is stored in localStorage (`dsh-mcp-manager-ui/entry`), the same route as the floating button position (`dsh-mcp-manager-ui/fab-pos`). It does not go into the profile config: this plugin has no Config surface, and the client half cannot get plugin config either, so adding a host→client delivery for one display preference is not worth it, and changing the config would still wait on host hot reload. localStorage is external input (written by older versions, hand-edited, keys on the prototype chain), so it is always normalized back to the default; when storage is disabled it still takes effect for the current session, it just is not remembered across sessions.

## Update notice: why "what changed this time" is written locally

The first time the panel is opened after an upgrade, a card pops up listing what changed and pointing the way (for example, that the "Entry" switch is in the panel's top-right corner). The reason it exists is straightforward: if new capabilities are only written in the README and the release notes, users will not go looking for them — that is exactly how the previous version's "Entry" switch got ignored.

**The trigger is "opening the panel", not "page load"**: what is being announced is precisely the things added inside the panel, and the user only needs them inside the panel; hanging it inside the panel also means it mounts with the panel, so loading does not block the app with a modal (it used to trigger on page load, and measurement showed that blocks startup while not being any more useful).

Four tradeoffs; read them before changing it:

1. **The source of truth for the content is `lib/whats-new.js`, not GitHub Releases**. Fetching remotely would let the network, rate limiting, and being offline decide whether this notice appears at all; and the existing `updateHint` (the "a new version is available" bar) has already established the design of "purely additive information, silent on failure", so a notice the user specifically asked for should not be pushed onto the same link. A local constant also incidentally guarantees that the same version shows exactly the same content on any machine.
2. **The version in `package.json` must be the last entry here** (pinned by `test/whats-new.test.mjs`). This is governance of the root cause: if you bump the version but do not write "what changed and where to find it", it goes red locally and cannot be released.
3. **"The last acknowledged version" is stored on the client** (localStorage, the same idiom as `updateHint.dismissed`). It is a fact belonging to each browser, and the host has no such view; so the host only supplies the source of truth and the current version, and the determination lives in the client-side pure function `whatsNewFor`.
4. **When "a fresh install" and "upgraded from a version that predates this notice" cannot be distinguished, lean toward saying it once.** Neither is recorded in localStorage, and the latter is exactly the population to be covered; so with no record it reports only the current entry (no screen-filling history dump, and no missing this update's changes), at the cost only that fresh-install users see one note about the current update. Conversely, if the previous version is recognizable, it reports everything after it, so cross-version upgrades miss nothing.

The persist timing is **acknowledged close**, not display: persisting on display would swallow a notice the user never saw, whereas acknowledgment means it was seen. And "Got it", clicking the overlay, and Esc all count as acknowledgment, and while the notice blocks the panel **every route out of it acknowledges it** (the only way not to acknowledge is to close the tab outright), so the actual experience is "one popup per version".

It is a **blocking** modal (the overlay covers the panel), and that is intentional: "cannot be ignored" requires weight, at the cost of a brief obstruction the first time the panel is opened after an upgrade. Also, because it is not opened by the user, keyboard accessibility is its own responsibility — it focuses "Got it" on open, closes on Esc, and uses a `focusin` guard to trap focus inside the modal. "Delay a bit then focus" is not an option here: the host app will steal focus to its own input box (measured at about 300ms after the modal appears), so delaying amounts to betting on the other side's timing; for the same reason, on close it can only make a **best effort** to return focus to the node the app originally wanted to focus (if the node has been rebuilt by the app, so be it — no selector guessing).

## Known limitations

- **First-turn readiness**: at mount time it waits for the connection to become ready within the **shared readiness budget** (`readyTimeoutMs`, default 5s, `0` = do not wait), so tools are present in the first turn's request — this is the host's own contract (`dsh-mcp-client` README: *"The server's tools appear before the harness starts its first turn"*). Timing out **is not a failure and does not block the session**: when the budget runs out it just starts up, and once ready the projection is filled in by `tools/change`; the connection state is reported faithfully by the official structured status handle (see "Connection state semantics"). The budget is the total budget for "this session creation" (the maximum of the per-server upper bounds), not one budget per server — otherwise 5 unreachable servers would add 5x the wait to every session creation. If a server is configured with `failOnStartupError: true`, then per the official semantics it waits for that server to reach a conclusion (this wait is explicitly chosen by the user and is not constrained by the budget).
- **Blocking does not release the global instance**: "Blocking" a global MCP only hides its tools; the global instance of that serverName keeps running (occupying its own scope). Since DSH 0.1.5 a project can connect independently with a same-named server, without first disabling the global one; older hosts deduplicated process-wide, and a same name would fail to start there.
- **Same names are isolated by registration scope (since 0.1.5)**: `mcp-client` determines `serverName` uniqueness by **registration scope** (`scopeOf(ctx) ?? ctx[Context.root]`, previously `ctx.root`), and this plugin gives each `(project, serverName)` its own scope, so same names across projects and between global and project are all legal configurations, each connecting independently and each registering its own tools (measured: a duplicate name within the same scope is still rejected). **This invariant is guaranteed structurally and does not depend on whether the dependency tree is clean**: when the scope label is not recognizable (`@deepseek-ai/dsh-scope` has two instances), the deduplication fallback key is the root context, and this plugin shadows both `ctx.root` and `Symbol.for('cordis.root')` per connection so each stays unique (see "`serverName` occupied" above). The other face of the same root cause is tools leaking into the global layer — that one is still reported faithfully (`scope isolation failed`).
- **Shared connections reload in place per config**: see "Effective-time semantics table" above — changing the config immediately reloads the connection and repoints the session slots; the connection is no longer destroyed when a session ends (retained while idle).
- **Once a connection enters a terminal state, someone has to pull it back**: mcp-client's reconnection has an attempt limit, and after exhausting it the client unregisters the tools and stops, recoverable only by reloading the config or restarting the host (its README says so explicitly). A project MCP is not a resident service (a VS restart or a script finishing makes it disappear), so this terminal state is almost inevitable: the mount path tears down and rebuilds the dead connection the next time someone needs it, and the panel's "Reconnect" button provides an immediate exit.
- **Per-session isolation is not supported**: see "Servers that are unsuitable for sharing" above.
- **After a session ends there is no longer any need to "wait for the old connection to be destroyed"**: connections are not destroyed when a session ends (retained while idle), so "close the last session and immediately reopen" does not hit a release window — it reuses the same connection directly. Only a real rebuild (config change, clicking Reconnect, rebuild after idle reclamation) needs to wait for the old connection to tear down, and that wait depends on how fast the MCP server exits. **The upper bound is about 9 seconds**: the MCP SDK's stdio close itself waits at most 2s (stdin closed) + 2s (SIGTERM) before SIGKILL, and mcp-client has another 5-second upper bound for close confirmation. Multiple servers in the same session are released in parallel, so these do not add up. Measured on normal servers this is far below that upper bound (Windows, SDK 1.30.0): `transport.close()` took 35ms for `@modelcontextprotocol/server-memory`, 43ms for `mcp-deepwiki`, 34ms for `fast-context-mcp`, 167ms for `serena`; the whole `dsh web` process's graceful exit (tearing down 4 stdio + 2 HTTP connections at once) took about 0.5s. The premise for slowness is a server that ignores stdin EOF, see the next item.
- **Windows: stdio servers that ignore stdin EOF leak grandchild processes**. On Windows a stdio server is usually a process chain (`npx` resolves to `npx.cmd`, so `dsh → cmd.exe → node`), and the MCP SDK's `StdioClientTransport.close()` only sends SIGTERM/SIGKILL to its **direct child** (`sdk/dist/esm/client/stdio.js`'s `close()`), with no job object, so grandchildren are out of range. Measurement shows the common servers (memory, deepwiki, fast-context, serena, chrome-devtools) all exit on their own on stdin EOF, so neither a normal DSH exit nor a forced kill **leaves processes behind**; but that cleanliness comes from server behavior, not from a transport guarantee — a server that deliberately ignores stdin EOF will make `close()` consume the full 4 seconds (2s + 2s) and leave an orphaned grandchild. When you hit such a server, have it handle its own exit, or switch it to `streamable-http`.
- **DSH's exit grace period is 5 seconds**: after SIGINT/SIGTERM the official launcher gives the whole plugin tree only 5 seconds (`dsh/lib/profile-boot-*.js`'s `PROCESS_SHUTDOWN_TIMEOUT_MS`), and on timeout it calls `process.exit()`. In normal cases this is more than enough (measured ~0.5s), but if several "slow to exit" servers are present at once, the exit may be cut off before teardown completes.
- **Source import only takes user-level `mcpServers`**: `projects[*].mcpServers` in `~/.claude.json` is not expanded (that would lay out every historical project); import project-level config from the project tab as `.mcp.json`. A source file larger than 8 MB is skipped.
- **Plugin reloads reattach live sessions.** A full unload withdraws projected project tools and releases connections. On installation, the plugin uses `agents.list()` to find live agents and remount their tools under the current valid configuration. After a successful remount, the same session can continue. Requests captured before the remount keep their original snapshots. Check the actual tool declarations if configuration reads or restriction updates fail.
- **On 0.3 hiding lands on different surfaces by source, and both batches need real hiding**: the 0.3 native declaration *is* the registration set — project tools are registered/unregistered per discovered set by this plugin (registration-level hiding, see `syncSessionProjectTools`), while global/inherited tools (global Loader MCP, host-managed MCP, deferred built-ins and conditional tools) are hidden by an independent `agent.ctx.tools.restrict({ deny })` on each live 0.3 Native Agent (separate from the `workspace exclude` restrict; the host intersects them; released immediately once the Agent is observed as PTC so PTC bindings stay complete). A restricted tool still travels the full pipeline to `tools.guard`, so a blind call gets the self-healing guidance instead of UNKNOWN_TOOL and never triggers approval; after discovery commits the matching deny is lifted and the next step declares it. On 0.2.2 project tools are always registered into the session scope, and hiding is done entirely by the decorator on `systemPrompt.assemble`'s return value (declaration mask) + `tools:sdk` trimming + `guard`; under PTC both generations keep every binding and only trim the `tools:sdk` text.
- **Three honest boundaries of the English variant**: panel copy, MCP market copy, and docs all have English versions, but — ① the **category names** in the skill market come from the `api.skillhub.cn` upstream, which is Chinese-only, so that row stays Chinese in the English UI; ② the security-scan conclusion (`statusText`, e.g. "safe, no risk") is likewise Chinese-only upstream, with no English field; ③ the "what changed this time" popup content lives in `lib/whats-new.js`, is bilingual (Chinese/English), and falls back to English under a Russian UI. All three choose to **show the language that exists rather than nothing** — an empty label is worse than Chinese.

## Compatibility and dependency details

The DSH host API is declared through `peerDependencies` and `engines.dsh` as `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1`; `@deepseek-ai/cordis` is `>=4.2.1` and `@deepseek-ai/cordis-plugin-loader` is `>=1.2.1`. The release matrix verifies `0.3.0-rc.5`, `0.4.0-rc.1`, and `0.4.0-rc.2`, with `0.4.0-rc.1` as the current development baseline (see `docs/adr/0037-forward-open-dsh-admission.md`).

**Why three verified versions plus a forward-open range**: `0.3.0-rc.5` pairs with Cordis 4.2.1 / Loader·Include 1.2.1, while `0.4.0-rc.1` and `0.4.0-rc.2` pair with Cordis 4.3.0 / Loader·Include 1.3.0. All three share the public foundations and runtime shape detection below; `0.3.0-rc.3`, `0.3.0-rc.4`, and 0.4.0 alpha/beta are excluded, while later versions are no longer declared incompatible up front. CI loads the same candidate tgz in the three verified isolated legs; adding a verified leg still updates presets, manifest, matrix, and exemptions, but users no longer have to wait for a plugin release merely to install a host upgrade without breaking changes.

1. **A per-agent presentation criterion**: one process can run native and ptc sessions side by side, while the assembly point only sees the deployment-default layer, so the criterion lives per agent. The current surface uses the step snapshot (`ToolStep.declarations` containing `run_code`) and the per-viewer registration set (`getAll(scope)` / catalog definitions). Mode caches only authoritative step observations; probe results taken without a step are never persisted as the cached mode.
2. **The PTC manual section `tools:sdk`**: under PTC the model reads the host-rendered declaration text, so being able to edit `assembly.sections` enables token savings. The renderer still lives in `dsh-tool-registry-ptc`, but 0.4-alpha changed its layout; the adapter recognizes declaration maps or per-tool fenced sections from the host's actual output and reuses the host-exported schema projection instead of branching on version strings in business logic.
3. **Session projections `ctx.sessionProjections`**: PTC search happens inside the program and leaves only `tool/ptc-dispatch` events (not surface events, invisible to `deriveMessages()`), so a projection is the only legitimate way to recover the discovered set.

Later versions inside the admission range may be used whenever runtime capabilities remain compatible; the range is written to both `engines.dsh` and every DSH peer. Older hosts can stay on published historical versions (`2.2.0` for `0.3.0-rc.3`; `2.1.0` for `0.2.2` and `0.3.0-rc.2`; `1.16.4` for `0.2.1` and earlier).

### How the version range is chosen (and what it does not cover)

Three tradeoff rules; read them before changing the range:

1. **Verified legs stay explicit; installation admission is forward-open**. DSH calls itself a "developer preview … breaking compatibility changes will appear in the future", so the release matrix still verifies `0.3.0-rc.5`, `0.4.0-rc.1`, and `0.4.0-rc.2` individually. The version range only excludes known-incompatible `0.3.0-rc.4` and 0.4.0 alpha/beta; `0.4.0-rc.3`, stable releases, and later patches/prereleases are no longer rejected up front, so a capable host is not blocked by a stale pin. Runtime capability detection and the drift job remain the compatibility authority.

   **The host gate and npm/pnpm are different evaluators**. `dsh-app-boot`'s `evaluatePluginCompatibility` uses `engines.dsh` alone when present, with `includePrerelease: true`; an incompatible bundle is skipped and prints `skipping profile bundle …`. npm's default peer rule does not accept unlisted prereleases of a future tuple (such as `0.4.1-alpha.1`); future stable releases pass both evaluators, and future prereleases are governed by DSH's `engines.dsh` gate. `test/package-contract.test.mjs` checks the real DSH evaluator and npm semver, while the host matrix exercises the installed package set.
2. **Prereleases are still handled explicitly**. In the range, `<0.4.0-0` and `>=0.4.0-rc.1` prefix bounds exclude `0.4.0-alpha.*`, `beta.*`, and `0.3.0-rc.4`; `0.4.0-rc.3`, `0.4.0`, `0.4.1`, and later stable releases enter, and later prereleases such as `0.4.1-alpha.1` also enter under the DSH gate. Adding a verified leg still updates presets, manifest, matrix, and exemptions together; a wider admission range is not a promise that every future version needs no verification.

3. **The range cannot answer "is it still correct once installed", and CI can only cover half of it**. The historical `0.1.6-alpha.2` change of the typert strict codec from `schema:` (a zod v4 instance) to `create()` (a lazy factory in the in-process realm) fell inside the declared range and the compatibility declaration could not catch it, so the drift job on 2026-09-21 went red. The real protection has two layers: **(a) the runtime contract** is exercised by [`.github/workflows/upstream-drift.yml`](../.github/workflows/upstream-drift.yml), which swaps the whole host to the `latest` / `next` / `alpha` channels every week and runs the contract cases (`test/*.test.mjs` minus `package-contract`, because that one asserts the pin itself); **(b) the host-side load-time contract** (the shape of `lib/typert.js` is validated by the host loader, not by us) is covered by `test/typert-manifest.test.mjs`: it calls the host's own `validateTypertManifest` to validate this artifact and goes red the moment the shape changes; the same file also has a shape assertion **independent of the loader version**, pinning "the strict codec carries both `schema` and `create()`". `@deepseek-ai/dsh-typert-loader` goes only into `devDependencies`, not into peer, because validation happens inside the host process and the plugin does not import it at runtime.

**Why both keys are written for the strict codec** (one copy in `lib/typert.js` and one in `lib/client.js`, with `client-lifecycle.test.mjs` pinning the two consistent): the host checks **different keys** on the two channels, and each ignores the other's key — `0.1.5-rc.x` (= the `latest` / `next` of that time, i.e. what `npx` installs by default) checks that `codec.schema.parse` must be a zod v4 instance; from `0.1.6-alpha.2` onward it checks `typeof codec.create === 'function'`. Omitting `schema` means rejection on load on the newest RC; omitting `create` means rejection on load on the alpha; `mode: 'src-json'` is not a way out (the loader forces the invocation's codec to be strict). Running our own artifact through three versions of the loader:

| codec shape | loader `0.1.5-rc.2` | loader `0.1.6-alpha.1` | loader `0.1.6-alpha.2` |
|---|---|---|---|
| only `schema` | PASS | PASS | reject: `has no create() factory` |
| only `create()` | reject: `is not backed by a zod v4 schema` | reject | PASS |
| **both** | PASS | PASS | PASS |
| `mode: 'src-json'` | reject | reject | reject |

Historical evidence: the loader of `0.2.0-rc.2` measures the same as the `0.1.6-alpha.2` column: only `create()` passes, and only `schema` is rejected. Both codec keys remain because historical hosts checked different keys; this is not a current release-admission promise. The current matrix covers `0.3.0-rc.5` (Loader 1.2.1) and `0.4.0-rc.1` / `0.4.0-rc.2` (Loader 1.3.0), each running on its host's declared Cordis/Loader/Include set in an isolated install tree; the shape is pinned by `test/typert-manifest.test.mjs` and host contract tests.

The matrix runner no longer deletes a fixed user-supplied path: without `--dir` it allocates an exclusive leaf through `mkdtemp`; an explicit `--dir` is always retained. Cleanup is limited to a temporary leaf created by the current run whose parent, resolved path, and ownership-marker token still match. Failures and `--keep` retain the tree. `--no-install` may reuse only a directory with a matching host-combination marker, a real existing `node_modules`, and a successfully acquired exclusive lock; an existing directory without the marker is refused, and symlinks/junctions are rejected before takeover or payload replacement. Release verification can pass `--artifact <tgz>`: the runner records and checks that one file's SHA-256, unpacks the same archive into every leg, and exposes it through `DSH_RELEASE_PLUGIN_ROOT` to artifact-entry and real-session tests instead of rewriting each leg's manifest and packing again.

The browser half (`@deepseek-ai/dsh-typert-registry`'s `lib/client.js`) performs the same validation, so the codec in `lib/client.js` must be changed in step — changing only the host copy produces "the panel loads, and blows up on the first call".

How to read the drift job (tiered signal):

- **Supported / candidate channels (`baseline` / `latest` / `next`) fail hard (red)** → the promised support surface or an upcoming RC candidate genuinely changed; fix the plugin at the failure point, or cut a new major release when a breaking generation lands on `next` (e.g. `0.2.3-rc.1`) and retire the oldest generation instead of carrying three branches at once.
- **Preview channels (`alpha`-only versions and `source HEAD`) are advisory (`continue-on-error` + Job Summary / warning)** → they still run the full runtime suite every week (probing `dsh-tool-executor-*` vs `dsh-tool-registry-*` dynamically) and report real drift without triggering weekly alert fatigue on unstable alpha churn.
- **Host tool-name drift is recorded/checked by `test/fixtures/host-tool-names.json` and `scripts/update-host-tool-manifest.mjs`**: the runtime tool list is read from the host's current registrations every time; the static snapshot only maintains purpose categories and short labels and never limits which tools can appear. Unlisted names still appear but fall honestly into "Other plugins and unrecognised"; they are not guessed from their names. The snapshot is generated from fixed release tags and commit SHAs via `docs/tool-catalog.md`, shipped aliases, and package-name-located out-of-catalog registrations (CUA, Timeline), currently through `0.4.0-rc.2`; `upstream-drift.yml` checks npm candidates against their exact release tag and `source HEAD` against the preview ref, reporting changes read-only into the Job Summary (preview drift never blocks runtime verification). Added/removed names, aliases, package migrations, schema-digest changes, and missing supplement sources are listed in the report; `test/builtin-tools-sync.test.mjs` checks the single UI display table against the snapshot bidirectionally offline.
- **The pin / lockfile assertions of `package-contract.test.mjs` fail in a local `npm test`** → the host is usable, go sync the pin: change the presets and development baseline in `scripts/host-presets.mjs` first, then update devDeps in `package.json`, the `ci.yml` matrix, `pnpm-workspace.yaml`, the lockfile, and the translated compatibility docs, then run `pnpm install && npm test` to confirm everything is green. The preset table is the only host list; the matrix names only host versions, and `package-contract.test.mjs` fails when you change just one of them.

  This one is **not** reported by the drift job: its `files` is `grep -v 'package-contract'`, so the pin assertions by definition do not participate in drift determination. So "the drift job is green" does not mean the pin is current — between 2026-09-10 and 09-24 the pin sat at `0.1.5-rc.2` while `latest` was already `0.1.5-rc.3` and `next` was `0.1.7-rc.1`, unnoticed for two weeks; that is this gap. Syncing the pin has only two triggers: a human notices a new RC, or someone runs the full suite locally.

  When updating the baseline, admission range, or verified legs, use `scripts/host-presets.mjs` as the single source and keep `engines.dsh`, peers, the manifest, matrix, and docs aligned; the current admission range is `>=0.3.0-rc.5 <0.4.0-0 || >=0.4.0-rc.1` and the verified set is `0.3.0-rc.5`, `0.4.0-rc.1`, `0.4.0-rc.2`. Rerun the matched host contracts on all three verified legs before declaring release validation complete.

- **Known tool-name gaps on the Tools page** → run `node scripts/update-host-tool-manifest.mjs --source <deepseek-harness> --check` to regenerate and compare the snapshot; add confirmed new names to the purpose table in `lib/client/60-tool-loading.js` and the three locale dictionaries, then run `test/builtin-tools-sync.test.mjs` and `npm run client:write`.

Measured (2026-09-24, drift job [run 35943153431](https://github.com/Imzl-zl/dsh-mcp-manager-ui/actions/runs/35943153431), 190 items per channel all green, 0 skipped):

| Channel | Host | Result |
|---|---|---|
| `latest` | `0.1.5-rc.3` | 190/190 |
| `next` | `0.1.7-rc.1` | 190/190 |
| `alpha` | `0.1.7-alpha.2` | 190/190 |

On 2026-09-29 the baseline was advanced to `0.2.0-rc.2` (run locally, 234 items): 232/234 passed, and the 2 failures were the pin assertions themselves (`DEV_BASELINE` and the lockfile version still said the old baseline); after syncing, 233/234, the last one being the documentation's "verified up to" — which is derived from `DEV_BASELINE_VERSION` and likewise belongs to the pin; after updating the docs, all green. That is, **not a single contract case fails on 0.2.0-rc.2**, including the real-hardware integration group (real cordis + real dsh-tools + real dsh-scope + real dsh-mcp-client + real stdio subprocess). `0.2.0-rc.2` falling inside the peer window is also inevitable: `includePrerelease` makes prereleases compare by numeric value, and only the `0.2.0` stable release falls outside (see item 2 above).

Earlier: contract cases were all green on `0.1.6-alpha.1`; on `0.1.6-alpha.2` the only pre-fix failure was the `typert-manifest` one, and after writing both keys it was 137/137 green per the drift job's file list (to reproduce: swap the whole host to alpha.2 and run that list).

Historical evidence (that window included `0.2.1-rc.5`; 0.2.1 and earlier are unsupported since this release): on 2026-10-24 the same method was re-run against `0.2.1-rc.3` with its own `cordis 4.0.5` / `cordis-plugin-loader 1.0.6`: **785/785** green (repo 1.8.3, so the suite has grown since the runs above). The one red in the first pass was environmental rather than a host difference: `real-host-loader`'s env-expression case reads `process.env.HOME`, and a PowerShell session only defines `USERPROFILE`; the same case fails identically on the `0.2.0-rc.2` baseline when `HOME` is absent. On 2026-10-30 the method was re-run against `0.2.1-rc.5` with the same `cordis 4.0.5` / `cordis-plugin-loader 1.0.6` pair: **812/812** green (repo 1.9.0), with that same `HOME` case as the only first-pass red. On 2026-11-19 the two 0.2.2 legs (`scripts/host-matrix.mjs`, repo 1.13.0) were **1130 items / 1097 passed / 33 skipped / 0 failed** each for `0.2.2-rc.3` and `0.2.2-rc.5`, and `0.2.1-rc.5` was **1130 / 1123 / 7 / 0** in the same round (the skipped sets differ per generation: the 0.2.1 leg skips 26 fewer cases and instead runs the ones only its own generation has).

**All green on alpha does not mean it entered "verified"**: it was green this time because our changes happened to be purely additive (writing both codec keys + structurally probing cordis private fields), not because it is stable. So the compatibility table lists only `0.2.0-rc.2` — that is a promise; alpha is left to the weekly drift job to probe, and is not promised. This is the same tradeoff as item 2 above (prereleases need no special treatment).

**What this evidence does not cover**: the client side is stand-in testing (the component cannot render in node), so the table above proves that the **slot registration contract** holds, not that the slots **render** correctly on a 0.2.0-rc.2 host. And the release notes for `0.1.6-alpha.2` mention "client Session support for multiple coexisting instances, with related APIs and slots changed". The symptom of that class of failure is a blank panel, which does not turn any test case red, so it belongs to the manual pre-release check (its trigger condition is "Every release" in [Installation and Upgrade](installation.en.md#every-release)) and does not go into CI. On this occasion of advancing the baseline to `0.2.0-rc.2`, the real-hardware re-check was done per that checklist: the panel opens, 7 scope tabs and 16 global MCP entries render correctly.

The development baseline (`devDependencies`) uses `0.4.0-rc.1` and, per official convention, **mirrors every peer dependency** (including `@deepseek-ai/cordis`); the one exception is `@deepseek-ai/dsh-typert-loader`, which is for testing only (see item 3 above) and is not a runtime host contract. This mirroring is not redundancy: `dsh plugin ... add <local directory>` is a `link:` install, and Node resolves upward from the plugin's own path, so a plugin that only declares peers without a local copy cannot even find its own host dependencies; conversely, if one transitive dependency of the local copy is missing (for example an old config that omitted `@deepseek-ai/cordis`), the whole plugin tree fails to load at startup. After upgrading DSH, verify with `pnpm install && npm test`.

Two dependencies that are not in the `@deepseek-ai/dsh-*` contract surface but sit in the host's module layer in a real installation deserve to be named:

- `@deepseek-ai/cordis-plugin-loader` (current peer `>=1.2.1`, development baseline 1.3.0, all three verified legs checked by the release matrix): `reveal` uses its `interpolate` to evaluate `!!js` config nodes. It is a vendor package, obtained through the profile's module fallback resolution (the same path as `@deepseek-ai/cordis`).
- `@deepseek-ai/cordis`'s private fields: the disposer returned by `LoggerService.exporter()` deletes "the largest ID at that moment" rather than the ID at registration time (`lib/index.js`'s `return () => this.exporters.delete(this._snExporter)`), so a hot reload erroneously deletes other plugins' exporters. This plugin therefore reads and writes the private field pair `logger.exporters` / `logger._snExporter` directly, and declares its peer forward-open as `>=4.2.1` (development baseline 4.3.0, all three verified legs checked by the release matrix); if the field shape changes it falls back to the `exporter()` channel and warns explicitly.

How peers are resolved also matters: the official profile's `pnpm-workspace.yaml` carries `nodeLinker: hoisted` + **`autoInstallPeers: false`** (written by `initProfile`, with a comment stating the reason: let missing peers go through the `profiles/node_modules` install fallback layer, "so every plugin shares the installation's single cordis instance instead of a duplicate"). Consequently this plugin's 12 peers are **not** installed by pnpm into the profile's `node_modules`, but share the same package instances as the host — this is a hard requirement for `@deepseek-ai/dsh-scope`: the scope label is a module-internal `Symbol`, and two instances would make tool projection silently fail (see the scope failure in "Connection state semantics"). If the panel reports "scope isolation failed", first confirm this configuration has not been changed.

## The read boundary for importing from local clients

Source import is the Host's only place that reads "paths the user has not specified through this plugin" (other clients' own config files). The boundary is pinned in three places; read this before changing it:

1. **File names are fixed by the source table; directories come only from existing scope parameters**: global locations are derived from `HOME` and each client's own environment variables (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `XDG_CONFIG_HOME`, …), and project locations only append fixed file names to `wsPath`. The browser sends `sourceId` + `scope` (project scope additionally carries the existing `wsPath`); there is no "which file to read" parameter, so the interface surface does not become a general-purpose file reader.
2. **Values do not leave the Host**: what the scan returns to the browser is three kinds of projection — names, transports, and masked field names; `maskedSourceFields` reuses the list projection's masking rules and reports only field names, not values. At import time the Host re-reads the file to obtain the true values, otherwise secrets in the user's home directory would enter the browser session.
3. **Content fingerprint**: the preview returns the sha256 of the file contents, and the import must send it back and it must match — without it, "the preview was A while the import was B" is only one file change away.

No new write paths were added: importing a global source reuses `applyManagedImport`, and importing a project source reuses `applyWorkspaceImport`, the same functions as pasting JSON.

An imported environment variable reference must be a **total-value expression** (`!!js (process.env.X ?? "")`): a bare reference evaluates to `undefined` when the variable is missing, and mcp-client's Config accepts only strings, which would make the host fail to load the entire tree at startup. This boundary applies to any newly added import path.

The same place must also guarantee **`serverName` uniqueness within the same scope**: the official mcp-client reserves `serverName` per registration scope, and a duplicate name in the same scope makes the plugin load throw outright (`mcp-client: serverName "x" is already in use`, the whole tree fails to start), while at the project level a duplicate is silently overwritten by the `mcpServers` object key and the entry is lost. The approach is to **keep the first occurrence and skip the rest**, and write the skipped names into the preview and the import result: one duplicate in a batch should not prevent all the other entries from importing. A name occupied by a bundle / Agent preset (an external layer) is the same class of problem and takes the same tradeoff — skip and report, rather than failing the whole batch. **When reading a project config file it is the opposite**: if the file contradicts itself, reject the whole thing; silently dropping one entry is worse.

This rule lives in `admitImportedServers` in `lib/import-admission.js`, and is called once (idempotently) by each of the two write entry points (`applyManagedImport` / `applyWorkspaceImport`): the write gate does not depend on the caller remembering to do it, so future importers cannot miss it either. `normalizeMcpImport` is responsible only for normalization and for **detecting** duplicate names (`duplicateServerNames`), not for policy — policy belongs to the boundary that knows the stakes.

**But "the write gate must not create duplicates" is not the same as "no duplicates can exist at load time"**: a bundle's own patch, an Agent preset, or a `cordis.yml` soiled by an older bug (the `Include.write()` case in row L2 above) can all put same-named entries into the loader past every write gate. So "can I change this server" and "are there same-named entries" must stay **two separate judgements**:

- **Can I change it**: only whether `entry.options.id` equals the id of that server's line in the profile patch (`resolveManagedEntry`). The name is used solely to locate our own line in our own layer; it is not part of identity. This used to additionally require "exactly one same-named entry in the whole tree", which meant somebody else's same-named entry locked down ours — on real hardware that showed up as "one row, two entries, edit/disable/remove all grey".
- **How many are same-named**: `conflict` and `duplicates: [{ id, phase, disabled }]` on the row from `summarize()`, informational only. The row must name the other entry's id and state, because `mcp-client` deduplicates per registration scope at apply time and only one of the same-named entries can connect — when the user sees "connection failed", they have to be able to tell which one failed and whose the other one is.

Two accompanying honesty requirements: if removal leaves a same-named entry from another layer behind, the note must say who is left and that it only retries after a host restart (otherwise the user still sees failure logs and concludes removal did nothing); and the **import** path keeps the skip semantics above — that question is "should I write another line", which would create a third entry of the same kind, not "should I edit my own".

The `!!js` syntax is implemented only in `lib/env-expression.js` (generation / validation / variable-name extraction / template reversal / evaluation). **Do not write another parser in other files**: an acceptance surface one notch wider than the production surface is enough to let bare references through and drag the host down with them.

## The boundary of workspace copy and export

"Copy to another workspace" and "Export JSON" look like the same thing (both get the config somewhere else), but their **disclosure surfaces differ**, so their boundaries are defined separately:

- **Copy**: the source config is read inside the Host and written directly to the target; the browser sends only `{from, to, names, overwrite}` and gets back a list of names and counts (`added` / `updated` / `skipped` / `targetCount` / `changed`; the write that actually happens also adds a `note`). Config values never leave the Host. The value projection discipline matches the list projection, so same-machine transfer needs no new trust assumptions.
- **Export** returns the selected scope’s complete configuration, including any literal credentials. `exportWorkspaceJson` checks workspace registration before reading the project file. `exportGlobalJson` reads the profile patch. Both return `mcpServers` without writing files. Use `reveal` to inspect effective runtime values on demand.

**Both project reads and writes require registration.** In `lib/workspace-registry.js`, `readWorkspaceRegistry` projects the older `path` field and the newer default environment’s main directory into a common record. A failed lookup carries a retryable error. An empty registry is a successful result. Project views, exports and both ends of a copy require registered paths. MCP writes use `withRegisteredWorkspaceWrite` to recheck registration before queuing, under the lock before reading and before commit. Skills resolve project roots from the same registry but still need a final check before file changes. The working directory of a live session establishes session ownership only.

**Duplicate-name handling is deliberately different from import**: copy **skips** by default (keeping the target's existing entry), and only an explicit `overwrite` overwrites; whereas import's "merge" is a **same-name update** (incoming wins). The two different defaults are intentional, each fitting its own intent:

- Import's "merge" says "change this project according to this JSON" — the copy in the user's hand is the desired state, so a same name updates;
- Copy says "take these entries over as well" — the same-named entry in the target project is the **target's own** config, so why should it be overwritten by the source; therefore "modifying the target's existing config" must be explicitly chosen once by the user.

"Which names count as added / updated / removed" has a single rule (`classifyMerge`), used by both the **determination** and the **materialization** forms. There is only one determination: `mergePreview` degenerates into pure formatting (assembling warnings/conflicts) and no longer counts names itself — so "the result text does not match the file contents" is not avoided by convention, it is simply not a second possibility. There are **two** materializations, because the persisted objects differ: the whole-config form (project `<workspace>/.dsh/mcp.json`) goes through `planMerge(existing, incoming, { replaceAll, onExisting })`, serving project import and cross-workspace copy; the profile patch form (a YAML increment with entry ids) goes through `updateManagedMcpPatch`, serving global import and single-entry add/remove/change. Policy is supplied by the call site (import's merge passes `onExisting: 'replace'`, copy passes `'skip'`/`'replace'` depending on the switch; `replaceAll` governs only the persisted result, not the list), and duplicate names on the incoming side are reduced to a single rule by `firstByName` (the same tradeoff as `import-admission`). **Preview and write also share a single resolution** (`resolveWorkspaceCopy`): what the panel shows the user as "what will be added / overwritten / skipped this time" is exactly the plan the write will execute, so "the preview says skip but it actually overwrites" is impossible. The client side does not let that time gap through either: the preview result is bound to the inputs that produced it (target / checked / skip-overwrite) (`copyPlanKey` / `copyPlanReady` in `lib/client.js`), so changing a selection invalidates the old result immediately and the confirm button is disabled until recomputation finishes — same-origin on the host side cannot stop the window of "clicking confirm against a stale preview". The only remaining time gap is the target being changed by another session between preview and write — the write re-resolves once inside the write lock, taking the newest config as authoritative. When changing duplicate-name semantics: determination changes in one place (`classifyMerge`), materialization changes once per form (`planMerge` / `updateManagedMcpPatch`) — do not infer one path's treatment from the other implementation. The target project's `exclude` is not part of the transfer: it is that project's visibility decision about global MCP, not config data.

**When everything is skipped, no file is written**: a copy where nothing changed should not refresh the target config's mtime (that would in turn invalidate the config cache and run connection reconciliation for nothing). The post-write reconciliation still happens outside the write lock as before, and failures are only logged — the same discipline as the two import paths. **The boundary must be stated clearly**: this shortcut only holds when "everything was skipped"; when "Overwrite" is chosen, the file is rewritten as usual even if the target is field-for-field identical to the source (`changed` only looks at whether a same name was hit, it does not compare contents) — the user explicitly asked to overwrite, and rewriting is the honest response.

## Design constraints

`dsh-toolbox-ui` is a single-instance Web Host plugin. The fixed Remote namespace and UI slot ids are intentional; loading it twice is a configuration error, and the plugin fails explicitly rather than silently ignoring it. Multiple MCP servers, on the other hand, are managed by different `serverName` instances of `@deepseek-ai/dsh-mcp-client`.

## Panel styling: dual-theme token layer and the DSH contract

DSH's `ui-theme` owns all colors, geometry, and fonts, and the plugin only consumes semantic tokens. This is a hard contract, not a stylistic preference; the normative text is in `docs/web-styling.md`:

> Use `--dsw-alias-*` semantic tokens in feature components. **Do not copy static palette values or write literal colors there.**
> Keep theme selectors out of feature component CSS. **Light/dark overrides belong to the theme owner.**

ADR 0025 adds a dual-theme studio token layer (`--tb-*`) at the top of `MCP_CSS`, declared strictly on `body` (Porcelain Light Studio) and `body[data-ds-dark-theme]` (Midnight Obsidian Studio), so it tracks DSH's native light/dark attribute without a separate theme switch. Component rules still contain no `@media (prefers-color-scheme: dark)` and no literal colors: surfaces, borders and text go through `--tb-*`, while `--mcp-*` aliases stay on `body` and point only to real DSH tokens or declared `--tb-*` tokens. `test/theme-contract.test.mjs` enforces complete light/dark `--tb-*` parity and existence of every referenced `--dsw-*`/`--ds-*` token (see `docs/adr/0025-dual-theme-studio-palette.md`).

Interactive controls are unified as well: every select uses the shared `Select` atom (button trigger + themed popover, no native `<select>`), long explanations live in `?` `HintMarker` tooltips instead of body copy, and Compactor filter groups start collapsed. The MCP header keeps Import and Export paired and visible even in an empty profile (exporting an empty template).

> A citation boundary: the same sentence appears in `packages/extensions/cordis-client-runner`'s `CLIENT_NOTES`, but that package serves **dynamic packages** (code the user evaluates on the spot in the panel, via `styles.insert`), not prebuilt plugins. The contract for prebuilt plugins is `docs/web-styling.md` plus `docs/ui-radius.md`; do not cite the dynamic package sandbox's notes as a general normative reference.

The implementation approach is a layer of aliases at the top of `MCP_CSS`: the tokens to be used are collected once into `--mcp-*`, and the thousand-plus lines of rules below reference only aliases. Switching themes or adjusting the scale changes only that one place.

### How the CSS gets into the page: staying consistent with the official builder

Styles for prebuilt plugins are turned into injection code by the official builder's `styleInjectionModule()` in `packages/client/tsdown.client.ts`, shaped like:

```js
const tag = document.createElement('style')
tag.dataset.plugin = id          // the credential the module loader claims/cleans up by
tag.dataset.pluginCss = tagId    // the plugin's own deduplication key
tag.textContent = css
document.head.appendChild(tag)
```

This plugin is a hand-written bundle (it does not go through the tsdown preset), so `__injectCss` implements the same thing itself, and **both attributes must be set**:

- `data-plugin` is the basis on which the loader claims styles. `removeOwnedStyles()` in `entry-lifecycle.ts` **deletes only tags with `data-plugin === plugin id`**; `claimStyles()` in `system.ts` has exactly one fallback — claiming "unmarked style tags that newly appeared during materialize".
- Therefore, when only `data-plugin-css` is set, the normal path still gets cleaned up via the fallback (which is why it stayed hidden for so long), but **tags inserted outside the claim window become orphans**, leaking cumulatively across repeated HMR replacements.

`test/client-lifecycle.test.mjs` pins these two attributes, and it was mutation-verified (removing `data-plugin` makes that test go red immediately).

### Why the alias layer hangs on `body`

Two constraints must hold simultaneously for it to be safe, and **both directions were stepped on once**:

1. **It must be a common ancestor of all three slot subtrees.** The plugin renders into `shell.overlay` (the floating button), `sidebar.footer.action` (the sidebar entry), and the panel itself, and these have no common ancestor. The alias originally hung on `.dsh-mcp-wrap` — after moving the corner radii to `--mcp-r-*`, the floating button's radius and shadow failed to resolve on the spot.
2. **It must be on the same level as the theme tokens.** `ui-theme` defines `--dsw-alias-*` on **`body`** (`design-platform.css`'s `body{}` and `body[data-ds-dark-theme]{}`; `ui-layout` likewise does `body.setAttribute('data-ds-dark-theme','')`). Custom properties are substituted at the point of declaration and do not participate in "lookup upward", so hanging it on `:root` (an ancestor of `body`) would resolve to empty values — the entire set of color aliases fails, and the card and panel backgrounds all become transparent.

`test/theme-contract.test.mjs` pins this: `aliasHost()` requires the alias host to be `body` (asserting `=== 'body'` on the real stylesheet, and asserting that `:root` is reported faithfully on a violating sample), and `subtreesMissingLabelColor()` additionally requires that each of the three slot subtrees can resolve `--dsw-alias-label-primary`.

### Four rules aligned with the official spec

The criteria align directly with DSH's own spec (`packages/client/ui-theme/tests/`), one-to-one in semantics, so upstream tightening can be compared directly:

| Rule | Criterion | Consequence of violation |
|---|---|---|
| Full-round pairing | `50%`/`100%`/`≥99px` must be paired with `corner-shape: round` in the same rule | `corner-shape.css` applies `superellipse(1.5)` to the whole document in `@supports` using the universal selector `*`; unpaired circles get squashed square and pills get their ends flattened |
| Radii use the scale | No literal values; reference only `--dsw-radius-*` | The official spec rules "literal radii >4px and <99px" as violations (≤4px counts as drawing detail); the scale is `xs:4 / sm:8 / md:12 / lg:16 / xl:20 / panel:28` |
| Raised surfaces use shadow, not border | `border: 0` + `--dsw-elevation-prominent` | Using a neutral border together with an elevation shadow draws the outline twice, and the border width shifts layout |
| Monospace uses `--ds-font-family-code` | With a fallback, no literal stack | This one is really defined by `ui-theme` (`base.css`'s `:root`; used in 51 places officially). The similarly named `--dsw-font-mono` is defined nowhere in the repo (`dsh-market` misuses its alias form `--dsw-alias-font-mono`), so referencing it means always hitting the fallback, and monospace glyphs would not match the host's code blocks |

The `corner-shape` rule only shows up on engines that support the feature (measured in Chromium: `CSS.supports('corner-shape','superellipse(1.5)') === true`), and jsdom cannot render it, so it can only be checked by scanning stylesheet text — which is also what upstream ui-theme does.

`scripts/theme-spec.mjs` is the sole implementation of these criteria, and `test/theme-contract.test.mjs` asserts with it. The tests are deliberately written on both sides; neither is dispensable:

- **"Catches errors"** — every scanner has a set of violating samples it must hit. Otherwise, when a scanner degenerates into "always passing", the other side is all empty.
- **"No false positives"** — the count must be zero on the real stylesheet. Otherwise a scanner that floods the screen with false positives gets turned off as noise.

When these criteria were written they were checked with mutation testing: eight classes of error were deliberately introduced into the real CSS (removing one `corner-shape`, changing a radius to `14px`, adding a neutral border to a raised surface, hard-coding a color in the alias layer, hard-coding a monospace stack, pointing an alias at a nonexistent token, changing the host back to `:root`, deleting a subtree's label color), and initially only 6/8 were caught — both misses were **the most common shapes in this repository**: rules writing the alias `var(--mcp-line)` instead of `--dsw-alias-border-*`, and hard-coded colors going unnoticed once the alias layer was excluded wholesale. Both were added to the criteria.

### Token existence: why a snapshot is needed

"Is the token an alias points at actually defined?" is the easiest item in this set of criteria to make vacuous — the first version did exactly that: it checked the list only for `--dsw-radius-*`, and for all other `--dsw-*` it **checked the prefix only**. So a name like `--mcp-accent:var(--dsw-alias-brand-typo)` was silently allowed through, and one of the eight mutation classes above happened to be "an alias points at a nonexistent token", which in fact was **not** genuinely caught at the time (that mutation round mistakenly recorded it as caught). A wrong name with a legal prefix is exactly the most dangerous shape: `--dsw-alias-font-mono` looks entirely real, yet `var()` resolves to an empty value, the panel loses its colors on the spot, and jsdom cannot render it.

Existence must be checked against a list, so the repository carries a generated artifact:

- `scripts/sync-theme-tokens.mjs` extracts all `--dsw-*` / `--ds-*` definitions from the ui-theme stylesheets in the **host source tree** and writes `scripts/dsh-theme-tokens.mjs` (408 tokens). When the host updates, replay it by hand once, and the diff shows directly which tokens upstream added or removed.
- The snapshot counts every place a token is **defined**, under whatever selector — a real-machine global scan sees only 407, and the missing one is `--dsw-focus-ring-color` (defined on `:focus-visible`, visible only on a focused element). The existence check cares about "is this name defined by anyone", so being broader is correct; narrowing would start producing false positives.
- It does not cover `--dsh-*`: those are each package's own runtime variables, scattered across the repo with no single owner, and are not part of the theme contract. If they are ever really needed, first extend the generator's collection range, and **do not fall back to allowing prefixes**.

`test/theme-contract.test.mjs` pins both ends: violating samples must be caught, and the snapshot itself must have scale and key members (otherwise, if the list degenerates into an empty table, the existence check would invert into "no token exists" and make the other side's assertions meaningless).

## The skill ability pane: why it sits alongside the MCP pane instead of merging with it

The panel has **three ability panes** (MCP / Skills / Tools), switched by an ability-layer enum at the top, sharing the same floating window and sidebar entry. The skills pane must be an independent host service (reasons below); the tools pane is served by `mcpManager`, which already owns the tool loading policy, so it does not add a service.

- **`skills` cannot go into the MCP gateway's `static inject`**. Cordis's `inject` is a **dependency declaration** — when the service is missing, the fiber simply stays inactive and waits, **without raising an error**. But the host's built-in plugin `dsh-skill` can be disabled by the user, and once `skills` is added to the existing gateway's inject, those profiles would have the **MCP panel fail silently along with it**. So `SkillsManagerGateway` is a separate sub-plugin with its own `inject = ["skills"]`; when unmet, only the skill surface is affected.
- **The two services must be mounted within the same patch entry**: `cordis.patch.yml` has only one, and `package-contract` asserts that its id and name each appear exactly once, so the sub-plugin is mounted by the existing plugin's constructor via `ctx.plugin()`.
- **The contracts must be merged into the same `MCP_CONTRIBUTION`**: `typert.remotes.register()` deduplicates by `contribution.package`, and a second `$mount` throws `Remote package "…" is already registered`, making the plugin fail to activate at the mount stage and the **panel disappear entirely**. Descriptors are deduplicated only by endpoint (namespace/method) and id, and a single contribution naturally supports multiple namespaces. Likewise, `SKILLS_CSS` must be **merged into a single** `__injectCss` call together with `MCP_CSS` (that function's id is hard-coded, and a second call overwrites the same `<style>`).

### Where a skill's "location" comes from (root + on-disk entry)

`ctx.skills` **does not expose `roots()`** (the public surface is only list/get/snapshot/collect/register), yet enabling/disabling and deletion must be precise down to **a single file**. So the location is reverse-derived from the summary's `resourceBase` and `path` — but it must be split into two things:

- **Root**: for a directory bundle, take `dirname(resourceBase.path)`; for a flat skill, take `resourceBase.path` itself.
  This is the **display path** the host provides, and it is exactly the one needed for writing.
- **On-disk entry**: for a directory bundle, take the last segment of `resourceBase.path` (the host constructs `directory = <root>/<entry>` fixedly, so the last segment is the on-disk directory name); for a flat skill, **scan once under the root and match the host-reported `path` by realpath** to find that name.

⚠️ **The skill name (the frontmatter `name`) does not participate in locating.** The host allows the on-disk entry name to differ from it, and building a path from the name would make every operation on such a skill fail in the panel. The **conventions of the two path fields also differ** (`resourceBase.path` is a display path, `path` is a realpath), and they necessarily diverge under links, so they cannot be used to compare paths against each other.
If the location cannot be derived, **leave it empty** — guessing wrong would make enable/disable or delete act on the wrong directory, which is the most dangerous failure mode in this layer.

### Why enabling/disabling writes the frontmatter instead of renaming

DSH skills have no `disabled` field (MCP has one, skills do not). But the host's two native **invocation-surface fields** combine into "disabled", and this is exactly the tier the VS Code / Copilot official documentation calls "Disabled skills":

```
disable-model-invocation: true   # the model does not call it automatically
user-invocable: false            # you cannot call it manually either
```

So "disable" = write these two fields, and "enable" = both return to their defaults. The benefit is **structural**:

- The skill stays on disk where it was, and the host **still reports it** (`list` is invocation-independent) → the panel does not have to scan the disk itself
  → there is no second source of truth, and therefore none of those defects like "the same identity appearing on two rows" or "linked directories not being scanned";
- It no longer produces the `SKILL.md.disabled` shape, which **no spec recognizes**. Users' skills often live in `~/.agents/skills` — the Agent Skills standard's shared location, scanned by both VS Code and Codex; renaming it there amounts to breaking the user's skill **in other tools** for the sake of one switch in this panel.

⚠️ The cost (written here so it is not mistaken for a bug next time): **"enable" restores both invocation surfaces to invocable**. If the user had manually set `disable-model-invocation: true` (wanting only the "manually invocable only" tier), one "disable → enable" round trip resets it. So the detail page makes the two surfaces **each** an independent writable switch (`setModelInvocable` / `setUserInvocable`, sharing one implementation in `setSkillInvocationFace`) — even if reset, it can be toggled back in the panel without editing files. "Disable" is just a shortcut action for the single combination "turn both off".

⚠️ 1.6.x used the home-grown mechanism of "renaming to `SKILL.md.disabled`". `scanDisabledSkills` is retained as a **one-off migration read**: it lists the leftovers (that we ourselves wrote) on the user's disk and allows restoring them, and it can be deleted wholesale in the next major version — it is not a second source of truth.

### Why the license gate was judged per skill (retired 2026-10-10)

This section is a decision record: **the per-skill license gate was retired together with the built-in curated catalog**, and this section preserves the reasoning of the time.

What was judged back then was this plugin's self-maintained built-in curated catalog. The same repository contained both Apache-2.0 skills and proprietary-licensed skills forbidding "retaining a copy outside the service" (the documentation skills from `anthropics/skills` are the latter). Aggregating by repository is wrong in both directions: either you kill what could be installed, or you let in what cannot be. So the catalog recorded **facts** (what the license is, which file holds the evidence), and "can it be installed" was computed by `classifyLicense()` at catalog generation time — the gate had exactly one implementation.

Retired on 2026-10-10, for two reasons:

- **There was no longer anything to judge**: the catalog is no longer self-maintained and the generated artifact was deleted, so the things along the determination chain went away with it;
- **Upstream does not provide license information**: the only source today (skillhub.cn) has **no license field** in its entries, so there is nothing to verify, and we would not invent one.

So today's safety boundary is not that hard gate, but "no license determination for external sources + disclosure + one explicit confirmation". The reasoning "per skill rather than aggregated by repository" itself still holds — any future scheme that introduces a third-party catalog will have to face it.

### Why connect directly to the skillhub.cn upstream instead of reusing a third-party plugin's routes

DSH already has a third-party plugin that connects to skillhub (`@cocofhu/skillhub`), which exposes its own registered same-origin route `/skillhub`. We did not reuse it, for two reasons:

- It is that plugin's **private protocol**, not a host contract: if it changes version or is uninstalled, this route breaks; and that plugin also holds the authority to install/restart DSH plugins, so treating it as a data source amounts to tying the marketplace to it.
- The upstream itself is **public and unauthenticated**: `GET /api/skills` (search/list), `/api/v1/skills/<slug>` (detail), `/api/v1/download?slug=` (302 to a zip), `/api/v1/categories`; the base address can be pointed at a mirror via `DSH_SKILLHUB_BASE`. Connecting directly also buys a substantive benefit: **the destination is chosen by the panel** (reusing the same "install to" = global/project × `.dsh`/`.agents`), instead of the upstream deciding for the user.

Requests are all issued **on the host side**, and the panel itself does not go online — this both avoids browser CORS (which is very likely why the third-party plugin needs a server-side proxy) and keeps the constraint "the panel opens no new network dependencies" intact.

Upstream entries **have no license field**, so external sources only get disclosure + explicit confirmation (the publisher's enterprise certification, Tencent keen/sanbu scan conclusions, whether an API Key is required). The confirmation is validated by the **server**: `acknowledged` must go on the wire, and the UI checkbox is merely its interface. The download only lands as a temporary zip, and installation is still handed to the existing `importSkill` — so an external source and "import from this machine" therefore go through the **same write path**, and guards like the size limit, zip slip, and symlinks have only one implementation.

An easy mistake: when a new panel runs on an **old host process**, the `skillHubSearch` endpoint simply does not exist (wire 404). Displaying that as "failed to connect to skillhub.cn" is a false report — the upstream was never accessed even once. So the panel says different things for the two cases: the host process is old → prompt to restart the host; the upstream is really down → show a warning and retry in the result area.

## Persisted and running: one path

When the user clicks "save", the panel has to state two things: **was it written to the configuration**
and **did the running connection actually start from it**. Both used to share one "updated" message,
which produced two classes of silent errors:

- a higher configuration layer (home patch / CLI overlay) overrides the same entry: disk changed,
  runtime did not, and the user is told "success";
- the loader entries the plugin assembled itself were not the same source of truth as the rows in the
  patch: the panel read one place, the runtime walked another.

There is now exactly one path (`lib/profile-composition.js`):

1. **read** the complete ordered composition of the current profile (bundle → profile → home → CLI
   overlay → telemetry) through the official `readProfilePatches`;
2. **edit** the matching row in the profile patch file (atomic write plus version check; still the only
   writer);
3. **judge** whether that row counts in the **final effective configuration** via the official
   `composeEntries` — being overridden or disabled fails right here;
4. **apply** the whole composition through the official
   `reconcileProfilePatches(root, patches, name, requiredIds)`; the host mounts, removes and restarts
   the entries itself and the plugin no longer calls `loader.create` / `entry.update` / `parent.remove`;
5. **verify** the running entries (count, enabled state, target tool present); on failure the previous
   file content is written back and applied again, and both failure reasons are reported together.

Every mutating RPC therefore returns the same shape: `persisted` (`applied` / `unchanged` /
`rolled-back`), `live` (`applied` / `unchanged` / `skipped` / `failed`) and `diagnostics`. A deployment
without a profile launcher (no `profileContext` or no official composition API) honestly reports
`live: 'skipped'` with the reason instead of pretending the change is live.

### Two details you must know

- **The root context**: the official composition API only recognizes the root `ctx` the launcher used
  to mount the include (an internal `WeakMap<Context, Entry>`); a plugin's derived ctx cannot reach it.
  This layer always uses `ctx.root`.
- **Mark rows `disabled` before removing them**: `cordis-plugin-loader@1.0.6` (the 0.2.1 generation, outside the support window now) calls
  `fiber.entry.parent.tree.write()` when a plugin unloads, which for an include-subtree entry is
  `Include.write()` — and that writes the **applied tree** (base plus patch rows), so "remove one
  server" can bake the sibling rows into `cordis.yml`. The unload hook's only early-exit test is
  `fiber.entry.disabled`, so the row is flagged before reconcile. The 0.2.2 include uses a journal
  (routing changes back to their owning layer), where this is unnecessary but harmless.

### Contract and artifacts: one definition

The four RPC faces (host `@Remote`, `lib/typert.js`, the client descriptors in `lib/client.js`, and the
gateway prototype) may only have one definition: `lib/rpc-contract.js`. `scripts/rpc-contract.mjs`
**generates** the middle two, **checks** the order of the first, and the fourth is compared by tests; CI
runs `npm run contract:check`, so hand-editing a generated file or adding a method without regenerating
fails immediately. The client is split into parts by capability, and `lib/client.js` stays a single-file
artifact produced and verified by `scripts/build-client.mjs` (`--check`).

## Tool loading policy

**One source of truth: `toolLoading` with its `mode / groups / tools` layers.** Every tool's outcome
follows a single precedence chain (implemented only in `lib/tool-loading-policy.js`):

```
protected (tool_search / run_code)
  → master switch DSH_MCP_TOOL_SEARCH=off
  → mode = all-resident
  → project per-tool → global per-tool
  → custom groups (optional policy; an empty policy is pure organisation)
  → project per-group → global per-group
  → legacy defer (true / false)
  → mode default (recommended defers MCP tools, otherwise resident)
```

**One writer per concept.** The chip and bulk button on the MCP list write `groups` (the server
default, and the **only** entry point); the Tools page writes `tools` (per tool) and `customGroups`
(a sibling key next to `toolLoading`, so the chip's whole-policy rewrite can never touch it). `mode`
has no UI and is decided by the config file alone; when it overrides per-tool settings the page
shows a banner saying those settings are kept but have no effect. Legacy `defer` is **read-only**:
it stays an input layer so old configs behave the same after an upgrade, but no UI writes it any
more. "Inherit" therefore always deletes the override key, which makes overrides reversible.

**Bulk changes and custom groups (whole page).** Every row — built-in, MCP or other — can be
selected; the action bar targets the **selection**, or the **current filter result** when nothing
is selected, and stays hidden when neither exists (there is no "all tools at once" button). It can
set resident / on-demand / follow, or save the batch as a named group; when the batch was just set
to one uniform value, that value is **promoted** to the group policy and the per-tool overrides are
deleted — otherwise the overrides would shadow the group and its header would look dead. A group
can hold any tool, its members are displayed **instead of** their system grouping (the original
section reports "N in custom groups"), and one tool belongs to at most one group. The group policy
sits below per-tool overrides and above server groups. Groups are **global** configuration: project
scopes are read-only, and writing one through the project path is an explicit error.

**The Tools page groups by purpose and server, with built-ins first.** Known host built-ins are
grouped by purpose (files / commands and terminals / desktop control / web / MCP resources /
tasks and jobs / subagents and teams / messages / skills and interaction / schedules / code and
workspace / host and plugins / other built-ins) and come **first** — MCP server defaults are
managed by the chip on the MCP page, so the Tools page is mainly for per-tool built-in
configuration. Non-MCP tools actually registered and owned by this plugin get their own "Toolbox
plugin" section, separate from both host names and unknown third parties. MCP servers are grouped
by `serverName` after them (read-only, collapsible headers) for per-tool exceptions. Unknown
non-MCP names get one honest "Other plugins and unrecognised" group — the host exposes no general
provenance API, so the plugin does not guess. MCP tools with ambiguous ownership get their own
"Unassigned" group; `tool_search` / `run_code` are read-only. Each group header shows the server
default, the actual distribution, and the number of per-tool overrides; each row offers Follow the
server / Host default / Follow global (current value) / Resident / On demand.

**Scopes.** Global policy lives in the plugin's `config.toolLoading`; a project's policy lives in
`.dsh/mcp.json` under the same shape. "Inherit" in a project deletes the project key and falls back
to the global group, legacy `defer`, then the mode. Search parameters (`maxResults` /
`maxDiscovered` / `extraProtection` / `maxCatalogChars`) are the other half — `toolSearch` — and sit in a
"Search settings" section at the **top** of the Tools page, visible by default; it is core
configuration, not a collapsed section at the end of the list.

Why non-MCP tools default to resident: the host exposes no tool provenance API, so hiding anything
by default could hide a user's everyday tool. Users opt tools in explicitly.

**Built-in Computer Use instructions follow deferred entry tools.** On DSH 0.3, the
`computer-use:dsh-cua` section and `cua_run_code` are registered through separate Host surfaces.
When CUA is on demand, the plugin hides the long API manual only while every CUA entry for that
Agent is deferred and undiscovered, using DSH's same-Agent named-section override. Discovery
disposes that override so the Host's original, current instructions return; the plugin does not
copy or rewrite safety/permission text or change authorization and approval behavior. In PTC, a
same-program search followed by a CUA call is denied until the next top-level request has actually
admitted the section. Once the Session log confirms admission, LRU eviction never re-injects the
manual. Live policy writes reconcile the scoped override through `resyncAllLiveAgents`.

**MCP server instructions follow that server's tools.** Also on DSH 0.3, a global/profile server's
`mcp:<server>` section is hidden only while every entry currently available for that server is on
demand and undiscovered, using the same Agent-scoped named-section override. The override is
disposed as soon as any entry is discovered, becomes resident, or the section has entered a model
request once; LRU eviction never re-hides it or repeats the original text. Project connections
register their section in a sibling scope, so it never enters the Agent prompt; `mcp:<server>:tools`
(the official on-demand loader's tool list) is not server instructions and does not participate.
There is no "keep instructions when the server has resources" exception: the Host's resource list
contains every registered provider and cannot distinguish capability, so a server that must keep
its instructions resident is configured resident. The catalog header still shows the server name,
tool count, and one-line purpose. In PTC, a same-program discovery is followed by a call before the
next request carries the instructions; MCP tools have no equivalent guard, so the text arrives one
top-level request later.

**No search entry point when there is nothing to search**: with an empty deferred set (no deferred
MCP at all, or everything already discovered), `tool_search` disappears from the model-visible
tools together with the catalog section. It stays registered in the host, but "searching would find
nothing right now" only invites a wasted round (issue #9). This does not conflict with "the search
entry point cannot be hidden by user policy": the former is "there is nothing to search", the
latter is "the user cannot turn it off".

**Reading legacy `defer`**: `true` = deferred, `false` = explicitly resident, absent = follow other
settings. It still decides a server's default while no `groups` entry exists; once the chip or a
group header writes `groups`, that layer wins.

## The context observability pane

**Why this pane exists**: the Tools page used to carry a "catalog checkup" block answering "how big is the
catalog", while the question people actually ask is "who is holding the context in the next request". The
first is a paragraph of text; the second needs a picture. So this is its own ability layer, and it **takes
the catalog checkup over** — observability lives in one place, and the Tools page only configures.

**The dividing line is configuration versus observation**: the Tools page writes parameters, loading choices
and groups (what changes when you edit); the Context page reads the current state (what it looks like now).
One reading appears in exactly one page, because the same number shown twice will disagree some day. The
user's words were "you already have a page for this context, so it should show there".

**Only running sessions are observed**. The pane answers "who is holding the context in the next request" —
no request, no context. So it reads only **live sessions** (the sessions of `ctx.agents`, plus any loaded
`Session` in `ctx.sessions`) and never walks the history on disk.

That boundary is a product decision: an earlier version scanned `~/.dsh/sessions` and rendered dozens of
historical sessions as a row of buttons; the user's words were "too many sessions, I cannot tell what your
strategy is, some workspaces have several and some have none". An observability pane should not become a
session picker that forces a choice — that is the sidebar's job.

Dropping the disk path also dropped a whole degradation chain: multi-frame zstd decoding, two-phase parsing
(read a 64KB digest first, fully parse on demand), the character-vs-token unit conversion, and `DSH_HOME`
path resolution. A live session always has a `Session` object, so tokenMeter prices are the standard path
and the composition is in tokens by construction.

**No running session is not an error**: the Host returns an empty report (`{ empty: true }`) instead of
throwing, because the pane polls every 3 seconds and a throw would make the error strip flash. There is
exactly one empty state ("no session is running") and it never names a session: one entry covers every
workspace, so singling one out implies the pane belongs to it. The Host does **not** remember which
session it was asked about, so the old `requested` field is gone — nothing ever read it, yet the docs
used it to describe two different empty states.

**A session that disappeared falls back to the overview**: when the Host cannot find the requested
`sessionId` it falls back to the most recently active session, so the returned `session.id` differs from
what the pane asked for. The pane then does **not** hang that data under the clicked title (that would be
"title says A, numbers are B"); it returns to the all-sessions overview. The check is a single string
comparison and needs no cooperation from the Host.

**The report carries no human-readable copy**: category ids, item ids, tool names, counts, turns, token or
character counts — facts only. `label` / `sublabel` used to be assembled into Chinese on the Host side
("×37", "8 messages", "unknown tool"): invisible in a Chinese UI, leaked verbatim into English, while
both test suites stayed green. The rule is: any Chinese emitted here can never be translated by the
client. So all wording lives in the client (`t()` exists only there) and the Host only answers "what, and
how much".

**The composition is scaled to the total only when every category is priced** (Host `totals.measured`).
Scaling with one price missing inflates the remaining categories by `used / priced-sum`: the chart still
fills, the numbers still add up, but every number is too large by exactly the missing category's share
(tool definitions are commonly 10–20%). That is the "unknown treated as zero" variant wearing the mask of
completeness — better to show raw estimates with the gap left in the chart.

**Long sessions must be capped**: items grow per turn (400+ turns on a real machine). The detail list
shows at most 20 rows and each treemap column at most 6 blocks, with the folded count written as
"{count} more" — capping is fine, silently drawing less is not. Order still comes from the Host (fixed
category order, size-descending inside a category); the client never re-sorts, because a second sort order
is a second source of truth.

**The tool-definition price has exactly one source, and it is two levels deep**: the tool schemas are not on
the surface (they are not messages), so `measure()` carries no node price for them; the only figure is the
Host's `contextBreakdown` projection, computed by tokenMeter with the same estimator. That projection's
**state is the outer object**: `{ systems, surfaceTokens, claim?, breakdown: { systemTokens, toolsTokens,
messageTokens } }`, and the value to read, `toolsTokens`, sits inside. The assembly point (`lib/index.js`)
unwraps it in exactly one place — 1.13.1 shipped without that step, so the tool card's "share of context"
read `—` forever while the pure-function tests fed the inner object and stayed green on both sides. The
regression case is `test/context-report-host.test.mjs`, and it feeds the **real host shape** to pin the seam.

One risk worth recording: the Host marks this projection's accessor deprecated — `ctx.sessionProjections.
stateOf(session, key)` still exists (the shape was identical on historical `0.3.0-rc.3` / `rc.5` and `0.4.0-alpha.1`, and each key
warns once), but the recommended path is an awaited registration's handle. There is no other public read on
the Host side (`tokenMeter` exposes only `measure` / `contextPressure` / `estimateMessage`), so the two-arg
form stays. If the Host ever removes it, the symptom is that "share of context" goes back to `—` (the error
is caught inside a `try`, one warn only) rather than a broken panel — so that one cell needs a human look at
every baseline bump.

**Composition and total are separate accounts**. `measure()` node prices are the **estimated composition**
(the Host's fixed "four characters per token plus structural overhead"); `contextPressure()`'s
`pressureTokens` is the **real total** (provider-reported). The two do not match by construction (CJK and
JSON schema get undercounted), so scaling the composition up into the total, or spreading the total over the
composition, would hand the user a fake number that looks precise. Instead the treemap scales the composition
to the real total with a **proportional conversion** (ratios inside the composition are preserved, and the
numbers add up to the total shown above) — **and only when every category carries a price**
(`totals.measured`); with one price missing there is no conversion, and the numbers stay estimates with the
gap left visible in the chart. The UI carries **no note about this basis**: the unit (tokens / characters)
and the fact that the legend adds up to the total above already say it, and one more paragraph explaining it
would be for the implementer, not the reader.

**Why a hand-written layout**: an equal-cell grid makes small cells look about as big as large ones,
which destroys the whole point of "which one is big at a glance"; a global squarified treemap lets a
small category be squeezed into an invisible sliver by a large one. So the layout is **one column per
category**: column width **is the share**, and items inside a column stack by size. The order is fixed:
system → tools → tool-result → attachment → conversation → free space. The real-machine complaint was
"why is the free space on the left, that is counter-intuitive", which is exactly what a pure
size-descending order produces (the largest item lands leftmost). With a fixed order, "the Nth column in
the picture" and "the Nth legend item" always agree, and the free space reliably sits at the far right.

**Column width must not lie**: an earlier version lifted small categories to 68px and renormalised. But a
420px floating panel cannot afford 68px per column for six columns (6×68 > 388), and renormalisation took
the lift back — so the small category got neither the visible width nor proportionality (attachments at
2K looked as wide as the 29K system prompt). A chart whose area ignores its value is worse than no chart,
so the rule now is: width = share, and categories under 1.2% get a **2–8px** visible edge so "this
category exists" is visible. Exact sizes are read from the legend and the detail rows. Columns too narrow
for a label get no label — the legend is the lookup table and the hover title carries the full name.

**Per-turn rows are not dumped into the detail list**: "turn N / 6 messages / 13K" looks identical 400
times over, and the "how much each turn used" bar chart is the right shape for a time series. So the "all"
view folds the conversation into **one row** ("Conversation · 400 turns"); per-turn rows appear only when
the "Conversation" filter is selected.

**The report must converge as sessions grow**: detail rows grow per turn while the pane polls every 3
seconds. Uncapped, a 1500-turn session produced a **287KB** report (1504 items + 1500 turn rows) — around
95KB/s with the panel open plus a 1500-entry JSON parse. So the Host caps: at most `MAX_ITEMS_PER_KIND`
(24) rows per category and `TURN_HISTORY_LIMIT` (120) turns, with the overflow reported honestly through
`kinds[].folded` and `turnTotal`; `totals` still counts everything, because the client uses it as the
conversion denominator. Measured: 287KB → **16KB**.

**"No session service" is not an empty state**: both cases look identical in the UI, but one means "you
have not started a session" and the other means "this Host cannot provide sessions". The second must be an
error (otherwise the panel is empty forever and users think the plugin is broken), so when both sources
(`agents` and `sessions`) are missing the Host throws and the pane shows an error strip.

**Five categories, all of them things the Host actually has**: system prompt (`system/message`), tool
definitions (request-header `tools` plus `developer/message`), tool results (`tool/result`), attachments
(the `image` blocks inside messages), and conversation (user/assistant text and reasoning). The Host has
**no** "memory" dimension — no event or block type marks one — so the pane does not invent a fake
category: splitting by memory/file would first need a Host-side marker, otherwise it could only guess
from filenames, which is fake precision. Attachments are peeled out of the conversation by **character
share**, and the node price is split by the same ratio (the total is preserved).

**Two views for two questions**: the block view answers "who is big", the grid answers "how many cells,
how full" (empty cells are visible). Each grid cell is an automatically chosen round amount (2K/5K/10K…);
cell count grows with usage and the per-cell amount is enlarged past the cap — the per-cell amount is shown next to the section title ("5K per cell, 326 cells").

**Units must line up**: the composition is in tokens when prices exist and in characters when only a
character ledger is available, while `remaining` and `budget.window` are always tokens. Mixing them
squeezes 549K tokens of free space into a small block next to 861K characters of conversation (a real
machine showed exactly that, and the grid made it worse: capacity in tokens but cells laid out from
characters meant 326 cells × 5K = 1.63M against a 1M capacity). So there is one `toDisplay()` exit: when
only a character ledger exists, token values are multiplied by `character total / used tokens`; the block
view, the legend, the grid capacity, and the per-cell caption all go through it.

**Turn attribution** follows the Host's `assistant/message.data.turn`, not the `turn/start` cursor: a
forked or resumed session may carry a single `turn/start` (a real machine had 424 steps and turn numbers
up to 15 with exactly one `turn/start`), while `user/message` carries no turn field at all. **That
resolution exists in exactly one place** (`foldSurfaceEvents`): the priced path once did its own
`Number(event.data.turn ?? 0)`, so the same log produced different turns on the two paths.

## Package structure

- `package.json`: declares `dsh.bundle` and the Web `dsh.client`
- `cordis.patch.yml`: inserts the single Host plugin instance
- `lib/index.js`: the `mcpManager` Host Remote
- `lib/context-report.js`: pure assembly of context composition and usage (touches no ctx, testable without a Host)
- `lib/mcp-registry.js`: enumeration of MCP entries in the loader and inference of tool ownership
- `lib/workspace-runtime.js`: project config read/write state, the shared mcp-client connections reference-counted by `(project, serverName)`, and the projection of their tools into each session scope
- `lib/workspace-config.js`: reading, writing, and conversion of project-level `.dsh/mcp.json`
- `lib/mcp-config.js`: JSON normalization and structured read/write of YAML patches
- `lib/own-property.js`: the single assignment primitive for building maps from user-controlled names (`setOwn` / `hasOwn`), zero dependencies
- `lib/mcp-import-sources.js`: the source table for other clients on this machine (locations + format conversion) and entry-tolerant normalization
- `lib/env-expression.js`: the sole implementation of restricted `!!js` expressions (generation / validation / extraction / reversal / evaluation)
- `lib/import-admission.js`: pre-write admission of import results (unique `serverName` within a scope, environment variable references normalized to the total-value form)
- `lib/mcp-observability.js`: connection state determination and mcp-client log formatting
- `lib/skills-registry.js`: projection of the host's `ctx.skills` (source / scope / root + on-disk entry derivation), the install-target capability table, physical-location deduplication
- `lib/skills-file-ops.js`: skill file actions (enable/disable = writing the two invocation-surface frontmatter fields, deletion, import, migration read of leftovers from the old mechanism), precisely located by `(root, on-disk entry)`, erroring out rather than falling back when not found
- `lib/skills-archive.js`: safe extraction of archives (zip slip protection, symlink rejection, limits enforced by **actually extracted bytes**)
- `lib/skills-frontmatter.js`: frontmatter validation and per-entry diagnostics (the criteria are copied verbatim from the host, which only warns+skips, invisible to the user)
- `lib/client.js`: reactive Web UI, Remote client, and lifecycle cleanup (assembled from the parts under `lib/client/`, see `scripts/build-client.mjs`)
- `lib/profile-composition.js`: the only entry point for "write and apply" (adapter over the official profile composition API, including rollback and structured results)
- `lib/rpc-contract.js`: the single definition of the RPC contract (the other three faces are generated from it or checked against it)
- `lib/typert.js`: Remote contract description (generated: `npm run contract:write`)
- `scripts/theme-spec.mjs`: the panel styling criteria against the DSH theme contract (full-round pairing, radius scale, raised surfaces, literal color values, monospace fonts, alias host, alias token existence), asserted by `test/theme-contract.test.mjs`
- `scripts/dsh-theme-tokens.mjs`: the DSH theme token list (generated artifact), the data source for the existence criteria
- `scripts/sync-theme-tokens.mjs`: replays that list from the host source tree

Neither `scripts/` nor `test/` goes into the published package (`package.json`'s `files` collects only `lib`, `docs/*.md`, and a few root files); they are development-time contract gates.

`lib/` is a prebuilt artifact; GitHub, tarball, and npm installations do not need to run a build script.
