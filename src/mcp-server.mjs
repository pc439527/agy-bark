#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { BarkSendError, buildTestPayload, sendBark } from './bark-client.mjs'
import {
  loadSettings,
  recordPushStatus,
  resolveDataDir,
  saveSettingsPatch,
  toPublicSnapshot,
} from './settings.mjs'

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

const server = new McpServer(
  {
    name: 'agy-bark',
    version: '0.1.0',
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
    description: 'Antigravity Bark 通知设置面板',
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
    title: 'Bark 通知',
    description: '打开 Bark 推送通知设置面板，配置推送地址、通知事件开关、正文格式并发送测试推送。',
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Bark 通知' },
          { type: 'global', title: 'Bark 通知' },
        ],
      },
    },
  },
  async () => {
    const settings = loadSettings(DATA_DIR)
    const snapshot = toPublicSnapshot(settings, DATA_DIR)
    const statusText = snapshot.urlConfigured
      ? `Bark 通知已${snapshot.settings.enabled ? '启用' : '暂停'}（地址已配置：${snapshot.urlMasked}）。已在面板中展示详细配置。`
      : '尚未配置 Bark 推送地址，请在打开的设置面板中填入你的 Bark 地址并测试推送。'

    return {
      content: [{ type: 'text', text: statusText }],
      structuredContent: snapshot,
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
        content: [{ type: 'text', text: '尚未配置 Bark 推送地址，请先调用 open_bark_settings 打开设置面板完成配置。' }],
      }
    }

    const finalTitle = (title && title.trim()) || 'Antigravity'
    const finalGroup = (group && group.trim()) || settings.group
    try {
      await sendBark(settings.barkUrl, {
        title: finalTitle,
        body,
        group: finalGroup,
        level: level || 'active',
        sound: settings.sound || undefined,
      })
      recordPushStatus(
        {
          ok: true,
          event: 'manual',
          title: finalTitle,
          message: '手动推送成功',
        },
        DATA_DIR,
      )
      return {
        content: [{ type: 'text', text: `已发送 Bark 通知「${finalTitle}」。` }],
      }
    } catch (error) {
      const message = error instanceof BarkSendError ? error.message : '推送失败'
      recordPushStatus(
        {
          ok: false,
          event: 'manual',
          title: finalTitle,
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
    title: 'Get Bark Settings (App Only)',
    description: 'Read sanitized Bark notification settings for the UI.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const settings = loadSettings(DATA_DIR)
    const snapshot = toPublicSnapshot(settings, DATA_DIR)
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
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
        })
        .optional(),
      includeAssistantText: z.boolean().optional(),
      maxBodyChars: z.number().optional(),
      group: z.string().optional(),
      sound: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (patch) => {
    try {
      const updated = saveSettingsPatch(patch, DATA_DIR)
      const snapshot = toPublicSnapshot(updated, DATA_DIR)
      return {
        content: [{ type: 'text', text: '已保存' }],
        structuredContent: { ok: true, snapshot },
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
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const updated = saveSettingsPatch({ barkUrl: '' }, DATA_DIR)
    const snapshot = toPublicSnapshot(updated, DATA_DIR)
    return {
      content: [{ type: 'text', text: '已清除推送地址' }],
      structuredContent: { ok: true, snapshot },
    }
  },
)

server.registerTool(
  'bark_test_push',
  {
    title: 'Send Test Bark Push (App Only)',
    description: 'Send a test notification to the configured Bark endpoint.',
    inputSchema: {},
    _meta: APP_ONLY_META,
  },
  async () => {
    const settings = loadSettings(DATA_DIR)
    try {
      const payload = buildTestPayload(settings)
      await sendBark(settings.barkUrl, payload)
      recordPushStatus(
        {
          ok: true,
          event: 'test',
          title: payload.title,
          message: '测试推送已送达 Bark 服务器',
        },
        DATA_DIR,
      )
      const snapshot = toPublicSnapshot(settings, DATA_DIR)
      return {
        content: [{ type: 'text', text: '测试推送成功' }],
        structuredContent: { ok: true, message: '测试推送已发送，请查看手机通知', snapshot },
      }
    } catch (error) {
      const message = error instanceof BarkSendError ? error.message : '测试推送失败'
      recordPushStatus(
        {
          ok: false,
          event: 'test',
          title: 'Antigravity',
          message,
        },
        DATA_DIR,
      )
      const snapshot = toPublicSnapshot(settings, DATA_DIR)
      return {
        isError: true,
        content: [{ type: 'text', text: message }],
        structuredContent: { ok: false, error: message, snapshot },
      }
    }
  },
)

const transport = new StdioServerTransport()
await server.connect(transport)
