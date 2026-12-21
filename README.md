<div align="center">

# Codex Powertools

**为 Codex 桌面端打造的本机用量看板、效率增强与交互动效工具**

[![最新发布版本](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT 许可证](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**简体中文** | [English](README.en.md)

</div>

---

## 简介

**Codex Powertools** 仅使用 Node.js 标准库（零第三方依赖），通过本机回环地址（`127.0.0.1`）以 CDP 方式轻量挂载到 Codex 桌面端，不上传任何数据：

### 用量与额度

- **用量看板**：查看本机 Token 用量、输入缓存命中率、分时活动热力图、模型与项目分布，以及近 31 天请求明细（支持按模型、会话和「缓存骤降」筛选）；支持按「本轮周额度」与自定义日期范围统计。
- **额度快照与自动续期**：集中展示 5 小时 / 每周额度快照，并提供可选的「自动开启下一轮 5 小时额度」开关。
- **侧栏用量圆环增强**：为侧栏底部的官方用量圆环按剩余比例着色，中心显示 5 小时与每周额度中较低的剩余百分比，悬停或点击即可查看各自重置倒计时。

### 效率与跨端协作

- **汇总活跃会话**：在侧栏 Powertools 下方集中展示已加载的工作中、等待操作与未读会话；等待输入或审批时显示操作提示，未读会话带圆点标记，点击即可跳转（默认开启，可在设置中关闭）。
- **跨客户端对话引用**：支持 Codex 与 Antigravity 双向引用本机历史对话摘录——在 Codex 输入 `@agy-` 引用 Antigravity 对话，在已开启 CDP 的 Antigravity 输入 `@codex-` 引用 Codex 会话（详见下方[跨客户端对话引用](#跨客户端对话引用)）。

### 交互动效与外观

- **输入框动效**：工作时呈现输入框边缘流光（多套内置配色、自定义色板与独立调速）；空闲时可选**像素浪潮**（像素随光标游动并流入发送按钮，支持 Codex 与 ChatGPT 模式）或**终端仔**（像素小人在输入框上沿散步、开小跑车兜风、挥手打盹，支持调节角色大小），并可在设置中直接预览。
- **侧栏与滑动块动效**：为侧栏中正在工作的会话提供流光动效（底部扫光 / 内发光脉冲 / 外光晕脉冲，支持跟随输入框配色）；为模型选择器滑动块提供随推理强度档位与极速模式变化的渐变光晕和粒子动效。

### 基础体验

- **软件更新**：每次启动 Codex 时检查更新，通过签名校验与失败自动回滚保障升级安全。发现新版后右上角弹出通知，悬停侧栏 Powertools 右侧的 **New** 标记可查看版本、点击即可更新（支持后台自动下载，需重启 Codex 时会先请你确认）。
- **双语界面**：支持简体中文与 English，默认实时跟随 Codex 界面语言切换，也可手动指定。

本项目致敬并参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。

## 预览

### 概览面板

![概览面板](docs/assets/overview.png)

### 输入框动效

工作时显示边缘流光；空闲时可在「像素浪潮」与可调大小的「终端仔」之间切换，并在设置面板内直接预览。

| 流光（工作时） | 像素浪潮（空闲时） |
| :---: | :---: |
| <img src="docs/assets/textbox.gif" alt="输入框边缘流光" width="400" /> | <img src="docs/assets/pixel-tide.gif" alt="像素浪潮随鼠标游动并流入发送按钮" width="400" /> |

### 模型滑动块粒子动效

<p align="center">
  <img src="docs/assets/slider.gif" alt="模型滑动块粒子动效" width="560" />
</p>

### 设置面板

集中管理界面语言、输入框工作/空闲动效、汇总活跃会话、跨客户端对话引用、侧栏与滑动块动效以及软件更新。

![设置面板](docs/assets/settings.png)

### 侧栏入口与用量圆环

- **入口**：在新版侧栏中，点击「更多」下方的 **Powertools** 即可打开仪表盘，再次点击或按 `Esc` 返回原工作区（旧版窄侧栏仍使用左侧栏中的仪表盘图标）。有可用更新时，右侧会显示 **New** 标记。
- **活跃会话**：启用「汇总活跃会话」后，工作中、等待操作与未读的会话会集中显示在 Powertools 下方，方便一键切换。
- **用量圆环**：侧栏底部的官方用量圆环会用颜色标出两段额度，中心显示 5 小时和每周额度中较低的剩余百分比，悬停或点击可查看各自的重置倒计时。

<p align="center">
  <img src="docs/assets/entry.png" alt="侧栏入口引导" width="280" />
</p>

## 跨客户端对话引用

Powertools 支持在 Codex 与 Antigravity 之间只读引用本机历史对话摘录，便于跨工具接力完成任务：

- **在 Codex 中引用 Antigravity 对话（`@agy-`）**：启动 Powertools 时检测到已安装的 Antigravity 客户端会默认开启，可在「设置 → 引用 Antigravity 对话」中手动开关（之后以手动选择为准）。在 Codex 输入框键入 `@agy-`，原生 `@` 清单会显示 Antigravity 分组；继续输入项目名或对话标题筛选，点击或用方向键选中后按 `Enter` / `Tab` 插入可撤销的本地文件引用，按 `Esc` 取消。建议在对应项目中引用并补充「请读取这份摘录，接着完成上次的任务」。
- **在 Antigravity 中引用 Codex 会话（`@codex-`）**：当 Antigravity 桌面端已开启 CDP 时自动可用，可在「设置 → 在 Antigravity 中引用 Codex 会话」中独立开关。在输入框键入 `@codex-` 或 `@codex-关键词`，按项目名或标题筛选，点击或用方向键配合 `Enter` / `Tab` 即可插入原生文件引用。

## 快速开始

- **环境要求**：Node.js 22 或更高版本（读取 `.jsonl.zst` 压缩历史建议 22.15+ 或 24+）。
- **平台支持**：无感后台守护（`npm run setup`）支持 **macOS**（`LaunchAgent`）与 **Windows**（用户级 `HKCU\...\Run` 自启 + 无窗口后台守护，免管理员权限，自动适配 MSIX / `.exe` 安装）；独立预览窗口（`npm run desktop:preview`）目前面向 macOS。

### 方式一：让 Agent 帮你安装（推荐）

直接复制下面的提示词发给你的 AI Agent（如 Codex、Claude Code、Antigravity），它会自动完成克隆、环境检查、注册后台守护与状态核验：

```text
请帮我安装 Codex Powertools：
https://github.com/gaoyang/codex-powertools

请按以下步骤执行：
1. 先阅读 README.md 和 docs/INSTALL_AGENT.md。
2. 将仓库克隆到固定目录（默认 ~/.codex-powertools，不要放在临时目录），
   并切换到最新正式稳定版本标签（vX.Y.Z，不要直接基于 main 分支安装）。
3. 检查本机 Node.js 版本（需 >= 22），再运行 npm run setup 完成安装。
4. 不要修改或清理我现有的 Codex 会话和配置，
   也不要强制关闭当前正在运行的 Codex / ChatGPT 桌面端。
5. 安装完成后运行 npm run status 核验结果并告诉我；
   如果当前客户端已在运行且需要重启才能生效，最后提醒我即可。
```

Agent 安装流程细则见 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)。

### 方式二：手动在终端安装（macOS / Windows 无感守护）

按最新正式稳定版本标签（当前为 `v0.7.0`，可在 [Releases](https://github.com/gaoyang/codex-powertools/releases/latest) 查看）将仓库克隆到固定目录并运行一次安装命令，即可注册后台守护进程（macOS 使用 `LaunchAgent`，Windows 使用当前用户级 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 自启 + 无窗口后台守护，均无需管理员权限，也无需 `npm install`）：

```sh
git clone --branch v0.7.0 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

运行文件安装在：
- **macOS**：`~/Library/Application Support/Codex Powertools/`
- **Windows**：`%LOCALAPPDATA%\Codex Powertools\`

源码目录可用于查看状态、卸载和开发。

安装完成后**无需手动启动第二个应用或终端，也无需手动加调试端口**：以后直接像平时一样从 Spotlight / Dock（macOS）或开始菜单 / 任务栏（Windows）打开 Codex，后台守护会在启动瞬间自动为其开启本机回环随机 CDP 端口并挂载 Powertools。如果安装时 Codex 已经打开，可以退出重开一次，或运行 `npm run setup -- --relaunch` 立即重启生效。

常用选项（均通过 `--` 传递给安装脚本）：

- `--app <路径或包名>`：macOS 默认 `/Applications/ChatGPT.app`；Windows 默认自动识别 MSIX 包（`OpenAI.Codex` / `OpenAI.ChatGPT`）或常规 `.exe`，也可手动传入 `.exe` 路径或 `msix:<PackageFamilyName>`
- `--port <端口>`：固定 CDP 端口（默认 `0`，自动分配随机空闲端口）
- `--home <目录>`：指定 Codex 日志目录（默认读取 `CODEX_HOME` 或 `~/.codex`）
- `--relaunch`：若检测到已运行的普通实例，立即优雅重启并接入 CDP

查看状态或卸载（注意卸载命令是 `npm run uninstall`，不是 `npm uninstall`）：

```sh
cd ~/.codex-powertools
npm run status                 # 查看守护、进程与可用调试端口状态
npm run uninstall              # 停止并移除后台守护，并清理当前窗口挂载的入口
```

### 离线预览窗口（macOS）

如果想在不影响日常配置的情况下先体验界面，可在仓库目录运行以下命令打开独立测试窗口：

```sh
npm run desktop:preview -- --offline
```

离线预览使用本机测试服务，发消息会收到固定的测试回复。首次引导可以选「跳过」，并确认「前往 ChatGPT」。进入 Codex 后，点击侧栏「更多」下方的 **Powertools**（旧版窄侧栏点击左侧仪表盘图标），在「设置」里体验输入框流光、像素浪潮、终端仔、侧栏会话动效与滑动块粒子动效。需要使用 OpenAI 模型时，运行 `npm run desktop:preview` 并登录。

## 数据口径

**用量与额度**

- 默认只读扫描 Codex 用户目录中的 `sessions`、`archived_sessions` 和 `session_index.jsonl`。压缩的 `.jsonl.zst` 历史需要支持 Zstd 的 Node.js（22.15 或 24 及以上版本）。支持通过 `--home DIR` 指定数据目录。进程会缓存已经解析的文件，修改过的文件在下次扫描时重读。
- 新版逐次记录按所属会话和响应 ID 去重。旧格式使用累计值的正向增量。旧分支的累计快照可能继承父会话，工具跳过这些快照并提示，所以部分旧分支的实际用量可能更高。
- 输入缓存命中率等于缓存输入 Tokens 除以输入 Tokens。搜索和日期范围按本机记录计算，统计无法覆盖其他设备或已删除的会话。
- 额度按日志中的限额 ID 展示最近一次带窗口数据的快照，可能已经跨过重置时间。日志不足时以空状态呈现。

**跨客户端对话引用**

- `@agy-` 只读查询本机 `~/.gemini/antigravity/conversation_summaries.db`（需要支持 `node:sqlite` 的 Node.js）。列表只加载元数据。选中后，Powertools 优先保留最近 3 条用户请求，将最多 10 条近期消息的节选（合计约 6000 字符以内，缺少正文时使用预览）保存到 `$CODEX_HOME/agy-references/`，默认位于 `~/.codex/agy-references/`。Codex 收到的是本地 Markdown 文件引用，需能访问该路径。引用不会切换工作区或自动更新。删除草稿中的引用不会删除快照，清理文件后旧引用会失效。
- 后台守护和 `npm run desktop` 只连接 Antigravity 默认配置目录中 `DevToolsActivePort` 公布的本机端口，并核对客户端标识。不会开启 Antigravity 的 CDP 或重启它。在「设置 → 在 Antigravity 中引用 Codex 会话」中可单独关闭此功能。检测到可用的 CDP 端口时默认开启，端口不可用时开关关闭并置灰。重连后保留手动选择。
- `@codex-` 通过 `node:sqlite` 只读查询 `$CODEX_HOME/state_5.sqlite` 中未归档的主会话。选中后才读取该会话在 `sessions/` 下的记录，将用户和助手消息节选保存到 `$CODEX_HOME/codex-references/`。不包含工具调用、工具返回和推理记录。删除引用不会删除本地快照。发送前可检查文件，Antigravity 需要有权读取该路径。

## 开发与调试

### 开发时热加载

`npm run desktop` 和 `npm run desktop:preview` 默认开启热加载。保存工作区的 JavaScript、HTML 或 CSS 后，Powertools 会重新挂载到原窗口，保留当前面板标签和流光预览。离线测试回复的实现也会自动更新，并用于下一次请求。预览启动器、启动参数和模型配置在启动时读取，修改后需重新运行预览命令。

### macOS 独立预览

```sh
npm run desktop:preview -- --port 9222           # 在线，登录后使用 OpenAI 模型
npm run desktop:preview -- --offline --port 9222 # 离线，使用本机测试回复
```

预览命令启动本机 `/Applications/ChatGPT.app`，使用独立的临时 Electron 配置和 Codex 工作目录，并自动挂载 Powertools。指定 `--port 9222` 后，CDP 固定在 `127.0.0.1:9222`。省略 `--port` 会分配随机端口，终端会打印实际地址。若要同时运行在线和离线窗口，请给两个窗口指定不同端口。`--offline` 会启动只监听本机的测试服务，无需 ChatGPT 账号、API Key 或模型下载。桌面端可能仍会显示首次引导。

也可以连接已运行的本机模型。服务需支持 OpenAI Responses API（`/v1/responses`），并允许无凭证访问。把下方地址和模型名替换为该服务的值：

```sh
npm run desktop:preview -- --local-url http://127.0.0.1:11434/v1 --local-model MODEL
```

本机总用量汇总日常 Codex 日志及仍保存在本机临时目录中的在线和离线预览日志。`--home DIR` 可以替换日常 Codex 日志目录。在线和离线预览的当前用量都只读取本次预览的日志。按 Ctrl+C 关闭预览和统计进程。临时配置目录会打印在终端，再次启动会创建新配置。

## 参考实现

- 流光 — [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools/tree/7614efa)
- 像素浪潮 — [Jakub Antalík 在 X 上的帖子](https://x.com/Jakubantalik/status/2123457524070273426)

## 验证

```sh
npm test
```

测试在临时数据目录创建样本，覆盖逐次与累计用量、分支和归档去重、损坏的日志行、本地日期边界与自定义时段、搜索范围、缓存热更新、轻量 CDP 探活与多候选端口回退、侧栏用量圆环与 5 小时额度自动续期、终端仔与滑动块动效、中英双语实时切换、软件更新签名校验与回滚、跨客户端 `@agy-` / `@codex-` 对话引用，以及 macOS LaunchAgent 与 Windows 后台守护配置生成。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
