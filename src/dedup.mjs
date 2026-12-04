import fs from 'node:fs'
import path from 'node:path'
import { resolveDataDir } from './settings.mjs'

const DEFAULT_MAX_ENTRIES = 500
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

export function dedupFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'dedup.json')
}

/**
 * File-backed bounded dedup ledger across short-lived hook processes.
 * Returns true if this key has not been seen within TTL, and persists it.
 */
export function claimDedupKey(
  key,
  { dataDir, now = Date.now(), maxEntries = DEFAULT_MAX_ENTRIES, ttlMs = DEFAULT_TTL_MS } = {},
) {
  if (!key) return true
  const file = dedupFilePath(dataDir)
  let entries = {}
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object') entries = parsed
  } catch {
    entries = {}
  }

  // Prune expired entries
  const fresh = []
  for (const [k, ts] of Object.entries(entries)) {
    if (typeof ts === 'number' && now - ts < ttlMs) {
      fresh.push([k, ts])
    }
  }

  const existing = fresh.find(([k]) => k === key)
  if (existing) return false

  fresh.push([key, now])
  if (fresh.length > maxEntries) {
    fresh.sort((a, b) => a[1] - b[1])
    fresh.splice(0, fresh.length - maxEntries)
  }

  const nextObj = Object.fromEntries(fresh)
  try {
    const dir = path.dirname(file)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const tmp = `${file}.${process.pid}.${now}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(nextObj), { mode: 0o600 })
    fs.renameSync(tmp, file)
  } catch {
    // Best-effort persistence; never block notification
  }

  return true
}
