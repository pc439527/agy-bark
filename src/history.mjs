import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { EVENT_META, resolveDataDir } from './settings.mjs'

const MAX_HISTORY_ENTRIES = 1000

export function historyFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'history.json')
}

export function loadHistory(dataDir) {
  const file = historyFilePath(dataDir)
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (Array.isArray(parsed)) return parsed
  } catch {
    // Missing or unreadable
  }
  return []
}

function writeHistoryAtomic(items, dataDir) {
  const file = historyFilePath(dataDir)
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(items), { mode: 0o600 })
  fs.renameSync(tmp, file)
  try {
    fs.chmodSync(file, 0o600)
  } catch {
    // ignore
  }
}

export function appendHistoryEntry(entry, dataDir) {
  const list = loadHistory(dataDir)
  const deliveries = Array.isArray(entry.deliveries)
    ? entry.deliveries.map((d) => ({
        channelId: String(d.channelId || ''),
        channelName: String(d.channelName || d.channelId || 'Bark'),
        type: String(d.type || 'bark'),
        ok: Boolean(d.ok),
        latencyMs: Number.isFinite(d.latencyMs) ? Math.max(0, Math.round(d.latencyMs)) : 0,
        message: String(d.message || ''),
      }))
    : []

  const record = {
    id: entry.id || crypto.randomBytes(6).toString('hex'),
    timestamp: entry.timestamp || new Date().toISOString(),
    ok: Boolean(entry.ok),
    event: entry.event || 'manual',
    workspace: entry.workspace || entry.title || 'Antigravity',
    conversationId: typeof entry.conversationId === 'string' ? entry.conversationId : '',
    title: entry.title || 'Antigravity',
    bodyPreview: typeof entry.body === 'string' ? entry.body.slice(0, 300) : (entry.bodyPreview || ''),
    level: entry.level || 'active',
    group: entry.group || 'Antigravity',
    latencyMs: Number.isFinite(entry.latencyMs) ? Math.max(0, Math.round(entry.latencyMs)) : 0,
    message: entry.message || (entry.ok ? '送达成功' : '推送失败'),
    deliveries,
    channelSummary: typeof entry.channelSummary === 'string' ? entry.channelSummary : '',
  }

  list.push(record)
  if (list.length > MAX_HISTORY_ENTRIES) {
    list.splice(0, list.length - MAX_HISTORY_ENTRIES)
  }

  try {
    writeHistoryAtomic(list, dataDir)
  } catch {
    // Never fail push flow due to history write error
  }
  return record
}

export function clearHistory(dataDir) {
  try {
    writeHistoryAtomic([], dataDir)
  } catch {
    // ignore
  }
}

const EVENT_DISPLAY = {
  ...Object.fromEntries(
    Object.entries(EVENT_META).map(([k, v]) => [k, v.label]),
  ),
  test: '测试推送',
  manual: '手动推送',
}

export function eventLabelOf(eventKey) {
  return EVENT_DISPLAY[eventKey] || eventKey || '其他'
}

/**
 * Compute dashboard analytics for the requested time range ('today' | '7d' | 'all')
 * and status filter ('all' | 'ok' | 'fail').
 */
