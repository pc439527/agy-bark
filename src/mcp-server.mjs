#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { BarkSendError, buildTestPayload, sendBark } from './bark-client.mjs'
import {
  appendHistoryEntry,
  buildDashboardStats,
  clearHistory,
  loadHistory,
} from './history.mjs'
import {
  loadSettings,
  recordPushStatus,
  resolveDataDir,
  resolveLanguage,
  saveSettingsPatch,
  toPublicSnapshot,
} from './settings.mjs'
import { summarizeForNotification } from './summarizer.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_URI = 'ui://bark-notify/settings.html'
const APP_MIME = 'text/html;profile=mcp-app'

function parseDataDirArg() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      return arg.slice('--data-dir='.length)
    }
  }
  return undefined
}

const DATA_DIR = resolveDataDir(parseDataDirArg())

function loadUiHtml() {
  const htmlPath =
    process.env.AGY_BARK_UI_HTML || path.join(__dirname, '..', 'ui', 'dist', 'index.html')
  return fs.readFileSync(htmlPath, 'utf8')
}

function getFullState({ range = 'today', status = 'all' } = {}) {
  const settings = loadSettings(DATA_DIR)
  const snapshot = toPublicSnapshot(settings, DATA_DIR)
  const history = loadHistory(DATA_DIR)
  const dashboard = buildDashboardStats(history, { range, status })
  return { ...snapshot, dashboard }
}

const server = new McpServer(
  {
    name: 'agy-bark',
    version: '0.2.0',
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  },
)

server.registerResource(
  'bark-settings-ui',
  APP_URI,
  {
    description: 'Antigravity 通知中心（推送热力图、健康时间线、历史记录与 Bark 渠道配置）',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: loadUiHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  }),
)

server.registerTool(
  'open_bark_settings',
  {
    title: '通知中心',
    description: '打开 Antigravity 通知中心，查看推送热力图、送达统计、推送历史，并配置 Bark 推送渠道与事件规则。',
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '通知中心' },
          { type: 'global', title: '通知中心' },
        ],
      },
    },
  },
  async () => {
    const full = getFullState({ range: 'today', status: 'all' })
    const { total, successCount, failCount } = full.dashboard.kpi
    const statusText = full.urlConfigured
      ? `通知中心已打开（Bark 已${full.settings.enabled ? '启用' : '暂停'}，今日推送 ${total} 次：${successCount} 成功 / ${failCount} 失败）。`
      : '通知中心已打开，尚未配置 Bark 推送地址，请在「设置」标签中填入地址并测试推送。'

    return {
      content: [{ type: 'text', text: statusText }],
      structuredContent: full,
    }
  },
)

server.registerTool(
  'send_bark_notification',
  {
    title: '发送 Bark 通知',
    description: '使用已保存的 Bark 推送地址向用户的 iPhone 发送一条自定义推送通知（推送地址由服务端隔离，不暴露给模型）。',
    inputSchema: {
      title: z.string().max(120).optional().describe('通知标题，默认为 Antigravity'),
      body: z.string().min(1).max(4000).describe('通知正文内容'),
      level: z
        .enum(['active', 'timeSensitive', 'passive'])
        .optional()
        .describe('推送级别：active（默认）、timeSensitive（时效性）、passive（静默）'),
      group: z.string().max(64).optional().describe('Bark 通知分组，留空使用已配置的默认分组'),
    },
  },
  async ({ title, body, level, group }) => {
    const settings = loadSettings(DATA_DIR)
    if (!settings.barkUrl) {
      return {
        isError: true,
        content: [{ type: 'text', text: '尚未配置 Bark 推送地址，请先调用 open_bark_settings 打开通知中心完成配置。' }],
      }
    }

    const finalTitle = (title && title.trim()) || 'Antigravity'
    const finalGroup = (group && group.trim()) || settings.group
    const finalLevel = level || 'active'
    const startedAt = Date.now()
    try {
      await sendBark(settings.barkUrl, {
        title: finalTitle,
        body,
        group: finalGroup,
        level: finalLevel,
        sound: settings.sound || undefined,
      })
      const latencyMs = Date.now() - startedAt
      recordPushStatus(
        { ok: true, event: 'manual', title: finalTitle, message: `手动推送成功 (${latencyMs}ms)` },
        DATA_DIR,
      )
      appendHistoryEntry(
        {
          ok: true,
          event: 'manual',
          workspace: finalTitle,
          title: finalTitle,
          body,
          level: finalLevel,
          group: finalGroup,
          latencyMs,
          message: '手动推送成功',
        },
        DATA_DIR,
      )
      return {
        content: [{ type: 'text', text: `已发送 Bark 通知「${finalTitle}」（${latencyMs}ms）。` }],
      }
    } catch (error) {
      const latencyMs = Date.now() - startedAt
      const message = error instanceof BarkSendError ? error.message : '推送失败'
      recordPushStatus(
        { ok: false, event: 'manual', title: finalTitle, message },
        DATA_DIR,
      )
      appendHistoryEntry(
        {
          ok: false,
          event: 'manual',
          workspace: finalTitle,
          title: finalTitle,
          body,
          level: finalLevel,
          group: finalGroup,
          latencyMs,
          message,
        },
        DATA_DIR,
      )
      return {
        isError: true,
        content: [{ type: 'text', text: `Bark 推送失败：${message}` }],
      }
    }
  },
)

