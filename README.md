# Codex Powertools

在 Codex 中查看本机 Token 用量、输入缓存命中率和最近的额度采样，也可以按关键词找回历史会话。项目提供 CDP 桌面工作区、本地 marketplace 插件、命令行和独立 HTML 报告。设计参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。

## 快速开始

需要 Node.js 22 或更高版本。

### 日常无感使用（macOS 推荐）

在仓库目录运行一次安装命令，即可注册后台 `LaunchAgent` 守护进程：

```sh
npm run setup
```

安装完成后**无需手动启动第二个应用或终端，也无需手动加调试端口**：以后直接像平时一样从 Spotlight / Dock 打开 Codex，后台守护会在启动瞬间自动为其开启本机回环随机 CDP 端口并挂载 Powertools。如果安装时 Codex 已经打开，可以退出重开一次，或运行 `npm run setup -- --relaunch` 立即重启生效。

查看状态或卸载：

```sh
npm run status
npm run uninstall
```

### 离线预览窗口

在 macOS 的仓库目录运行以下命令可打开独立测试窗口。

```sh
npm run desktop:preview -- --offline
```

离线预览使用本机测试服务，发消息会收到固定的测试回复。首次引导可以选「跳过」，并确认「前往 ChatGPT」。进入 Codex 后，打开左侧栏的仪表盘图标，在「设置」里调节输入框和侧栏流光。需要使用 OpenAI 模型时，运行 `npm run desktop:preview` 并登录。接入已开启调试端口的现有窗口见下方「桌面工作区」。

## 命令行和独立报告

在仓库根目录运行即可，项目只使用 Node.js 标准库。

```sh
npm run stats -- --days 7
npm start -- --days 30
node marketplace/plugins/powertools/cli.mjs search '关键词'
node marketplace/plugins/powertools/cli.mjs sessions --days 7 --json
```

第二条命令生成并打开 HTML 快照。面板包含每日趋势、最长 140 天的热力图、额度采样时间和会话列表。展开会话可复制对应的 Codex 恢复或分支命令。需要保存报告时，传入 `--output 新文件.html --no-open`。报告包含会话标题和项目路径。

## 接入 Codex

本机已验证 Codex CLI 0.172.0 的本地插件安装流程。执行下列命令会向当前 Codex 用户配置注册 marketplace，并将插件复制到用户插件缓存。请保留 marketplace 源目录，确保 Codex 可以通过 PATH 找到 node。

```sh
codex plugin marketplace add ./marketplace
codex plugin add powertools@gaoyang-powertools
codex mcp list
```

在新的 Codex 对话中输入“用 Powertools 查看最近 7 天的 Token 用量”，或“用 Powertools 搜索提到数据库迁移的会话”。插件通过标准输入输出提供以下工具。

| 工具 | 返回内容 |
| --- | --- |
| codex_usage | 统计所选自然日的用量、活跃会话数、每日分布和最近额度快照。提供可刷新的 MCP Apps 面板资源，显示方式取决于宿主。 |
| codex_search_sessions | 匹配会话标题、项目、模型、ID、用户和助手消息。返回匹配总数，以及最近 20 条的标题、ID 和时间。 |

移除插件和本地 marketplace：

```sh
codex plugin remove powertools@gaoyang-powertools
codex plugin marketplace remove gaoyang-powertools
```

## 数据口径

- 默认只读扫描 Codex 用户目录中的 sessions、archived_sessions 和 session_index.jsonl。压缩的 `.jsonl.zst` 历史需要支持 Zstd 的 Node.js（22.15 或 24 及以上版本）。CLI 支持通过 `--home DIR` 指定数据目录。每次刷新重新扫描，耗时随历史大小增加。
- 新版逐次记录按所属会话和响应 ID 去重。旧格式使用累计值的正向增量。旧分支的累计快照可能继承父会话，工具跳过这些快照并提示，所以部分旧分支的实际用量可能更高。
- 输入缓存命中率等于缓存输入 Tokens 除以输入 Tokens。搜索和日期范围按本机记录计算，统计无法覆盖其他设备或已删除的会话。
- CLI 和独立报告的额度取最近一次带窗口数据的日志快照，可能已经跨过重置时间。最近请求的 Tokens 与模型上下文窗口分别展示。日志不足时以空状态呈现。

## 桌面工作区

CDP 客户端连接本机回环地址，只挂载在 `app://-/` 应用页面。在 macOS 桌面版 26.1120.50957 上验证。左侧导航栏的仪表盘图标打开 Powertools，再点一次或按 Esc 回到原工作区。

