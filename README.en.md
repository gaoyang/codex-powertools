<div align="center">

# Codex Powertools

**Local usage dashboard, workflow enhancements, and visual effects for the Codex desktop app**

[![Latest release](https://img.shields.io/github/v/release/gaoyang/codex-powertools)](https://github.com/gaoyang/codex-powertools/releases/latest) [![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-43853D)](package.json) [![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[简体中文](README.md) | **English**

</div>

---

## Installation (Let Your AI Agent Install It)

Requires **Node.js 22+**. Supports seamless background daemon setup on **macOS** and **Windows** (zero third-party dependencies, no `npm install` needed).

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

## Preview

![Overview Dashboard](docs/assets/en/overview.png)

![Settings Panel](docs/assets/en/settings.png)

## Overview

**Codex Powertools** uses only the Node.js standard library (zero third-party dependencies) and mounts lightly into the Codex desktop app over local loopback CDP (`127.0.0.1`) without uploading any data:

### Usage & Quota

- **Usage Dashboard**: Track local token usage, input cache hit rate, activity heatmap, model and project breakdowns, and 31-day request history (filterable by model, thread, and cache drops). The overview defaults to the last 30 days. Choose the last 7 days, 6 months, 12 months, all time, the current weekly quota period, or a custom date range.
- **Turn Timing & Session Stats**: Shows live speed above the composer, current turn duration while working, and total thread duration with the latest valid request speed when finished (toggleable in Settings). Click the gauge for session statistics and an interactive chart of the last 14 requests—hover to inspect speed, cache hit rate, timestamp, output, TTFT, estimated model time, and tool time. Session averages and peaks prefer streams lasting at least 3 seconds with at least 100 output tokens per model, then other streams, then whole requests excluding identifiable tool waits. Average speed divides selected output tokens by sampled seconds.
- **Quota Snapshots & Auto-Cycle**: View 5-hour and weekly quota snapshots in one place, with an optional toggle to automatically start the next 5-hour window after reset.
- **Enhanced Sidebar Usage Ring**: Color-codes the native sidebar usage ring by remaining allowance, displays the lower remaining percentage in the center, and shows reset countdowns on hover or click.

### Workflow & Cross-Client

- **Group Active Threads**: Surfaces loaded sidebar threads that are working, waiting for input/approval (with action badges), or unread (with a dot indicator) directly below Powertools for one-click jumping. On by default and toggleable in Settings.
- **Cross-Client Conversation References**: Share read-only local conversation excerpts both ways between Codex and Antigravity—type `@agy-` in Codex to filter and reference Antigravity conversations (enabled by default when Antigravity is detected), or `@codex-` in a CDP-enabled Antigravity client to filter and reference Codex threads. Select with arrow keys + `Enter` / `Tab`, with independent toggles in Settings.

### Visual & Composer Effects

- **Composer Effects**: Animated border beam while Codex is working (built-in palettes, custom color stops, and speed control); while idle, choose between **Pixel Tide** (cursor-following pixels that flow into the send button, supporting both Codex and ChatGPT mode composers) and **Terminal Buddy** (a resizable pixel companion that walks the top edge, drives a little roadster, waves, and naps), with interactive previews in Settings.
- **Sidebar & Power Slider Effects**: Highlight active sidebar threads with selectable beam styles (bottom sweep, inner pulse, outer halo pulse) that can sync with the composer palette. The model picker slider stretches as you drag and springs back on release. Changing reasoning effort sends a ripple around the thumb and a shimmer across the model name. Colors follow the effort level and fast mode.

### Everyday Experience

- **Software Updates**: Checks for releases on Codex launch with signature verification and automatic rollback on failure. Shows a top-right notification and a **New** badge beside Powertools in the sidebar—hover to view the version and click to update (supports background auto-download; asks for confirmation if Codex needs to restart).
- **Bilingual UI**: Supports English and Simplified Chinese, following live language changes in Codex in Auto mode or via manual selection.

Built with tribute to and inspired by [Agy Powertools](https://github.com/WhiteBr1ck/agy-powertools).

## Effects Preview

<table>
  <thead>
    <tr>
      <th align="center">While working</th>
      <th align="center">While idle</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" rowspan="2">
        <img src="docs/assets/textbox.gif" alt="Composer beam" width="400" /><br />
        <sub>Composer Beam</sub>
      </td>
      <td align="center">
        <img src="docs/assets/pixel-tide.gif" alt="Pixel Tide follows the cursor and flows into the send button" width="400" /><br />
        <sub>Pixel Tide</sub>
      </td>
    </tr>
    <tr>
      <td align="center">
        <img src="docs/assets/terminal-buddy.gif" alt="Terminal Buddy walks along the idle composer, drives a roadster, and waves" width="400" /><br />
        <sub>Terminal Buddy</sub>
      </td>
    </tr>
  </tbody>
</table>

<table>
  <thead>
    <tr>
      <th align="center">Model Picker Power Slider</th>
      <th align="center">Sidebar Entry</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center">
        <img src="docs/assets/slider.gif" alt="Model Picker Power Slider" width="460" /><br />
        <sub>Gradient halo and particles reacting to reasoning effort and fast mode</sub>
      </td>
      <td align="center">
        <img src="docs/assets/en/entry.png" alt="Sidebar Entry" width="230" /><br />
        <sub>Click <b>Powertools</b> below <b>More</b> to open (click again or press <code>Esc</code> to return)</sub>
      </td>
    </tr>
  </tbody>
</table>

## Manual Terminal Installation

Clone the repository at the latest stable release tag (currently `v0.8.0`; see [Releases](https://github.com/gaoyang/codex-powertools/releases/latest)) and run setup once to register the background daemon (macOS / Windows; no admin rights and no `npm install` needed). If Codex is already open, quit and reopen it once to take effect.

**Install:**

```sh
git clone --branch v0.8.0 https://github.com/gaoyang/codex-powertools.git ~/.codex-powertools
cd ~/.codex-powertools
npm run setup
```

**Uninstall** (note `npm run uninstall`, not `npm uninstall`):

```sh
cd ~/.codex-powertools
npm run uninstall
```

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
