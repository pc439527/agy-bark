import crypto from 'node:crypto'
import { sanitizeHttpUrl } from '../settings.mjs'

export class ChannelSendError extends Error {
  constructor(message, code = 'CHANNEL_ERROR') {
    super(message)
    this.name = 'ChannelSendError'
    this.code = code
  }
}

function headerTemplateOf(event, level) {
  if (event === 'error' || event === 'blocked' || level === 'critical') return 'red'
  if (event === 'question' || event === 'planReview' || event === 'maxLimits' || level === 'timeSensitive') {
    return 'orange'
  }
  if (event === 'completed') return 'green'
  return 'blue'
}

export function computeFeishuSign(timestampSec, secret) {
  const stringToSign = `${timestampSec}\n${secret}`
  return crypto.createHmac('sha256', stringToSign).update('').digest('base64')
}

export function buildFeishuPayload(payload, { secret = '', timestampSec = Math.floor(Date.now() / 1000) } = {}) {
  const cardTitle = payload.subtitle
    ? `${payload.title} · ${payload.subtitle}`
    : payload.title || 'Antigravity'

  const body = {
    msg_type: 'interactive',
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: headerTemplateOf(payload.event, payload.level),
        title: {
          tag: 'plain_text',
          content: cardTitle.slice(0, 120),
        },
      },
      elements: [
        {
          tag: 'markdown',
          content: String(payload.body || cardTitle).slice(0, 4000),
        },
      ],
    },
  }

  if (secret && secret.trim().length > 0) {
    body.timestamp = String(timestampSec)
    body.sign = computeFeishuSign(timestampSec, secret.trim())
  }
  return body
}

export async function sendFeishu(endpoint, payload, { secret = '', timeoutMs = 5000, fetchImpl = fetch } = {}) {
  const url = sanitizeHttpUrl(endpoint)
  if (!url) {
    throw new ChannelSendError('飞书机器人 Webhook 地址无效或未配置', 'NOT_CONFIGURED')
  }

  const bodyPayload = buildFeishuPayload(payload, { secret })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new ChannelSendError(`飞书 HTTP ${response.status}`, 'HTTP_ERROR')
    }
    let json = null
    try {
      json = await response.json()
    } catch {
      // Some proxies return empty 200
    }
    if (json && typeof json === 'object') {
      const code = json.code ?? json.StatusCode ?? 0
      if (Number(code) !== 0) {
        const msg = typeof json.msg === 'string' ? json.msg.slice(0, 80) : `错误码 ${code}`
        throw new ChannelSendError(`飞书接口返回错误：${msg}`, 'API_ERROR')
      }
    }
  } catch (error) {
    if (error instanceof ChannelSendError) throw error
    if (controller.signal.aborted) {
      throw new ChannelSendError(`飞书请求超时（${timeoutMs}ms）`, 'TIMEOUT')
    }
    throw new ChannelSendError('飞书网络请求失败，请检查网络与机器人地址', 'NETWORK_ERROR')
  } finally {
    clearTimeout(timer)
  }
}
