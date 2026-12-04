# agy-bark

Antigravity 原生 [Bark](https://github.com/Finb/Bark) iOS 推送通知插件（设计参考 [pc439527/dsh-notify-bark](https://github.com/pc439527/dsh-notify-bark)）。

通过 **Antigravity 生命周期 Hooks** 自动监听任务完成、报错、提问、计划待确认等事件并推送到 iPhone，同时提供 **原生 MCP App 设置面板**（支持左侧边栏与右侧辅助面板一键打开），实现凭据隔离、脱敏展示与一键测试推送。

## 功能特性

- **原生 Hooks 自动推送（非阻塞）**：Hook 入口仅做轻量配置读取与去重，命中后派生独立后台进程发送 Bark HTTP POST，绝不拖慢或阻塞 Agent 主循环。
- **原生 MCP App 设置面板**：在 Antigravity 左侧边栏或右侧 `+` 面板直接打开「Bark 通知」，支持亮/暗主题自适应。
- **安全与隐私隔离**：
  - 推送地址保存在 `${PLUGIN_DATA}/settings.json`（`0600` 权限）。
  - 读写配置的 MCP 工具均为 `visibility: ["app"]`，**模型完全不可见**。
  - 前端仅接收脱敏状态（`••••••••3F82`），支持直接粘贴 Bark 文档里的 `curl` 示例自动提取基础地址。
- **跨进程去重台账**：在 `${PLUGIN_DATA}/dedup.json` 维护有界 24h 去重台账，避免重复推送。
- **自动附带 AI 最终回复**：`Stop` 钩子自动从 `transcript.jsonl` 尾部提取最新 `PLANNER_RESPONSE` 正文（自动排除思考过程 `thinking`），支持配置最大字数截断。

## 支持的通知事件（7 项）

| 事件 | Antigravity 原生来源 | 默认 | Bark `level` |
| --- | --- | :-: | --- |
| ✅ 任务完成 | `Stop` (`NO_TOOL_CALL` / `TERMINAL_STEP_TYPE` / `INJECTED_RESPONSE`) | 开 | `active` |
| ❌ 执行失败 | `Stop` (`ERROR`) | 开 | `timeSensitive` |
| 🚫 执行被阻塞 | `Stop` (`TERMINAL_CUSTOM_HOOK`) | 开 | `timeSensitive` |
| ⏹ 已中止 | `Stop` (`USER_CANCELED`) | 关 | `passive` |
| ⚠️ 达到上限 | `Stop` (`MAX_TOKEN_BUDGET_EXCEEDED` / `MAX_INVOCATIONS` / `MAX_FORCED_INVOCATIONS`) | 开 | `timeSensitive` |
| ❓ 等待你的回答 | `PreToolUse` (`ask_question`) | 开 | `timeSensitive` |
| 📋 计划待确认 | `PostToolUse` (`write_file` / `edit_file` 且 `ArtifactMetadata.RequestFeedback === true`) | 开 | `timeSensitive` |

> 注：Antigravity 当前 `hooks.json` 暂未暴露独立的权限授权弹窗事件（`approval/asked`），待官方支持后可无缝补充。

## 安装与使用

```bash
npm install
npm run build:ui
npm run install:local
```

安装后 Antigravity 会自动发现 `~/.gemini/config/plugins/agy-bark`：
1. 从 Antigravity 左侧边栏或右侧面板 `+` 菜单打开 **Bark 通知**（或直接对 Agent 说「打开 Bark 通知设置面板」）。
2. 在 iPhone 安装 Bark，复制基础推送地址（如 `https://api.day.app/你的key`）粘贴并保存。
3. 点击 **测试推送** 验证手机能收到通知。

## 开发与测试

```bash
npm run build:ui   # 使用 esbuild 将 MCP App 前端打包为单文件 ui/dist/index.html
npm test           # 运行 node:test 单元测试
```
