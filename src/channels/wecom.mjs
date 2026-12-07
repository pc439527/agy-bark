import { sanitizeHttpUrl } from '../settings.mjs'
import { ChannelSendError } from './feishu.mjs'

function colorTagOf(event, level) {
  if (event === 'error' || event === 'blocked' || level === 'critical') return 'warning'
  if (event === 'completed') return 'info'
  return 'comment'
}

export function buildWecomPayload(payload) {
  const color = colorTagOf(payload.event, payload.level)
  const titleLine = payload.subtitle
    ? `**${payload.title || 'Antigravity'}** <font color="${color}">${payload.subtitle}</font>`
    : `**${payload.title || 'Antigravity'}**`
  const content = `${titleLine}\n${String(payload.body || '').trim()}`.slice(0, 3800)

  return {
    msgtype: 'markdown',
    markdown: { content },
  }
}

export async function sendWecom(endpoint, payload, { timeoutMs = 5000, fetchImpl = fetch } = {}) {
  const url = sanitizeHttpUrl(endpoint)
  if (!url) {
    throw new ChannelSendError('企业微信机器人 Webhook 地址无效或未配置', 'NOT_CONFIGURED')
  }

  const bodyPayload = buildWecomPayload(payload)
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
      throw new ChannelSendError(`企业微信 HTTP ${response.status}`, 'HTTP_ERROR')
    }
    let json = null
    try {
      json = await response.json()
    } catch {
      // ignore non-json 200
    }
    if (json && typeof json === 'object' && Number(json.errcode || 0) !== 0) {
      const msg = typeof json.errmsg === 'string' ? json.errmsg.slice(0, 80) : `errcode ${json.errcode}`
      throw new ChannelSendError(`企业微信返回错误：${msg}`, 'API_ERROR')
    }
  } catch (error) {
    if (error instanceof ChannelSendError) throw error
    if (controller.signal.aborted) {
      throw new ChannelSendError(`企业微信请求超时（${timeoutMs}ms）`, 'TIMEOUT')
    }
    throw new ChannelSendError('企业微信网络请求失败，请检查网络与机器人地址', 'NETWORK_ERROR')
  } finally {
    clearTimeout(timer)
  }
}
