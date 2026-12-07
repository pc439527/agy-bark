import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps'
import { MESSAGES } from './i18n.mjs'

const BARK_SOUND_KEYS = [
  '',
  'minuet',
  'bell',
  'chime',
  'glass',
  'horn',
  'multiwayinvitation',
  'newmail',
  'paymentsuccess',
  'silence',
]

const MACOS_SOUND_KEYS = [
  '',
  'Glass',
  'Ping',
  'Pop',
  'Purr',
  'Hero',
  'Submarine',
  'Tink',
]

const LEVEL_BADGE = {
  active: { text: 'active', cls: 'pill-info' },
  timeSensitive: { text: 'timeSensitive', cls: 'pill-warn' },
  critical: { text: 'critical', cls: 'pill-err' },
  passive: { text: 'passive', cls: 'pill-muted' },
}

const CHANNEL_ICON = {
  iphone: '📱',
  apple_watch: '⌚',
  ipad: '📲',
  mac: '💻',
  feishu: '🐦',
  wecom: '💬',
  webhook: '🔗',
  macos: '🖥',
  custom: '🔔',
}

const CHART_COLORS = ['#4c8dff', '#f59e0b', '#34d399', '#a78bfa', '#f472b6', '#38bdf8']

const app = new App({ name: 'agy-bark', version: '0.5.0' }, {})

const state = {
  loading: true,
  snapshot: null,
  hostLocale: navigator.language || 'zh-CN',
  tab: 'overview',
  range: 'today',
  status: 'all',
  heatMode: 'all',
  search: '',
  expandSessions: false,
  editingChannel: null, // null | { isNew, id, type, preset, ... }
  busy: false,
  feedback: {},
}

function el(id) {
  return document.getElementById(id)
}

