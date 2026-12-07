# agy-bark — Notification Center for Antigravity

[![Antigravity Plugin](https://img.shields.io/badge/Antigravity-Plugin-2563EB?style=flat-square)](https://github.com/topics/antigravity-plugin)
[![License: MIT](https://img.shields.io/badge/License-MIT-34D399?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-6B7280?style=flat-square)](https://nodejs.org)

**[English](README.md) · [简体中文](README.zh-CN.md)**

A native **Google Antigravity** plugin (`antigravity-plugin`) that brings a full-featured **Notification Center** and real-time [Bark](https://github.com/Finb/Bark) iOS push notifications to your desktop workflow.

Built with **Antigravity Lifecycle Hooks** + a native **MCP App Dashboard** (supporting both **English & 简体中文**, light & dark themes, and strict local credential isolation).

---

## Screenshots

### Overview Dashboard
Real-time KPI cards with sparklines, 48-slot delivery heatmap, per-event health timeline, and event/workspace distribution donuts.

<p align="center">
  <img src="docs/images/overview.jpg" alt="Notification Center Overview" width="900" />
</p>

### Delivery History
Searchable delivery log with latency metrics, status badges, and one-click resend.

<p align="center">
  <img src="docs/images/history.png" alt="Delivery History" width="900" />
</p>

### Event Rules & Quiet Hours
Fine-grained toggles for 7 native lifecycle events with automatic Bark priority levels, plus overnight Quiet Hours with optional urgent-alert bypass.

<p align="center">
  <img src="docs/images/rules.jpg" alt="Event Rules and Quiet Hours" width="900" />
</p>

### Channel Settings & AI Summary
Isolated Bark URL configuration (supports pasting `curl` snippets), content/sound controls, and optional background AI summarization with automatic local fallback.

<p align="center">
  <img src="docs/images/settings.jpg" alt="Channel Settings and AI Summary" width="900" />
</p>

---

## Key Features

- **Multi-Channel Concurrent Delivery (New in v0.5.0)**: Configure multiple Bark devices (iPhone / iPad / Mac), an **Apple Watch compact preset** (60-char truncation + `timeSensitive` + filtered step noise), **Feishu / Lark bots** (with optional HMAC signing), **WeCom bots**, **custom Webhooks** (with Bearer Token), and **native macOS notifications** — each with independent event overrides, length limits, and quiet-hours policies.
- **Per-Conversation Tracking & Long-Task Fallback (New in v0.5.0)**: Toggle whether new conversations notify by default; click 🔔/🔕 in the Notification Center's **Active Conversation Tracking** list or render the inline `toggle_conversation_notify` widget inside any chat to control tracking and target channels per conversation, with configurable long-task duration & urgent-event fallbacks.
- **Non-Blocking Lifecycle Hooks**: Synchronously checks settings, session timing, & deduplication (<15ms) and spawns a detached background worker for multi-channel HTTP delivery — never stalls the agent loop.
- **Native 3-Line iOS Formatting + Markdown Cleaner**: Uses Bark V2 `title` (workspace) + `subtitle` (status) + cleaned plain-text `body`, automatically stripping Markdown noise, code fences, and `file:///` paths.
- **Optional Background AI Summary**: Works with any OpenAI-compatible endpoint (DeepSeek, OpenAI, Gemini, local Ollama) to distill long agent replies into 1–2 crisp lock-screen sentences, with seamless fallback on timeout/error.
- **Native Bilingual UI & Notifications (`EN` / `中文`)**: Auto-follows Antigravity's host locale and includes a one-click `EN / 中文` switcher in the top bar.
- **Strict Secret Isolation**: Bark URL and AI API Key are stored locally at `${PLUGIN_DATA}/settings.json` (`0600`). All config tools use `visibility: ["app"]` (completely invisible to the LLM), and the UI only ever receives masked suffixes (`••••••••V9tD`).
- **Cross-Process Deduplication & Analytics**: Bounded 24-hour dedup ledger (`dedup.json`) and persistent 1,000-entry delivery history (`history.json`).

---

## Supported Events (8)

| Event | Antigravity Hook Source | Default | Bark `level` |
| --- | --- | :-: | --- |
| ✅ Task Completed | `Stop` (`NO_TOOL_CALL` / `TERMINAL_STEP_TYPE` / `INJECTED_RESPONSE`) | On | `active` |
| ❌ Execution Failed | `Stop` (`ERROR`) | On | `timeSensitive` |
| 🚫 Execution Blocked | `Stop` (`TERMINAL_CUSTOM_HOOK`) | On | `timeSensitive` |
| ⏹ Aborted | `Stop` (`USER_CANCELED`) | Off | `passive` |
| ⚠️ Limit Reached | `Stop` (`MAX_TOKEN_BUDGET_EXCEEDED` / `MAX_INVOCATIONS` / `MAX_FORCED_INVOCATIONS`) | On | `timeSensitive` |
| ❓ Waiting for Reply | `PreToolUse` (`ask_question`) | On | `timeSensitive` |
| 📋 Plan Review | `PostToolUse` (`write_file` / `edit_file` with `ArtifactMetadata.RequestFeedback === true`) | On | `timeSensitive` |
| 📌 Step Progress | `PostToolUse` (`update_steps` intermediate milestones, auto-skips final all-done) | On | `active` |

> Note: Antigravity's `hooks.json` does not currently expose a dedicated permission-approval dialog event. All other turn endings, questions, and plan reviews are natively supported.

---

## Installation

```bash
git clone https://github.com/pc439527/agy-bark.git
cd agy-bark
npm install
npm run build:ui
npm run install:local
```

`npm run install:local` symlinks the plugin into `~/.gemini/config/plugins/agy-bark`. Antigravity discovers it automatically:

1. Open **Notification Center (通知中心)** from the left sidebar or the right pane `+` menu.
2. Go to **Settings**, paste your iPhone [Bark](https://github.com/Finb/Bark) base URL (e.g. `https://api.day.app/your-key` or a `curl` snippet), and click **Save URL**.
3. Click **Test Push** to verify delivery on your iPhone.
4. *(Optional)* Enable **AI Summary** in **Settings** with any fast OpenAI-compatible model (e.g. `deepseek-chat`, `gpt-4o-mini`, or local Ollama).

---

## Development

```bash
npm run build:ui   # Bundle single-file MCP App HTML into ui/dist/index.html
npm test           # Run node:test unit tests
```

## Acknowledgements

- Architecture & UX inspired by [pc439527/dsh-notify-bark](https://github.com/pc439527/dsh-notify-bark) and [Bark](https://github.com/Finb/Bark).

## License

[MIT](LICENSE)
