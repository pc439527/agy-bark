#!/usr/bin/env node
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { claimDedupKey } from './dedup.mjs'
import {
  composeBody,
  dedupKeyOfHookPayload,
  hookPassThroughOutput,
  intentOfHookPayload,
  workspaceTitleOf,
} from './hook-logic.mjs'
import { getEventMeta, isInQuietHours, loadSettings, resolveDataDir, resolveLanguage } from './settings.mjs'
import { extractLastAssistantText } from './transcript.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim()
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function main() {
  const payload = readStdinJson()
  const out = hookPassThroughOutput(payload?.hookEventName)

  try {
    if (payload) {
      const dataDir = resolveDataDir()
      const settings = loadSettings(dataDir)

      if (settings.enabled && settings.barkUrl.length > 0) {
        const lang = resolveLanguage(settings.language)
        const intent = intentOfHookPayload(payload, lang)
        if (intent && settings.events[intent.flag]) {
          const meta = getEventMeta(lang)[intent.flag]
          const quietBlocked =
            isInQuietHours(settings.quietHours) &&
            !(settings.quietHours.allowUrgent && meta.level === 'timeSensitive')
          if (!quietBlocked) {
            const dedupKey = dedupKeyOfHookPayload(payload, intent)
            if (claimDedupKey(dedupKey, { dataDir })) {
              const assistantText =
                intent.includeTranscript && settings.includeAssistantText
                  ? extractLastAssistantText(payload.transcriptPath)
                  : ''
              const workspace = workspaceTitleOf(payload)
              const barkPayload = {
                title: workspace,
                subtitle: intent.headline,
                workspace,
                lang,
                body: composeBody(intent, settings, assistantText),
                detail: intent.detail || '',
                assistantText: intent.includeTranscript ? assistantText.slice(0, 2000) : '',
                userInput: typeof payload.lastUserInput === 'string' ? payload.lastUserInput.slice(0, 400) : '',
                eventLabel: meta.label,
                group: settings.group,
                level: meta.level,
                sound: settings.sound || undefined,
                event: intent.flag,
              }

              // Spawn detached worker so network latency/timeout never stalls the sync hook.
              // Bark URL is NOT passed via argv or env — the worker reads it from settings.json.
              const senderPath = path.join(__dirname, 'hook-sender.mjs')
              const child = spawn(process.execPath, [senderPath], {
                detached: true,
                stdio: 'ignore',
                env: {
                  ...process.env,
                  PLUGIN_DATA: dataDir,
                  AGY_BARK_PAYLOAD: JSON.stringify(barkPayload),
                },
              })
              child.unref()
            }
          }
        }
      }
    }
  } catch {
    // Never break the agent execution loop on notification errors
  }

  process.stdout.write(`${JSON.stringify(out)}\n`)
}

main()
