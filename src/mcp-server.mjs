#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { buildTestPayload } from './channels/bark.mjs'
import { dispatchToChannels } from './channels/dispatcher.mjs'
import {
  appendHistoryEntry,
  buildDashboardStats,
  clearHistory,
  loadHistory,
} from './history.mjs'
import {
  clearInactiveSessions,
  listPublicSessions,
  setSessionTracking,
} from './sessions.mjs'
import {
  CHANNEL_LEVELS,
  CHANNEL_TYPES,
  deleteChannel,
  loadSettings,
  recordPushStatus,
  resolveDataDir,
  resolveLanguage,
  saveSettingsPatch,
  toPublicSnapshot,
  upsertChannel,
} from './settings.mjs'
import { summarizeForNotification } from './summarizer.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APP_URI = 'ui://bark-notify/settings.html'
const TOGGLE_URI = 'ui://bark-notify/toggle.html'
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

function loadToggleHtml() {
  const htmlPath =
    process.env.AGY_BARK_TOGGLE_HTML || path.join(__dirname, '..', 'ui', 'dist', 'toggle.html')
  return fs.readFileSync(htmlPath, 'utf8')
}

function getFullState({ range = 'today', status = 'all' } = {}) {
  const settings = loadSettings(DATA_DIR)
  const snapshot = toPublicSnapshot(settings, DATA_DIR)
  const history = loadHistory(DATA_DIR)
  const dashboard = buildDashboardStats(history, { range, status })
  const sessions = listPublicSessions(DATA_DIR, settings)
  return { ...snapshot, sessions, dashboard }
}

