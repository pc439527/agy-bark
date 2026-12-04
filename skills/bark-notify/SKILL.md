---
name: bark-notify
description: 配置与使用 Antigravity 原生 Bark iOS 推送通知插件：打开可视化设置面板、查看配置状态，或在用户明确要求时手动发送 Bark 推送通知。
---

# Bark 通知（agy-bark）

本插件通过 Antigravity 原生 Hooks 在后台自动向 iPhone 推送任务状态，并提供独立的 MCP App 设置面板。

## 使用规则

1. **配置与管理通知**：当用户要求配置 Bark 地址、开关通知事件、调整正文长度/分组/提示音或测试推送时，调用 `agy-bark_bark` 服务器的 `open_bark_settings` 工具打开设置面板。
   - **安全要求**：绝对不要要求用户把 Bark Key 或完整推送地址直接粘贴到聊天框中；请引导用户在打开的「Bark 通知」设置面板中填写（面板通过 `app-only` 工具直接写入本机 `0600` 配置文件，模型不可见）。
2. **手动发送通知**：当用户明确要求“用 Bark 通知我…”或“任务完成后顺便发一条自定义 Bark 提醒”时，调用 `send_bark_notification` 工具。
3. **自动生命周期推送**：只要插件启用且在设置面板中配置了 Bark 地址，以下事件会自动通过非阻塞 Hook 推送：
   - ✅ 任务完成（`Stop`: `NO_TOOL_CALL` / `TERMINAL_STEP_TYPE` / `INJECTED_RESPONSE`）
   - ❌ 执行失败（`Stop`: `ERROR`）
   - 🚫 执行被阻塞（`Stop`: `TERMINAL_CUSTOM_HOOK`）
   - ⏹ 已中止（`Stop`: `USER_CANCELED`，默认关闭）
   - ⚠️ 达到上限（`Stop`: `MAX_TOKEN_BUDGET_EXCEEDED` / `MAX_INVOCATIONS` / `MAX_FORCED_INVOCATIONS`）
   - ❓ 等待你的回答（`PreToolUse`: `ask_question`）
   - 📋 计划待确认（`PostToolUse`: `write_file` / `edit_file` 且 `ArtifactMetadata.RequestFeedback === true`）
