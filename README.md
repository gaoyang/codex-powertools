<div align="center">

# Codex Powertools

**为 Codex 桌面端打造的本机用量看板、效率增强与交互动效工具**

[![最新发布版本](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT 许可证](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**简体中文** | [English](README.en.md)

</div>

---

## 安装（让 Agent 帮你安装）

要求 **Node.js 22+**，支持 **macOS** 与 **Windows** 无感后台守护（零第三方依赖，无需 `npm install`）。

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

## 预览

![概览面板](docs/assets/overview.png)

![设置面板](docs/assets/settings.png)

## 简介

**Codex Powertools** 仅使用 Node.js 标准库（零第三方依赖），通过本机回环地址（`127.0.0.1`）以 CDP 方式轻量挂载到 Codex 桌面端，不上传任何数据：

### 用量与额度

- **用量看板**：查看本机 Token 用量、输入缓存命中率、分时活动热力图、模型与项目分布，以及近 31 天请求明细（支持按模型、会话和「缓存骤降」筛选）；概览默认显示近 30 天，也可选择近 7 天、近半年、近一年、全部、本轮周额度或自定义日期范围。
- **对话速度与延迟**：输入框上方显示实时估算速度，工作时显示本轮耗时，结束后显示会话总耗时与最近有效请求速度（可在设置中关闭）。点击仪表图标查看会话统计与最近 14 次请求的速度和缓存命中率趋势图，悬停可查看时间、输出量、首 Token 延迟、模型估算用时与工具用时。会话均速和峰值按模型优先采用持续至少 3 秒且输出至少 100 Token 的流式样本，其次采用其他流式样本，最后回退到扣除可识别工具等待的请求耗时。均速为所选样本的总输出量除以总采样秒数。
- **额度快照与自动续期**：集中展示 5 小时 / 每周额度快照，并提供可选的「自动开启下一轮 5 小时额度」开关。
- **侧栏用量圆环增强**：为侧栏底部的官方用量圆环按剩余比例着色，中心显示 5 小时与每周额度中较低的剩余百分比，悬停或点击即可查看各自重置倒计时。

### 效率与跨端协作

- **汇总活跃会话**：在侧栏 Powertools 下方集中展示已加载的工作中、等待操作与未读会话；等待输入或审批时显示操作提示，未读会话带圆点标记，点击即可跳转（默认开启，可在设置中关闭）。
- **跨客户端对话引用**：支持 Codex 与 Antigravity 双向只读引用本机历史对话摘录——在 Codex 输入 `@agy-` 筛选并引用 Antigravity 对话（检测到已安装客户端时默认开启），在已开启 CDP 的 Antigravity 输入 `@codex-` 筛选并引用 Codex 会话，均支持方向键配合 `Enter` / `Tab` 插入文件引用，并可在设置中独立开关。

### 交互动效与外观

- **输入框动效**：工作时呈现输入框边缘流光（多套内置配色、自定义色板与独立调速）；空闲时可选**像素浪潮**（像素随光标游动并流入发送按钮，支持 Codex 与 ChatGPT 模式）或**终端仔**（像素小人在输入框上沿散步、开小跑车兜风、挥手打盹，支持调节角色大小），并可在设置中直接预览。
- **侧栏与滑动块动效**：为侧栏中正在工作的会话提供流光动效（底部扫光 / 内发光脉冲 / 外光晕脉冲，支持跟随输入框配色）；模型选择器的滑块在拖动时拉伸，松手时回弹。切换推理强度时，滑块泛起光圈，模型名称扫过一道亮光。渐变配色随档位和极速模式变化。

### 基础体验

- **软件更新**：每次启动 Codex 时检查更新，通过签名校验与失败自动回滚保障升级安全。发现新版后右上角弹出通知，悬停侧栏 Powertools 右侧的 **New** 标记可查看版本、点击即可更新（支持后台自动下载，需重启 Codex 时会先请你确认）。
- **双语界面**：支持简体中文与 English，默认实时跟随 Codex 界面语言切换，也可手动指定。

本项目致敬并参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。

## 特效预览

<table>
  <thead>
    <tr>
      <th align="center">工作时</th>
      <th align="center">空闲时</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" rowspan="2">
        <img src="docs/assets/textbox.gif" alt="输入框边缘流光" width="400" /><br />
        <sub>输入框流光</sub>
      </td>
      <td align="center">
        <img src="docs/assets/pixel-tide.gif" alt="像素浪潮随鼠标游动并流入发送按钮" width="400" /><br />
        <sub>像素浪潮</sub>
      </td>
    </tr>
    <tr>
      <td align="center">
        <img src="docs/assets/terminal-buddy.gif" alt="终端仔沿输入框上沿散步、开小跑车兜风并挥手" width="400" /><br />
        <sub>终端仔</sub>
      </td>
    </tr>
  </tbody>
</table>

<table>
  <thead>
    <tr>
      <th align="center">模型选择器滑动块</th>
      <th align="center">侧栏入口</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center">
        <img src="docs/assets/slider.gif" alt="模型滑动块粒子动效" width="460" /><br />
        <sub>随推理强度档位与极速模式变化的渐变光晕与粒子动效</sub>
      </td>
      <td align="center">
        <img src="docs/assets/entry.png" alt="侧栏入口引导" width="230" /><br />
        <sub>点击「更多」下方的 <b>Powertools</b> 打开（再次点击或按 <code>Esc</code> 返回）</sub>
      </td>
    </tr>
  </tbody>
</table>

## 手动在终端安装

按最新正式稳定版本标签（当前为 `v0.8.0`，可在 [Releases](https://github.com/gaoyang/codex-powertools/releases/latest) 查看）克隆仓库并运行一次安装即可注册后台守护（支持 macOS / Windows，无需管理员权限与 `npm install`）。如果安装时 Codex 已打开，退出重开一次即可生效。

**安装：**

```sh
git clone --branch v0.8.0 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

**卸载**（注意是 `npm run uninstall`，不是 `npm uninstall`）：

```sh
cd ~/.codex-powertools
npm run uninstall
```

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
