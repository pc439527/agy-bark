#!/usr/bin/env node
import { BarkSendError, sendBark } from './bark-client.mjs'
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

  try {
    await sendBark(settings.barkUrl, {
      title: payload.title,
      body: payload.body,
      group: payload.group,
      level: payload.level,
      sound: payload.sound,
    })
    recordPushStatus(
      {
        ok: true,
        event: payload.event || 'hook',
        title: payload.title,
        message: '推送成功',
      },
      dataDir,
    )
  } catch (error) {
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
  }
}

void main()
