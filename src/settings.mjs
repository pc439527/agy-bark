import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { normalizeAiBaseUrl } from './summarizer.mjs'

export const SCHEMA_VERSION = 2
export const MIN_BODY_CHARS = 1
export const MAX_BODY_CHARS = 4000
export const MAX_CHANNELS = 20

export const CHANNEL_TYPES = ['bark', 'feishu', 'wecom', 'webhook', 'macos']
export const CHANNEL_LEVELS = ['', 'active', 'timeSensitive', 'passive', 'critical']

export const DEFAULT_EVENTS = {
  completed: true,
  error: true,
  blocked: true,
  aborted: false,
  maxLimits: true,
  question: true,
  planReview: true,
  stepCompleted: true,
}

export const APPLE_WATCH_DEFAULT_EVENTS = {
  completed: true,
  error: true,
  blocked: true,
  aborted: false,
  maxLimits: true,
  question: true,
  planReview: true,
  stepCompleted: false,
}

export const CHANNEL_PRESETS = {
  iphone: {
    id: 'iphone',
    type: 'bark',
    nameZh: 'iPhone (Bark)',
    nameEn: 'iPhone (Bark)',
    maxBodyChars: null,
    levelOverride: '',
    events: null,
  },
  apple_watch: {
    id: 'apple_watch',
    type: 'bark',
    nameZh: 'Apple Watch (Bark 极简提醒)',
    nameEn: 'Apple Watch (Bark Compact)',
    maxBodyChars: 60,
    levelOverride: 'timeSensitive',
    events: { ...APPLE_WATCH_DEFAULT_EVENTS },
  },
  ipad: {
    id: 'ipad',
    type: 'bark',
    nameZh: 'iPad (Bark)',
    nameEn: 'iPad (Bark)',
    maxBodyChars: null,
    levelOverride: '',
    events: null,
  },
  mac: {
    id: 'mac',
    type: 'bark',
    nameZh: 'Mac (Bark)',
    nameEn: 'Mac (Bark)',
    maxBodyChars: null,
    levelOverride: '',
    events: null,
  },
  feishu: {
    id: 'feishu',
    type: 'feishu',
    nameZh: '飞书群机器人',
    nameEn: 'Feishu / Lark Bot',
    maxBodyChars: 400,
    levelOverride: '',
    events: null,
  },
  wecom: {
    id: 'wecom',
    type: 'wecom',
    nameZh: '企业微信机器人',
    nameEn: 'WeCom Bot',
    maxBodyChars: 400,
    levelOverride: '',
    events: null,
  },
  webhook: {
    id: 'webhook',
    type: 'webhook',
    nameZh: '通用 Webhook',
    nameEn: 'Custom Webhook',
    maxBodyChars: null,
    levelOverride: '',
    events: null,
  },
  macos: {
    id: 'macos',
    type: 'macos',
    nameZh: 'macOS 本地通知',
    nameEn: 'macOS Notification',
    maxBodyChars: 120,
    levelOverride: '',
    events: null,
  },
  custom: {
    id: 'custom',
    type: 'bark',
    nameZh: '自定义 Bark 通道',
    nameEn: 'Custom Bark Channel',
    maxBodyChars: null,
    levelOverride: '',
    events: null,
  },
}

export const DEFAULT_QUIET_HOURS = {
  enabled: false,
  start: '23:00',
  end: '08:00',
  allowUrgent: true,
}

export const DEFAULT_AI_SUMMARY = {
  enabled: false,
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  timeoutMs: 4500,
}

export const DEFAULT_TRACKING = {
  defaultNewConversation: true,
  longTaskFallback: {
    enabled: true,
    minDurationSec: 60,
    allowUrgent: true,
  },
}

export const DEFAULT_SETTINGS = {
  schemaVersion: SCHEMA_VERSION,
  enabled: true,
  language: 'auto',
  barkUrl: '',
  channels: [],
  events: { ...DEFAULT_EVENTS },
  includeAssistantText: true,
  maxBodyChars: 160,
  group: 'Antigravity',
  sound: '',
  quietHours: { ...DEFAULT_QUIET_HOURS },
  aiSummary: { ...DEFAULT_AI_SUMMARY },
  tracking: {
    defaultNewConversation: DEFAULT_TRACKING.defaultNewConversation,
    longTaskFallback: { ...DEFAULT_TRACKING.longTaskFallback },
  },
}

