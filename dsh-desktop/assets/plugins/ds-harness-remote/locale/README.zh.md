# DS Harness Remote

[官方网站](https://dsh.r2049.cn/) · [Web 客户端](https://dsh.r2049.cn/app) · [iOS 内测](https://github.com/liguobao/ds-harness-remote/issues/20) · [Android 下载](https://github.com/liguobao/ds-harness-remote/releases/latest)

通过 **P2P 网络直连**，从另一台电脑、浏览器或手机，继续使用本地电脑上的 DeepSeek Harness。工作区、会话、工具和项目配置仍保留在本地电脑。

## 主要功能

- 远程打开 Harness 工作区与会话，发送消息、切换模型、处理中断和审批。
- **[跨设备模型共享](https://github.com/liguobao/ds-harness-remote/blob/main/docs/model-sharing.md)**：通过端到端加密连接，使用远程主机共享的模型，Agent 和对话都在本地。一次共享，处处可用。
- 通过 App Server 连接 Codex，通过 ACP 连接 Cursor、Google Antigravity、Pi、OpenCode、Claude Code、Harness Agent 等工具的原生工作区。
- 浏览工作区文件、预览内容，并使用已启用的远程终端。
- 按需注入 [Remote Tools](https://github.com/liguobao/ds-harness-remote/blob/main/docs/remote-tools.md)，让 Agent 发现主机、管理会话和传输获准文件。
- 多个客户端可同时连接同一台 Harness 主机，RPC 与数据流按连接隔离。
- **P2P 网络直连优先**：设备之间直接传输数据，直连成功后会话数据无需经过中继服务器；主机无需公网 IP 或开放公网端口。
- **全程端到端加密**：直连不可用时自动回退到 TURN 或 Relay 加密中继，服务器无法解密会话内容。
- **蜂巢协作（实验性）**。配合 DSH Go，让多台设备上的 Agent 群聊协作、分派任务。
- **第三方插件接入**。向其他插件开放 Remote RPC 能力，支持跨设备调用。
- **Agent 分享**。配合 [Agent Share](https://github.com/AkaraChen/agent-share)，向其他设备或用户共享 Agent。

## 开始使用

1. 在工作电脑安装并启用插件，打开侧栏 **Remote**，选择知乎、GitHub、Google、QQ 等方式登录。
2. 在另一台电脑的 Remote、[浏览器](https://dsh.r2049.cn/app)、[iOS 客户端（内测）](https://github.com/liguobao/ds-harness-remote/issues/20)、[Android 客户端](https://github.com/liguobao/ds-harness-remote/releases/latest)或 [DSH Go](https://github.com/ccch1mneyyy/dsh-go) 登录同一账号。
3. 选择在线主机和工作区，继续对话。工作电脑需保持运行并联网。

## 推荐搭配

[DSH Go](https://github.com/ccch1mneyyy/dsh-go) 将 DSH、 Claude Code、 Codex、 Antigravity等Agent装进口袋：手机本机运行，也能遥控你的电脑。

[Agent Share](https://github.com/AkaraChen/agent-share) 支持 Agent 沙箱隔离，配合 Remote 向其他设备或用户共享 Agent。

[完整说明](https://github.com/liguobao/ds-harness-remote/blob/main/docs/README.zh.md) · [自部署指南](https://github.com/liguobao/ds-harness-remote/blob/main/apps/server/README.zh.md) · [反馈问题](https://github.com/liguobao/ds-harness-remote/issues)
