import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { BARK_ERROR_CODES, BarkSendError, sendBark } from '../src/bark-client.mjs'
import { claimDedupKey } from '../src/dedup.mjs'
import {
  composeBody,
  dedupKeyOfHookPayload,
  hookPassThroughOutput,
  intentOfHookPayload,
  workspaceTitleOf,
} from '../src/hook-logic.mjs'
import { cleanNotificationText, truncateGracefully } from '../src/formatter.mjs'
import { appendHistoryEntry, buildDashboardStats, clearHistory, loadHistory } from '../src/history.mjs'
import { summarizeForNotification } from '../src/summarizer.mjs'
import {
  isInQuietHours,
  loadSettings,
  maskBarkUrl,
  sanitizeBarkUrl,
  saveSettingsPatch,
  toPublicSnapshot,
} from '../src/settings.mjs'
import { extractLastAssistantText } from '../src/transcript.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bark-test-'))
}

test('sanitizeBarkUrl normalizes plain, self-hosted, legacy GET, and curl inputs', () => {
  assert.equal(sanitizeBarkUrl('https://api.day.app/testkey/'), 'https://api.day.app/testkey')
  assert.equal(
    sanitizeBarkUrl('https://bark.example.com/bark/testkey'),
    'https://bark.example.com/bark/testkey',
  )
  assert.equal(
    sanitizeBarkUrl('https://api.day.app/testkey/Title/Body?group=x&sound=bell'),
    'https://api.day.app/testkey',
  )
  assert.equal(
    sanitizeBarkUrl(`curl -X GET 'https://api.day.app/testkey/Hello/World?level=active'`),
    'https://api.day.app/testkey',
  )
  assert.equal(sanitizeBarkUrl('ftp://api.day.app/testkey'), '')
  assert.equal(sanitizeBarkUrl('not a url at all'), '')
  assert.equal(sanitizeBarkUrl(''), '')
})

test('maskBarkUrl hides credential and exposes only last 4 chars', () => {
  assert.deepEqual(maskBarkUrl(''), { configured: false, masked: '' })
  assert.deepEqual(maskBarkUrl('https://api.day.app/mySecret3F82'), {
    configured: true,
    masked: '••••••••3F82',
  })
})