export const EVENT_META = {
  completed: {
    headline: '✅ 任务完成',
    level: 'active',
    label: '任务完成',
    description: 'Agent 正常完成当前回合',
  },
  error: {
    headline: '❌ 执行失败',
    level: 'timeSensitive',
    label: '执行失败',
    description: '当前回合因错误终止',
  },
  blocked: {
    headline: '🚫 执行被阻塞',
    level: 'timeSensitive',
    label: '执行被阻塞',
    description: '执行被自定义钩子或规则终止',
  },
  aborted: {
    headline: '⏹ 已中止',
    level: 'passive',
    label: '已中止',
    description: '你手动取消了当前回合',
  },
  maxLimits: {
    headline: '⚠️ 达到上限',
    level: 'timeSensitive',
    label: '达到上限',
    description: '达到 Token 预算或最大调用次数上限',
  },
  question: {
    headline: '❓ 等待你的回答',
    level: 'timeSensitive',
    label: '等待你的回答',
    description: 'Agent 发起提问等待你选择或回复',
  },
  planReview: {
    headline: '📋 计划待确认',
    level: 'timeSensitive',
    label: '计划待确认',
    description: 'Agent 提交了需要你确认的方案文档',
  },
  stepCompleted: {
    headline: '📌 步骤完成',
    level: 'active',
    label: '步骤进度',
    description: '多步骤任务每完成一个中间阶段时推送进度',
  },
}

export const EVENT_META_EN = {
  completed: {
    headline: '✅ Task Completed',
    level: 'active',
    label: 'Task Completed',
    description: 'Agent finished the current turn normally',
  },
  error: {
    headline: '❌ Execution Failed',
    level: 'timeSensitive',
    label: 'Execution Failed',
    description: 'Turn terminated due to an error',
  },
  blocked: {
    headline: '🚫 Execution Blocked',
    level: 'timeSensitive',
    label: 'Execution Blocked',
    description: 'Terminated by a custom hook or rule',
  },
  aborted: {
    headline: '⏹ Aborted',
    level: 'passive',
    label: 'Aborted',
    description: 'You manually canceled the current turn',
  },
  maxLimits: {
    headline: '⚠️ Limit Reached',
    level: 'timeSensitive',
    label: 'Limit Reached',
    description: 'Reached token budget or max invocation limit',
  },
  question: {
    headline: '❓ Waiting for Your Reply',
    level: 'timeSensitive',
    label: 'Waiting for Reply',
    description: 'Agent asked a question and awaits your choice',
  },
  planReview: {
    headline: '📋 Plan Ready for Review',
    level: 'timeSensitive',
    label: 'Plan Review',
    description: 'Agent submitted an artifact requesting your feedback',
  },
  stepCompleted: {
    headline: '📌 Step Completed',
    level: 'active',
    label: 'Step Progress',
    description: 'Notify when an intermediate checklist milestone finishes',
  },
}

export const EVENT_KEYS = Object.keys(EVENT_META)

export function resolveLanguage(settingLang, fallbackLocale = '') {
  if (settingLang === 'en' || settingLang === 'zh') return settingLang
  const loc = String(fallbackLocale || process.env.LC_ALL || process.env.LANG || 'zh').toLowerCase()
  return loc.startsWith('zh') ? 'zh' : 'en'
}

export function getEventMeta(lang = 'zh') {
  return lang === 'en' ? EVENT_META_EN : EVENT_META
}

/**
 * Normalize a Bark endpoint.
 * Accepts plain V2 base URLs (`https://api.day.app/<key>` or self-hosted `/bark/<key>`),
 * legacy GET URLs (`https://api.day.app/<key>/title/body?...`), or pasted `curl` commands.
 */
