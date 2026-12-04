#!/usr/bin/env node
import { BarkSendError, sendBark } from './bark-client.mjs'
import { appendHistoryEntry } from './history.mjs'
import { loadSettings, recordPushStatus, resolveDataDir } from './settings.mjs'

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

  const startedAt = Date.now()
  try {
    await sendBark(settings.barkUrl, {
      title: payload.title,
      body: payload.body,
      group: payload.group,
      level: payload.level,
      sound: payload.sound,
    })
    const latencyMs = Date.now() - startedAt
    recordPushStatus(
      {
        ok: true,
        event: payload.event || 'hook',
        title: payload.title,
        message: `推送成功 (${latencyMs}ms)`,
      },
      dataDir,
    )
    appendHistoryEntry(
      {
        ok: true,
        event: payload.event || 'hook',
        workspace: payload.workspace || payload.title,
        title: payload.title,
        body: payload.body,
        level: payload.level,
        group: payload.group,
        latencyMs,
        message: '送达成功',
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
        title: payload.title,
        body: payload.body,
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