test('settings persistence isolates barkUrl from public snapshot', () => {
  const dir = makeTempDir()
  try {
    const saved = saveSettingsPatch(
      {
        barkUrl: `curl 'https://api.day.app/demoKey9988/t/b'`,
        group: 'MyWork',
        maxBodyChars: 500,
        events: { aborted: true },
      },
      dir,
    )
    assert.equal(saved.barkUrl, 'https://api.day.app/demoKey9988')
    assert.equal(saved.group, 'MyWork')
    assert.equal(saved.maxBodyChars, 500)
    assert.equal(saved.events.aborted, true)
    assert.equal(saved.events.completed, true)

    const reloaded = loadSettings(dir)
    assert.equal(reloaded.barkUrl, 'https://api.day.app/demoKey9988')

    const pub = toPublicSnapshot(reloaded, dir)
    assert.equal(pub.urlConfigured, true)
    assert.equal(pub.urlMasked, '••••••••9988')
    assert.equal('barkUrl' in pub.settings, false)
    assert.equal(JSON.stringify(pub).includes('demoKey9988'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('sendBark posts JSON payload and classifies errors without leaking endpoint', async () => {
  const calls = []
  await sendBark(
    'https://api.day.app/secretKey123',
    { title: 'proj', body: 'done', group: 'Antigravity', level: 'active' },
    {
      fetchImpl: async (url, init) => {
        calls.push({ url, init })
        return { ok: true, status: 200, body: { cancel: async () => {} } }
      },
    },
  )
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://api.day.app/secretKey123')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    title: 'proj',
    body: 'done',
    group: 'Antigravity',
    level: 'active',
  })

  await assert.rejects(
    () =>
      sendBark(
        'https://api.day.app/secretKey123',
        { title: 'proj', body: 'done' },
        {
          fetchImpl: async () => ({ ok: false, status: 400, body: { cancel: async () => {} } }),
        },
      ),
    (err) => {
      assert.ok(err instanceof BarkSendError)
      assert.equal(err.code, BARK_ERROR_CODES.HTTP_ERROR)
      assert.equal(err.message.includes('secretKey123'), false)
      return true
    },
  )

  await assert.rejects(
    () => sendBark('', { title: 'proj', body: 'done' }),
    (err) => err instanceof BarkSendError && err.code === BARK_ERROR_CODES.NOT_CONFIGURED,
  )
})

test('claimDedupKey deduplicates within TTL and bounds entries', () => {
  const dir = makeTempDir()
  try {
    assert.equal(claimDedupKey('conv1:Stop:1', { dataDir: dir, now: 1000 }), true)
    assert.equal(claimDedupKey('conv1:Stop:1', { dataDir: dir, now: 2000 }), false)
    assert.equal(claimDedupKey('conv1:Stop:2', { dataDir: dir, now: 3000 }), true)
    // After TTL (24h + 1ms)
    assert.equal(
      claimDedupKey('conv1:Stop:1', { dataDir: dir, now: 1000 + 24 * 60 * 60 * 1000 + 1 }),
      true,
    )
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('extractLastAssistantText returns latest PLANNER_RESPONSE content and ignores thinking', () => {
  const dir = makeTempDir()
  try {
    const transcript = path.join(dir, 'transcript.jsonl')
    const lines = [
      JSON.stringify({ type: 'PLANNER_RESPONSE', content: '第一段回复', thinking: 'secret thought' }),
      JSON.stringify({ type: 'GENERIC', content: 'tool output' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', thinking: 'only thinking, no content' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', content: '最终任务已完成！', thinking: 'thought 2' }),
    ]
    fs.writeFileSync(transcript, `${lines.join('\n')}\n`, 'utf8')
    assert.equal(extractLastAssistantText(transcript), '最终任务已完成！')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('intentOfHookPayload maps all 7 supported Antigravity events', () => {
  assert.equal(
    intentOfHookPayload({ hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL' })?.flag,
    'completed',
  )
  assert.equal(
    intentOfHookPayload({
      hookEventName: 'Stop',
      terminationReason: 'ERROR',
      error: 'network down',
    })?.detail,
    'network down',
  )
  assert.equal(
    intentOfHookPayload({ hookEventName: 'Stop', terminationReason: 'TERMINAL_CUSTOM_HOOK' })?.flag,
    'blocked',
  )
  assert.equal(
    intentOfHookPayload({ hookEventName: 'Stop', terminationReason: 'USER_CANCELED' })?.flag,
    'aborted',
  )
  assert.equal(
    intentOfHookPayload({ hookEventName: 'Stop', terminationReason: 'MAX_TOKEN_BUDGET_EXCEEDED' })
      ?.flag,
    'maxLimits',
  )

  const q = intentOfHookPayload({
    hookEventName: 'PreToolUse',
    toolCall: {
      name: 'ask_question',
      args: { questions: [{ question: '选择哪种方案？' }] },
    },
  })
  assert.equal(q?.flag, 'question')
  assert.equal(q?.detail, '选择哪种方案？')

  const plan = intentOfHookPayload({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'write_file',
      args: {
        ArtifactMetadata: { RequestFeedback: true, Summary: '架构设计方案待确认' },
      },
    },
  })
  assert.equal(plan?.flag, 'planReview')
  assert.equal(plan?.detail, '架构设计方案待确认')

  // Regular write_file without RequestFeedback should not notify
  assert.equal(
    intentOfHookPayload({
      hookEventName: 'PostToolUse',
      toolCall: { name: 'write_file', args: { Path: '/tmp/a.txt' } },
    }),
    null,
  )

  // update_steps intermediate milestone notifies, while 0-done and all-done skip
  const stepMid = intentOfHookPayload({
    hookEventName: 'PostToolUse',
    toolCall: {
      name: 'update_steps',
      args: {
        steps: [
          { title: 'Add GitHub topic', status: 'done' },
          { title: 'Implement i18n', status: 'in_progress' },
          { title: 'Push to GitHub', status: 'pending' },
        ],
      },
    },
  })
  assert.equal(stepMid?.flag, 'stepCompleted')
  assert.equal(stepMid?.headline, '📌 步骤进度 (1/3)')
  assert.equal(stepMid?.detail.includes('Add GitHub topic'), true)
  assert.equal(stepMid?.detail.includes('Implement i18n'), true)

  assert.equal(
    intentOfHookPayload({
      hookEventName: 'PostToolUse',
      toolCall: {
        name: 'update_steps',
        args: {
          steps: [
            { title: 'Step 1', status: 'done' },
            { title: 'Step 2', status: 'done' },
          ],
        },
      },
    }),
    null,
  )
})

test('composeBody truncates long bodies and workspaceTitleOf extracts directory basename', () => {
  assert.equal(workspaceTitleOf({ cwd: '/Users/kinder/Desktop/vibe code/agy-bark/' }), 'agy-bark')
  assert.equal(workspaceTitleOf({}), 'Antigravity')

  const body = composeBody(
    { flag: 'completed', headline: '✅ 任务完成', detail: '', includeTranscript: true },
    { includeAssistantText: true, maxBodyChars: 12 },
    '这是一段非常非常长的 AI 回复内容',
  )
  assert.equal(body.endsWith('…'), true)
  assert.equal(body.length, 13)
})

test('hook-entry.mjs smoke test outputs valid JSON contract and never blocks', () => {
  const dir = makeTempDir()
  try {
    const entry = path.join(ROOT, 'src', 'hook-entry.mjs')
    const stopRes = spawnSync(process.execPath, [entry], {
      input: JSON.stringify({
        conversationId: 'c1',
        hookEventName: 'Stop',
        terminationReason: 'NO_TOOL_CALL',
        cwd: '/tmp/demo',
      }),
      env: { ...process.env, PLUGIN_DATA: dir },
      encoding: 'utf8',
    })
    assert.equal(stopRes.status, 0)
    assert.deepEqual(JSON.parse(stopRes.stdout.trim()), hookPassThroughOutput('Stop'))

    const preRes = spawnSync(process.execPath, [entry], {
      input: JSON.stringify({
        conversationId: 'c1',
        hookEventName: 'PreToolUse',
        toolCall: { id: 't1', name: 'ask_question', args: { questions: [{ question: 'Hi?' }] } },
      }),
      env: { ...process.env, PLUGIN_DATA: dir },
      encoding: 'utf8',
    })
    assert.equal(preRes.status, 0)
    assert.deepEqual(JSON.parse(preRes.stdout.trim()), hookPassThroughOutput('PreToolUse'))
    assert.ok(dedupKeyOfHookPayload({ conversationId: 'c1', hookEventName: 'Stop' }, { flag: 'completed' }))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('isInQuietHours handles overnight and daytime windows', () => {
  const overnight = { enabled: true, start: '23:00', end: '08:00', allowUrgent: true }
  assert.equal(isInQuietHours(overnight, new Date(2026, 11, 4, 23, 30)), true)
  assert.equal(isInQuietHours(overnight, new Date(2026, 11, 4, 7, 59)), true)
  assert.equal(isInQuietHours(overnight, new Date(2026, 11, 4, 12, 0)), false)

  const daytime = { enabled: true, start: '12:00', end: '14:00', allowUrgent: false }
  assert.equal(isInQuietHours(daytime, new Date(2026, 11, 4, 13, 0)), true)
  assert.equal(isInQuietHours(daytime, new Date(2026, 11, 4, 15, 0)), false)

  assert.equal(isInQuietHours({ enabled: false, start: '00:00', end: '23:59' }, new Date(2026, 11, 4, 12, 0)), false)
})

test('history persistence and dashboard analytics compute KPIs, heatmaps, and distributions', () => {
  const dir = makeTempDir()
  try {
    const now = Date.now()
    appendHistoryEntry(
      { ok: true, event: 'completed', workspace: 'agy-bark', title: 'agy-bark', body: 'done', latencyMs: 120, timestamp: new Date(now - 60000).toISOString() },
      dir,
    )
    appendHistoryEntry(
      { ok: false, event: 'error', workspace: 'it-monitor', title: 'it-monitor', body: 'boom', latencyMs: 300, timestamp: new Date(now - 30000).toISOString() },
      dir,
    )
    appendHistoryEntry(
      { ok: true, event: 'completed', workspace: 'agy-bark', title: 'agy-bark', body: 'ok', latencyMs: 80, timestamp: new Date(now - 10000).toISOString() },
      dir,
    )

    const all = loadHistory(dir)
    assert.equal(all.length, 3)

    const stats = buildDashboardStats(all, { range: 'today', status: 'all', now })
    assert.equal(stats.kpi.total, 3)
    assert.equal(stats.kpi.successCount, 2)
    assert.equal(stats.kpi.failCount, 1)
    assert.equal(stats.kpi.streak, 1)
    assert.equal(stats.kpi.avgLatencyMs, 167)
    assert.equal(stats.heatmap.all.length, 48)
    assert.equal(stats.eventTimelines.length, 2)
    assert.equal(stats.workspaceDistribution[0].key, 'agy-bark')
    assert.equal(stats.workspaceDistribution[0].count, 2)

    clearHistory(dir)
    assert.equal(loadHistory(dir).length, 0)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('cleanNotificationText strips markdown, file links, and code blocks', () => {
  const raw = [
    '### 本次升级内容',
    '1. **原生单色图标**：[logo.svg](file:///Users/kinder/Desktop/agy-bark/assets/logo.svg) 已改为 `#8E9299`。',
    '```js',
    'console.log(1)',
    '```',
  ].join('\n')
  const cleaned = cleanNotificationText(raw)
  assert.equal(cleaned.includes('###'), false)
  assert.equal(cleaned.includes('**'), false)
  assert.equal(cleaned.includes('file://'), false)
  assert.equal(cleaned.includes('`'), false)
  assert.equal(cleaned.includes('logo.svg'), true)
  assert.equal(cleaned.includes('[代码片段]'), true)
  assert.equal(truncateGracefully('第一句完成。第二句非常非常长会被截断掉', 10), '第一句完成。')
})

test('summarizeForNotification uses AI when configured and falls back cleanly on error', async () => {
  const okRes = await summarizeForNotification(
    {
      eventLabel: '任务完成',
      workspace: 'agy-bark',
      userInput: '优化通知',
      assistantText: '### 完成了\n- 修改了 [a.js](file:///tmp/a.js)',
    },
    { enabled: true, baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', model: 'fast-mini' },
    {
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '已完成通知排版与 AI 摘要优化，可直接体验。' } }],
        }),
      }),
    },
  )
  assert.equal(okRes.usedAi, true)
  assert.equal(okRes.text, '已完成通知排版与 AI 摘要优化，可直接体验。')

  const fallbackRes = await summarizeForNotification(
    {
      eventLabel: '任务完成',
      workspace: 'agy-bark',
      assistantText: '### 完成了\n修改了 [a.js](file:///tmp/a.js)',
    },
    { enabled: true, baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test', model: 'fast-mini' },
    {
      fetchImpl: async () => ({ ok: false, status: 503 }),
    },
  )
  assert.equal(fallbackRes.usedAi, false)
  assert.equal(fallbackRes.text.includes('file://'), false)
  assert.equal(fallbackRes.text.includes('a.js'), true)
})