export function sanitizeBarkUrl(input) {
  if (typeof input !== 'string') return ''
  let value = input.trim()
  if (value.length === 0) return ''

  const embedded = value.match(/https?:\/\/[^\s'"`<>\\]+/i)
  if (embedded !== null && embedded[0].length < value.length) {
    value = embedded[0]
  }

  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return ''
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''

  const segments = parsed.pathname.split('/').filter((part) => part.length > 0)
  if (segments.length >= 3) {
    parsed.pathname = `/${segments[0]}`
  }

  parsed.search = ''
  parsed.hash = ''
  return parsed.toString().replace(/\/+$/, '')
}

/**
 * Normalize a general HTTP(S) webhook URL (preserving query strings such as WeCom `?key=...`).
 */
export function sanitizeHttpUrl(input) {
  if (typeof input !== 'string') return ''
  let value = input.trim()
  if (value.length === 0) return ''

  const embedded = value.match(/https?:\/\/[^\s'"`<>\\]+/i)
  if (embedded !== null && embedded[0].length < value.length) {
    value = embedded[0]
  }

  let parsed
  try {
    parsed = new URL(value)
  } catch {
    return ''
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
  parsed.hash = ''
  return parsed.toString()
}

export function sanitizeChannelUrl(type, input) {
  if (type === 'macos') return ''
  if (type === 'bark') return sanitizeBarkUrl(input)
  return sanitizeHttpUrl(input)
}

export function maskBarkUrl(url) {
  const normalized = sanitizeBarkUrl(url)
  if (normalized.length === 0) {
    return { configured: false, masked: '' }
  }
  return {
    configured: true,
    masked: `••••••••${normalized.slice(-4)}`,
  }
}

export function maskChannelUrl(type, url) {
  if (type === 'macos') {
    return { configured: true, masked: 'macOS Notification Center' }
  }
  const normalized = sanitizeChannelUrl(type, url)
  if (normalized.length === 0) {
    return { configured: false, masked: '' }
  }
  return {
    configured: true,
    masked: `••••••••${normalized.slice(-4)}`,
  }
}

export function isChannelConfigured(channel) {
  if (!channel || typeof channel !== 'object') return false
  if (channel.type === 'macos') return true
  return sanitizeChannelUrl(channel.type, channel.url).length > 0
}

export function resolveDataDir(explicitDir) {
  if (explicitDir && explicitDir.trim().length > 0) return explicitDir.trim()
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim().length > 0) {
    return process.env.PLUGIN_DATA.trim()
  }
  if (process.env.AGY_BARK_DATA_DIR && process.env.AGY_BARK_DATA_DIR.trim().length > 0) {
    return process.env.AGY_BARK_DATA_DIR.trim()
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'agy-bark')
}

export function settingsFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'settings.json')
}

export function statusFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'status.json')
}

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function normalizeQuietHours(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_QUIET_HOURS.enabled,
    start: typeof src.start === 'string' && HHMM_RE.test(src.start.trim()) ? src.start.trim() : DEFAULT_QUIET_HOURS.start,
    end: typeof src.end === 'string' && HHMM_RE.test(src.end.trim()) ? src.end.trim() : DEFAULT_QUIET_HOURS.end,
    allowUrgent: typeof src.allowUrgent === 'boolean' ? src.allowUrgent : DEFAULT_QUIET_HOURS.allowUrgent,
  }
}

export function isInQuietHours(quietHours, now = new Date()) {
  if (!quietHours || !quietHours.enabled) return false
  const startMatch = HHMM_RE.exec(quietHours.start || '')
  const endMatch = HHMM_RE.exec(quietHours.end || '')
  if (!startMatch || !endMatch) return false
  const startMin = Number(startMatch[1]) * 60 + Number(startMatch[2])
  const endMin = Number(endMatch[1]) * 60 + Number(endMatch[2])
  if (startMin === endMin) return false
  const curMin = now.getHours() * 60 + now.getMinutes()
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin
  }
  // Spans midnight (e.g. 23:00 -> 08:00)
  return curMin >= startMin || curMin < endMin
}

export function maskSecret(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { configured: false, masked: '' }
  }
  const v = value.trim()
  return {
    configured: true,
    masked: `••••••••${v.slice(-4)}`,
  }
}

