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

const LEVEL_BADGE = {
  active: { text: 'active', cls: 'pill-info' },
  timeSensitive: { text: 'timeSensitive', cls: 'pill-warn' },
  passive: { text: 'passive', cls: 'pill-muted' },
}

const CHART_COLORS = ['#4c8dff', '#f59e0b', '#34d399', '#a78bfa', '#f472b6', '#38bdf8']

const app = new App({ name: 'agy-bark', version: '0.4.0' }, {})

const state = {
  loading: true,
  snapshot: null,
  hostLocale: navigator.language || 'zh-CN',
  tab: 'overview',
  range: 'today',
  status: 'all',
  heatMode: 'all',
  search: '',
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

function setFeedback(area, type, text) {
  state.feedback[area] = text ? { type, text } : null
  renderFeedback()
}

function renderFeedback() {
  for (const [area, domId] of [
    ['overview', 'overview-feedback'],
    ['history', 'history-feedback'],
    ['rules', 'rules-feedback'],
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

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderOverview() {
  const m = M()
  const { urlConfigured, urlMasked, settings, dashboard } = state.snapshot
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
  const totalEvents = Object.keys(settings.events || {}).length || 7
  const channelEl = el('kpi-channel')
  if (!urlConfigured) {
    channelEl.textContent = m.channelUnset
    channelEl.style.color = 'var(--warn)'
  } else if (!settings.enabled) {
    channelEl.textContent = m.channelPaused
    channelEl.style.color = 'var(--text-2)'
  } else {
    channelEl.textContent = m.channelReady
    channelEl.style.color = 'var(--ok)'
  }
  el('kpi-channel-meta').textContent = urlConfigured
    ? m.channelMetaReady(urlMasked, enabledEvents, totalEvents)
    : m.channelMetaUnset(enabledEvents, totalEvents)
  el('kpi-channel-extra').textContent = settings.quietHours?.enabled
    ? m.quietOn(settings.quietHours.start, settings.quietHours.end)
    : m.quietOff

  el('btn-quick-test').disabled = !urlConfigured || state.busy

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
        `${item.title} ${item.workspace} ${item.bodyPreview} ${item.event} ${item.message}`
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

    const resendBtn = document.createElement('button')
    resendBtn.className = 'btn btn-sm'
    resendBtn.type = 'button'
    resendBtn.textContent = m.historyResend
    resendBtn.disabled = !state.snapshot.urlConfigured || state.busy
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

function renderSettings() {
  const m = M()
  const { urlConfigured, urlMasked, settings } = state.snapshot

  el('master-enabled').checked = Boolean(settings.enabled)

  const urlInput = el('bark-url-input')
  urlInput.placeholder = urlConfigured ? m.urlPhConfigured(urlMasked) : m.urlPhUnconfigured

  const badge = el('url-config-badge')
  if (urlConfigured) {
    badge.textContent = m.badgeConfigured(urlMasked)
    badge.className = 'pill pill-ok'
  } else {
    badge.textContent = m.badgeUnconfigured
    badge.className = 'pill pill-warn'
  }

  el('btn-clear-url').disabled = !urlConfigured || state.busy
  el('btn-test-push').disabled = !urlConfigured || state.busy
  el('btn-send-custom').disabled = !urlConfigured || state.busy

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
      setFeedback(feedbackArea, 'success', currentLang() === 'en' ? M().fbSent : (sc.message || M().fbSent))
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
    void savePatch({ enabled: e.target.checked }, 'url')
  })

  const saveUrl = () => {
    const input = el('bark-url-input')
    const val = input.value.trim()
    if (!val) {
      setFeedback('url', 'error', M().fbUrlRequired)
      return
    }
    input.value = ''
    void savePatch({ barkUrl: val }, 'url')
  }

  el('btn-save-url').addEventListener('click', saveUrl)
  el('bark-url-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      saveUrl()
    }
  })

  el('btn-test-push').addEventListener('click', () => void sendTestOrCustom({}, 'url'))

  el('btn-clear-url').addEventListener('click', async () => {
    state.busy = true
    render()
    try {
      const result = await app.callServerTool({
        name: 'bark_clear_url',
        arguments: { range: state.range, status: state.status },
      })
      if (result?.structuredContent?.snapshot) {
        state.snapshot = result.structuredContent.snapshot
        setFeedback('url', 'success', M().fbUrlCleared)
      }
    } catch (err) {
      setFeedback('url', 'error', err?.message || 'Error')
    } finally {
      state.busy = false
      render()
    }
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
    el('custom-body').value = ''
    void sendTestOrCustom({ title, body, level }, 'custom')
  })

  el('bark-repo-link').addEventListener('click', (e) => {
    e.preventDefault()
    if (app.getHostCapabilities()?.openLinks) {
      void app.openLink({ url: 'https://github.com/Finb/Bark' })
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
