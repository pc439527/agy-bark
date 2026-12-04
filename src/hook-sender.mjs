#!/usr/bin/env node
import { BarkSendError, sendBark } from './bark-client.mjs'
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
  if (!settings.enabled || !settings.barkUrl) return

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

  const startedAt = Date.now()
  try {
    await sendBark(settings.barkUrl, {
      title: payload.title,
      subtitle: payload.subtitle,
      body: finalBody,
      group: payload.group,
      level: payload.level,
      sound: payload.sound,
    })
    const latencyMs = Date.now() - startedAt
    const msg = usedAi ? `送达成功 · AI 摘要 (${latencyMs}ms)` : `送达成功 (${latencyMs}ms)`
    recordPushStatus(
      {
        ok: true,
        event: payload.event || 'hook',
        title: payload.title,
        message: msg,
      },
      dataDir,
    )
    appendHistoryEntry(
      {
        ok: true,
        event: payload.event || 'hook',
        workspace: payload.workspace || payload.title,
        title: payload.subtitle ? `${payload.title} · ${payload.subtitle}` : payload.title,
        body: finalBody,
        level: payload.level,
        group: payload.group,
        latencyMs,
        message: usedAi ? '送达成功 · AI 摘要' : '送达成功',
      },
      dataDir,
    )
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    const message = error instanceof BarkSendError ? error.message : '推送失败'
    recordPushStatus(
      {
        ok: false,
        event: payload.event || 'hook',
        title: payload.title,
        message,
      },
      dataDir,
    )
    appendHistoryEntry(
      {
        ok: false,
        event: payload.event || 'hook',
        workspace: payload.workspace || payload.title,
        title: payload.subtitle ? `${payload.title} · ${payload.subtitle}` : payload.title,
        body: finalBody,
        level: payload.level,
        group: payload.group,
        latencyMs,
        message,
      },
      dataDir,
    )
  }
}

void main()