export function normalizeAiSummary(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const baseUrl =
    typeof src.baseUrl === 'string' && src.baseUrl.trim().length > 0
      ? normalizeAiBaseUrl(src.baseUrl) || DEFAULT_AI_SUMMARY.baseUrl
      : DEFAULT_AI_SUMMARY.baseUrl
  const model =
    typeof src.model === 'string' && src.model.trim().length > 0
      ? src.model.trim().slice(0, 80)
      : DEFAULT_AI_SUMMARY.model
  const timeoutRaw = Number(src.timeoutMs)
  const timeoutMs = Number.isFinite(timeoutRaw)
    ? Math.min(15000, Math.max(1500, Math.round(timeoutRaw)))
    : DEFAULT_AI_SUMMARY.timeoutMs
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_AI_SUMMARY.enabled,
    baseUrl,
    apiKey: typeof src.apiKey === 'string' ? src.apiKey.trim() : '',
    model,
    timeoutMs,
  }
}

export function normalizeTracking(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const fb = src.longTaskFallback && typeof src.longTaskFallback === 'object' ? src.longTaskFallback : {}
  const durRaw = Number(fb.minDurationSec)
  const minDurationSec = Number.isFinite(durRaw)
    ? Math.min(3600, Math.max(5, Math.round(durRaw)))
    : DEFAULT_TRACKING.longTaskFallback.minDurationSec

  return {
    defaultNewConversation:
      typeof src.defaultNewConversation === 'boolean'
        ? src.defaultNewConversation
        : DEFAULT_TRACKING.defaultNewConversation,
    longTaskFallback: {
      enabled:
        typeof fb.enabled === 'boolean'
          ? fb.enabled
          : DEFAULT_TRACKING.longTaskFallback.enabled,
      minDurationSec,
      allowUrgent:
        typeof fb.allowUrgent === 'boolean'
          ? fb.allowUrgent
          : DEFAULT_TRACKING.longTaskFallback.allowUrgent,
    },
  }
}

function normalizeChannelEvents(rawEvents) {
  if (rawEvents === null || rawEvents === undefined) return null
  if (typeof rawEvents !== 'object') return null
  const out = {}
  let hasAny = false
  for (const key of EVENT_KEYS) {
    if (typeof rawEvents[key] === 'boolean') {
      out[key] = rawEvents[key]
      hasAny = true
    } else {
      out[key] = DEFAULT_EVENTS[key]
    }
  }
  return hasAny ? out : null
}

export function generateChannelId() {
  return `ch_${crypto.randomBytes(4).toString('hex')}`
}

export function normalizeChannel(raw, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const presetKey = typeof src.preset === 'string' && CHANNEL_PRESETS[src.preset] ? src.preset : ''
  const presetDef = presetKey ? CHANNEL_PRESETS[presetKey] : null

  const type = CHANNEL_TYPES.includes(src.type)
    ? src.type
    : presetDef?.type || 'bark'

  const resolvedPreset = presetKey || (type === 'bark' ? 'iphone' : type)
  const fallbackName =
    CHANNEL_PRESETS[resolvedPreset]?.nameZh ||
    (index === 0 ? '默认 Bark' : `通道 ${index + 1}`)

  const id =
    typeof src.id === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(src.id.trim())
      ? src.id.trim()
      : generateChannelId()

  const name =
    typeof src.name === 'string' && src.name.trim().length > 0
      ? src.name.trim().slice(0, 48)
      : fallbackName

  const url = sanitizeChannelUrl(type, typeof src.url === 'string' ? src.url : '')
  const secret = typeof src.secret === 'string' ? src.secret.trim().slice(0, 256) : ''
  const group = typeof src.group === 'string' ? src.group.trim().slice(0, 64) : ''
  const sound = typeof src.sound === 'string' ? src.sound.trim().slice(0, 64) : ''
  const levelOverride = CHANNEL_LEVELS.includes(src.levelOverride) ? src.levelOverride : ''
  const call = Boolean(src.call)
  const icon = typeof src.icon === 'string' ? sanitizeHttpUrl(src.icon) : ''

  let maxBodyChars = null
  if (src.maxBodyChars !== null && src.maxBodyChars !== undefined && src.maxBodyChars !== '') {
    const parsed = Number(src.maxBodyChars)
    if (Number.isFinite(parsed)) {
      maxBodyChars = Math.min(MAX_BODY_CHARS, Math.max(MIN_BODY_CHARS, Math.round(parsed)))
    }
  }

  return {
    id,
    name,
    type,
    preset: resolvedPreset,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
    url,
    secret,
    group,
    sound,
    levelOverride,
    call,
    icon,
    maxBodyChars,
    events: normalizeChannelEvents(src.events),
    respectQuietHours: typeof src.respectQuietHours === 'boolean' ? src.respectQuietHours : true,
  }
}

