import { sanitizeHttpUrl } from '../settings.mjs'
import { ChannelSendError } from './feishu.mjs'

export function buildWebhookPayload(payload) {
  return {
    source: 'agy-bark',
    event: payload.event || 'manual',
    eventLabel: payload.eventLabel || payload.subtitle || '',
    workspace: payload.workspace || payload.title || 'Antigravity',
    title: payload.title || 'Antigravity',
    subtitle: payload.subtitle || '',
    body: payload.body || '',
    level: payload.level || 'active',
    group: payload.group || 'Antigravity',
    conversationId: payload.conversationId || '',
    timestamp: new Date().toISOString(),
  }
}

export async function sendWebhook(endpoint, payload, { secret = '', timeoutMs = 5000, fetchImpl = fetch } = {}) {
  const url = sanitizeHttpUrl(endpoint)
  if (!url) {
    throw new ChannelSendError('Webhook 地址无效或未配置', 'NOT_CONFIGURED')
  }

  const headers = { 'content-type': 'application/json; charset=utf-8' }
  if (secret && secret.trim().length > 0) {
    headers.authorization = `Bearer ${secret.trim()}`
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildWebhookPayload(payload)),
      signal: controller.signal,
    })
    void response.body?.cancel?.().catch(() => {})
    if (!response.ok) {
      throw new ChannelSendError(`Webhook HTTP ${response.status}`, 'HTTP_ERROR')
    }
  } catch (error) {
    if (error instanceof ChannelSendError) throw error
    if (controller.signal.aborted) {
      throw new ChannelSendError(`Webhook 请求超时（${timeoutMs}ms）`, 'TIMEOUT')
    }
    throw new ChannelSendError('Webhook 网络请求失败，请检查网络与接口地址', 'NETWORK_ERROR')
  } finally {
    clearTimeout(timer)
  }
}
