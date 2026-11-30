# Codex Powertools

在 Codex 中查看本机 Token 用量、输入缓存命中率和最近的额度采样，也可以按关键词找回历史会话。项目提供本地 marketplace 插件、命令行和独立 HTML 报告。设计参考了 [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools)。

## 直接使用

需要 Node.js 22 或更高版本。在仓库根目录运行即可，项目只使用 Node.js 标准库。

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

- 默认只读扫描 Codex 用户目录中的 sessions、archived_sessions 和 session_index.jsonl。CLI 支持通过 `--home DIR` 指定数据目录。每次刷新重新扫描，耗时随历史大小增加。
- 新版逐次记录按所属会话和响应 ID 去重。旧格式使用累计值的正向增量。旧分支的累计快照可能继承父会话，工具跳过这些快照并提示，所以部分旧分支的实际用量可能更高。
- 输入缓存命中率等于缓存输入 Tokens 除以输入 Tokens。搜索和日期范围按本机记录计算，统计无法覆盖其他设备或已删除的会话。
- 额度取最近一次带窗口数据的日志快照，可能已经跨过重置时间。最近请求的 Tokens 与模型上下文窗口分别展示。日志不足时以空状态呈现。

## 桌面功能边界

用量面板通过插件机制和本地报告提供。输入框边框实验支持在 macOS 桌面版 26.1120.50957 上通过 CDP 挂载。输入框内的用量挂件、侧栏样式、原位编辑重发、实时生成速度、多账号切换和跨设备同步均未实现。当前桌面版本能否通过受支持的扩展接口定制原生输入框和侧栏仍待验证。服务端额度和模型上下文上限由服务端控制。

### 输入框边框实验

在 macOS 终端启动独立测试窗口。该窗口使用临时数据目录和系统分配的本机调试端口。调试端口允许本机程序控制测试窗口，使用完可关闭测试进程。

```zsh
probe=$(mktemp -d)
mkdir "$probe/profile" "$probe/codex"
CODEX_HOME="$probe/codex" CODEX_ELECTRON_USER_DATA_PATH="$probe/profile" \
  /Applications/ChatGPT.app/Contents/MacOS/ChatGPT \
  --user-data-dir="$probe/profile" --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=0 >"$probe/startup.log" 2>&1 &
probe_pid=$!
```

等窗口出现后，在同一个终端、仓库根目录运行：

```zsh
port=$(head -n 1 "$probe/profile/DevToolsActivePort")
npm run border -- --port "$port"
```

实验为该实例的 Codex 页面添加亮青色 3px 内侧轮廓，使用编辑器专用的 DOM 标记定位。命令会报告可见输入区域数量并核对计算样式。页面内切换会话会继续匹配，整页重载后需再次运行。若日常实例已开启 CDP，也可传入其本机端口。

```zsh
npm run border -- --port "$port" --remove
kill "$probe_pid"
```

### 左侧栏与用量看板

在上面的 CDP 测试窗口启动后，运行：

```sh
npm run sidebar -- --port "$port"
```

点击最左侧竖向图标栏中四格图标下方的仪表盘图标，即可打开 **Codex Powertools**。看板占据整个右侧工作区，左侧导航仍可使用。点击「返回工作区」即可回到原来的编辑器。

看板使用挂载命令所在环境的 Codex 日志。可切换今天、近 24 小时、本周（周一开始）和本月，查看已记录响应数、Token、输入缓存命中率、分时热力图和模型用量分布。响应数只计有响应 ID 的记录，旧版累计记录仍计入 Token。热力图铺满整个所选时段。今天从本地零点开始，近 24 小时从快照时刻向前推算，两者每格 10 分钟。本周每格 1 小时，本月每格 4 小时。空心格表示未来时段。可切换 Tokens 和已记录响应，悬停或聚焦方格可查看对应时段的数值。额度页展示最新日志采样的剩余比例及重置时间。可用 `--home DIR` 选择其他数据目录。重复运行命令会更新快照，页面重载后也可用同一命令重新挂载。运行以下命令可单独移除侧栏入口和报表：

```sh
npm run sidebar -- --port "$port" --remove
```

## 验证

```sh
npm test
```

测试在临时数据目录创建样本，覆盖逐次与累计用量、分支和归档去重、损坏的日志行、本地日期边界、搜索范围、HTML 转义，以及 MCP 初始化、工具调用和面板资源读取。