export function getPrimaryBarkUrl(channels = []) {
  const barkChannels = channels.filter((c) => c.type === 'bark' && c.url.length > 0)
  const enabledFirst = barkChannels.find((c) => c.enabled)
  return (enabledFirst || barkChannels[0])?.url || ''
}

export function getActiveChannels(settings, { channelIds = null } = {}) {
  const list = Array.isArray(settings?.channels) ? settings.channels : []
  const allowedSet = Array.isArray(channelIds) && channelIds.length > 0 ? new Set(channelIds) : null
  return list.filter((ch) => {
    if (!ch.enabled || !isChannelConfigured(ch)) return false
    if (allowedSet && !allowedSet.has(ch.id)) return false
    return true
  })
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const rawEvents = src.events && typeof src.events === 'object' ? src.events : {}
  const events = {}
  for (const key of EVENT_KEYS) {
    events[key] = typeof rawEvents[key] === 'boolean' ? rawEvents[key] : DEFAULT_EVENTS[key]
  }

  const maxBodyRaw = Number(src.maxBodyChars)
  const maxBodyChars = Number.isFinite(maxBodyRaw)
    ? Math.min(MAX_BODY_CHARS, Math.max(MIN_BODY_CHARS, Math.round(maxBodyRaw)))
    : DEFAULT_SETTINGS.maxBodyChars

  const language = src.language === 'zh' || src.language === 'en' || src.language === 'auto'
    ? src.language
    : DEFAULT_SETTINGS.language

  const legacyBarkUrl = typeof src.barkUrl === 'string' ? sanitizeBarkUrl(src.barkUrl) : ''
  let channels = []

  if (Array.isArray(src.channels)) {
    const seenIds = new Set()
    for (let i = 0; i < src.channels.length && channels.length < MAX_CHANNELS; i += 1) {
      const ch = normalizeChannel(src.channels[i], i)
      if (seenIds.has(ch.id)) {
        ch.id = generateChannelId()
      }
      seenIds.add(ch.id)
      channels.push(ch)
    }
  } else if (legacyBarkUrl.length > 0) {
    // Auto-migrate v0.4.0 single barkUrl into v2 channels[]
    channels = [
      normalizeChannel(
        {
          id: 'ch_default',
          name: 'iPhone (Bark)',
          type: 'bark',
          preset: 'iphone',
          enabled: true,
          url: legacyBarkUrl,
          respectQuietHours: true,
        },
        0,
      ),
    ]
  }

  const primaryBarkUrl = getPrimaryBarkUrl(channels) || (Array.isArray(src.channels) ? '' : legacyBarkUrl)

  return {
    schemaVersion: SCHEMA_VERSION,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
    language,
    barkUrl: primaryBarkUrl,
    channels,
    events,
    includeAssistantText:
      typeof src.includeAssistantText === 'boolean'
        ? src.includeAssistantText
        : DEFAULT_SETTINGS.includeAssistantText,
    maxBodyChars,
    group:
      typeof src.group === 'string' && src.group.trim().length > 0
        ? src.group.trim().slice(0, 64)
        : DEFAULT_SETTINGS.group,
    sound: typeof src.sound === 'string' ? src.sound.trim().slice(0, 64) : '',
    quietHours: normalizeQuietHours(src.quietHours),
    aiSummary: normalizeAiSummary(src.aiSummary),
    tracking: normalizeTracking(src.tracking),
  }
}

export function loadSettings(dataDir) {
  const file = settingsFilePath(dataDir)
  try {
    const text = fs.readFileSync(file, 'utf8')
    return normalizeSettings(JSON.parse(text))
  } catch {
    return normalizeSettings(DEFAULT_SETTINGS)
  }
}

export function writeJsonAtomic(filePath, data, mode = 0o600) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, { mode })
  fs.renameSync(tmpPath, filePath)
  try {
    fs.chmodSync(filePath, mode)
  } catch {
    // Best-effort on platforms where chmod is restricted
  }
}

