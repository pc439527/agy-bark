#!/usr/bin/env node
import { dispatchToChannels } from './channels/dispatcher.mjs'
import { appendHistoryEntry } from './history.mjs'
import { loadSettings, recordPushStatus, resolveDataDir } from './settings.mjs'
import { summarizeForNotification } from './summarizer.mjs'

async function main() {
  const rawPayload = process.env.AGY_BARK_PAYLOAD
  if (!rawPayload) return

  let payload
  try {
    payload = JSON.parse(rawPayload)
  } catch {
    return
  }

  const dataDir = resolveDataDir()
  const settings = loadSettings(dataDir)
  if (!settings.enabled) return

  let finalBody = payload.body
  let usedAi = false
  if (settings.aiSummary?.enabled && (payload.assistantText || payload.detail)) {
    const summary = await summarizeForNotification(
      {
        eventLabel: payload.eventLabel || payload.subtitle,
        workspace: payload.workspace || payload.title,
        userInput: payload.userInput,
        detail: payload.detail,
        assistantText: payload.assistantText,
      },
      settings.aiSummary,
      { maxBodyChars: settings.maxBodyChars || 160, lang: payload.lang || 'zh' },
    )
    if (summary.text) {
      finalBody = summary.text
      usedAi = summary.usedAi
    }
  }

  const dispatchResult = await dispatchToChannels(
    settings,
    {
      title: payload.title,
      subtitle: payload.subtitle,
      body: finalBody,
      event: payload.event || 'hook',
      eventLabel: payload.eventLabel || payload.subtitle,
      workspace: payload.workspace || payload.title,
      conversationId: payload.conversationId || '',
      group: payload.group,
      level: payload.level,
      sound: payload.sound,
    },
    {
      eventFlag: payload.event || '',
      eventLevel: payload.level || 'active',
      channelIds: Array.isArray(payload.channelIds) ? payload.channelIds : null,
    },
  )

  if (dispatchResult.sentCount === 0) return

  const suffix = usedAi ? ' · AI 摘要' : ''
  const statusMsg = `${dispatchResult.message}${suffix}`

  recordPushStatus(
    {
      ok: dispatchResult.ok,
      event: payload.event || 'hook',
      title: payload.title,
      message: statusMsg,
    },
    dataDir,
  )

  appendHistoryEntry(
    {
      ok: dispatchResult.ok,
      event: payload.event || 'hook',
      workspace: payload.workspace || payload.title,
      conversationId: payload.conversationId || '',
      title: payload.subtitle ? `${payload.title} · ${payload.subtitle}` : payload.title,
      body: finalBody,
      level: payload.level,
      group: payload.group,
      latencyMs: dispatchResult.latencyMs,
      message: statusMsg,
      deliveries: dispatchResult.deliveries,
      channelSummary: dispatchResult.channelSummary,
    },
    dataDir,
  )
}

void main()
