import fs from 'node:fs'
import path from 'node:path'
import { resolveDataDir, writeJsonAtomic } from './settings.mjs'

const MAX_SESSIONS = 100
const RUNNING_WINDOW_MS = 10 * 60 * 1000

export function sessionsFilePath(dataDir) {
  return path.join(resolveDataDir(dataDir), 'sessions.json')
}

export function loadSessionsMap(dataDir) {
  const file = sessionsFilePath(dataDir)
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed
    }
  } catch {
    // Missing or unreadable
  }
  return {}
}

function pruneSessionsMap(map) {
  const entries = Object.entries(map)
  if (entries.length <= MAX_SESSIONS) return map
  // Keep explicit overrides first, then newest active sessions
  entries.sort((a, b) => {
    const aPinned = a[1]?.override ? 1 : 0
    const bPinned = b[1]?.override ? 1 : 0
    if (aPinned !== bPinned) return bPinned - aPinned
    const ta = Date.parse(a[1]?.lastActiveAt || 0) || 0
    const tb = Date.parse(b[1]?.lastActiveAt || 0) || 0
    return tb - ta
  })
  return Object.fromEntries(entries.slice(0, MAX_SESSIONS))
}

export function saveSessionsMap(map, dataDir) {
  const pruned = pruneSessionsMap(map)
  try {
    writeJsonAtomic(sessionsFilePath(dataDir), pruned, 0o600)
  } catch {
    // Never fail agent loop on session persistence error
  }
  return pruned
}

function cleanTitle(text) {
  if (typeof text !== 'string') return ''
  return text.replace(/\s+/g, ' ').trim().slice(0, 80)
}

/**
 * Record hook activity for a conversation and compute turn duration on Stop.
 * Returns { session, turnDurationSec }.
 */
export function recordSessionActivity(
  {
    conversationId,
    workspace = '',
    lastUserInput = '',
    hookEventName = '',
    nowMs = Date.now(),
  },
  dataDir,
) {
  if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
    return { session: null, turnDurationSec: 0 }
  }

  const id = conversationId.trim()
  const nowIso = new Date(nowMs).toISOString()
  const map = loadSessionsMap(dataDir)
  const existing = map[id] && typeof map[id] === 'object' ? map[id] : null

  const cleanInput = cleanTitle(lastUserInput)
  const inputSig = cleanInput.slice(0, 48)

  const session = existing
    ? { ...existing }
    : {
        conversationId: id,
        workspace: workspace || 'Antigravity',
        title: cleanInput || '',
        firstSeenAt: nowIso,
        lastActiveAt: nowIso,
        turnStartedAt: 0,
        lastInputSig: '',
        lastEvent: hookEventName || '',
        override: null,
        channelIds: null,
      }

  if (workspace && workspace !== 'Antigravity') {
    session.workspace = workspace
  } else if (!session.workspace) {
    session.workspace = 'Antigravity'
  }

  if (cleanInput && (!session.title || session.title === 'New Conversation')) {
    session.title = cleanInput
  }

  let turnDurationSec = 0
  if (hookEventName === 'PreInvocation') {
    const isNewTurn = !session.turnStartedAt || (inputSig && inputSig !== session.lastInputSig)
    if (isNewTurn) {
      session.turnStartedAt = nowMs
      if (inputSig) session.lastInputSig = inputSig
    }
  } else if (hookEventName === 'Stop') {
    if (session.turnStartedAt > 0) {
      turnDurationSec = Math.max(0, Math.round((nowMs - session.turnStartedAt) / 1000))
    }
    session.turnStartedAt = 0
  } else if (hookEventName === 'PreToolUse' || hookEventName === 'PostToolUse') {
    if (session.turnStartedAt > 0) {
      turnDurationSec = Math.max(0, Math.round((nowMs - session.turnStartedAt) / 1000))
    } else {
      session.turnStartedAt = nowMs
    }
  }

  session.lastActiveAt = nowIso
  session.lastEvent = hookEventName || session.lastEvent

  map[id] = session
  saveSessionsMap(map, dataDir)
  return { session, turnDurationSec }
}

export function getSession(conversationId, dataDir) {
  if (!conversationId || typeof conversationId !== 'string') return null
  const map = loadSessionsMap(dataDir)
  return map[conversationId.trim()] || null
}

/**
 * Update per-conversation notification override ('on' | 'off' | null) and optional channel filter.
 */