export function saveSettingsPatch(patch, dataDir) {
  const current = loadSettings(dataDir)
  const next = {
    ...current,
    events: { ...current.events },
    channels: current.channels.map((ch) => ({
      ...ch,
      events: ch.events ? { ...ch.events } : null,
    })),
    tracking: {
      defaultNewConversation: current.tracking.defaultNewConversation,
      longTaskFallback: { ...current.tracking.longTaskFallback },
    },
  }

  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled
  if (patch.language === 'auto' || patch.language === 'zh' || patch.language === 'en') {
    next.language = patch.language
  }
  if (typeof patch.includeAssistantText === 'boolean') {
    next.includeAssistantText = patch.includeAssistantText
  }
  if (patch.maxBodyChars !== undefined) {
    const parsed = Number(patch.maxBodyChars)
    if (!Number.isFinite(parsed)) {
      throw new Error('正文长度上限必须是有效数字')
    }
    next.maxBodyChars = Math.min(MAX_BODY_CHARS, Math.max(MIN_BODY_CHARS, Math.round(parsed)))
  }
  if (typeof patch.group === 'string') {
    const trimmed = patch.group.trim()
    if (trimmed.length > 0) next.group = trimmed.slice(0, 64)
  }
  if (typeof patch.sound === 'string') {
    next.sound = patch.sound.trim().slice(0, 64)
  }
  if (patch.events && typeof patch.events === 'object') {
    for (const key of EVENT_KEYS) {
      if (typeof patch.events[key] === 'boolean') {
        next.events[key] = patch.events[key]
      }
    }
  }
  if (patch.quietHours && typeof patch.quietHours === 'object') {
    next.quietHours = normalizeQuietHours({
      ...current.quietHours,
      ...patch.quietHours,
    })
  }
  if (patch.tracking && typeof patch.tracking === 'object') {
    const mergedFb = {
      ...current.tracking.longTaskFallback,
      ...(patch.tracking.longTaskFallback && typeof patch.tracking.longTaskFallback === 'object'
        ? patch.tracking.longTaskFallback
        : {}),
    }
    next.tracking = normalizeTracking({
      ...current.tracking,
      ...patch.tracking,
      longTaskFallback: mergedFb,
    })
  }
  if (patch.aiSummary && typeof patch.aiSummary === 'object') {
    const mergedAi = { ...current.aiSummary }
    if (typeof patch.aiSummary.enabled === 'boolean') mergedAi.enabled = patch.aiSummary.enabled
    if (typeof patch.aiSummary.baseUrl === 'string') {
      const normBase = normalizeAiBaseUrl(patch.aiSummary.baseUrl)
      if (!normBase) {
        throw new Error('AI 接口 Base URL 无效，请填写 http(s) 地址（如 https://api.deepseek.com/v1）')
      }
      mergedAi.baseUrl = normBase
    }
    if (typeof patch.aiSummary.model === 'string' && patch.aiSummary.model.trim()) {
      mergedAi.model = patch.aiSummary.model.trim().slice(0, 80)
    }
    if (typeof patch.aiSummary.apiKey === 'string') {
      mergedAi.apiKey = patch.aiSummary.apiKey.trim()
    }
    if (patch.aiSummary.timeoutMs !== undefined) {
      mergedAi.timeoutMs = patch.aiSummary.timeoutMs
    }
    next.aiSummary = normalizeAiSummary(mergedAi)
  }
  if (Array.isArray(patch.channels)) {
    next.channels = patch.channels.map((ch, idx) => normalizeChannel(ch, idx))
  }
  if (patch.barkUrl !== undefined) {
    if (patch.barkUrl === '') {
      const idx = next.channels.findIndex((c) => c.id === 'ch_default' || c.type === 'bark')
      if (idx >= 0) {
        next.channels[idx] = { ...next.channels[idx], url: '' }
      }
      next.barkUrl = ''
    } else {
      const normalized = sanitizeBarkUrl(patch.barkUrl)
      if (normalized.length === 0) {
        throw new Error('Bark 推送地址无效，请填写 http(s) 基础地址（如 https://api.day.app/你的key）或直接粘贴 curl 示例')
      }
      const idx = next.channels.findIndex((c) => c.id === 'ch_default' || c.type === 'bark')
      if (idx >= 0) {
        next.channels[idx] = { ...next.channels[idx], url: normalized }
      } else {
        next.channels.unshift(
          normalizeChannel(
            {
              id: 'ch_default',
              name: 'iPhone (Bark)',
              type: 'bark',
              preset: 'iphone',
              enabled: true,
              url: normalized,
              respectQuietHours: true,
            },
            0,
          ),
        )
      }
      next.barkUrl = normalized
    }
  }

  const finalSettings = normalizeSettings(next)
  writeJsonAtomic(settingsFilePath(dataDir), finalSettings, 0o600)
  return finalSettings
}