function currentLang() {
  const pref = state.snapshot?.settings?.language || 'auto'
  if (pref === 'en' || pref === 'zh') return pref
  return String(state.hostLocale || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function M() {
  return MESSAGES[currentLang()] || MESSAGES.zh
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function bellSvg(on) {
  if (on) {
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`
  }
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`
}

function setFeedback(area, type, text) {
  state.feedback[area] = text ? { type, text } : null
  renderFeedback()
}

function renderFeedback() {
  for (const [area, domId] of [
    ['overview', 'overview-feedback'],
    ['history', 'history-feedback'],
    ['rules', 'rules-feedback'],
    ['tracking', 'tracking-feedback'],
    ['url', 'url-feedback'],
    ['content', 'content-feedback'],
    ['ai', 'ai-feedback'],
    ['custom', 'custom-feedback'],
  ]) {
    const node = el(domId)
    if (!node) continue
    const fb = state.feedback[area]
    if (!fb) {
      node.textContent = ''
      node.className = 'feedback hidden'
    } else {
      node.textContent = fb.text
      node.className = `feedback feedback-${fb.type}`
    }
  }
}

function formatDateTime(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  } catch {
    return iso
  }
}

function formatShortTime(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const pad = (n) => String(n).padStart(2, '0')
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  } catch {
    return iso
  }
}

function applyStaticI18n() {
  const m = M()
  document.documentElement.lang = currentLang() === 'en' ? 'en' : 'zh-CN'
  document.title = m.brandTitle
  el('brand-title').textContent = m.brandTitle
  el('loading-view').textContent = m.loading
  el('btn-refresh').title = m.refreshTitle
  el('btn-lang').textContent = m.langSwitchLabel
  el('btn-lang').title = m.langSwitchTitle
  el('history-search').placeholder = m.historySearchPh
  el('custom-title').placeholder = m.customTitlePh
  el('custom-body').placeholder = m.customBodyPh
  if (el('ch-name')) el('ch-name').placeholder = m.chNamePh

  for (const node of document.querySelectorAll('[data-i18n]')) {
    const key = node.dataset.i18n
    if (typeof m[key] === 'string') {
      node.textContent = m[key]
    }
  }
}

function renderSparkline(container, values, strokeColor = '#4c8dff') {
  const w = 240
  const h = 28
  const list = Array.isArray(values) && values.length > 1 ? values : [0, 0]
  const max = Math.max(1, ...list)
  const stepX = w / (list.length - 1)
  const points = list
    .map((v, i) => {
      const x = (i * stepX).toFixed(1)
      const y = (h - 3 - (v / max) * (h - 7)).toFixed(1)
      return `${x},${y}`
    })
    .join(' ')

  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none">
    <polyline fill="none" stroke="${strokeColor}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" points="${points}" />
  </svg>`
}

function renderHeatmap(dashboard) {
  const m = M()
  const grid = el('heatmap-grid')
  const axis = el('heat-axis')
  const heat = dashboard?.heatmap
  const arr = heat?.[state.heatMode] || new Array(48).fill(0)
  const max = Math.max(1, ...arr)
  const rows = 6

  const palette =
    state.heatMode === 'fail'
      ? ['#451a1a', '#7f1d1d', '#b91c1c', '#ef4444', '#f87171']
      : state.heatMode === 'ok'
        ? ['#0f2e22', '#14532d', '#16a34a', '#22c55e', '#4ade80']
        : ['#172554', '#1d4ed8', '#2563eb', '#3b82f6', '#60a5fa']

  const frag = document.createDocumentFragment()
  for (let r = rows - 1; r >= 0; r -= 1) {
    for (let c = 0; c < arr.length; c += 1) {
      const val = arr[c] || 0
      const cell = document.createElement('div')
      cell.className = 'heat-cell'
      if (val > 0) {
        const filledRows = Math.max(1, Math.ceil((val / max) * rows))
        if (r < filledRows) {
          const levelIdx = Math.min(palette.length - 1, Math.floor((val / max) * palette.length))
          cell.style.background = palette[levelIdx]
        }
      }
      cell.title = m.heatSlotTip(c + 1, val)
      frag.appendChild(cell)
    }
  }
  grid.innerHTML = ''
  grid.appendChild(frag)

  const labels = state.range === 'today' ? m.axisToday : state.range === '7d' ? m.axis7d : m.axisAll
  axis.innerHTML = labels.map((l) => `<span>${l}</span>`).join('')
}

function renderTimelines(dashboard) {
  const m = M()
  const container = el('timeline-rows')
  const summary = el('timeline-summary')
  const rows = dashboard?.eventTimelines || []
  const kpi = dashboard?.kpi

  summary.textContent = kpi && kpi.total > 0 ? m.timelineSummary(kpi.successRate) : m.noData

  if (rows.length === 0) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(m.timelineEmpty)}</div>`
    return
  }

  container.innerHTML = ''
  for (const row of rows) {
    const line = document.createElement('div')
    line.className = 'timeline-row'

    const name = document.createElement('div')
    name.className = 'timeline-name'
    name.textContent = m.eventLabels[row.event] || row.label

    const bars = document.createElement('div')
    bars.className = 'timeline-bars'
    for (const slot of row.slots) {
      const cell = document.createElement('div')
      cell.className = `tl-slot ${slot === 'ok' ? 'tl-ok' : slot === 'fail' ? 'tl-fail' : slot === 'mixed' ? 'tl-mixed' : ''}`
      bars.appendChild(cell)
    }

    const rate = document.createElement('div')
    rate.className = 'timeline-rate'
    rate.textContent = `${row.okRate}%`

    line.appendChild(name)
    line.appendChild(bars)
    line.appendChild(rate)
    container.appendChild(line)
  }
}

function renderDonut(container, items, centerVal, centerSub, labelMapper) {
  const m = M()
  if (!items || items.length === 0) {
    container.innerHTML = `<div class="empty-state" style="width:100%;">${escapeHtml(m.donutEmpty)}</div>`
    return
  }

  const total = items.reduce((acc, it) => acc + it.count, 0) || 1
  const r = 42
  const circ = 2 * Math.PI * r
  let offset = 0

  const circles = items
    .map((it, idx) => {
      const frac = it.count / total
      const dash = Math.max(2, frac * circ)
      const color = CHART_COLORS[idx % CHART_COLORS.length]
      const seg = `<circle cx="56" cy="56" r="${r}" fill="none" stroke="${color}" stroke-width="11" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 56 56)" />`
      offset += dash
      return seg
    })
    .join('')

  const legend = items
    .map((it, idx) => {
      const color = CHART_COLORS[idx % CHART_COLORS.length]
      const label = labelMapper ? labelMapper(it) : it.label
      return `<div class="legend-item">
        <div class="legend-left">
          <span class="legend-dot" style="background:${color}"></span>
          <span class="legend-name">${escapeHtml(label)}</span>
        </div>
        <span class="legend-right">${it.count} · ${it.pct}%</span>
      </div>`
    })
    .join('')

  container.innerHTML = `
    <div class="donut-svg-wrap">
      <svg viewBox="0 0 112 112" width="112" height="112">
        <circle cx="56" cy="56" r="${r}" fill="none" stroke="rgba(148,163,184,0.12)" stroke-width="11" />
        ${circles}
      </svg>
      <div class="donut-center">
        <span class="donut-center-val">${escapeHtml(String(centerVal))}</span>
        <span class="donut-center-sub">${escapeHtml(centerSub)}</span>
      </div>
    </div>
    <div class="legend-list">${legend}</div>
  `
}

function renderSessions() {
  const m = M()
  const { sessions = [], channels = [], settings } = state.snapshot
  const defaultNew = settings?.tracking?.defaultNewConversation !== false
  const modeBadge = el('sessions-mode-badge')
  modeBadge.textContent = defaultNew ? m.sessionsModeOn : m.sessionsModeOff
  modeBadge.className = `pill ${defaultNew ? 'pill-info' : 'pill-warn'}`

  const listEl = el('sessions-list')
  const expandWrap = el('sessions-expand-wrap')
  const expandBtn = el('btn-expand-sessions')

  if (sessions.length === 0) {
    listEl.innerHTML = `<div class="empty-state">${escapeHtml(m.sessionsEmpty)}</div>`
    expandWrap.classList.add('hidden')
    return
  }

  const visible = state.expandSessions ? sessions : sessions.slice(0, 5)
  const enabledChannels = channels.filter((c) => c.enabled && c.configured)
  listEl.innerHTML = ''

  for (const sess of visible) {
    const row = document.createElement('div')
    row.className = 'session-row'

    const left = document.createElement('div')
    left.className = 'session-left'

    const bellBtn = document.createElement('button')
    bellBtn.type = 'button'
    bellBtn.className = `bell-toggle ${sess.effectiveEnabled ? 'on' : ''}`
    bellBtn.disabled = state.busy
    bellBtn.title = sess.effectiveEnabled ? m.sessionToggleTitleOn : m.sessionToggleTitleOff
    bellBtn.innerHTML = bellSvg(sess.effectiveEnabled)
    bellBtn.addEventListener('click', () => {
      const nextOverride = sess.effectiveEnabled ? 'off' : 'on'
      void updateSessionTracking(sess.conversationId, { override: nextOverride })
    })

    const info = document.createElement('div')
    info.className = 'session-info'

    const titleRow = document.createElement('div')
    titleRow.className = 'session-title-row'

    if (sess.isRunning) {
      const dot = document.createElement('span')
      dot.className = 'running-dot'
      dot.title = m.sessionRunning
      titleRow.appendChild(dot)
    }

    const titleEl = document.createElement('span')
    titleEl.className = 'session-title'
    titleEl.textContent = sess.title || sess.workspace || sess.conversationId.slice(0, 12)
    titleEl.title = sess.title || sess.conversationId
    titleRow.appendChild(titleEl)

    const wsPill = document.createElement('span')
    wsPill.className = 'pill pill-muted'
    wsPill.textContent = sess.workspace || 'Antigravity'
    titleRow.appendChild(wsPill)

    const meta = document.createElement('div')
    meta.className = 'session-meta'
    const statusLabel =
      sess.override === 'on'
        ? m.sessionOn
        : sess.override === 'off'
          ? m.sessionOff
          : sess.effectiveEnabled
            ? m.sessionInheritOn
            : m.sessionInheritOff
    const statusCls = sess.effectiveEnabled ? 'pill-ok' : 'pill-muted'
    meta.innerHTML = `<span class="pill ${statusCls}">${escapeHtml(statusLabel)}</span><span>${escapeHtml(formatShortTime(sess.lastActiveAt))}</span>`

    info.appendChild(titleRow)
    info.appendChild(meta)
    left.appendChild(bellBtn)
    left.appendChild(info)

    const actions = document.createElement('div')
    actions.className = 'session-actions'

    if (enabledChannels.length > 1) {
      const chSelect = document.createElement('select')
      chSelect.className = 'select-pill'
      chSelect.style.maxWidth = '150px'
      chSelect.disabled = state.busy
      const optAll = document.createElement('option')
      optAll.value = ''
      optAll.textContent = m.sessionAllChannels
      chSelect.appendChild(optAll)
      for (const ch of enabledChannels) {
        const opt = document.createElement('option')
        opt.value = ch.id
        opt.textContent = ch.name
        chSelect.appendChild(opt)
      }
      chSelect.value = Array.isArray(sess.channelIds) && sess.channelIds.length === 1 ? sess.channelIds[0] : ''
      chSelect.addEventListener('change', () => {
        const cid = chSelect.value
        void updateSessionTracking(sess.conversationId, { channelIds: cid ? [cid] : null })
      })
      actions.appendChild(chSelect)
    }

    if (sess.override !== null) {
      const resetBtn = document.createElement('button')
      resetBtn.type = 'button'
      resetBtn.className = 'btn btn-sm'
      resetBtn.textContent = m.sessionResetInherit
      resetBtn.disabled = state.busy
      resetBtn.addEventListener('click', () => {
        void updateSessionTracking(sess.conversationId, { override: null })
      })
      actions.appendChild(resetBtn)
    }

    row.appendChild(left)
    row.appendChild(actions)
    listEl.appendChild(row)
  }

  if (sessions.length > 5) {
    expandWrap.classList.remove('hidden')
    expandBtn.textContent = state.expandSessions
      ? m.sessionCollapse
      : m.sessionExpandAll(sessions.length)
  } else {
    expandWrap.classList.add('hidden')
  }
}

function renderOverview() {
  const m = M()
  const { hasAnyChannel, enabledChannelCount = 0, channels = [], settings, dashboard } = state.snapshot
  const kpi = dashboard?.kpi || {
    total: 0,
    successCount: 0,
    failCount: 0,
    successRate: 100,
    avgLatencyMs: 0,
    streak: 0,
    sparkTotal: [],
    sparkLatency: [],
  }

  el('filter-range').value = state.range
  el('filter-status').value = state.status
  el('time-range-label').textContent = dashboard
    ? `${formatDateTime(dashboard.rangeStart)} - ${m.now}`
    : ''

  renderSessions()

  el('kpi-total').textContent = String(kpi.total)
  el('kpi-total-meta').innerHTML = `
    <span><span class="dot-ok">●</span> ${kpi.successCount} ${escapeHtml(m.kpiSuccess)}</span>
    <span><span class="dot-err">●</span> ${kpi.failCount} ${escapeHtml(m.kpiFail)}</span>
  `
  renderSparkline(el('spark-total'), kpi.sparkTotal, '#4c8dff')

  el('kpi-rate').textContent = `${kpi.successRate}%`
  el('kpi-rate-meta').textContent =
    kpi.total > 0 ? m.kpiRateMeta(kpi.avgLatencyMs, kpi.streak) : m.kpiWaiting
  renderSparkline(el('spark-latency'), kpi.sparkLatency, '#34d399')

  const enabledEvents = Object.values(settings.events || {}).filter(Boolean).length
  const totalEvents = Object.keys(settings.events || {}).length || 8
  const channelEl = el('kpi-channel')
  if (!hasAnyChannel) {
    channelEl.textContent = m.channelUnset
    channelEl.style.color = 'var(--warn)'
  } else if (!settings.enabled || enabledChannelCount === 0) {
    channelEl.textContent = m.channelPaused
    channelEl.style.color = 'var(--text-2)'
  } else {
    channelEl.textContent = m.channelReadyMulti(enabledChannelCount)
    channelEl.style.color = 'var(--ok)'
  }
  el('kpi-channel-meta').textContent = hasAnyChannel
    ? m.channelMetaReady(channels.length, enabledEvents, totalEvents)
    : m.channelMetaUnset(enabledEvents, totalEvents)
  el('kpi-channel-extra').textContent = settings.quietHours?.enabled
    ? m.quietOn(settings.quietHours.start, settings.quietHours.end)
    : m.quietOff

  el('btn-quick-test').disabled = enabledChannelCount === 0 || state.busy

  renderHeatmap(dashboard)
  renderTimelines(dashboard)
  renderDonut(
    el('donut-events'),
    dashboard?.eventDistribution || [],
    kpi.total,
    m.donutEventsSub,
    (it) => m.eventLabels[it.key] || it.label,
  )
  renderDonut(
    el('donut-workspaces'),
    dashboard?.workspaceDistribution || [],
    (dashboard?.workspaceDistribution || []).length,
    m.donutWorkspacesSub,
  )
}

function renderHistory() {
  const m = M()
  const listEl = el('history-list')
  const items = state.snapshot?.dashboard?.recent || []
  const q = state.search.trim().toLowerCase()
  const filtered = q
    ? items.filter((item) =>
        `${item.title} ${item.workspace} ${item.bodyPreview} ${item.event} ${item.message} ${item.channelSummary || ''}`
          .toLowerCase()
          .includes(q),
      )
    : items

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-state">${escapeHtml(m.historyEmpty)}</div>`
    return
  }

  listEl.innerHTML = ''
  for (const item of filtered) {
    const row = document.createElement('div')
    row.className = 'history-item'

    const main = document.createElement('div')
    main.className = 'history-main'

    const top = document.createElement('div')
    top.className = 'history-top'
    top.innerHTML = `
      <span class="pill ${item.ok ? 'pill-ok' : 'pill-err'}">${escapeHtml(item.ok ? m.historyOk : m.historyFail)}</span>
      <span class="history-title">${escapeHtml(item.title || 'Antigravity')}</span>
      <span class="pill pill-muted">${escapeHtml(m.eventLabels[item.event] || item.event)}</span>
      ${item.channelSummary ? `<span class="pill pill-info">${escapeHtml(item.channelSummary)}</span>` : ''}
    `

    const body = document.createElement('div')
    body.className = 'history-body'
    body.textContent = item.bodyPreview || item.message || ''

    const meta = document.createElement('div')
    meta.className = 'history-meta'
    meta.textContent = `${formatShortTime(item.timestamp)} · ${item.latencyMs}ms · ${item.message}`

    main.appendChild(top)
    main.appendChild(body)
    main.appendChild(meta)

    if (Array.isArray(item.deliveries) && item.deliveries.length > 1) {
      const delivWrap = document.createElement('div')
      delivWrap.className = 'delivery-badges'
      for (const d of item.deliveries) {
        const badge = document.createElement('span')
        badge.className = `pill ${d.ok ? 'pill-ok' : 'pill-err'}`
        badge.textContent = `${d.channelName} (${d.ok ? `${d.latencyMs}ms` : d.message})`
        delivWrap.appendChild(badge)
      }
      main.appendChild(delivWrap)
    }

    const resendBtn = document.createElement('button')
    resendBtn.className = 'btn btn-sm'
    resendBtn.type = 'button'
    resendBtn.textContent = m.historyResend
    resendBtn.disabled = !state.snapshot.hasAnyChannel || state.busy
    resendBtn.addEventListener('click', () => {
      void sendTestOrCustom(
        { title: item.title, body: item.bodyPreview || item.message, level: item.level },
        'history',
      )
    })

    row.appendChild(main)
    row.appendChild(resendBtn)
    listEl.appendChild(row)
  }
}

