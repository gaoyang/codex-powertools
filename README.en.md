<div align="center">

# Codex Powertools

**Local usage dashboard, workflow enhancements, and visual effects for the Codex desktop app**

[![Latest release](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[简体中文](README.md) | **English**

</div>

---

## Overview

**Codex Powertools** uses only the Node.js standard library (zero third-party dependencies) and mounts lightly into the Codex desktop app over local loopback CDP (`127.0.0.1`) without uploading any data:

### Usage & Quota

- **Usage Dashboard**: Track local token usage, input cache hit rate, activity heatmap, model and project breakdowns, and 31-day request history (filterable by model, thread, and cache drops), with support for current weekly quota and custom date ranges.
- **Quota Snapshots & Auto-Cycle**: View 5-hour and weekly quota snapshots in one place, with an optional toggle to automatically start the next 5-hour window after reset.
- **Enhanced Sidebar Usage Ring**: Color-codes the native sidebar usage ring by remaining allowance, displays the lower remaining percentage in the center, and shows reset countdowns on hover or click.

### Workflow & Cross-Client

- **Group Active Threads**: Surfaces loaded sidebar threads that are working, waiting for input/approval (with action badges), or unread (with a dot indicator) directly below Powertools for one-click jumping. On by default and toggleable in Settings.
- **Cross-Client Conversation References**: Share local conversation excerpts both ways between Codex and Antigravity—type `@agy-` in Codex to reference Antigravity conversations, or `@codex-` in a CDP-enabled Antigravity client to reference Codex threads (see [Cross-Client Conversation References](#cross-client-conversation-references)).

### Visual & Composer Effects

- **Composer Effects**: Animated border beam while Codex is working (built-in palettes, custom color stops, and speed control); while idle, choose between **Pixel Tide** (cursor-following pixels that flow into the send button, supporting both Codex and ChatGPT mode composers) and **Terminal Buddy** (a resizable pixel companion that walks the top edge, drives a little roadster, waves, and naps), with interactive previews in Settings.
- **Sidebar & Power Slider Effects**: Highlight active sidebar threads with selectable beam styles (bottom sweep, inner pulse, outer halo pulse) that can sync with the composer palette, plus gradient halo and particle animations on the model picker slider that react to reasoning effort tiers and fast mode.

### Everyday Experience

- **Software Updates**: Checks for releases on Codex launch with signature verification and automatic rollback on failure. Shows a top-right notification and a **New** badge beside Powertools in the sidebar—hover to view the version and click to update (supports background auto-download; asks for confirmation if Codex needs to restart).
- **Bilingual UI**: Supports English and Simplified Chinese, following live language changes in Codex in Auto mode or via manual selection.

Built with tribute to and inspired by [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools).

## Preview

### Overview Dashboard

![Overview Dashboard](docs/assets/en/overview.png)

### Composer Effects

Shows a glowing border beam while working; while idle, switch between **Pixel Tide** and the resizable **Terminal Buddy**, both previewable directly in Settings.

| Beam (While working) | Pixel Tide (While idle) |
| :---: | :---: |
| <img src="docs/assets/textbox.gif" alt="Composer beam" width="400" /> | <img src="docs/assets/pixel-tide.gif" alt="Pixel Tide follows the cursor and flows into the send button" width="400" /> |

### Model Picker Power Slider

<p align="center">
  <img src="docs/assets/slider.gif" alt="Model Picker Power Slider" width="560" />
</p>

### Settings Panel

Configure interface language, working and idle composer effects, active thread grouping, cross-client conversation references, sidebar and power slider effects, and software updates.

![Settings Panel](docs/assets/en/settings.png)

### Sidebar Entry & Usage Ring

- **Entry**: Click **Powertools** below **More** in the new sidebar to open the dashboard; click again or press `Esc` to return to your workspace (the older narrow sidebar still uses the dashboard icon on the left). A **New** badge appears on the right when an update is available.
- **Active threads**: When **Group active threads** is enabled, working, pending, and unread threads appear right below Powertools for quick switching.
- **Usage ring**: The native usage ring at the bottom of the sidebar color-codes both limits, shows the lower of the 5-hour and weekly percentages remaining in the center, and reveals each reset countdown on hover or click.

<p align="center">
  <img src="docs/assets/en/entry.png" alt="Sidebar Entry" width="280" />
</p>

## Cross-Client Conversation References

Powertools lets you pull read-only local conversation excerpts between Codex and Antigravity to continue work across tools:

- **Reference Antigravity conversations in Codex (`@agy-`)**: On by default when Powertools detects an installed Antigravity client at startup, and toggleable under **Settings → Reference Antigravity conversations** (your manual choice takes precedence). Type `@agy-` in the Codex composer to open the Antigravity section of the native `@` menu, filter by project or title, and click or press `Enter` / `Tab` to insert an undoable local file mention (`Esc` to cancel). Open the matching project and add a prompt such as “Read this excerpt and continue the task.”
- **Reference Codex conversations in Antigravity (`@codex-`)**: Automatically available when the Antigravity desktop client already has CDP enabled, with its own toggle under **Settings → Reference Codex conversations in Antigravity**. Type `@codex-` or `@codex-keyword` to filter by project or title, then click or use the arrow keys with `Enter` / `Tab` to insert a native file mention.

## Quick Start

- **Requirements**: Node.js 22 or newer (22.15+ or 24+ recommended for reading `.jsonl.zst` compressed history).
- **Platform Support**: Seamless background daemon (`npm run setup`) supports **macOS** (`LaunchAgent`) and **Windows** (user-level `HKCU\...\Run` autostart + hidden supervisor, no admin rights needed, supporting MSIX and standard `.exe` installs); standalone preview (`npm run desktop:preview`) currently targets macOS.

### Option 1: Let Your AI Agent Install It (Recommended)

Copy the prompt below to your AI agent (such as Codex, Claude Code, or Antigravity) to handle cloning, environment checks, background daemon registration, and status verification automatically:

```text
Please install Codex Powertools for me:
https://github.com/gaoyang/codex-powertools

Follow these steps:
1. Read README.en.md and docs/INSTALL_AGENT.md first.
2. Clone the repo to a permanent directory
   (default ~/.codex-powertools; do not use a temp directory)
   and check out the latest stable release tag (vX.Y.Z; do not install directly from main).
3. Verify Node.js >= 22, then run `npm run setup`.
4. Do not modify or clear my existing Codex sessions or config,
   and do not force-quit a running Codex / ChatGPT desktop app.
5. Run `npm run status` to verify and report back;
   if the app is already running and needs a restart, let me know.
```

See [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md) for detailed agent installation steps.

### Option 2: Manual Terminal Setup (macOS / Windows Background Daemon)

Clone the repository at the latest stable release tag (currently `v0.7.0`; check [Releases](https://github.com/gaoyang/codex-powertools/releases/latest)) to a permanent location and run setup once to register the background daemon (`LaunchAgent` on macOS, or user-level `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` autostart + hidden supervisor on Windows; no admin rights and no `npm install` needed):

```sh
git clone --branch v0.7.0 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

Runtime files are installed to:
- **macOS**: `~/Library/Application Support/Codex Powertools/`
- **Windows**: `%LOCALAPPDATA%\Codex Powertools\`

Keep the cloned directory for status checks, uninstalling, and development.

Once installed, **you do not need to launch a second app, keep a terminal open, or pass debug flags manually**: open Codex normally from Spotlight/Dock (macOS) or the Start Menu/Taskbar (Windows), and the background daemon automatically attaches Powertools over a random local loopback CDP port. If Codex is already open during setup, quit and reopen it once, or run `npm run setup -- --relaunch` to restart immediately.

Common options (passed after `--`):

- `--app <path-or-package>`: Defaults to `/Applications/ChatGPT.app` on macOS; on Windows auto-detects MSIX packages (`OpenAI.Codex` / `OpenAI.ChatGPT`) or standard `.exe` installs, or accepts an `.exe` path or `msix:<PackageFamilyName>`
- `--port <port>`: Pin the CDP port (default `0`, assigns a random free port)
- `--home <dir>`: Specify the Codex log directory (defaults to `CODEX_HOME` or `~/.codex`)
- `--relaunch`: Gracefully restart a running non-CDP instance immediately

Check status or uninstall (note `npm run uninstall`, not `npm uninstall`):

```sh
cd ~/.codex-powertools
npm run status                 # Inspect daemon, app process, and CDP port status
npm run uninstall              # Stop/remove background daemon and unmount entry
```

### Offline Preview Window (macOS)

To try the UI without affecting your daily profile, run an isolated test window from the repo directory:

```sh
npm run desktop:preview -- --offline
```

Offline preview runs a local mock server that returns fixed test replies. You can click Skip on onboarding and confirm opening ChatGPT. Inside Codex, click **Powertools** below **More** in the sidebar (or the dashboard icon in the older narrow sidebar) and open **Settings** to try the composer beam, Pixel Tide, Terminal Buddy, sidebar thread effects, and power slider effects. To use OpenAI models, run `npm run desktop:preview` and sign in.

## Data Methodology

**Usage & Quota**

- Scans `sessions`, `archived_sessions`, and `session_index.jsonl` inside the Codex data directory in read-only mode. Compressed `.jsonl.zst` history requires Node.js with Zstd support (22.15+ or 24+). Use `--home DIR` to override the data directory. Parsed files are cached and re-read only when modified.
- Modern per-turn records are deduplicated by session and response ID. Legacy logs use positive cumulative deltas; legacy branch snapshots that inherit parent totals are skipped with a notice, so actual usage for some older branches may be higher.
- Input cache hit rate equals cached input tokens divided by total input tokens. Search and date filters reflect local logs only and cannot cover other devices or deleted sessions.
- Quota displays the latest sampled window per rate-limit ID from local logs (which may already have passed its reset time), or an empty state when no samples exist.

**Cross-Client Conversation References**

- `@agy-` reads metadata from `~/.gemini/antigravity/conversation_summaries.db` in read-only mode (requires Node.js with `node:sqlite`). Selecting a conversation saves a Markdown snapshot of up to 10 recent messages, prioritizing the last three user requests (about 6,000 characters total, falling back to the preview) under `$CODEX_HOME/agy-references/`, normally `~/.codex/agy-references/`. Codex needs access to this local file. References do not switch workspaces or refresh automatically. Removing a mention leaves the snapshot on disk. Deleting the file breaks existing references.
- The daemon and `npm run desktop` only connect to the loopback port advertised in the default Antigravity profile’s `DevToolsActivePort` after checking the client identity. They never turn on Antigravity CDP or restart it. The separate “Reference Codex conversations in Antigravity” switch in Settings defaults to on when CDP is available. It turns off and is disabled while disconnected. Reconnecting preserves your manual choice.
- `@codex-` uses `node:sqlite` to list unarchived main threads from `$CODEX_HOME/state_5.sqlite` in read-only mode. Selecting a thread reads its rollout under `sessions/` and saves a user and assistant excerpt under `$CODEX_HOME/codex-references/`. Tool calls, tool results and reasoning records are excluded. Removing the mention leaves the local snapshot on disk. Review it before sending and make sure Antigravity can access the file.

## Development & Preview

### Hot Reload

`npm run desktop` and `npm run desktop:preview` enable hot reload by default. Saving workspace JavaScript, HTML, or CSS files re-mounts Powertools in place while preserving the active tab and beam preview. Offline mock reply edits also apply on the next request. Changes to the preview launcher, startup flags, or model config require restarting the preview command.

### Standalone Preview (macOS)

```sh
npm run desktop:preview -- --port 9222           # Online, sign in to use OpenAI models
npm run desktop:preview -- --offline --port 9222 # Offline, uses local mock replies
```

This launches `/Applications/ChatGPT.app` with isolated temporary Electron and Codex directories and mounts Powertools automatically. Passing `--port 9222` pins CDP to `127.0.0.1:9222`; omitting `--port` chooses a random port and prints the address. Use distinct ports when running online and offline windows side by side.

You can also connect to a running local model server that supports the OpenAI Responses API (`/v1/responses`) without credentials:

```sh
npm run desktop:preview -- --local-url http://127.0.0.1:11434/v1 --local-model MODEL
```

Total local usage aggregates daily Codex logs together with still-present temporary preview logs (`--home DIR` overrides the daily log directory), while current preview usage reads only the active preview session. Press Ctrl+C to close the preview and stats process.

## Reference Implementation

- Beam — [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools/tree/7614efa)
- Pixel Tide — [Jakub Antalík’s post on X](https://x.com/Jakubantalik/status/2123457524070273426)

## Verification

```sh
npm test
```

Tests run against fixture data in temporary directories covering per-turn and cumulative usage, branch/archive deduplication, malformed log lines, local date boundaries and custom periods, search scope, cache hot-reloading, lightweight CDP liveness probing and multi-port fallback, sidebar usage ring and 5-hour quota auto-cycle, Terminal Buddy and power slider effects, live bilingual i18n switching, software update verification and rollback, cross-client `@agy-` / `@codex-` conversation references, and macOS LaunchAgent / Windows daemon configuration generation.

## License

This project is open-sourced under the [MIT License](LICENSE).