export function setSessionTracking(
  { conversationId, override, channelIds, workspace, title },
  dataDir,
) {
  if (!conversationId || typeof conversationId !== 'string' || conversationId.trim().length === 0) {
    throw new Error('conversationId 不能为空')
  }
  const id = conversationId.trim()
  const nowIso = new Date().toISOString()
  const map = loadSessionsMap(dataDir)
  const existing = map[id] && typeof map[id] === 'object' ? { ...map[id] } : {
    conversationId: id,
    workspace: workspace || 'Antigravity',
    title: cleanTitle(title) || '',
    firstSeenAt: nowIso,
    lastActiveAt: nowIso,
    turnStartedAt: 0,
    lastInputSig: '',
    lastEvent: 'manual',
    override: null,
    channelIds: null,
  }

  if (override === 'on' || override === 'off' || override === null) {
    existing.override = override
  }
  if (channelIds === null) {
    existing.channelIds = null
  } else if (Array.isArray(channelIds)) {
    const cleaned = channelIds
      .filter((cid) => typeof cid === 'string' && cid.trim().length > 0)
      .map((cid) => cid.trim())
    existing.channelIds = cleaned.length > 0 ? [...new Set(cleaned)] : null
  }
  if (typeof workspace === 'string' && workspace.trim().length > 0) {
    existing.workspace = workspace.trim().slice(0, 64)
  }
  if (typeof title === 'string' && title.trim().length > 0) {
    existing.title = cleanTitle(title)
  }
  existing.lastActiveAt = nowIso

  map[id] = existing
  saveSessionsMap(map, dataDir)
  return existing
}

export function clearInactiveSessions(dataDir) {
  const map = loadSessionsMap(dataDir)
  const kept = {}
  for (const [id, sess] of Object.entries(map)) {
    if (sess && sess.override !== null) {
      kept[id] = sess
    }
  }
  saveSessionsMap(kept, dataDir)
  return kept
}

/**
 * Evaluate whether a hook notification should fire for this conversation.
 */
export function evaluateSessionPolicy(
  session,
  settings,
  { eventFlag = '', eventLevel = 'active', turnDurationSec = 0 } = {},
) {
  const tracking = settings?.tracking || {
    defaultNewConversation: true,
    longTaskFallback: { enabled: true, minDurationSec: 60, allowUrgent: true },
  }
  const channelIds = Array.isArray(session?.channelIds) && session.channelIds.length > 0
    ? session.channelIds
    : null

  if (session?.override === 'on') {
    return { shouldNotify: true, reason: 'session_override_on', channelIds }
  }
  if (session?.override === 'off') {
    return { shouldNotify: false, reason: 'session_override_off', channelIds: null }
  }
  if (tracking.defaultNewConversation !== false) {
    return { shouldNotify: true, reason: 'default_on', channelIds }
  }

  const fb = tracking.longTaskFallback || { enabled: false, minDurationSec: 60, allowUrgent: true }
  if (fb.enabled) {
    const isUrgent =
      eventLevel === 'timeSensitive' ||
      eventLevel === 'critical' ||
      eventFlag === 'error' ||
      eventFlag === 'question' ||
      eventFlag === 'planReview'
    if (fb.allowUrgent && isUrgent) {
      return { shouldNotify: true, reason: 'fallback_urgent', channelIds }
    }
    const threshold = Number.isFinite(Number(fb.minDurationSec)) ? Number(fb.minDurationSec) : 60
    if (turnDurationSec >= threshold) {
      return { shouldNotify: true, reason: 'fallback_long_task', channelIds }
    }
  }

  return { shouldNotify: false, reason: 'default_off', channelIds: null }
}

/**
 * Build UI-friendly sorted list of recent conversations with effective tracking state.
 */
export function listPublicSessions(dataDir, settings, { limit = 30, nowMs = Date.now() } = {}) {
  const map = loadSessionsMap(dataDir)
  const defaultOn = settings?.tracking?.defaultNewConversation !== false
  const validChannelIds = new Set((settings?.channels || []).map((c) => c.id))

  return Object.values(map)
    .filter((s) => s && typeof s.conversationId === 'string')
    .sort((a, b) => (Date.parse(b.lastActiveAt || 0) || 0) - (Date.parse(a.lastActiveAt || 0) || 0))
    .slice(0, limit)
    .map((s) => {
      const override = s.override === 'on' || s.override === 'off' ? s.override : null
      const effectiveEnabled = override === 'on' ? true : override === 'off' ? false : defaultOn
      const lastTs = Date.parse(s.lastActiveAt || 0) || 0
      const isRunning = Boolean(s.turnStartedAt > 0 && nowMs - lastTs < RUNNING_WINDOW_MS)
      const channelIds = Array.isArray(s.channelIds)
        ? s.channelIds.filter((cid) => validChannelIds.has(cid))
        : null
      return {
        conversationId: s.conversationId,
        workspace: s.workspace || 'Antigravity',
        title: s.title || '',
        firstSeenAt: s.firstSeenAt || '',
        lastActiveAt: s.lastActiveAt || '',
        lastEvent: s.lastEvent || '',
        isRunning,
        override,
        effectiveEnabled,
        channelIds: channelIds && channelIds.length > 0 ? channelIds : null,
      }
    })
}