| 页面 | 功能 |
| --- | --- |
| 概览 | 当前用量随启动模式显示为「当前在线用量」或「当前离线用量」，也可切换到「本机总用量」。时间范围支持自定义起止日期，按本地日期包含首尾两天。查看请求数、Tokens、缓存命中率、热力图及模型和项目明细。模型分布旁显示所选日志来源的最近额度快照。 |
| 请求 | 浏览近 31 天带响应 ID 的记录。可搜索请求 ID、模型、会话或项目，按模型、会话和缓存骤降筛选。每页 50 条，数字采用 Codex 的输入含缓存口径。 |
| 额度 | 按日志中的限额 ID 展示最近一次采样的各个窗口，显示剩余比例、重置时间和已过期状态。 |
| 设置 | 开关输入框和侧栏流光，独立调速（0.25–2×），选择 Codex 主题色、Gemini、极光、炫彩、霓虹、额度色，或编辑三个自定义色标。侧栏可跟随输入框，并支持底部扫光、内发光脉冲和外光晕脉冲。 |

流光由 Codex 的工作状态触发。设置内的样例会即时响应改色，点击「在工作区预览」还可在空闲状态试用。偏好保存在当前客户端配置中，同一配置下的窗口同步；强制预览只在当前页面有效。系统启用减少动态效果时，边缘保持静态。

### 接入已开启 CDP 的日常窗口

`npm run desktop` 将面板挂载到已开启 CDP 的窗口。要在 macOS 日常配置上启用调试端口，先从应用菜单完整退出 ChatGPT，再从终端启动桌面应用。

```sh
open -a /Applications/ChatGPT.app --args --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222
```

调试端口允许本机程序控制这个实例。进入 Codex 工作区后，在仓库根目录运行以下命令。若实例使用其他端口，将 9222 换成实际值。

```sh
npm run desktop -- --port 9222
```

每 30 秒从本机日志更新面板。进程缓存已经解析的文件，修改过的文件在下次扫描时重读。窗口整页重载后会自动重新挂载。可用 `--home DIR` 指定统计数据目录。只需挂载一次时使用 `npm run sidebar -- --port 9222`。先停止常驻命令，再运行以下命令可移除本次挂载的入口和流光。

```sh
npm run sidebar -- --port 9222 --remove
```

### 开发时热加载

`npm run desktop` 和 `npm run desktop:preview` 默认开启热加载。保存工作区的 JavaScript、HTML 或 CSS，或修改共用的 `history.mjs` 后，Powertools 会重新挂载到原窗口，保留当前面板标签和流光预览。离线测试回复的实现也会自动更新，并用于下一次请求。预览启动器、启动参数和模型配置在启动时读取，修改后需重新运行预览命令。Marketplace 插件有自己的安装流程。

### macOS 独立预览

```sh
npm run desktop:preview -- --port 9222           # 在线，登录后使用 OpenAI 模型
npm run desktop:preview -- --offline --port 9222 # 离线，使用本机测试回复
```

预览命令启动本机 `/Applications/ChatGPT.app`，使用独立的临时 Electron 配置和 Codex 工作目录，并自动挂载 Powertools。指定 `--port 9222` 后，CDP 固定在 `127.0.0.1:9222`。省略 `--port` 会分配随机端口，终端会打印实际地址。若要同时运行在线和离线窗口，请给两个窗口指定不同端口。`--offline` 会启动只监听本机的测试服务，无需 ChatGPT 账号、API Key 或模型下载。桌面端可能仍会显示首次引导。

也可以连接已运行的本机模型。服务需支持 OpenAI Responses API（`/v1/responses`），并允许无凭证访问。把下方地址和模型名替换为该服务的值。

```sh
npm run desktop:preview -- --local-url http://127.0.0.1:11434/v1 --local-model MODEL
```

本机总用量汇总日常 Codex 日志及仍保存在本机临时目录中的在线和离线预览日志。`--home DIR` 可以替换日常 Codex 日志目录。在线和离线预览的当前用量都只读取本次预览的日志。按 Ctrl+C 关闭预览和统计进程。临时配置目录会打印在终端，再次启动会创建新配置。

### 参考实现

输入框复用了 Agy 的 WebGL 边缘着色器，侧栏复用了扫光遮罩、三光斑脉冲与色板参数。宿主定位、运行状态识别、用量适配和设置存储按 Codex 实现。参考版本为 [Agy Powertools 的 7614efa 提交](https://github.com/WhiteBr1ck/agy-powertools/tree/7614efa)，保留了[上游 MIT 许可证](desktop/vendor/agy/LICENSE)。

## 验证

```sh
npm test
```

测试在临时数据目录创建样本，覆盖逐次与累计用量、分支和归档去重、损坏的日志行、本地日期边界、搜索范围、HTML 转义，以及 MCP 初始化、工具调用和面板资源读取。