// --- App-only tools (invisible to the model) ---

const APP_ONLY_META = {
  ui: {
    visibility: ['app'],
  },
}

server.registerTool(
  'bark_get_settings',
  {
    title: 'Get Notification Center State (App Only)',
    description: 'Read sanitized settings and dashboard analytics for the UI.',
    inputSchema: {
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status } = {}) => {
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: full,
    }
  },
)

server.registerTool(
  'bark_save_settings',
  {
    title: 'Save Bark Settings (App Only)',
    description: 'Update Bark notification settings from the UI.',
    inputSchema: {
      enabled: z.boolean().optional(),
      language: z.enum(['auto', 'zh', 'en']).optional(),
      barkUrl: z.string().optional(),
      events: z
        .object({
          completed: z.boolean().optional(),
          error: z.boolean().optional(),
          blocked: z.boolean().optional(),
          aborted: z.boolean().optional(),
          maxLimits: z.boolean().optional(),
          question: z.boolean().optional(),
          planReview: z.boolean().optional(),
          stepCompleted: z.boolean().optional(),
        })
        .optional(),
      includeAssistantText: z.boolean().optional(),
      maxBodyChars: z.number().optional(),
      group: z.string().optional(),
      sound: z.string().optional(),
      quietHours: z
        .object({
          enabled: z.boolean().optional(),
          start: z.string().optional(),
          end: z.string().optional(),
          allowUrgent: z.boolean().optional(),
        })
        .optional(),
      aiSummary: z
        .object({
          enabled: z.boolean().optional(),
          baseUrl: z.string().optional(),
          apiKey: z.string().optional(),
          model: z.string().optional(),
          timeoutMs: z.number().optional(),
        })
        .optional(),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status, ...patch }) => {
    try {
      saveSettingsPatch(patch, DATA_DIR)
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      return {
        content: [{ type: 'text', text: '已保存' }],
        structuredContent: { ok: true, snapshot: full },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存设置失败'
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      }
    }
  },
)

server.registerTool(
  'bark_clear_url',
  {
    title: 'Clear Bark URL (App Only)',
    description: 'Clear the saved Bark endpoint URL.',
    inputSchema: {
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status } = {}) => {
    saveSettingsPatch({ barkUrl: '' }, DATA_DIR)
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: '已清除推送地址' }],
      structuredContent: { ok: true, snapshot: full },
    }
  },
)

