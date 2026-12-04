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
import {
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