/**
 * Create or update a single notification channel.
 * Preserves existing url/secret when omitted from patch so UI edits never overwrite secrets.
 */
export function upsertChannel(channelPatch, dataDir) {
  if (!channelPatch || typeof channelPatch !== 'object') {
    throw new Error('无效的通道配置')
  }
  const current = loadSettings(dataDir)
  const channels = current.channels.map((ch) => ({
    ...ch,
    events: ch.events ? { ...ch.events } : null,
  }))

  const existingIdx =
    typeof channelPatch.id === 'string' && channelPatch.id.trim().length > 0
      ? channels.findIndex((c) => c.id === channelPatch.id.trim())
      : -1

  if (existingIdx < 0 && channels.length >= MAX_CHANNELS) {
    throw new Error(`最多支持配置 ${MAX_CHANNELS} 个通道`)
  }

  const existing = existingIdx >= 0 ? channels[existingIdx] : null
  const presetKey =
    typeof channelPatch.preset === 'string' && CHANNEL_PRESETS[channelPatch.preset]
      ? channelPatch.preset
      : existing?.preset || ''
  const presetDef = presetKey ? CHANNEL_PRESETS[presetKey] : null

  const targetType = CHANNEL_TYPES.includes(channelPatch.type)
    ? channelPatch.type
    : existing?.type || presetDef?.type || 'bark'

  // Validate URL when explicitly provided and non-empty
  let resolvedUrl = existing ? existing.url : ''
  if (targetType === 'macos') {
    resolvedUrl = ''
  } else if (typeof channelPatch.url === 'string') {
    const trimmed = channelPatch.url.trim()
    if (trimmed.length === 0) {
      if (channelPatch.clearUrl) {
        resolvedUrl = ''
      }
      // If editing an existing channel and url input left empty, keep existing secret URL
    } else {
      const sanitized = sanitizeChannelUrl(targetType, trimmed)
      if (!sanitized) {
        throw new Error(
          targetType === 'bark'
            ? 'Bark 推送地址无效，请填写 http(s) 基础地址（如 https://api.day.app/你的key）或直接粘贴 curl 示例'
            : '推送 Webhook 地址无效，请填写合法的 http(s) URL',
        )
      }
      resolvedUrl = sanitized
    }
  }

  if (!existing && targetType !== 'macos' && resolvedUrl.length === 0) {
    throw new Error(targetType === 'bark' ? '请填写 Bark 推送地址' : '请填写推送 Webhook 地址')
  }

  let resolvedSecret = existing ? existing.secret : ''
  if (channelPatch.clearSecret) {
    resolvedSecret = ''
  } else if (typeof channelPatch.secret === 'string' && channelPatch.secret.trim().length > 0) {
    resolvedSecret = channelPatch.secret.trim().slice(0, 256)
  }

  const merged = {
    ...(existing || {}),
    ...(presetDef && !existing
      ? {
          maxBodyChars: presetDef.maxBodyChars,
          levelOverride: presetDef.levelOverride,
          events: presetDef.events ? { ...presetDef.events } : null,
        }
      : {}),
    ...channelPatch,
    id: existing ? existing.id : (typeof channelPatch.id === 'string' && channelPatch.id.trim() ? channelPatch.id.trim() : generateChannelId()),
    type: targetType,
    preset: presetKey || (targetType === 'bark' ? 'iphone' : targetType),
    url: resolvedUrl,
    secret: resolvedSecret,
  }

  // Handle explicit events reset to null (inherit global)
  if (channelPatch.events === null) {
    merged.events = null
  }
  if (channelPatch.maxBodyChars === null || channelPatch.maxBodyChars === '') {
    merged.maxBodyChars = null
  }

  const normalized = normalizeChannel(merged, existingIdx >= 0 ? existingIdx : channels.length)
  if (existingIdx >= 0) {
    channels[existingIdx] = normalized
  } else {
    channels.push(normalized)
  }

  const finalSettings = normalizeSettings({ ...current, channels })
  writeJsonAtomic(settingsFilePath(dataDir), finalSettings, 0o600)
  return { settings: finalSettings, channel: normalized }
}

