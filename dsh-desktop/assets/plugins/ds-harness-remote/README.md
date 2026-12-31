# DS Harness Remote

[Website](https://dsh.r2049.cn/) · [Web client](https://dsh.r2049.cn/app) · [iOS beta](https://github.com/liguobao/ds-harness-remote/issues/20) · [Android download](https://github.com/liguobao/ds-harness-remote/releases/latest)

Use **direct P2P connections** to continue using DeepSeek Harness on your work computer from another computer, browser, or phone. Your workspaces, sessions, tools, and project settings stay on the original computer.

## Features

- Open Harness workspaces and sessions remotely, send messages, switch models, interrupt tasks, and handle approvals.
- **[Cross-device model sharing](https://github.com/liguobao/ds-harness-remote/blob/main/docs/model-sharing.md)** — Use models shared by a remote host over an end-to-end encrypted connection. Your Agent runs locally, and your conversation stays on your device. Share once, use everywhere.
- Open Codex workspaces via App Server and connect to Cursor, Google Antigravity, Pi, OpenCode, Claude Code, Harness Agent, and other tools via ACP.
- Browse workspace files, preview content, and use the remote terminal when enabled.
- Harness loads [Remote Tools](https://github.com/liguobao/ds-harness-remote/blob/main/docs/remote-tools.md) on demand so your Agent can discover hosts, manage sessions, and transfer authorized files.
- Multiple clients can use the same host at once. Each connection has its own RPC calls and data streams.
- **Direct P2P connections first**: devices exchange data directly, with no relay server carrying session data once connected; no public IP or inbound port required on the host.
- **End-to-end encryption throughout**: automatically fall back to TURN or Relay when a direct connection is unavailable. Relay servers cannot decrypt session content.
- **Hive collaboration (experimental)**. Use DSH Go to bring Agents on multiple devices into group chats and assign tasks.
- **Third-party plugin integration**. Expose Remote RPC capabilities to other plugins for calls across devices.
- **Agent sharing**. Use [Agent Share](https://github.com/AkaraChen/agent-share) to share Agents with other devices or users.

## Get started

1. Install and enable the plugin on your work computer, then open **Remote** in the sidebar and sign in with Zhihu, GitHub, Google, QQ, or another available provider.
2. Sign in to the same account through Remote on another computer, the [browser client](https://dsh.r2049.cn/app), the [iOS app (beta)](https://github.com/liguobao/ds-harness-remote/issues/20), the [Android app](https://github.com/liguobao/ds-harness-remote/releases/latest), or [DSH Go](https://github.com/ccch1mneyyy/dsh-go).
3. Select an online host and workspace to continue. Keep your work computer running and connected to the internet.

## Recommended companions

[DSH Go](https://github.com/ccch1mneyyy/dsh-go) is a third-party DeepSeek Harness Android client. It can run DSH locally on your phone or connect to DSH on your computer through this plugin.

[Agent Share](https://github.com/AkaraChen/agent-share) supports sandbox isolation for Agents and works with Remote to share them with other devices or users.

[Full guide](https://github.com/liguobao/ds-harness-remote/blob/main/README.md) · [Self-hosting](https://github.com/liguobao/ds-harness-remote/blob/main/apps/server/README.md) · [Report an issue](https://github.com/liguobao/ds-harness-remote/issues)

## Install from npm

In DeepSeek Harness Desktop, open **Extensions → Plugin management**, choose **Install from npm**, and enter `ds-harness-remote`. Restart Desktop, then open **Remote** in the sidebar.

To install from the command line, choose the profile you use and restart Harness afterward.

**Desktop** (use the `dsh` launcher bundled with Desktop)

```sh
dsh plugin --profile desktop add -w ds-harness-remote
```

**Web**

```sh
dsh plugin --profile web add -w ds-harness-remote
```

For dsh-TUI, install the matching [standalone TUI bundle](https://github.com/liguobao/ds-harness-remote/tree/main/packages/tui#readme).

## Host permissions

The host checks both account membership and the device identity it trusts locally. The remote terminal is enabled by default and runs as the host user independently of Agent approvals. You can disable it in **Remote** settings on the host.

[中文说明](https://github.com/liguobao/ds-harness-remote/blob/main/docs/README.zh.md) · [Installation](https://github.com/liguobao/ds-harness-remote/blob/main/docs/installation.md) · [Compatibility](https://github.com/liguobao/ds-harness-remote/blob/main/docs/compatibility.md) · [Remote Agent tools](https://github.com/liguobao/ds-harness-remote/blob/main/docs/remote-tools.md) · [Changelog](https://github.com/liguobao/ds-harness-remote/blob/main/docs/CHANGELOG.md)

This independent community project is not an official DeepSeek product. Licensed under the [MIT License](https://github.com/liguobao/ds-harness-remote/blob/main/LICENSE).