function renderRules() {
  const { settings, eventMeta, eventMetaEn } = state.snapshot
  const activeMeta = currentLang() === 'en' && eventMetaEn ? eventMetaEn : eventMeta
  const container = el('events-list')
  container.innerHTML = ''

  for (const [key, meta] of Object.entries(activeMeta || {})) {
    const row = document.createElement('label')
    row.className = 'event-row'

    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = Boolean(settings.events[key])
    checkbox.disabled = state.busy
    checkbox.addEventListener('change', () => {
      void savePatch({ events: { [key]: checkbox.checked } }, 'rules')
    })

    const lvl = LEVEL_BADGE[meta.level] || LEVEL_BADGE.active
    const textWrap = document.createElement('div')
    textWrap.innerHTML = `
      <div class="event-title">
        <span>${escapeHtml(meta.headline)}</span>
        <span class="pill ${lvl.cls}">${lvl.text}</span>
      </div>
      <div class="event-desc">${escapeHtml(meta.description)}</div>
    `

    row.appendChild(checkbox)
    row.appendChild(textWrap)
    container.appendChild(row)
  }

  const qh = settings.quietHours || { enabled: false, start: '23:00', end: '08:00', allowUrgent: true }
  el('quiet-enabled').checked = Boolean(qh.enabled)
  if (document.activeElement !== el('quiet-start')) el('quiet-start').value = qh.start || '23:00'
  if (document.activeElement !== el('quiet-end')) el('quiet-end').value = qh.end || '08:00'
  el('quiet-urgent').checked = Boolean(qh.allowUrgent)
}

