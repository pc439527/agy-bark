import { truncateGracefully } from '../formatter.mjs'
import { isChannelConfigured, isInQuietHours } from '../settings.mjs'
import { BarkSendError, sendBark } from './bark.mjs'
import { ChannelSendError, sendFeishu } from './feishu.mjs'
import { sendMacosNotification } from './macos.mjs'
import { sendWebhook } from './webhook.mjs'
import { sendWecom } from './wecom.mjs'

export function selectTargetChannels(
  settings,
  {
    eventFlag = '',
    eventLevel = 'active',
    channelIds = null,
    bypassFilters = false,
    now = new Date(),
  } = {},
) {
  const all = Array.isArray(settings?.channels) ? settings.channels : []
  const allowedSet = Array.isArray(channelIds) && channelIds.length > 0 ? new Set(channelIds) : null
  const inQuiet = !bypassFilters && isInQuietHours(settings?.quietHours, now)

  return all.filter((ch) => {
    if (!isChannelConfigured(ch)) return false
    if (allowedSet && !allowedSet.has(ch.id)) return false
    if (!bypassFilters && !ch.enabled) return false
    if (bypassFilters && !allowedSet && !ch.enabled) return false

    if (!bypassFilters && eventFlag) {
      const eventEnabled = ch.events && typeof ch.events === 'object'
        ? Boolean(ch.events[eventFlag])
        : Boolean(settings?.events?.[eventFlag])
      if (!eventEnabled) return false
    }

    if (inQuiet && ch.respectQuietHours !== false) {
      const effectiveLevel = ch.levelOverride || eventLevel || 'active'
      const allowUrgent = Boolean(settings?.quietHours?.allowUrgent)
      const isUrgent = effectiveLevel === 'timeSensitive' || effectiveLevel === 'critical'
      if (!(allowUrgent && isUrgent)) return false
    }

    return true
  })
}

export function adaptPayloadForChannel(channel, basePayload, settings) {
  const globalLimit = settings?.maxBodyChars || 160
  const maxChars = channel.maxBodyChars || globalLimit
  const rawBody = String(basePayload.body || '')
  const body = rawBody.length > maxChars ? truncateGracefully(rawBody, maxChars) : rawBody

  return {
    ...basePayload,
    body,
    group: channel.group || basePayload.group || settings?.group || 'Antigravity',
    level: channel.levelOverride || basePayload.level || 'active',
    sound: channel.sound || basePayload.sound || settings?.sound || '',
    icon: channel.icon || basePayload.icon || '',
    call: Boolean(channel.call || basePayload.call),
  }
}

export async function sendToSingleChannel(
  channel,
  payload,
  { timeoutMs = 5000, fetchImpl = fetch, platform = process.platform, execFileImpl } = {},
) {
  const startedAt = Date.now()
  try {
    if (channel.type === 'bark') {
      await sendBark(channel.url, payload, { timeoutMs, fetchImpl })
    } else if (channel.type === 'feishu') {
      await sendFeishu(channel.url, payload, { secret: channel.secret, timeoutMs, fetchImpl })
    } else if (channel.type === 'wecom') {
      await sendWecom(channel.url, payload, { timeoutMs, fetchImpl })
    } else if (channel.type === 'webhook') {
      await sendWebhook(channel.url, payload, { secret: channel.secret, timeoutMs, fetchImpl })
    } else if (channel.type === 'macos') {
      await sendMacosNotification(payload, { timeoutMs, platform, execFileImpl })
    } else {
      throw new ChannelSendError(`不支持的通道类型: ${channel.type}`, 'UNSUPPORTED_TYPE')
    }
    const latencyMs = Date.now() - startedAt
    return {
      channelId: channel.id,
      channelName: channel.name,
      type: channel.type,
      ok: true,
      latencyMs,
      message: `送达成功 (${latencyMs}ms)`,
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const message =
      error instanceof BarkSendError || error instanceof ChannelSendError
        ? error.message
        : '推送失败'
    return {
      channelId: channel.id,
      channelName: channel.name,
      type: channel.type,
      ok: false,
      latencyMs,
      message,
    }
  }
}

/**
 * Concurrently dispatch a notification payload to all matching channels.
 */
export async function dispatchToChannels(
  settings,
  basePayload,
  {
    eventFlag = basePayload?.event || '',
    eventLevel = basePayload?.level || 'active',
    channelIds = null,
    bypassFilters = false,
    timeoutMs = 5000,
    fetchImpl = fetch,
    platform = process.platform,
    execFileImpl,
    now = new Date(),
  } = {},
) {
  const targets = selectTargetChannels(settings, {
    eventFlag,
    eventLevel,
    channelIds,
    bypassFilters,
    now,
  })

  if (targets.length === 0) {
    return {
      ok: false,
      anyOk: false,
      allOk: false,
      sentCount: 0,
      successCount: 0,
      failCount: 0,
      latencyMs: 0,
      deliveries: [],
      channelSummary: '无可用通道',
      message: '未匹配到已启用的推送通道',
    }
  }

  const startedAt = Date.now()
  const deliveries = await Promise.all(
    targets.map((ch) => {
      const adapted = adaptPayloadForChannel(ch, basePayload, settings)
      return sendToSingleChannel(ch, adapted, { timeoutMs, fetchImpl, platform, execFileImpl })
    }),
  )
  const latencyMs = Date.now() - startedAt

  const successCount = deliveries.filter((d) => d.ok).length
  const failCount = deliveries.length - successCount
  const anyOk = successCount > 0
  const allOk = failCount === 0

  let channelSummary
  if (deliveries.length === 1) {
    channelSummary = deliveries[0].channelName
  } else {
    channelSummary = `${successCount}/${deliveries.length} 通道送达`
  }

  let message
  if (deliveries.length === 1) {
    message = deliveries[0].message
  } else if (allOk) {
    message = `${successCount}/${deliveries.length} 通道全部送达 (${latencyMs}ms)`
  } else if (anyOk) {
    const failedNames = deliveries.filter((d) => !d.ok).map((d) => d.channelName).join('、')
    message = `${successCount}/${deliveries.length} 送达，失败：${failedNames}`
  } else {
    message = deliveries[0]?.message || '全部通道推送失败'
  }

  return {
    ok: anyOk,
    anyOk,
    allOk,
    sentCount: deliveries.length,
    successCount,
    failCount,
    latencyMs,
    deliveries,
    channelSummary,
    message,
  }
}