export function buildDashboardStats(entries, { range = 'today', status = 'all', now = Date.now() } = {}) {
  const nowDate = new Date(now)
  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime()
  const startOf7d = startOfToday - 6 * 24 * 60 * 60 * 1000

  let rangeStart = 0
  if (range === 'today') rangeStart = startOfToday
  else if (range === '7d') rangeStart = startOf7d

  const inRange = entries.filter((item) => {
    const ts = Date.parse(item.timestamp)
    if (!Number.isFinite(ts)) return false
    if (rangeStart > 0 && ts < rangeStart) return false
    if (status === 'ok' && !item.ok) return false
    if (status === 'fail' && item.ok) return false
    return true
  })

  const total = inRange.length
  const successCount = inRange.filter((e) => e.ok).length
  const failCount = total - successCount
  const successRate = total > 0 ? Math.round((successCount / total) * 1000) / 10 : 100

  const latencies = inRange.filter((e) => e.latencyMs > 0).map((e) => e.latencyMs)
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / latencies.length)
      : 0

  // Consecutive successes from newest backwards
  let streak = 0
  for (let i = inRange.length - 1; i >= 0; i -= 1) {
    if (inRange[i].ok) streak += 1
    else break
  }

  // 24-slot sparkline (hourly for today, or 24 equal buckets across range)
  const sparkBuckets = 24
  const sparkTotal = new Array(sparkBuckets).fill(0)
  const sparkLatencySum = new Array(sparkBuckets).fill(0)
  const sparkLatencyCount = new Array(sparkBuckets).fill(0)

  const spanStart =
    range === 'today'
      ? startOfToday
      : range === '7d'
        ? startOf7d
        : inRange.length > 0
          ? Math.min(...inRange.map((e) => Date.parse(e.timestamp)))
          : startOfToday
  const spanMs = Math.max(60 * 60 * 1000, now - spanStart)

  for (const item of inRange) {
    const ts = Date.parse(item.timestamp)
    const idx = Math.min(
      sparkBuckets - 1,
      Math.max(0, Math.floor(((ts - spanStart) / spanMs) * sparkBuckets)),
    )
    sparkTotal[idx] += 1
    if (item.latencyMs > 0) {
      sparkLatencySum[idx] += item.latencyMs
      sparkLatencyCount[idx] += 1
    }
  }
  const sparkLatency = sparkLatencySum.map((sum, idx) =>
    sparkLatencyCount[idx] > 0 ? Math.round(sum / sparkLatencyCount[idx]) : 0,
  )

  // Heatmap: 48 columns
  const heatCols = 48
  const heatAll = new Array(heatCols).fill(0)
  const heatOk = new Array(heatCols).fill(0)
  const heatFail = new Array(heatCols).fill(0)
  for (const item of inRange) {
    const ts = Date.parse(item.timestamp)
    const col = Math.min(
      heatCols - 1,
      Math.max(0, Math.floor(((ts - spanStart) / spanMs) * heatCols)),
    )
    heatAll[col] += 1
    if (item.ok) heatOk[col] += 1
    else heatFail[col] += 1
  }

  // Event health timeline
  const timelineSlots = 28
  const byEventMap = new Map()
  for (const item of inRange) {
    const key = item.event || 'manual'
    if (!byEventMap.has(key)) byEventMap.set(key, [])
    byEventMap.get(key).push(item)
  }

  const eventTimelines = [...byEventMap.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 6)
    .map(([key, list]) => {
      const slots = new Array(timelineSlots).fill(null)
      for (const item of list) {
        const ts = Date.parse(item.timestamp)
        const sIdx = Math.min(
          timelineSlots - 1,
          Math.max(0, Math.floor(((ts - spanStart) / spanMs) * timelineSlots)),
        )
        const cur = slots[sIdx]
        if (cur === null) slots[sIdx] = item.ok ? 'ok' : 'fail'
        else if ((cur === 'ok' && !item.ok) || (cur === 'fail' && item.ok)) slots[sIdx] = 'mixed'
      }
      const okCnt = list.filter((e) => e.ok).length
      const rate = Math.round((okCnt / list.length) * 100)
      return {
        event: key,
        label: eventLabelOf(key),
        total: list.length,
        okRate: rate,
        slots,
      }
    })

  // Distributions
  const eventDistribution = [...byEventMap.entries()]
    .map(([key, list]) => ({
      key,
      label: eventLabelOf(key),
      count: list.length,
      pct: total > 0 ? Math.round((list.length / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count)

  const byWorkspaceMap = new Map()
  for (const item of inRange) {
    const ws = item.workspace || 'Antigravity'
    byWorkspaceMap.set(ws, (byWorkspaceMap.get(ws) || 0) + 1)
  }
  const workspaceDistribution = [...byWorkspaceMap.entries()]
    .map(([ws, count]) => ({
      key: ws,
      label: ws,
      count,
      pct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  const byChannelMap = new Map()
  let totalChannelDeliveries = 0
  for (const item of inRange) {
    if (Array.isArray(item.deliveries) && item.deliveries.length > 0) {
      for (const d of item.deliveries) {
        const key = d.channelName || d.channelId || d.type || 'Bark'
        const cur = byChannelMap.get(key) || { count: 0, ok: 0, type: d.type || 'bark' }
        cur.count += 1
        if (d.ok) cur.ok += 1
        byChannelMap.set(key, cur)
        totalChannelDeliveries += 1
      }
    }
  }
  const channelDistribution = [...byChannelMap.entries()]
    .map(([label, stat]) => ({
      key: label,
      label,
      type: stat.type,
      count: stat.count,
      okRate: stat.count > 0 ? Math.round((stat.ok / stat.count) * 100) : 100,
      pct: totalChannelDeliveries > 0 ? Math.round((stat.count / totalChannelDeliveries) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6)

  return {
    range,
    status,
    rangeStart: new Date(spanStart).toISOString(),
    rangeEnd: new Date(now).toISOString(),
    kpi: {
      total,
      successCount,
      failCount,
      successRate,
      avgLatencyMs,
      streak,
      sparkTotal,
      sparkLatency,
    },
    heatmap: {
      cols: heatCols,
      all: heatAll,
      ok: heatOk,
      fail: heatFail,
    },
    eventTimelines,
    eventDistribution,
    workspaceDistribution,
    channelDistribution,
    recent: [...inRange].reverse().slice(0, 100),
  }
}