export function deleteChannel(channelId, dataDir) {
  const current = loadSettings(dataDir)
  const channels = current.channels.filter((c) => c.id !== channelId)
  const finalSettings = normalizeSettings({ ...current, channels })
  writeJsonAtomic(settingsFilePath(dataDir), finalSettings, 0o600)
  return finalSettings
}

export function loadLastStatus(dataDir) {
  try {
    const text = fs.readFileSync(statusFilePath(dataDir), 'utf8')
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // ignore missing or corrupt status file
  }
  return null
}

export function recordPushStatus(entry, dataDir) {
  try {
    writeJsonAtomic(
      statusFilePath(dataDir),
      {
        timestamp: new Date().toISOString(),
        ok: Boolean(entry.ok),
        event: entry.event ?? 'unknown',
        title: entry.title ?? '',
        message: entry.message ?? '',
      },
      0o600,
    )
  } catch {
    // Never fail notification flow because of status logging
  }
}

export function toPublicChannel(ch) {
  const urlMask = maskChannelUrl(ch.type, ch.url)
  const secretMask = maskSecret(ch.secret || '')
  return {
    id: ch.id,
    name: ch.name,
    type: ch.type,
    preset: ch.preset,
    enabled: ch.enabled,
    configured: urlMask.configured,
    urlMasked: urlMask.masked,
    secretConfigured: secretMask.configured,
    secretMasked: secretMask.masked,
    group: ch.group,
    sound: ch.sound,
    levelOverride: ch.levelOverride,
    call: ch.call,
    icon: ch.icon,
    maxBodyChars: ch.maxBodyChars,
    events: ch.events ? { ...ch.events } : null,
    respectQuietHours: ch.respectQuietHours,
  }
}

export function toPublicSnapshot(settings, dataDir) {
  const { configured, masked } = maskBarkUrl(settings.barkUrl)
  const aiKeyMask = maskSecret(settings.aiSummary?.apiKey || '')
  const publicChannels = (settings.channels || []).map(toPublicChannel)
  const configuredChannels = publicChannels.filter((c) => c.configured)
  const enabledChannelCount = configuredChannels.filter((c) => c.enabled).length

  return {
    schemaVersion: SCHEMA_VERSION,
    urlConfigured: configured || configuredChannels.length > 0,
    urlMasked: masked || configuredChannels[0]?.urlMasked || '',
    hasAnyChannel: configuredChannels.length > 0,
    enabledChannelCount,
    channels: publicChannels,
    channelPresets: CHANNEL_PRESETS,
    platform: process.platform,
    aiKeyConfigured: aiKeyMask.configured,
    aiKeyMasked: aiKeyMask.masked,
    settings: {
      enabled: settings.enabled,
      language: settings.language,
      events: { ...settings.events },
      includeAssistantText: settings.includeAssistantText,
      maxBodyChars: settings.maxBodyChars,
      group: settings.group,
      sound: settings.sound,
      quietHours: { ...settings.quietHours },
      tracking: {
        defaultNewConversation: Boolean(settings.tracking?.defaultNewConversation ?? true),
        longTaskFallback: {
          enabled: Boolean(settings.tracking?.longTaskFallback?.enabled ?? true),
          minDurationSec: settings.tracking?.longTaskFallback?.minDurationSec || 60,
          allowUrgent: Boolean(settings.tracking?.longTaskFallback?.allowUrgent ?? true),
        },
      },
      aiSummary: {
        enabled: Boolean(settings.aiSummary?.enabled),
        baseUrl: settings.aiSummary?.baseUrl || DEFAULT_AI_SUMMARY.baseUrl,
        model: settings.aiSummary?.model || DEFAULT_AI_SUMMARY.model,
        timeoutMs: settings.aiSummary?.timeoutMs || DEFAULT_AI_SUMMARY.timeoutMs,
      },
    },
    eventMeta: EVENT_META,
    eventMetaEn: EVENT_META_EN,
    lastStatus: loadLastStatus(dataDir),
  }
}
