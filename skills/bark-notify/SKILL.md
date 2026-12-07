---
name: bark-notify
description: 配置与使用 Antigravity 原生多通道通知中心（agy-bark）：管理多设备 Bark / Apple Watch / 飞书 / 企业微信 / Webhook / macOS 本地通知通道、切换当前对话的通知跟踪开关，或手动发送推送通知。
---

# 通知中心（agy-bark）

本插件通过 Antigravity 原生 Hooks 在后台自动推送任务状态，支持多通道并发派发、对话级跟踪开关与独立 MCP App 面板。

## 使用规则

1. **打开通知中心与多通道配置**：当用户要求配置 Bark / Apple Watch / 飞书 / 企业微信 / Webhook / macOS 通知、开关通知事件、配置新对话默认策略或测试推送时，调用 `agy-bark_bark` 服务器的 `open_bark_settings` 工具打开通知中心。
   - **安全要求**：绝对不要要求用户把 Bark Key、Webhook 地址或 API Key 直接粘贴到聊天框中；请引导用户在「通知中心 → 设置」中填写（面板通过 `app-only` 工具写入本机 `0600` 配置文件，模型不可见）。
2. **在对话中一键开关/跟踪通知**：当用户说“跟踪这个对话”、“这个对话别推通知了”、“在对话里显示通知开关”时，调用 `toggle_conversation_notify` 工具，在对话流中渲染轻量交互式 🔔 跟踪开关卡片（可直接传 `action: "on" | "off" | "inherit" | "show"`）。
3. **手动发送通知**：当用户明确要求“通知我…”或“任务完成后顺便发一条自定义提醒”时，调用 `send_bark_notification` 工具（可选传 `channelId` 指定单个通道，留空则发送到所有已启用通道）。
4. **自动生命周期推送**：结合「默认新对话开启通知」与「长任务/紧急事件自动兜底」策略，自动通过非阻塞 Hook 并发派发到所有匹配的已启用通道：
   - ✅ 任务完成（`Stop`: `NO_TOOL_CALL` / `TERMINAL_STEP_TYPE` / `INJECTED_RESPONSE`）
   - ❌ 执行失败（`Stop`: `ERROR`）
   - 🚫 执行被阻塞（`Stop`: `TERMINAL_CUSTOM_HOOK`）
   - ⏹ 已中止（`Stop`: `USER_CANCELED`，默认关闭）
   - ⚠️ 达到上限（`Stop`: `MAX_TOKEN_BUDGET_EXCEEDED` / `MAX_INVOCATIONS` / `MAX_FORCED_INVOCATIONS`）
   - ❓ 等待你的回答（`PreToolUse`: `ask_question`）
   - 📋 计划待确认（`PostToolUse`: `write_file` / `edit_file` 且 `ArtifactMetadata.RequestFeedback === true`）
   - 📌 步骤进度（`PostToolUse`: `update_steps` 中间阶段完成）
