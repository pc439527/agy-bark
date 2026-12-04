import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { normalizeAiBaseUrl } from './summarizer.mjs'

export const MIN_BODY_CHARS = 1
export const MAX_BODY_CHARS = 4000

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

export const DEFAULT_SETTINGS = {
  enabled: true,
  language: 'auto',
  barkUrl: '',
  events: { ...DEFAULT_EVENTS },
  includeAssistantText: true,
  maxBodyChars: 160,
  group: 'Antigravity',
  sound: '',
  quietHours: { ...DEFAULT_QUIET_HOURS },
  aiSummary: { ...DEFAULT_AI_SUMMARY },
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

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_SETTINGS.enabled,
    language,
    barkUrl: typeof src.barkUrl === 'string' ? sanitizeBarkUrl(src.barkUrl) : '',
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

function writeJsonAtomic(filePath, data, mode = 0o600) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`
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
  if (patch.barkUrl !== undefined) {
    if (patch.barkUrl === '') {
      next.barkUrl = ''
    } else {
      const normalized = sanitizeBarkUrl(patch.barkUrl)
      if (normalized.length === 0) {
        throw new Error('Bark 推送地址无效，请填写 http(s) 基础地址（如 https://api.day.app/你的key）或直接粘贴 curl 示例')
      }
      next.barkUrl = normalized
    }
  }

  const finalSettings = normalizeSettings(next)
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

export function toPublicSnapshot(settings, dataDir) {
  const { configured, masked } = maskBarkUrl(settings.barkUrl)
  const aiKeyMask = maskSecret(settings.aiSummary?.apiKey || '')
  return {
    urlConfigured: configured,
    urlMasked: masked,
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
