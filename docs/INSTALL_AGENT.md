# Agent 安装与维护指南

本文档面向帮助用户安装、升级或卸载 **Codex Powertools** 的 AI Agent（如 Codex、Claude Code、Antigravity 等）。请按以下步骤安全执行。

## 核心原则

1. **零第三方依赖**：项目只使用 Node.js 标准库，**不需要运行 `npm install`**。
2. **使用固定安装目录**：macOS `LaunchAgent` 配置文件会直接指向仓库中的 `desktop/daemon.mjs`。请默认克隆到持久目录 `~/.codex-powertools`（或用户指定的固定目录），**严禁克隆到 `/tmp` 或安装后删除/移动目录**。
3. **不触碰用户数据**：不要修改、移动或清理 `~/.codex` 中的会话日志、配置与登录状态。
4. **默认不强行重启客户端**：除非用户明确要求立即重启，否则执行 `npm run setup` 时**不要**附带 `--relaunch`，避免打断正在进行的对话。
5. **卸载命令注意**：卸载脚本是 `npm run uninstall`，不要运行 `npm uninstall`。

## 1. 环境预检

执行安装前先检查以下三项：

1. **操作系统**：
   - macOS（`darwin`）：支持 `npm run setup` 注册无感后台 `LaunchAgent` 守护进程。
   - Windows / Linux：暂不支持 `npm run setup` 无感守护；若用户在非 macOS 平台，克隆到固定目录后告知用户手动开启客户端 CDP 端口，再运行 `npm run desktop -- --port 9222`。
2. **Node.js 版本**：
   - 运行 `node -v`，要求 **Node.js 22 或更高版本**（如需解析 `.jsonl.zst` 压缩历史，建议 22.15+ 或 24+）。
   - 如果本机未安装或版本低于 22，停止安装并提示用户先升级 Node.js。
3. **目标桌面应用路径（macOS）**：
   - 默认路径为 `/Applications/ChatGPT.app`。
   - 如果该路径不存在，检查 `~/Applications/ChatGPT.app` 或 `/Applications/Codex.app`，或向用户确认实际 `.app` 路径，并在安装时通过 `-- --app <绝对路径>` 传入。

## 2. 首次安装（macOS）

```sh
git clone https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

- 如果 `~/.codex-powertools` 已存在：
  - 先检查 `git -C ~/.codex-powertools remote -v` 是否为 `codex-powertools` 仓库；若是，走下方「覆盖升级」流程。
  - 若是无关目录，不要覆盖，先询问用户改用其他目录。
- 常用可选参数（按需传递）：
  - `-- --app /path/to/App.app`：指定非默认应用路径。
  - `-- --port 9222`：固定 CDP 调试端口（默认 `0`，自动分配随机空闲本机回环端口）。
  - `-- --home /path/to/.codex`：指定自定义 Codex 数据目录（若终端已设置 `CODEX_HOME`，`npm run setup` 会自动继承其绝对路径）。
  - `-- --relaunch`：仅当用户明确同意立即重启当前客户端时才使用。

## 3. 安装后核验

安装完成后运行以下命令核验，并将结果简明汇报给用户：

```sh
cd ~/.codex-powertools
npm run status
npm test
```

向用户汇报时至少包含：
- 安装目录与当前提交版本（`git rev-parse --short HEAD`）
- 后台守护运行状态与 plist 路径（`~/Library/LaunchAgents/com.codex-powertools.agent.plist`）
- 当前 Codex 进程状态与调试端口状态
- **重启提醒**：如果 `npm run status` 显示 Codex 已在运行且为「未启用 CDP」，提醒用户「退出并重新打开一次 Codex 桌面端即可生效」（或在没有进行中对话时手动运行 `npm run setup -- --relaunch`）。

## 4. 更新 / 升级

1. 定位现有安装目录：
   - 优先读取 `~/Library/LaunchAgents/com.codex-powertools.agent.plist` 中 `desktop/daemon.mjs` 的父目录；若未安装则默认使用 `~/.codex-powertools`。
   - 同时检查原 plist 的 `ProgramArguments` 中是否包含自定义 `--app`、`--port` 或 `--home` 参数，重新执行 `npm run setup` 时原样保留。
2. 确认工作区干净（`git status --short`）后拉取最新代码并刷新守护进程：

```sh
cd <安装目录>
git pull --ff-only
npm run setup
npm run status
```

3. 如果本地存在未提交修改，不要擅自覆盖或 `git reset`，先告知用户再处理。

## 5. 卸载

```sh
cd <安装目录>
npm run uninstall
npm run status
```

- 如果安装时指定了固定端口，可运行 `npm run uninstall -- --port <端口>` 以便同时从运行中的窗口移除入口。
- 确认 `npm run status` 显示后台守护「未安装 / 未运行」后，再按用户意愿决定是否删除安装目录（默认 `~/.codex-powertools`）及日志文件（`~/Library/Logs/codex-powertools/agent.log`）。