function openChannelEditor(draft) {
  state.editingChannel = { ...draft }
  renderChannelEditor()
}

function closeChannelEditor() {
  state.editingChannel = null
  el('channel-editor').classList.add('hidden')
}

function renderChannelEditor() {
  const m = M()
  const box = el('channel-editor')
  const draft = state.editingChannel
  if (!draft) {
    box.classList.add('hidden')
    return
  }

  box.classList.remove('hidden')
  el('ch-editor-title').textContent = draft.isNew ? m.chEditorAddTitle : m.chEditorEditTitle
  el('ch-editor-type-pill').textContent = m.chTypeNames[draft.type] || draft.type

  el('ch-name').value = draft.name || ''
  el('ch-type').value = draft.type || 'bark'
  el('ch-preset').value = draft.preset || (draft.type === 'bark' ? 'iphone' : draft.type)

  const isBark = draft.type === 'bark'
  const isMacos = draft.type === 'macos'
  const hasSecret = draft.type === 'feishu' || draft.type === 'webhook'

  el('ch-preset-field').classList.toggle('hidden', !isBark)
  el('ch-url-wrap').classList.toggle('hidden', isMacos)
  el('ch-macos-note').classList.toggle('hidden', !isMacos)
  el('ch-secret-wrap').classList.toggle('hidden', !hasSecret)
  el('ch-bark-extra').classList.toggle('hidden', !isBark)
  el('ch-level-wrap').classList.toggle('hidden', !isBark)
  el('ch-sound-wrap').classList.toggle('hidden', !isBark && !isMacos)

  if (!isMacos) {
    const urlLabel =
      draft.type === 'feishu'
        ? m.chUrlLabelFeishu
        : draft.type === 'wecom'
          ? m.chUrlLabelWecom
          : draft.type === 'webhook'
            ? m.chUrlLabelWebhook
            : m.chUrlLabelBark
    const urlPh = draft.configured && !draft.isNew
      ? m.chUrlPhConfigured(draft.urlMasked)
      : draft.type === 'feishu'
        ? m.chUrlPhFeishu
        : draft.type === 'wecom'
          ? m.chUrlPhWecom
          : draft.type === 'webhook'
            ? m.chUrlPhWebhook
            : m.chUrlPhBark
    el('ch-url-label').textContent = urlLabel
    el('ch-url').placeholder = urlPh
    el('ch-url').value = draft.urlDraft || ''
  }

  if (hasSecret) {
    el('ch-secret-label').textContent =
      draft.type === 'feishu' ? m.chSecretLabelFeishu : m.chSecretLabelWebhook
    el('ch-secret').placeholder = draft.secretConfigured && !draft.isNew
      ? m.chSecretPhConfigured(draft.secretMasked)
      : m.chSecretPh
    el('ch-secret').value = draft.secretDraft || ''
  }

  el('ch-max-chars').value = draft.maxBodyChars != null ? String(draft.maxBodyChars) : ''
  el('ch-level').value = draft.levelOverride || ''
  el('ch-group').value = draft.group || ''
  el('ch-icon').value = draft.icon || ''
  el('ch-call').checked = Boolean(draft.call)
  el('ch-respect-quiet').checked = draft.respectQuietHours !== false

  const soundSel = el('ch-sound')
  soundSel.innerHTML = ''
  const soundKeys = isMacos ? MACOS_SOUND_KEYS : BARK_SOUND_KEYS
  for (const val of soundKeys) {
    const opt = document.createElement('option')
    opt.value = val
    opt.textContent = val === '' ? m.soundDefault : val === 'silence' ? m.soundSilence : val
    soundSel.appendChild(opt)
  }
  soundSel.value = draft.sound || ''

  const useCustomEvents = Boolean(draft.events)
  el('ch-custom-events-toggle').checked = useCustomEvents
  const evGrid = el('ch-events-grid')
  evGrid.classList.toggle('hidden', !useCustomEvents)
  if (useCustomEvents) {
    const activeMeta = currentLang() === 'en' && state.snapshot.eventMetaEn
      ? state.snapshot.eventMetaEn
      : state.snapshot.eventMeta
    evGrid.innerHTML = ''
    for (const [key, meta] of Object.entries(activeMeta || {})) {
      const lbl = document.createElement('label')
      lbl.className = 'ch-event-chip'
      const cb = document.createElement('input')
      cb.type = 'checkbox'
      cb.checked = Boolean(draft.events[key])
      cb.addEventListener('change', () => {
        draft.events = { ...(draft.events || {}), [key]: cb.checked }
      })
      const span = document.createElement('span')
      span.textContent = meta.label
      lbl.appendChild(cb)
      lbl.appendChild(span)
      evGrid.appendChild(lbl)
    }
  }
}