server.registerTool(
  'bark_test_push',
  {
    title: 'Send Test or Quick Bark Push (App Only)',
    description: 'Send a test or quick custom notification to the configured Bark endpoint.',
    inputSchema: {
      title: z.string().max(120).optional(),
      body: z.string().max(4000).optional(),
      level: z.enum(['active', 'timeSensitive', 'passive']).optional(),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ title, body, level, range, status } = {}) => {
    const settings = loadSettings(DATA_DIR)
    const lang = resolveLanguage(settings.language)
    const basePayload = buildTestPayload(settings, lang)
    const isCustom = Boolean((title && title.trim()) || (body && body.trim()))
    const payload = {
      ...basePayload,
      title: (title && title.trim()) || basePayload.title,
      body: (body && body.trim()) || basePayload.body,
      level: level || basePayload.level,
    }
    const eventType = isCustom ? 'manual' : 'test'
    const startedAt = Date.now()
    try {
      await sendBark(settings.barkUrl, payload)
      const latencyMs = Date.now() - startedAt
      recordPushStatus(
        { ok: true, event: eventType, title: payload.title, message: `推送已送达 (${latencyMs}ms)` },
        DATA_DIR,
      )
      appendHistoryEntry(
        {
          ok: true,
          event: eventType,
          workspace: payload.title,
          title: payload.title,
          body: payload.body,
          level: payload.level,
          group: payload.group,
          latencyMs,
          message: isCustom ? '快速推送成功' : '测试推送已送达',
        },
        DATA_DIR,
      )
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      return {
        content: [{ type: 'text', text: '推送成功' }],
        structuredContent: {
          ok: true,
          message: `推送已发送（${latencyMs}ms），请查看手机通知`,
          snapshot: full,
        },
      }
    } catch (error) {
      const latencyMs = Date.now() - startedAt
      const message = error instanceof BarkSendError ? error.message : '推送失败'
      recordPushStatus(
        { ok: false, event: eventType, title: payload.title, message },
        DATA_DIR,
      )
      appendHistoryEntry(
        {
          ok: false,
          event: eventType,
          workspace: payload.title,
          title: payload.title,
          body: payload.body,
          level: payload.level,
          group: payload.group,
          latencyMs,
          message,
        },
        DATA_DIR,
      )
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message, snapshot: full },
      }
    }
  },
)

server.registerTool(
  'bark_clear_ai_key',
  {
    title: 'Clear AI Summary API Key (App Only)',
    description: 'Clear the saved AI summary API key.',
    inputSchema: {
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status } = {}) => {
    saveSettingsPatch({ aiSummary: { apiKey: '' } }, DATA_DIR)
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: '已清除 AI API Key' }],
      structuredContent: { ok: true, snapshot: full },
    }
  },
)

server.registerTool(
  'bark_test_ai_summary',
  {
    title: 'Preview AI Notification Summary (App Only)',
    description: 'Run a sample markdown reply through the AI summarizer and return the polished preview.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const settings = loadSettings(DATA_DIR)
    const lang = resolveLanguage(settings.language)
    const sample =
      lang === 'en'
        ? {
            eventLabel: 'Task Completed',
            workspace: 'agy-bark',
            userInput: 'Polish mobile push formatting and add AI summary',
            detail: '',
            assistantText:
              'Completed `v0.4.0` upgrade:\n### Changes\n1. **Native 3-line layout**: [bark-client.mjs](file:///Users/demo/agy-bark/src/bark-client.mjs) added `subtitle`.\n2. **Background AI Summary**: OpenAI-compatible with automatic fallback.',
          }
        : {
            eventLabel: '任务完成',
            workspace: 'agy-bark',
            userInput: '优化手机端通知排版，并用 AI 总结通知正文',
            detail: '',
            assistantText:
              '已完成 `v0.4.0` 升级：\n### 主要变更\n1. **原生三段式排版**：[bark-client.mjs](file:///Users/demo/agy-bark/src/bark-client.mjs) 新增 `subtitle` 字段。\n2. **后台 AI 摘要**：支持任意 OpenAI 兼容接口并自动降级。',
          }
    const result = await summarizeForNotification(
      sample,
      { ...settings.aiSummary, enabled: true },
      { maxBodyChars: settings.maxBodyChars || 160, lang },
    )
    return {
      content: [{ type: 'text', text: result.text }],
      structuredContent: {
        ok: result.usedAi,
        usedAi: result.usedAi,
        text: result.text,
        aiError: result.aiError || '',
      },
    }
  },
)

server.registerTool(
  'bark_clear_history',
  {
    title: 'Clear Notification History (App Only)',
    description: 'Clear all recorded push notification history.',
    inputSchema: {
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status } = {}) => {
    clearHistory(DATA_DIR)
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: '已清空推送历史' }],
      structuredContent: { ok: true, snapshot: full },
    }
  },
)

const transport = new StdioServerTransport()
await server.connect(transport)
