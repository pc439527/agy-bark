import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { dispatchToChannels } from '../src/channels/dispatcher.mjs'
import { buildFeishuPayload, computeFeishuSign, sendFeishu } from '../src/channels/feishu.mjs'
import { sendMacosNotification } from '../src/channels/macos.mjs'
import { sendWebhook } from '../src/channels/webhook.mjs'
import { buildWecomPayload, sendWecom } from '../src/channels/wecom.mjs'
import { appendHistoryEntry, buildDashboardStats, loadHistory } from '../src/history.mjs'
import {
  evaluateSessionPolicy,
  listPublicSessions,
  loadSessionsMap,
  recordSessionActivity,
  setSessionTracking,
} from '../src/sessions.mjs'
import {
  deleteChannel,
  loadSettings,
  saveSettingsPatch,
  settingsFilePath,
  toPublicSnapshot,
  upsertChannel,
} from '../src/settings.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agy-bark-v050-'))
}

test('v0.4.0 legacy settings auto-migrate barkUrl into channels[] and isolate secrets', () => {
  const dir = makeTempDir()
  try {
    fs.writeFileSync(
      settingsFilePath(dir),
      JSON.stringify({
        enabled: true,
        barkUrl: 'https://api.day.app/legacyKey8899',
        group: 'Legacy',
      }),
    )

    const loaded = loadSettings(dir)
    assert.equal(loaded.schemaVersion, 2)
    assert.equal(loaded.channels.length, 1)
    assert.equal(loaded.channels[0].id, 'ch_default')
    assert.equal(loaded.channels[0].type, 'bark')
    assert.equal(loaded.channels[0].url, 'https://api.day.app/legacyKey8899')
    assert.equal(loaded.barkUrl, 'https://api.day.app/legacyKey8899')

    const snap = toPublicSnapshot(loaded, dir)
    assert.equal(snap.hasAnyChannel, true)
    assert.equal(snap.enabledChannelCount, 1)
    assert.equal(snap.channels[0].urlMasked, '••••••••8899')
    assert.equal(JSON.stringify(snap).includes('legacyKey8899'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('upsertChannel supports Apple Watch preset, preserves secrets on edit, and preserves WeCom query string', () => {
  const dir = makeTempDir()
  try {
    const watch = upsertChannel(
      {
        name: '我的 Apple Watch',
        type: 'bark',
        preset: 'apple_watch',
        url: 'https://api.day.app/watchKey1122',
      },
      dir,
    )
    assert.equal(watch.channel.maxBodyChars, 60)
    assert.equal(watch.channel.levelOverride, 'timeSensitive')
    assert.equal(watch.channel.events.stepCompleted, false)
    assert.equal(watch.channel.events.completed, true)

    // Edit name without passing url -> must preserve original secret URL
    const edited = upsertChannel(
      {
        id: watch.channel.id,
        name: 'Apple Watch Ultra',
      },
      dir,
    )
    assert.equal(edited.channel.name, 'Apple Watch Ultra')
    assert.equal(edited.channel.url, 'https://api.day.app/watchKey1122')

    // WeCom preserves ?key=... query param
    const wecom = upsertChannel(
      {
        name: '研发企微群',
        type: 'wecom',
        preset: 'wecom',
        url: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123-secret-7890',
      },
      dir,
    )
    assert.equal(
      wecom.channel.url,
      'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123-secret-7890',
    )

    // macOS needs no URL
    const mac = upsertChannel({ name: '本机 macOS', type: 'macos', preset: 'macos' }, dir)
    assert.equal(mac.channel.url, '')

    const snap = toPublicSnapshot(loadSettings(dir), dir)
    assert.equal(snap.channels.length, 3)
    assert.equal(snap.enabledChannelCount, 3)
    assert.equal(JSON.stringify(snap).includes('abc123-secret-7890'), false)
    assert.equal(JSON.stringify(snap).includes('watchKey1122'), false)

    deleteChannel(wecom.channel.id, dir)
    assert.equal(loadSettings(dir).channels.length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Feishu, WeCom, Webhook, and macOS channel adapters format payloads and handle errors safely', async () => {
  // Feishu signing & card
  const ts = 1700000000
  const sig = computeFeishuSign(ts, 'my-secret')
  assert.ok(sig.length > 20)
  const feishuCard = buildFeishuPayload(
    { title: 'agy-bark', subtitle: '✅ 完成', body: '全部测试通过', event: 'completed' },
    { secret: 'my-secret', timestampSec: ts },
  )
  assert.equal(feishuCard.msg_type, 'interactive')
  assert.equal(feishuCard.card.header.template, 'green')
  assert.equal(feishuCard.sign, sig)

  await assert.rejects(
    () =>
      sendFeishu(
        'https://open.feishu.cn/open-apis/bot/v2/hook/secret-hook-id',
        { title: 't', body: 'b' },
        {
          fetchImpl: async () =>
            new Response(JSON.stringify({ code: 19021, msg: 'sign match fail' }), { status: 200 }),
        },
      ),
    (err) => !err.message.includes('secret-hook-id') && err.message.includes('sign match fail'),
  )

  // WeCom markdown
  const wecomBody = buildWecomPayload({
    title: 'agy-bark',
    subtitle: '❌ 失败',
    body: '单元测试失败',
    event: 'error',
  })
  assert.equal(wecomBody.msgtype, 'markdown')
  assert.ok(wecomBody.markdown.content.includes('warning'))

  let capturedWecom = null
  await sendWecom(
    'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k123',
    { title: 'agy-bark', body: 'ok' },
    {
      fetchImpl: async (url, init) => {
        capturedWecom = { url, body: JSON.parse(init.body) }
        return new Response(JSON.stringify({ errcode: 0, errmsg: 'ok' }), { status: 200 })
      },
    },
  )
  assert.equal(capturedWecom.url, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k123')

  // Generic webhook bearer secret
  let capturedHeaders = null
  await sendWebhook(
    'https://hooks.example.com/notify',
    { title: 'agy-bark', body: 'hello', event: 'completed', conversationId: 'conv-1' },
    {
      secret: 'tok_xyz',
      fetchImpl: async (_url, init) => {
        capturedHeaders = init.headers
        return new Response('ok', { status: 200 })
      },
    },
  )
  assert.equal(capturedHeaders.authorization, 'Bearer tok_xyz')

  // macOS safe argv (no AppleScript interpolation)
  let capturedOsascript = null
  await sendMacosNotification(
    { title: 'agy "bark"', subtitle: 'done', body: 'hello "world" \\ test', sound: 'Glass' },
    {
      platform: 'darwin',
      execFileImpl: async (cmd, args) => {
        capturedOsascript = { cmd, args }
      },
    },
  )
  assert.equal(capturedOsascript.cmd, 'osascript')
  assert.ok(capturedOsascript.args.includes('--'))
  assert.ok(capturedOsascript.args.includes('hello "world" \\ test'))
  assert.ok(capturedOsascript.args.includes('Glass'))

  await assert.rejects(
    () => sendMacosNotification({ title: 't', body: 'b' }, { platform: 'linux' }),
    /仅支持在 macOS/,
  )
})

test('dispatchToChannels sends concurrently, isolates failures, truncates Apple Watch body, and honors channel event & quiet overrides', async () => {
  const dir = makeTempDir()
  try {
    const iphone = upsertChannel(
      {
        name: 'iPhone',
        type: 'bark',
        preset: 'iphone',
        url: 'https://api.day.app/iphoneKey1',
      },
      dir,
    ).channel
    const watch = upsertChannel(
      {
        name: 'Apple Watch',
        type: 'bark',
        preset: 'apple_watch',
        url: 'https://api.day.app/watchKey2',
        respectQuietHours: false,
      },
      dir,
    ).channel
    upsertChannel(
      {
        name: 'Broken Feishu',
        type: 'feishu',
        preset: 'feishu',
        url: 'https://open.feishu.cn/open-apis/bot/v2/hook/broken',
      },
      dir,
    )
    upsertChannel({ name: 'macOS', type: 'macos', preset: 'macos' }, dir)

    const settings = saveSettingsPatch(
      {
        quietHours: { enabled: true, start: '22:00', end: '08:00', allowUrgent: false },
      },
      dir,
    )

    const seenBarkBodies = {}
    const fetchImpl = async (url, init) => {
      if (url.includes('feishu')) return new Response('err', { status: 500 })
      seenBarkBodies[url] = JSON.parse(init.body)
      return new Response(JSON.stringify({ code: 200 }), { status: 200 })
    }

    const longBody = '这是一段很长的任务完成总结内容，'.repeat(10)
    // Daytime (14:00): all 4 channels fire; Feishu fails, other 3 succeed
    const res = await dispatchToChannels(
      settings,
      { title: 'agy-bark', subtitle: '✅ 完成', body: longBody, event: 'completed', level: 'active' },
      {
        eventFlag: 'completed',
        eventLevel: 'active',
        now: new Date(2026, 5, 1, 14, 0),
        fetchImpl,
        platform: 'darwin',
        execFileImpl: async () => {},
      },
    )

    assert.equal(res.sentCount, 4)
    assert.equal(res.successCount, 3)
    assert.equal(res.failCount, 1)
    assert.equal(res.ok, true)
    assert.equal(res.allOk, false)
    assert.ok(seenBarkBodies['https://api.day.app/watchKey2'].body.length <= 61)
    assert.ok(seenBarkBodies['https://api.day.app/watchKey2'].body.endsWith('…'))
    assert.equal(seenBarkBodies['https://api.day.app/watchKey2'].level, 'timeSensitive')
    assert.ok(seenBarkBodies['https://api.day.app/iphoneKey1'].body.length > 60)

    // stepCompleted event: Apple Watch preset disables stepCompleted, so Watch is skipped
    const stepRes = await dispatchToChannels(
      settings,
      { title: 'agy-bark', subtitle: '📌 进度', body: 'Step 1 done', event: 'stepCompleted', level: 'active' },
      {
        eventFlag: 'stepCompleted',
        eventLevel: 'active',
        now: new Date(2026, 5, 1, 14, 0),
        fetchImpl,
        platform: 'darwin',
        execFileImpl: async () => {},
      },
    )
    assert.equal(stepRes.deliveries.some((d) => d.channelId === watch.id), false)
    assert.equal(stepRes.deliveries.some((d) => d.channelId === iphone.id), true)

    // Quiet hours (23:30): only Apple Watch (respectQuietHours=false) fires
    const nightRes = await dispatchToChannels(
      settings,
      { title: 'agy-bark', subtitle: '✅ 完成', body: 'Night run', event: 'completed', level: 'active' },
      {
        eventFlag: 'completed',
        eventLevel: 'active',
        now: new Date(2026, 5, 1, 23, 30),
        fetchImpl,
        platform: 'darwin',
        execFileImpl: async () => {},
      },
    )
    assert.equal(nightRes.sentCount, 1)
    assert.equal(nightRes.deliveries[0].channelId, watch.id)

    // History records channel deliveries and computes channelDistribution
    appendHistoryEntry(
      {
        ok: res.ok,
        event: 'completed',
        workspace: 'agy-bark',
        title: 'agy-bark',
        body: 'done',
        latencyMs: res.latencyMs,
        deliveries: res.deliveries,
        channelSummary: res.channelSummary,
      },
      dir,
    )
    const stats = buildDashboardStats(loadHistory(dir), { range: 'all' })
    assert.equal(stats.channelDistribution.length, 4)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('session tracking policy handles defaultNewConversation, explicit overrides, turn duration, and long-task/urgent fallbacks', () => {
  const dir = makeTempDir()
  try {
    const t0 = Date.parse('2026-12-07T10:00:00Z')
    recordSessionActivity(
      { conversationId: 'c1', workspace: 'proj-a', lastUserInput: 'Refactor API', hookEventName: 'SessionStart', nowMs: t0 },
      dir,
    )
    recordSessionActivity(
      { conversationId: 'c1', workspace: 'proj-a', lastUserInput: 'Refactor API', hookEventName: 'PreInvocation', nowMs: t0 + 1000 },
      dir,
    )
    // Second PreInvocation in same turn must NOT reset turnStartedAt
    recordSessionActivity(
      { conversationId: 'c1', workspace: 'proj-a', lastUserInput: 'Refactor API', hookEventName: 'PreInvocation', nowMs: t0 + 50000 },
      dir,
    )
    const stopped = recordSessionActivity(
      { conversationId: 'c1', workspace: 'proj-a', lastUserInput: 'Refactor API', hookEventName: 'Stop', nowMs: t0 + 76000 },
      dir,
    )
    assert.equal(stopped.turnDurationSec, 75)

    const silentSettings = saveSettingsPatch(
      {
        tracking: {
          defaultNewConversation: false,
          longTaskFallback: { enabled: true, minDurationSec: 60, allowUrgent: true },
        },
      },
      dir,
    )

    // Default silent + short task -> blocked
    assert.equal(
      evaluateSessionPolicy(stopped.session, silentSettings, {
        eventFlag: 'completed',
        eventLevel: 'active',
        turnDurationSec: 12,
      }).shouldNotify,
      false,
    )

    // Default silent + long task (>= 60s) -> fallback allowed
    const longRes = evaluateSessionPolicy(stopped.session, silentSettings, {
      eventFlag: 'completed',
      eventLevel: 'active',
      turnDurationSec: 75,
    })
    assert.equal(longRes.shouldNotify, true)
    assert.equal(longRes.reason, 'fallback_long_task')

    // Default silent + urgent question -> fallback allowed
    const urgentRes = evaluateSessionPolicy(stopped.session, silentSettings, {
      eventFlag: 'question',
      eventLevel: 'timeSensitive',
      turnDurationSec: 3,
    })
    assert.equal(urgentRes.shouldNotify, true)
    assert.equal(urgentRes.reason, 'fallback_urgent')

    // Explicit override 'on' with specific channelIds
    const pinnedOn = setSessionTracking({ conversationId: 'c1', override: 'on', channelIds: ['ch_watch'] }, dir)
    const onRes = evaluateSessionPolicy(pinnedOn, silentSettings, {
      eventFlag: 'completed',
      eventLevel: 'active',
      turnDurationSec: 2,
    })
    assert.equal(onRes.shouldNotify, true)
    assert.deepEqual(onRes.channelIds, ['ch_watch'])

    // Explicit override 'off' mutes even urgent & long tasks
    const pinnedOff = setSessionTracking({ conversationId: 'c1', override: 'off' }, dir)
    const offRes = evaluateSessionPolicy(pinnedOff, silentSettings, {
      eventFlag: 'error',
      eventLevel: 'timeSensitive',
      turnDurationSec: 300,
    })
    assert.equal(offRes.shouldNotify, false)
    assert.equal(offRes.reason, 'session_override_off')

    const pub = listPublicSessions(dir, silentSettings)
    assert.equal(pub.length, 1)
    assert.equal(pub[0].effectiveEnabled, false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('hook-entry.mjs handles SessionStart, PreInvocation, and Stop cleanly and persists active session', () => {
  const dir = makeTempDir()
  try {
    const runHook = (payload) =>
      spawnSync(process.execPath, [path.join(ROOT, 'src', 'hook-entry.mjs')], {
        input: JSON.stringify(payload),
        env: { ...process.env, PLUGIN_DATA: dir },
        encoding: 'utf8',
      })

    const r1 = runHook({
      hookEventName: 'SessionStart',
      conversationId: 'conv-e2e-1',
      cwd: '/Users/demo/my-app',
    })
    assert.equal(r1.status, 0)
    assert.deepEqual(JSON.parse(r1.stdout), {})

    const r2 = runHook({
      hookEventName: 'PreInvocation',
      conversationId: 'conv-e2e-1',
      cwd: '/Users/demo/my-app',
      lastUserInput: 'Build multi-channel push',
    })
    assert.equal(r2.status, 0)
    assert.deepEqual(JSON.parse(r2.stdout), {})

    const r3 = runHook({
      hookEventName: 'Stop',
      conversationId: 'conv-e2e-1',
      cwd: '/Users/demo/my-app',
      terminationReason: 'NO_TOOL_CALL',
    })
    assert.equal(r3.status, 0)
    assert.deepEqual(JSON.parse(r3.stdout), { decision: 'allow' })

    const sessions = loadSessionsMap(dir)
    assert.ok(sessions['conv-e2e-1'])
    assert.equal(sessions['conv-e2e-1'].workspace, 'my-app')
    assert.equal(sessions['conv-e2e-1'].title, 'Build multi-channel push')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