function renderChannelsList() {
  const m = M()
  const { channels = [], enabledChannelCount = 0 } = state.snapshot
  const badge = el('channels-count-badge')
  badge.textContent = m.channelsBadge(enabledChannelCount, channels.length)
  badge.className = `pill ${enabledChannelCount > 0 ? 'pill-ok' : 'pill-warn'}`

  const listEl = el('channels-list')
  if (channels.length === 0) {
    listEl.innerHTML = `<div class="empty-state">${escapeHtml(m.channelsEmpty)}</div>`
    return
  }

  listEl.innerHTML = ''
  for (const ch of channels) {
    const card = document.createElement('div')
    card.className = 'channel-card'

    const main = document.createElement('div')
    main.className = 'channel-main'

    const icon = CHANNEL_ICON[ch.preset] || CHANNEL_ICON[ch.type] || '🔔'
    const typeLabel = m.chTypeNames[ch.type] || ch.type
    const statePill = !ch.configured
      ? `<span class="pill pill-warn">${escapeHtml(m.chUnsetTag)}</span>`
      : ch.enabled
        ? `<span class="pill pill-ok">${escapeHtml(m.chEnabledTag)}</span>`
        : `<span class="pill pill-muted">${escapeHtml(m.chDisabledTag)}</span>`

    const tags = []
    if (ch.urlMasked) tags.push(ch.urlMasked)
    if (ch.maxBodyChars) tags.push(`${ch.maxBodyChars} chars`)
    if (ch.levelOverride) tags.push(ch.levelOverride)
    if (ch.call) tags.push('call=1')
    if (ch.events) {
      const cnt = Object.values(ch.events).filter(Boolean).length
      tags.push(`events ${cnt}/${Object.keys(ch.events).length}`)
    }

    main.innerHTML = `
      <div class="channel-head">
        <span>${icon}</span>
        <span class="channel-name">${escapeHtml(ch.name)}</span>
        <span class="pill pill-info">${escapeHtml(typeLabel)}</span>
        ${statePill}
      </div>
      <div class="channel-sub">${escapeHtml(tags.join(' · ') || '—')}</div>
    `

    const actions = document.createElement('div')
    actions.className = 'channel-actions'

    const toggleCb = document.createElement('input')
    toggleCb.type = 'checkbox'
    toggleCb.checked = Boolean(ch.enabled)
    toggleCb.disabled = state.busy
    toggleCb.title = ch.enabled ? m.chEnabledTag : m.chDisabledTag
    toggleCb.style.width = '16px'
    toggleCb.style.height = '16px'
    toggleCb.style.accentColor = 'var(--accent)'
    toggleCb.addEventListener('change', () => {
      void saveChannelPatch({ id: ch.id, enabled: toggleCb.checked })
    })

    const testBtn = document.createElement('button')
    testBtn.type = 'button'
    testBtn.className = 'btn btn-sm'
    testBtn.textContent = m.chTestBtn
    testBtn.disabled = !ch.configured || state.busy
    testBtn.addEventListener('click', () => {
      void sendTestOrCustom({ channelId: ch.id }, 'url')
    })

    const editBtn = document.createElement('button')
    editBtn.type = 'button'
    editBtn.className = 'btn btn-sm'
    editBtn.textContent = m.chEditBtn
    editBtn.disabled = state.busy
    editBtn.addEventListener('click', () => {
      openChannelEditor({
        ...ch,
        isNew: false,
        urlDraft: '',
        secretDraft: '',
        events: ch.events ? { ...ch.events } : null,
      })
    })

    const delBtn = document.createElement('button')
    delBtn.type = 'button'
    delBtn.className = 'btn btn-sm'
    delBtn.textContent = m.chDeleteBtn
    delBtn.disabled = state.busy
    delBtn.addEventListener('click', () => {
      void removeChannel(ch.id)
    })

    actions.appendChild(toggleCb)
    actions.appendChild(testBtn)
    actions.appendChild(editBtn)
    actions.appendChild(delBtn)

    card.appendChild(main)
    card.appendChild(actions)
    listEl.appendChild(card)
  }
}