const server = new McpServer(
  {
    name: 'agy-bark',
    version: '0.5.0',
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
    description: 'Antigravity 通知中心（推送热力图、活跃对话跟踪、多通道管理与推送历史）',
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

server.registerResource(
  'bark-toggle-ui',
  TOGGLE_URI,
  {
    description: '对话内联通知跟踪开关卡片（一键开启/静音当前对话并选择推送通道）',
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
        uri: TOGGLE_URI,
        mimeType: APP_MIME,
        text: loadToggleHtml(),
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
    description:
      '打开 Antigravity 通知中心，查看推送热力图、送达统计、推送历史、活跃对话跟踪状态，并配置多推送通道（多 Bark 设备 / Apple Watch 预设 / 飞书 / 企业微信 / Webhook / macOS 本地通知）与事件规则。',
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
    const chCount = full.enabledChannelCount
    const defaultTrack = full.settings.tracking.defaultNewConversation ? '默认开启' : '默认静默（按需跟踪）'
    const statusText = full.hasAnyChannel
      ? `通知中心已打开（全局${full.settings.enabled ? '已启用' : '已暂停'}，已启用 ${chCount} 个推送通道，新对话${defaultTrack}，今日推送 ${total} 次：${successCount} 成功 / ${failCount} 失败）。`
      : '通知中心已打开，尚未配置任何推送通道，请在「设置」标签中添加 Bark / Apple Watch / 飞书 / 企业微信 / Webhook 或 macOS 本地通知通道。'

    return {
      content: [{ type: 'text', text: statusText }],
      structuredContent: full,
    }
  },
)

server.registerTool(
  'toggle_conversation_notify',
  {
    title: '对话通知跟踪开关',
    description:
      '在当前对话中渲染一个轻量交互式开关卡片，查看或切换当前对话的通知跟踪状态（开启/静音/跟随默认）及目标推送通道。',
    inputSchema: {
      conversationId: z
        .string()
        .max(128)
        .optional()
        .describe('对话 ID；留空时自动匹配最近活跃的当前对话'),
      action: z
        .enum(['show', 'on', 'off', 'inherit'])
        .optional()
        .describe('执行动作：show（仅展示切换卡片）、on（开启跟踪）、off（静音本对话）、inherit（跟随默认设置）'),
      channelIds: z
        .array(z.string().max(64))
        .optional()
        .describe('可选：为本对话指定推送通道 ID 列表；传空数组表示使用全部已启用通道'),
      title: z.string().max(120).optional().describe('可选：为对话显示自定义标题'),
    },
    _meta: {
      ui: {
        resourceUri: TOGGLE_URI,
      },
    },
  },
  async ({ conversationId, action = 'show', channelIds, title } = {}) => {
    const settings = loadSettings(DATA_DIR)
    const sessionsBefore = listPublicSessions(DATA_DIR, settings)
    const targetId =
      (conversationId && conversationId.trim()) ||
      sessionsBefore[0]?.conversationId ||
      'current-session'

    if (action !== 'show' || channelIds !== undefined) {
      const override = action === 'on' ? 'on' : action === 'off' ? 'off' : action === 'inherit' ? null : undefined
      setSessionTracking(
        {
          conversationId: targetId,
          override,
          channelIds: channelIds !== undefined ? (channelIds.length > 0 ? channelIds : null) : undefined,
          title,
        },
        DATA_DIR,
      )
    }

    const full = getFullState({ range: 'today', status: 'all' })
    const currentSession =
      full.sessions.find((s) => s.conversationId === targetId) || {
        conversationId: targetId,
        workspace: 'Antigravity',
        title: title || '',
        isRunning: false,
        override: null,
        effectiveEnabled: full.settings.tracking.defaultNewConversation,
        channelIds: null,
      }

    const stateLabel = currentSession.effectiveEnabled ? '已开启跟踪通知' : '已静音（不主动推送）'
    return {
      content: [
        {
          type: 'text',
          text: `当前对话通知状态：${stateLabel}（可在上方卡片中随时点击图标一键切换或指定通道）。`,
        },
      ],
      structuredContent: {
        session: currentSession,
        channels: full.channels,
        tracking: full.settings.tracking,
        globalEnabled: full.settings.enabled,
        language: full.settings.language,
      },
    }
  },
)

server.registerTool(
  'send_bark_notification',
  {
    title: '发送推送通知',
    description:
      '使用已保存的推送通道（Bark / Apple Watch / 飞书 / 企业微信 / Webhook / macOS 本地通知）发送一条自定义通知（凭据由服务端隔离，不暴露给模型）。',
    inputSchema: {
      title: z.string().max(120).optional().describe('通知标题，默认为 Antigravity'),
      body: z.string().min(1).max(4000).describe('通知正文内容'),
      level: z
        .enum(['active', 'timeSensitive', 'passive', 'critical'])
        .optional()
        .describe('推送级别：active（默认）、timeSensitive（时效性）、passive（静默）、critical（重要告警）'),
      group: z.string().max(64).optional().describe('Bark 通知分组，留空使用已配置的默认分组'),
      channelId: z.string().max(64).optional().describe('可选：仅发送到指定通道 ID，留空则广播到所有已启用通道'),
    },
  },
  async ({ title, body, level, group, channelId }) => {
    const settings = loadSettings(DATA_DIR)
    if (!settings.channels || settings.channels.length === 0) {
      return {
        isError: true,
        content: [{ type: 'text', text: '尚未配置任何推送通道，请先调用 open_bark_settings 打开通知中心完成配置。' }],
      }
    }

    const finalTitle = (title && title.trim()) || 'Antigravity'
    const finalGroup = (group && group.trim()) || settings.group
    const finalLevel = level || 'active'
    const res = await dispatchToChannels(
      settings,
      {
        title: finalTitle,
        body,
        event: 'manual',
        workspace: finalTitle,
        group: finalGroup,
        level: finalLevel,
        sound: settings.sound || undefined,
      },
      {
        channelIds: channelId ? [channelId] : null,
        bypassFilters: true,
      },
    )

    if (res.sentCount === 0) {
      return {
        isError: true,
        content: [{ type: 'text', text: res.message }],
      }
    }

    recordPushStatus(
      { ok: res.ok, event: 'manual', title: finalTitle, message: res.message },
      DATA_DIR,
    )
    appendHistoryEntry(
      {
        ok: res.ok,
        event: 'manual',
        workspace: finalTitle,
        title: finalTitle,
        body,
        level: finalLevel,
        group: finalGroup,
        latencyMs: res.latencyMs,
        message: res.message,
        deliveries: res.deliveries,
        channelSummary: res.channelSummary,
      },
      DATA_DIR,
    )

    if (res.ok) {
      return {
        content: [{ type: 'text', text: `已发送通知「${finalTitle}」：${res.message}。` }],
      }
    }
    return {
      isError: true,
      content: [{ type: 'text', text: `通知推送失败：${res.message}` }],
    }
  },
)

// --- App-only tools (invisible to the model) ---

const APP_ONLY_META = {
  ui: {
    visibility: ['app'],
  },
}

const EVENTS_PATCH_SCHEMA = z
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
  .optional()

server.registerTool(
  'bark_get_settings',
  {
    title: 'Get Notification Center State (App Only)',
    description: 'Read sanitized settings, channels, active sessions, and dashboard analytics for the UI.',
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
    title: 'Save Notification Settings (App Only)',
    description: 'Update global notification settings, quiet hours, tracking policy, and AI summary from the UI.',
    inputSchema: {
      enabled: z.boolean().optional(),
      language: z.enum(['auto', 'zh', 'en']).optional(),
      barkUrl: z.string().optional(),
      events: EVENTS_PATCH_SCHEMA,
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
      tracking: z
        .object({
          defaultNewConversation: z.boolean().optional(),
          longTaskFallback: z
            .object({
              enabled: z.boolean().optional(),
              minDurationSec: z.number().optional(),
              allowUrgent: z.boolean().optional(),
            })
            .optional(),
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
  'bark_save_channel',
  {
    title: 'Create or Update Notification Channel (App Only)',
    description: 'Add or edit a multi-channel destination (Bark, Apple Watch, Feishu, WeCom, Webhook, macOS).',
    inputSchema: {
      id: z.string().max(48).optional(),
      name: z.string().max(48).optional(),
      type: z.enum(CHANNEL_TYPES).optional(),
      preset: z.string().max(32).optional(),
      enabled: z.boolean().optional(),
      url: z.string().optional(),
      clearUrl: z.boolean().optional(),
      secret: z.string().optional(),
      clearSecret: z.boolean().optional(),
      group: z.string().max(64).optional(),
      sound: z.string().max(64).optional(),
      levelOverride: z.enum(CHANNEL_LEVELS).optional(),
      call: z.boolean().optional(),
      icon: z.string().max(512).optional(),
      maxBodyChars: z.number().nullable().optional(),
      events: EVENTS_PATCH_SCHEMA.nullable().optional(),
      respectQuietHours: z.boolean().optional(),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status, ...channelPatch }) => {
    try {
      const { channel } = upsertChannel(channelPatch, DATA_DIR)
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      return {
        content: [{ type: 'text', text: '通道已保存' }],
        structuredContent: { ok: true, channelId: channel.id, snapshot: full },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存通道失败'
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      }
    }
  },
)

server.registerTool(
  'bark_delete_channel',
  {
    title: 'Delete Notification Channel (App Only)',
    description: 'Delete a configured notification channel by ID.',
    inputSchema: {
      channelId: z.string().min(1).max(64),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ channelId, range, status }) => {
    deleteChannel(channelId, DATA_DIR)
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: '已删除通道' }],
      structuredContent: { ok: true, snapshot: full },
    }
  },
)

server.registerTool(
  'bark_set_session_tracking',
  {
    title: 'Set Conversation Tracking Override (App Only)',
    description: 'Toggle notification tracking and optional target channels for a specific conversation.',
    inputSchema: {
      conversationId: z.string().min(1).max(128),
      override: z.enum(['on', 'off']).nullable().optional(),
      channelIds: z.array(z.string().max(64)).nullable().optional(),
      title: z.string().max(120).optional(),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ conversationId, override, channelIds, title, range, status }) => {
    try {
      setSessionTracking({ conversationId, override, channelIds, title }, DATA_DIR)
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      const session = full.sessions.find((s) => s.conversationId === conversationId) || null
      return {
        content: [{ type: 'text', text: '已更新对话跟踪状态' }],
        structuredContent: { ok: true, session, snapshot: full },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '更新对话跟踪状态失败'
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message },
      }
    }
  },
)

server.registerTool(
  'bark_clear_sessions',
  {
    title: 'Clear Inactive Tracked Sessions (App Only)',
    description: 'Remove non-overridden historical session entries from the active list.',
    inputSchema: {
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ range, status } = {}) => {
    clearInactiveSessions(DATA_DIR)
    const full = getFullState({ range: range || 'today', status: status || 'all' })
    return {
      content: [{ type: 'text', text: '已清理非置顶会话' }],
      structuredContent: { ok: true, snapshot: full },
    }
  },
)

server.registerTool(
  'bark_clear_url',
  {
    title: 'Clear Bark URL (App Only)',
    description: 'Clear the saved primary Bark endpoint URL.',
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
    title: 'Send Test or Quick Notification Push (App Only)',
    description: 'Send a test or quick custom notification to one channel or all enabled channels.',
    inputSchema: {
      channelId: z.string().max(64).optional(),
      title: z.string().max(120).optional(),
      body: z.string().max(4000).optional(),
      level: z.enum(['active', 'timeSensitive', 'passive', 'critical']).optional(),
      range: z.enum(['today', '7d', 'all']).optional(),
      status: z.enum(['all', 'ok', 'fail']).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ channelId, title, body, level, range, status } = {}) => {
    const settings = loadSettings(DATA_DIR)
    const lang = resolveLanguage(settings.language)
    const basePayload = buildTestPayload(settings, lang)
    const isCustom = Boolean((title && title.trim()) || (body && body.trim()))
    const payload = {
      ...basePayload,
      title: (title && title.trim()) || basePayload.title,
      body: (body && body.trim()) || basePayload.body,
      level: level || basePayload.level,
      event: isCustom ? 'manual' : 'test',
      workspace: (title && title.trim()) || 'Antigravity',
    }
    const eventType = isCustom ? 'manual' : 'test'

    const res = await dispatchToChannels(settings, payload, {
      channelIds: channelId ? [channelId] : null,
      bypassFilters: true,
    })

    if (res.sentCount === 0) {
      const full = getFullState({ range: range || 'today', status: status || 'all' })
      return {
        isError: true,
        content: [{ type: 'text', text: res.message }],
        structuredContent: { ok: false, error: res.message, snapshot: full },
      }
    }

    recordPushStatus(
      { ok: res.ok, event: eventType, title: payload.title, message: res.message },
      DATA_DIR,
    )
    appendHistoryEntry(
      {
        ok: res.ok,
        event: eventType,
        workspace: payload.title,
        title: payload.title,
        body: payload.body,
        level: payload.level,
        group: payload.group,
        latencyMs: res.latencyMs,
        message: res.message,
        deliveries: res.deliveries,
        channelSummary: res.channelSummary,
      },
      DATA_DIR,
    )

    const full = getFullState({ range: range || 'today', status: status || 'all' })
    if (res.ok) {
      return {
        content: [{ type: 'text', text: res.message }],
        structuredContent: {
          ok: true,
          message: res.message,
          deliveries: res.deliveries,
          snapshot: full,
        },
      }
    }
    return {
      isError: true,
      content: [{ type: 'text', text: res.message }],
      structuredContent: {
        ok: false,
        error: res.message,
        deliveries: res.deliveries,
        snapshot: full,
      },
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
            userInput: 'Add multi-channel push and per-conversation tracking',
            detail: '',
            assistantText:
              'Completed `v0.5.0` upgrade:\n### Changes\n1. **Multi-channel**: Bark, Apple Watch preset, Feishu, WeCom, Webhook, and macOS.\n2. **Per-conversation tracking**: Default toggle + long-task fallback.',
          }
        : {
            eventLabel: '任务完成',
            workspace: 'agy-bark',
            userInput: '新增多通道推送与单对话跟踪开关',
            detail: '',
            assistantText:
              '已完成 `v0.5.0` 升级：\n### 主要变更\n1. **多通道并行派发**：支持多台 Bark、Apple Watch 极简强提醒预设、飞书、企业微信、Webhook 与 macOS 本地通知。\n2. **对话级跟踪控制**：支持默认新对话开关与长任务自动兜底。',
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
