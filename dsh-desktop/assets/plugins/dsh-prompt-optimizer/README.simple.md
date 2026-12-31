<div align="center">
  <img src="docs/assets/logo.svg" alt="dsh-prompt-optimizer" width="64" height="64" />

  <h1>🐣 小白版：三分钟用上「提示词优化」</h1>

  <p>
    <a href="README.md">← 返回完整中文文档</a> ·
    <a href="README.en.md">English</a>
  </p>

  <p>
    <a href="#这是个啥">这是个啥</a> ·
    <a href="#开始前准备好这三样">准备工作</a> ·
    <a href="#两步装好">两步装好</a> ·
    <a href="#怎么用">怎么用</a> ·
    <a href="#常见小问题">常见问题</a> ·
    <a href="#卸载">卸载</a>
  </p>
</div>

> [!NOTE]
> 这页写给第一次接触 DSH 插件的朋友，全程大白话、不讲技术术语。想看完整功能、配置表与兼容性说明？请回 [完整版 README](README.md)。

---

## 这是个啥

一句话：**帮你把发给 AI 的话写得更清楚。**

你在 DeepSeek 输入框里随手敲了句「帮我写周报」，怕太笼统、AI 回答不到位？装上这个插件后，输入框旁边会多一个 **✨ 优化** 按钮。点一下，它自动把你的话改写成表达清晰、要求明确的提示词，像打字机一样逐字显示出来；满意就一键替换，不满意可以撤回。

| 输入框旁的 ✨ 按钮 | 点完之后的效果 |
| :---: | :---: |
| ![发送栏空闲态](docs/screenshots/composer-idle.png) | ![结果面板](docs/screenshots/optimize-panel.png) |

---

## 开始前准备好这三样

1. **装好 Node.js 的电脑**：如果用 npm 跑 DSH `0.4.0-rc.1`，需要 Node `24.22.3` 及以上 24.x 或 `26.13.1+`；官方桌面端自带运行环境，不用折腾。
2. **能跑起来的 DSH**：Web 版能运行 `dsh web`，或已安装 DeepSeek Harness 官方桌面应用。
3. **配好至少一个模型**：在 DSH 的 **设置 → 模型** 里配好一个可用的模型提供方（例如 DeepSeek 官方 API）。

> 三样里缺哪样？先把 [DeepSeek Harness 本体](https://github.com/deepseek-ai) 跑起来 — 本插件是装在它上面的「小挂件」。

---

## 两步装好

### 第 1 步：安装插件

**如果你用 Web 版**，打开终端运行一条命令即可：

```sh
dsh plugin --profile web add @y1x1n/dsh-prompt-optimizer
```

**如果你用官方桌面应用**，先打开一次应用完成初始化，然后**完全退出应用**，用应用安装目录自带的 CLI 安装（以 Windows PowerShell 为例，按你的实际安装路径替换 `E:\Deepseek-Harness`）：

```powershell
& 'E:\Deepseek-Harness\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add @y1x1n/dsh-prompt-optimizer
```

> 也可以到 [Releases 页面](https://github.com/Y1X1n/dsh-prompt-optimizer/releases/latest) 手动下载 `y1x1n-dsh-prompt-optimizer-<版本号>.tgz`，再运行 `dsh plugin --profile web add ./y1x1n-dsh-prompt-optimizer-<版本号>.tgz`。

### 第 2 步：重启生效

关掉 `dsh web` 重新启动并刷新网页（桌面端重新打开应用）。

**装好了！** 看看输入框旁边，是不是多了一个 **✨ 优化** 按钮？

---

## 怎么用

只需要三步：

1. **打字**：在输入框里随便写一句话，比如「帮我写周报」。
2. **点按钮**：点击右侧的 **✨ 优化**。
3. **选用结果**：等几秒，面板会流式给出「优化结果」（默认**快速模式**直接出改写稿；如果在设置里切到**完整模式**，还会附带一段「分析诊断」）：
   - 觉得不错 → 点 **替换输入框**，草稿自动换成优化版
   - 点错了？→ 点 **撤回**，一键恢复原稿
   - 想再换一版？→ 点 **重新优化**（如果先手动改了几个字再点，它还会顺着你的改动继续润色）
   - 生成一半不想等了？→ 按 `Esc` 立刻停住，已经写出来的内容依然保留着

### 几个常用小开关（可选）

设置入口：**DSH 0.3 / 0.4** 点左侧 **插件 → 已安装插件 → 提示词优化**；**DSH 0.2** 在 **设置 → 内置插件**；**DSH 0.1** 在 **设置 → 插件配置**。

- **想要更全的五维诊断？** 把「优化模式」从默认的 **快速** 切到 **完整**。
- **想固定用某个便宜/快的模型专门优化？** 在「优化用模型」里选一个（留空则自动跟随当前对话的模型）。
- **想输出英文提示词？** 把「输出语言」切到 **English**。

---

## 常见小问题

<details>
<summary><strong>点了 ✨ 没反应？</strong></summary>

多半是模型还没配好。去 **设置 → 模型** 配好至少一个提供方再试。还不行就按 `F12` 打开浏览器控制台，把 `[dsh-prompt-optimizer]` 开头的报错截图去 [提 issue](https://github.com/Y1X1n/dsh-prompt-optimizer/issues)。
</details>

<details>
<summary><strong>装完找不到 ✨ 按钮？</strong></summary>

重启 `dsh web`（或重启桌面应用）了吗？插件装完**必须重启**才会加载，只刷新网页不够。
</details>

<details>
<summary><strong>升级插件后要做什么？</strong></summary>

重启 `dsh web`，然后强刷浏览器页面（Windows 按 `Ctrl + F5`，macOS 按 `Cmd + Shift + R`）。
</details>

<details>
<summary><strong>结果写到一半被截断了？</strong></summary>

在插件设置里把 **最大输出 Token** 调高一点（默认 `8192`，最高可到 `32768`）。
</details>

更多技术问题请看 [完整版常见问题](README.md#常见问题)。

---

## 卸载

```sh
dsh plugin --profile web remove @y1x1n/dsh-prompt-optimizer
```

然后重启 `dsh web` 即可。

---

<div align="center">
  <sub>觉得好用？给 <a href="https://github.com/Y1X1n/dsh-prompt-optimizer">dsh-prompt-optimizer</a> 点个 ⭐ 就是最大的支持 · 有问题欢迎 <a href="https://github.com/Y1X1n/dsh-prompt-optimizer/issues">提 issue</a></sub>
</div>