function renderSettings() {
  const m = M()
  const { hasAnyChannel, channels = [], settings } = state.snapshot

  el('master-enabled').checked = Boolean(settings.enabled)

  const tracking = settings.tracking || {
    defaultNewConversation: true,
    longTaskFallback: { enabled: true, minDurationSec: 60, allowUrgent: true },
  }
  el('tracking-default-new').checked = Boolean(tracking.defaultNewConversation)
  el('tracking-fallback-enabled').checked = Boolean(tracking.longTaskFallback?.enabled)
  if (document.activeElement !== el('tracking-fallback-sec')) {
    el('tracking-fallback-sec').value = String(tracking.longTaskFallback?.minDurationSec || 60)
  }
  el('tracking-fallback-urgent').checked = Boolean(tracking.longTaskFallback?.allowUrgent)

  renderChannelsList()
  renderChannelEditor()

  // Populate custom push channel selector
  const customChSel = el('custom-channel')
  const prevCustomCh = customChSel.value
  customChSel.innerHTML = ''
  const allOpt = document.createElement('option')
  allOpt.value = ''
  allOpt.textContent = m.customChannelAll
  customChSel.appendChild(allOpt)
  for (const ch of channels.filter((c) => c.configured)) {
    const opt = document.createElement('option')
    opt.value = ch.id
    opt.textContent = `${CHANNEL_ICON[ch.preset] || '🔔'} ${ch.name}`
    customChSel.appendChild(opt)
  }
  if ([...customChSel.options].some((o) => o.value === prevCustomCh)) {
    customChSel.value = prevCustomCh
  }
  el('btn-send-custom').disabled = !hasAnyChannel || state.busy

  el('include-assistant-text').checked = Boolean(settings.includeAssistantText)
  if (document.activeElement !== el('max-body-chars')) {
    el('max-body-chars').value = String(settings.maxBodyChars)
  }
  if (document.activeElement !== el('bark-group')) {
    el('bark-group').value = settings.group || 'Antigravity'
  }

  const soundSelect = el('bark-sound')
  soundSelect.innerHTML = ''
  for (const val of BARK_SOUND_KEYS) {
    const optionEl = document.createElement('option')
    optionEl.value = val
    optionEl.textContent =
      val === '' ? m.soundDefault : val === 'silence' ? m.soundSilence : val
    soundSelect.appendChild(optionEl)
  }
  soundSelect.value = settings.sound || ''

  const ai = settings.aiSummary || {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  }
  const aiKeyConfigured = Boolean(state.snapshot.aiKeyConfigured)
  const aiKeyMasked = state.snapshot.aiKeyMasked || ''
  el('ai-enabled').checked = Boolean(ai.enabled)
  if (document.activeElement !== el('ai-base-url')) el('ai-base-url').value = ai.baseUrl || ''
  if (document.activeElement !== el('ai-model')) el('ai-model').value = ai.model || ''
  el('ai-api-key').placeholder = aiKeyConfigured
    ? m.aiKeyPhConfigured(aiKeyMasked)
    : m.aiKeyPhUnconfigured
  const aiBadge = el('ai-key-badge')
  if (ai.enabled) {
    aiBadge.textContent = m.aiBadgeOn(aiKeyConfigured ? aiKeyMasked : '')
    aiBadge.className = 'pill pill-ok'
  } else {
    aiBadge.textContent = m.aiBadgeOff
    aiBadge.className = 'pill pill-muted'
  }
  el('btn-clear-ai-key').disabled = !aiKeyConfigured || state.busy
}

function renderTabs() {
  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.classList.toggle('active', btn.dataset.tab === state.tab)
  }
  for (const name of ['overview', 'history', 'rules', 'settings']) {
    el(`tab-${name}`).classList.toggle('hidden', state.tab !== name)
  }
}

function render() {
  applyStaticI18n()
  if (state.loading || !state.snapshot) {
    el('loading-view').classList.remove('hidden')
    el('main-view').classList.add('hidden')
    return
  }
  el('loading-view').classList.add('hidden')
  el('main-view').classList.remove('hidden')

  renderTabs()
  renderOverview()
  renderHistory()
  renderRules()
  renderSettings()
  renderFeedback()
}

async function refreshSnapshot() {
  try {
    const result = await app.callServerTool({
      name: 'bark_get_settings',
      arguments: { range: state.range, status: state.status },
    })
    if (result?.structuredContent) {
      state.snapshot = result.structuredContent
      state.loading = false
      render()
    }
  } catch (err) {
    state.loading = false
    setFeedback('overview', 'error', err?.message || 'Error')
    render()
  }
}

async function savePatch(patch, feedbackArea = 'url', showSuccess = true) {
  state.busy = true
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_save_settings',
      arguments: { ...patch, range: state.range, status: state.status },
    })
    const sc = result?.structuredContent
    if (sc?.ok && sc.snapshot) {
      state.snapshot = sc.snapshot
      if (showSuccess) setFeedback(feedbackArea, 'success', M().fbSaved)
    } else {
      setFeedback(feedbackArea, 'error', sc?.error || 'Error')
    }
  } catch (err) {
    setFeedback(feedbackArea, 'error', err?.message || 'Error')
  } finally {
    state.busy = false
    render()
  }
}

async function saveChannelPatch(channelPatch, closeAfter = false) {
  state.busy = true
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_save_channel',
      arguments: { ...channelPatch, range: state.range, status: state.status },
    })
    const sc = result?.structuredContent
    if (sc?.ok && sc.snapshot) {
      state.snapshot = sc.snapshot
      if (closeAfter) state.editingChannel = null
      setFeedback('url', 'success', M().chSaved)
    } else {
      setFeedback('url', 'error', sc?.error || 'Error')
    }
  } catch (err) {
    setFeedback('url', 'error', err?.message || 'Error')
  } finally {
    state.busy = false
    render()
  }
}

async function removeChannel(channelId) {
  state.busy = true
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_delete_channel',
      arguments: { channelId, range: state.range, status: state.status },
    })
    const sc = result?.structuredContent
    if (sc?.ok && sc.snapshot) {
      state.snapshot = sc.snapshot
      if (state.editingChannel?.id === channelId) state.editingChannel = null
      setFeedback('url', 'success', M().chDeleted)
    }
  } catch (err) {
    setFeedback('url', 'error', err?.message || 'Error')
  } finally {
    state.busy = false
    render()
  }
}

async function updateSessionTracking(conversationId, patch) {
  state.busy = true
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_set_session_tracking',
      arguments: { conversationId, ...patch, range: state.range, status: state.status },
    })
    const sc = result?.structuredContent
    if (sc?.ok && sc.snapshot) {
      state.snapshot = sc.snapshot
      setFeedback('overview', 'success', M().sessionUpdated)
    } else {
      setFeedback('overview', 'error', sc?.error || 'Error')
    }
  } catch (err) {
    setFeedback('overview', 'error', err?.message || 'Error')
  } finally {
    state.busy = false
    render()
  }
}

