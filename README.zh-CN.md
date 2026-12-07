# agy-bark — Antigravity 原生通知中心

[![Antigravity Plugin](https://img.shields.io/badge/Antigravity-Plugin-2563EB?style=flat-square)](https://github.com/topics/antigravity-plugin)
[![License: MIT](https://img.shields.io/badge/License-MIT-34D399?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-6B7280?style=flat-square)](https://nodejs.org)

**[English](README.md) · [简体中文](README.zh-CN.md)**

专为 **Google Antigravity** 打造的原生插件（`antigravity-plugin`）：内置原生风格 **「通知中心」** 仪表盘与 [Bark](https://github.com/Finb/Bark) iOS 实时推送能力，让你离开电脑时也能第一时间掌握任务完成、报错、等待回答与方案待确认状态。

基于 **Antigravity 生命周期 Hooks + 原生 MCP App** 构建，支持 **中英文双语切换**、亮/暗主题自适应与严格的本机凭据隔离。

---

## 界面预览

### 概览仪表盘
实时推送次数与送达率折线 KPI、48 时段推送热力图、按事件类型的健康时间线，以及事件与项目分布环形图。

<p align="center">
  <img src="docs/images/overview.jpg" alt="通知中心概览" width="900" />
</p>

### 推送历史
可搜索的推送历史台账，展示每次推送的耗时、送达状态与正文摘要，并支持一键重发。

<p align="center">
  <img src="docs/images/history.png" alt="推送历史记录" width="900" />
</p>

### 事件规则与勿扰时段
7 项原生生命周期事件精细开关（自动匹配 Bark 优先级），支持跨午夜勿扰时段与紧急事件穿透。

<p align="center">
  <img src="docs/images/rules.jpg" alt="事件规则与勿扰时段" width="900" />
</p>

### 渠道设置与 AI 摘要优化
本机 `0600` 隔离的 Bark 渠道配置（支持直接粘贴 `curl` 示例），以及可选的后台 AI 摘要提炼与实时预览测试。

<p align="center">
  <img src="docs/images/settings.jpg" alt="渠道设置与 AI 摘要" width="900" />
</p>

---

## 核心特性

- **多通道并发推送（v0.5.0 新增）**：同时配置多台 iPhone / iPad / Mac（Bark）、**Apple Watch 极简强提醒预设**（60 字截断 + `timeSensitive` + 屏蔽高频进度）、**飞书机器人**（支持签名校验）、**企业微信机器人**、**通用 Webhook**（支持 Bearer Token）与 **macOS 本地通知**，单通道失败互不阻塞，支持独立事件规则、字数上限与勿扰策略。
- **对话级跟踪开关与长任务兜底（v0.5.0 新增）**：支持配置「默认新对话是否开启通知」；可在通知中心顶部「活跃对话跟踪」列表中一键点 🔔/🔕 开关任意对话并指定目标通道，或在对话流中调用 `toggle_conversation_notify` 渲染内联迷你开关卡片；静默新对话还支持单轮超时（如 60s）与紧急事件自动兜底。
- **非阻塞生命周期 Hooks**：同步入口仅做配置读取、会话耗时登记与去重判断（<15ms），命中后派生独立后台进程执行多通道 HTTP 推送，绝不阻塞或拖慢 Agent 主循环。
- **原生三段式排版 + Markdown 净化**：采用 Bark V2 `title`（项目名）+ `subtitle`（状态）+ 净化纯文本 `body`，自动剥离 `###`、`**`、代码块与 `file:///` 长路径。
- **可选后台 AI 摘要优化**：支持任意 OpenAI 兼容接口（DeepSeek / OpenAI / Gemini / 本地 Ollama），在后台把长回复提炼为 1~2 句锁屏友好结论；超时或异常自动无缝降级到本地净化版。
- **中英文全适配（`中文 / EN`）**：自动跟随宿主语言，同时支持顶部导航栏一键切换界面与推送通知语言。
- **严格凭据隔离与脱敏**：Bark 地址与 AI API Key 仅保存于本机 `${PLUGIN_DATA}/settings.json`（`0600` 权限）；所有配置工具声明 `visibility: ["app"]` 对模型完全不可见，前端仅展示脱敏尾号（`••••••••V9tD`）。
- **跨进程去重与统计台账**：24 小时有界去重（`dedup.json`）+ 最近 1000 条推送历史持久化（`history.json`）。

---

## 支持的通知事件（8 项）

| 事件 | Antigravity 原生来源 | 默认 | Bark `level` |
| --- | --- | :-: | --- |
| ✅ 任务完成 | `Stop` (`NO_TOOL_CALL` / `TERMINAL_STEP_TYPE` / `INJECTED_RESPONSE`) | 开 | `active` |
| ❌ 执行失败 | `Stop` (`ERROR`) | 开 | `timeSensitive` |
| 🚫 执行被阻塞 | `Stop` (`TERMINAL_CUSTOM_HOOK`) | 开 | `timeSensitive` |
| ⏹ 已中止 | `Stop` (`USER_CANCELED`) | 关 | `passive` |
| ⚠️ 达到上限 | `Stop` (`MAX_TOKEN_BUDGET_EXCEEDED` / `MAX_INVOCATIONS` / `MAX_FORCED_INVOCATIONS`) | 开 | `timeSensitive` |
| ❓ 等待你的回答 | `PreToolUse` (`ask_question`) | 开 | `timeSensitive` |
| 📋 计划待确认 | `PostToolUse` (`write_file` / `edit_file` 且 `ArtifactMetadata.RequestFeedback === true`) | 开 | `timeSensitive` |
| 📌 步骤进度 | `PostToolUse` (`update_steps` 中间阶段完成，最后一步自动交由任务完成汇总) | 开 | `active` |

> 注：Antigravity 当前 `hooks.json` 暂未暴露独立的权限授权弹窗事件，其余回合结束、报错、提问及计划待确认均可原生自动触发。

---

## 安装与使用

```bash
git clone https://github.com/pc439527/agy-bark.git
cd agy-bark
npm install
npm run build:ui
npm run install:local
```

安装脚本会将仓库软链至 `~/.gemini/config/plugins/agy-bark`，Antigravity 自动发现并加载：

1. 从 Antigravity **左侧边栏** 或 **右侧面板 `+` 菜单** 打开 **通知中心**。
2. 进入 **设置**，粘贴 iPhone [Bark](https://github.com/Finb/Bark) 基础地址（如 `https://api.day.app/你的key`，或直接粘贴 `curl` 示例）并保存。
3. 点击 **测试推送** 确认手机能收到通知。
4. *（可选）* 在 **设置 → AI 摘要优化** 中配置任意轻量模型（如 `deepseek-chat`、`gpt-4o-mini` 或本地 Ollama），开启锁屏精炼摘要。

---

## 开发与测试

```bash
npm run build:ui   # 使用 esbuild 打包单文件 MCP App 到 ui/dist/index.html
npm test           # 运行 node:test 单元测试
```

## 致谢

- 设计参考 [pc439527/dsh-notify-bark](https://github.com/pc439527/dsh-notify-bark) 与开源 iOS 推送工具 [Bark](https://github.com/Finb/Bark)。

## 许可证

[MIT](LICENSE)
