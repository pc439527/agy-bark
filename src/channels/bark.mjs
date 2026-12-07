import { sanitizeBarkUrl } from '../settings.mjs'

export const BARK_ERROR_CODES = {
  NOT_CONFIGURED: 'BARK_NOT_CONFIGURED',
  HTTP_ERROR: 'BARK_HTTP_ERROR',
  NETWORK_ERROR: 'BARK_NETWORK_ERROR',
  TIMEOUT: 'BARK_TIMEOUT',
}

export class BarkSendError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'BarkSendError'
    this.code = code
  }
}

/**
 * POST a Bark V2 JSON notification.
 * Never includes the endpoint credential in error messages.
 */
export async function sendBark(endpoint, payload, { timeoutMs = 5000, fetchImpl = fetch } = {}) {
  const base = sanitizeBarkUrl(endpoint)
  if (base.length === 0) {
    const message =
      typeof endpoint === 'string' && endpoint.trim().length > 0
        ? 'Bark 推送地址不是合法 http(s) URL，请检查基础地址'
        : '未配置 Bark 推送地址'
    throw new BarkSendError(message, BARK_ERROR_CODES.NOT_CONFIGURED)
  }

  const bodyPayload = {
    title: payload.title,
    body: payload.body,
  }
  if (payload.subtitle) bodyPayload.subtitle = payload.subtitle
  if (payload.group) bodyPayload.group = payload.group
  if (payload.level) {
    bodyPayload.level = payload.level
    if (payload.level === 'critical') {
      bodyPayload.volume = payload.volume ?? 5
    }
  }
  if (payload.sound) bodyPayload.sound = payload.sound
  if (payload.icon) bodyPayload.icon = payload.icon
  if (payload.call) bodyPayload.call = '1'
  if (payload.url) bodyPayload.url = payload.url

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    })
    void response.body?.cancel?.().catch(() => {})
    if (!response.ok) {
      throw new BarkSendError(`Bark HTTP ${response.status}`, BARK_ERROR_CODES.HTTP_ERROR)
    }
  } catch (error) {
    if (error instanceof BarkSendError) throw error
    if (controller.signal.aborted) {
      throw new BarkSendError(`Bark 请求超时（${timeoutMs}ms）`, BARK_ERROR_CODES.TIMEOUT)
    }
    throw new BarkSendError('Bark 网络请求失败，请检查网络连接与推送地址', BARK_ERROR_CODES.NETWORK_ERROR)
  } finally {
    clearTimeout(timer)
  }
}

export function buildTestPayload(settings, lang = 'zh') {
  const isEn = lang === 'en'
  const payload = {
    title: 'Antigravity',
    subtitle: isEn ? '🔔 Notification Center Connected' : '🔔 通知中心已连通',
    body: isEn
      ? 'Notification channel is working. Task completions, questions, and errors will arrive as concise summaries.'
      : '推送渠道正常，后续任务完成、提问或异常都会以精炼摘要及时送达。',
    group: settings?.group || 'Antigravity',
    level: 'active',
  }
  if (settings?.sound) payload.sound = settings.sound
  return payload
}