async function sendTestOrCustom(payload = {}, feedbackArea = 'url') {
  state.busy = true
  setFeedback(feedbackArea, 'info', M().fbSending)
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_test_push',
      arguments: { ...payload, range: state.range, status: state.status },
    })
    const sc = result?.structuredContent
    if (sc?.snapshot) state.snapshot = sc.snapshot
    if (sc?.ok) {
      setFeedback(feedbackArea, 'success', sc.message || M().fbSent)
    } else {
      setFeedback(feedbackArea, 'error', sc?.error || 'Error')
    }
  } catch (err) {
    setFeedback(feedbackArea, 'error', err?.message || 'Error')
  } finally {
    state.busy = false
    render()
  }
}

function bindEvents() {
  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab
      renderTabs()
    })
  }

  el('btn-lang').addEventListener('click', () => {
    const nextLang = currentLang() === 'en' ? 'zh' : 'en'
    void savePatch({ language: nextLang }, 'overview', false)
  })

  el('btn-refresh').addEventListener('click', () => void refreshSnapshot())

  el('filter-range').addEventListener('change', (e) => {
    state.range = e.target.value
    void refreshSnapshot()
  })

  el('filter-status').addEventListener('change', (e) => {
    state.status = e.target.value
    void refreshSnapshot()
  })

  for (const btn of el('heat-mode-seg').querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      state.heatMode = btn.dataset.mode
      for (const b of el('heat-mode-seg').querySelectorAll('button')) {
        b.classList.toggle('active', b === btn)
      }
      renderHeatmap(state.snapshot?.dashboard)
    })
  }

  el('btn-quick-test').addEventListener('click', () => void sendTestOrCustom({}, 'overview'))

  el('btn-expand-sessions').addEventListener('click', () => {
    state.expandSessions = !state.expandSessions
    renderSessions()
  })

  el('btn-clear-sessions').addEventListener('click', async () => {
    state.busy = true
    render()
    try {
      const res = await app.callServerTool({
        name: 'bark_clear_sessions',
        arguments: { range: state.range, status: state.status },
      })
      if (res?.structuredContent?.snapshot) {
        state.snapshot = res.structuredContent.snapshot
        setFeedback('overview', 'success', M().sessionsCleared)
      }
    } finally {
      state.busy = false
      render()
    }
  })

  el('history-search').addEventListener('input', (e) => {
    state.search = e.target.value
    renderHistory()
  })

  el('btn-clear-history').addEventListener('click', async () => {
    state.busy = true
    render()
    try {
      const result = await app.callServerTool({
        name: 'bark_clear_history',
        arguments: { range: state.range, status: state.status },
      })
      if (result?.structuredContent?.snapshot) {
        state.snapshot = result.structuredContent.snapshot
        setFeedback('history', 'success', M().historyCleared)
      }
    } catch (err) {
      setFeedback('history', 'error', err?.message || 'Error')
    } finally {
      state.busy = false
      render()
    }
  })

  el('btn-save-quiet').addEventListener('click', () => {
    void savePatch(
      {
        quietHours: {
          enabled: el('quiet-enabled').checked,
          start: el('quiet-start').value || '23:00',
          end: el('quiet-end').value || '08:00',
          allowUrgent: el('quiet-urgent').checked,
        },
      },
      'rules',
    )
  })

  el('master-enabled').addEventListener('change', (e) => {
    void savePatch({ enabled: e.target.checked }, 'tracking')
  })

  el('tracking-default-new').addEventListener('change', (e) => {
    void savePatch({ tracking: { defaultNewConversation: e.target.checked } }, 'tracking')
  })

  el('btn-save-tracking').addEventListener('click', () => {
    const sec = Number(el('tracking-fallback-sec').value.trim()) || 60
    void savePatch(
      {
        tracking: {
          defaultNewConversation: el('tracking-default-new').checked,
          longTaskFallback: {
            enabled: el('tracking-fallback-enabled').checked,
            minDurationSec: Math.min(3600, Math.max(5, Math.round(sec))),
            allowUrgent: el('tracking-fallback-urgent').checked,
          },
        },
      },
      'tracking',
    )
  })

  // Quick-add preset buttons
  for (const btn of document.querySelectorAll('[data-add-preset]')) {
    btn.addEventListener('click', () => {
      const presetKey = btn.dataset.addPreset
      const presets = state.snapshot?.channelPresets || {}
      const def = presets[presetKey] || { type: 'bark', maxBodyChars: null, levelOverride: '', events: null }
      const isEn = currentLang() === 'en'
      openChannelEditor({
        isNew: true,
        id: '',
        name: isEn ? (def.nameEn || presetKey) : (def.nameZh || presetKey),
        type: def.type || 'bark',
        preset: presetKey,
        enabled: true,
        configured: def.type === 'macos',
        urlMasked: '',
        urlDraft: '',
        secretConfigured: false,
        secretMasked: '',
        secretDraft: '',
        maxBodyChars: def.maxBodyChars ?? null,
        levelOverride: def.levelOverride || '',
        group: '',
        sound: '',
        icon: '',
        call: false,
        respectQuietHours: true,
        events: def.events ? { ...def.events } : null,
      })
    })
  }

  // Channel editor interactive fields
  el('ch-type').addEventListener('change', () => {
    if (!state.editingChannel) return
    const t = el('ch-type').value
    state.editingChannel.type = t
    if (t !== 'bark') state.editingChannel.preset = t
    else if (!['iphone', 'apple_watch', 'ipad', 'mac', 'custom'].includes(state.editingChannel.preset)) {
      state.editingChannel.preset = 'iphone'
    }
    state.editingChannel.name = el('ch-name').value
    state.editingChannel.urlDraft = el('ch-url').value
    state.editingChannel.secretDraft = el('ch-secret').value
    renderChannelEditor()
  })

  el('ch-preset').addEventListener('change', () => {
    if (!state.editingChannel) return
    const p = el('ch-preset').value
    state.editingChannel.preset = p
    const def = state.snapshot?.channelPresets?.[p]
    if (def && state.editingChannel.isNew) {
      state.editingChannel.maxBodyChars = def.maxBodyChars ?? null
      state.editingChannel.levelOverride = def.levelOverride || ''
      state.editingChannel.events = def.events ? { ...def.events } : null
    }
    renderChannelEditor()
  })

  el('ch-custom-events-toggle').addEventListener('change', () => {
    if (!state.editingChannel) return
    if (el('ch-custom-events-toggle').checked) {
      state.editingChannel.events = { ...(state.snapshot?.settings?.events || {}) }
    } else {
      state.editingChannel.events = null
    }
    state.editingChannel.name = el('ch-name').value
    state.editingChannel.urlDraft = el('ch-url').value
    state.editingChannel.secretDraft = el('ch-secret').value
    renderChannelEditor()
  })

  el('btn-ch-cancel').addEventListener('click', closeChannelEditor)

  el('btn-ch-save').addEventListener('click', () => {
    const draft = state.editingChannel
    if (!draft) return
    const type = el('ch-type').value
    const maxRaw = el('ch-max-chars').value.trim()
    const maxBodyChars = maxRaw === '' ? null : Number(maxRaw)

    const patch = {
      name: el('ch-name').value.trim(),
      type,
      preset: type === 'bark' ? el('ch-preset').value : type,
      enabled: draft.enabled !== false,
      group: el('ch-group').value.trim(),
      sound: el('ch-sound').value,
      levelOverride: type === 'bark' ? el('ch-level').value : '',
      icon: type === 'bark' ? el('ch-icon').value.trim() : '',
      call: type === 'bark' ? el('ch-call').checked : false,
      maxBodyChars: Number.isFinite(maxBodyChars) ? maxBodyChars : null,
      respectQuietHours: el('ch-respect-quiet').checked,
      events: el('ch-custom-events-toggle').checked ? draft.events : null,
    }
    if (!draft.isNew && draft.id) patch.id = draft.id
    if (type !== 'macos') {
      const urlVal = el('ch-url').value.trim()
      if (urlVal) patch.url = urlVal
    }
    if (type === 'feishu' || type === 'webhook') {
      const secVal = el('ch-secret').value.trim()
      if (secVal) patch.secret = secVal
    }

    void saveChannelPatch(patch, true)
  })

  el('include-assistant-text').addEventListener('change', (e) => {
    void savePatch({ includeAssistantText: e.target.checked }, 'content')
  })

  el('btn-save-content').addEventListener('click', () => {
    const chars = Number(el('max-body-chars').value.trim())
    if (!Number.isFinite(chars) || chars < 1 || chars > 4000) {
      setFeedback('content', 'error', M().fbCharsInvalid)
      return
    }
    void savePatch(
      {
        maxBodyChars: Math.round(chars),
        group: el('bark-group').value.trim() || 'Antigravity',
        sound: el('bark-sound').value,
      },
      'content',
    )
  })

  el('btn-save-ai').addEventListener('click', () => {
    const baseUrl = el('ai-base-url').value.trim()
    const model = el('ai-model').value.trim()
    const apiKeyDraft = el('ai-api-key').value.trim()
    if (!baseUrl || !model) {
      setFeedback('ai', 'error', M().fbAiFieldsRequired)
      return
    }
    const aiPatch = {
      enabled: el('ai-enabled').checked,
      baseUrl,
      model,
    }
    if (apiKeyDraft) {
      aiPatch.apiKey = apiKeyDraft
      el('ai-api-key').value = ''
    }
    void savePatch({ aiSummary: aiPatch }, 'ai')
  })

  el('ai-enabled').addEventListener('change', (e) => {
    void savePatch({ aiSummary: { enabled: e.target.checked } }, 'ai')
  })

  el('btn-clear-ai-key').addEventListener('click', async () => {
    state.busy = true
    render()
    try {
      const result = await app.callServerTool({
        name: 'bark_clear_ai_key',
        arguments: { range: state.range, status: state.status },
      })
      if (result?.structuredContent?.snapshot) {
        state.snapshot = result.structuredContent.snapshot
        setFeedback('ai', 'success', M().fbAiKeyCleared)
      }
    } catch (err) {
      setFeedback('ai', 'error', err?.message || 'Error')
    } finally {
      state.busy = false
      render()
    }
  })

  el('btn-test-ai').addEventListener('click', async () => {
    state.busy = true
    setFeedback('ai', 'info', M().fbAiTesting)
    render()
    try {
      const result = await app.callServerTool({ name: 'bark_test_ai_summary', arguments: {} })
      const sc = result?.structuredContent
      if (sc?.usedAi) {
        setFeedback('ai', 'success', M().fbAiSuccess(sc.text))
      } else {
        setFeedback('ai', 'error', M().fbAiFallback(sc?.aiError || 'Error', sc?.text || ''))
      }
    } catch (err) {
      setFeedback('ai', 'error', err?.message || 'Error')
    } finally {
      state.busy = false
      render()
    }
  })

  el('btn-send-custom').addEventListener('click', () => {
    const body = el('custom-body').value.trim()
    if (!body) {
      setFeedback('custom', 'error', M().fbBodyRequired)
      return
    }
    const title = el('custom-title').value.trim() || 'Antigravity'
    const level = el('custom-level').value
    const channelId = el('custom-channel').value || undefined
    el('custom-body').value = ''
    void sendTestOrCustom({ title, body, level, channelId }, 'custom')
  })

  el('bark-repo-link').addEventListener('click', (e) => {
    e.preventDefault()
    if (app.getHostCapabilities()?.openLinks) {
      void app.openLink({ url: 'https://github.com/pc439527/agy-bark' })
    }
  })
}

function applyHostContext(ctx) {
  if (!ctx) return
  if (ctx.locale) state.hostLocale = ctx.locale
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
  if (!state.loading) render()
}

app.ontoolinput = () => {
  state.loading = true
  render()
}

app.ontoolresult = (result) => {
  if (result?.structuredContent && result.structuredContent.settings) {
    state.snapshot = result.structuredContent
    state.loading = false
    render()
  }
}

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx)
}

bindEvents()

await app.connect()
applyHostContext(app.getHostContext())
if (!state.snapshot) {
  await refreshSnapshot()
}
