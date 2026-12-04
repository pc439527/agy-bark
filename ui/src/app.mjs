import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps'

const BARK_SOUNDS = [
  { value: '', label: '默认（跟随 Bark App）' },
  { value: 'minuet', label: 'minuet' },
  { value: 'bell', label: 'bell' },
  { value: 'chime', label: 'chime' },
  { value: 'glass', label: 'glass' },
  { value: 'horn', label: 'horn' },
  { value: 'multiwayinvitation', label: 'multiwayinvitation' },
  { value: 'newmail', label: 'newmail' },
  { value: 'paymentsuccess', label: 'paymentsuccess' },
  { value: 'silence', label: 'silence（静音）' },
]

const LEVEL_LABELS = {
  active: { text: 'active', cls: 'badge-active' },
  timeSensitive: { text: 'timeSensitive', cls: 'badge-urgent' },
  passive: { text: 'passive', cls: 'badge-passive' },
}

const app = new App({ name: 'agy-bark', version: '0.1.0' }, {})

const state = {
  loading: true,
  snapshot: null,
  busy: false,
  urlFeedback: null,
  contentFeedback: null,
}

function el(id) {
  return document.getElementById(id)
}

function showFeedback(target, type, text) {
  state[target] = text ? { type, text } : null
  renderFeedback()
}

function renderFeedback() {
  for (const [key, domId] of [
    ['urlFeedback', 'url-feedback'],
    ['contentFeedback', 'content-feedback'],
  ]) {
    const node = el(domId)
    if (!node) continue
    const fb = state[key]
    if (!fb) {
      node.textContent = ''
      node.className = 'feedback hidden'
    } else {
      node.textContent = fb.text
      node.className = `feedback feedback-${fb.type}`
    }
  }
}

function formatTime(iso) {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('zh-CN', { hour12: false })
  } catch {
    return iso
  }
}

function render() {
  const loadingView = el('loading-view')
  const mainView = el('main-view')

  if (state.loading || !state.snapshot) {
    loadingView.classList.remove('hidden')
    mainView.classList.add('hidden')
    return
  }

  loadingView.classList.add('hidden')
  mainView.classList.remove('hidden')

  const { urlConfigured, urlMasked, settings, eventMeta, lastStatus } = state.snapshot

  // Master toggle
  const enabledInput = el('master-enabled')
  enabledInput.checked = Boolean(settings.enabled)
  el('master-status-pill').textContent = settings.enabled ? '已启用' : '已暂停'
  el('master-status-pill').className = `pill ${settings.enabled ? 'pill-on' : 'pill-off'}`

  // URL section
  const urlInput = el('bark-url-input')
  urlInput.placeholder = urlConfigured
    ? `已配置：${urlMasked}（粘贴新地址可替换）`
    : 'https://api.day.app/你的key（支持直接粘贴 curl 示例）'

  const badge = el('url-config-badge')
  if (urlConfigured) {
    badge.textContent = `已配置 · ${urlMasked}`
    badge.className = 'pill pill-on'
  } else {
    badge.textContent = '未配置'
    badge.className = 'pill pill-warn'
  }

  el('btn-clear-url').disabled = !urlConfigured || state.busy
  el('btn-test-push').disabled = !urlConfigured || state.busy

  // Events list
  const eventsContainer = el('events-list')
  eventsContainer.innerHTML = ''
  for (const [key, meta] of Object.entries(eventMeta || {})) {
    const row = document.createElement('label')
    row.className = 'event-row'

    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = Boolean(settings.events[key])
    checkbox.disabled = state.busy
    checkbox.addEventListener('change', () => {
      void savePatch({ events: { [key]: checkbox.checked } }, 'urlFeedback')
    })

    const textWrap = document.createElement('div')
    textWrap.className = 'event-text'

    const titleLine = document.createElement('div')
    titleLine.className = 'event-title'
    const headlineSpan = document.createElement('span')
    headlineSpan.textContent = meta.headline
    titleLine.appendChild(headlineSpan)

    const lvl = LEVEL_LABELS[meta.level] || LEVEL_LABELS.active
    const lvlBadge = document.createElement('span')
    lvlBadge.className = `level-badge ${lvl.cls}`
    lvlBadge.textContent = lvl.text
    titleLine.appendChild(lvlBadge)

    const descLine = document.createElement('div')
    descLine.className = 'event-desc'
    descLine.textContent = meta.description

    textWrap.appendChild(titleLine)
    textWrap.appendChild(descLine)

    row.appendChild(checkbox)
    row.appendChild(textWrap)
    eventsContainer.appendChild(row)
  }

  // Content options
  el('include-assistant-text').checked = Boolean(settings.includeAssistantText)
  const maxBodyInput = el('max-body-chars')
  if (document.activeElement !== maxBodyInput) {
    maxBodyInput.value = String(settings.maxBodyChars)
  }
  const groupInput = el('bark-group')
  if (document.activeElement !== groupInput) {
    groupInput.value = settings.group || 'Antigravity'
  }
  const soundSelect = el('bark-sound')
  if (soundSelect.options.length === 0) {
    for (const opt of BARK_SOUNDS) {
      const optionEl = document.createElement('option')
      optionEl.value = opt.value
      optionEl.textContent = opt.label
      soundSelect.appendChild(optionEl)
    }
  }
  if (
    settings.sound &&
    !BARK_SOUNDS.some((s) => s.value === settings.sound) &&
    ![...soundSelect.options].some((o) => o.value === settings.sound)
  ) {
    const customOpt = document.createElement('option')
    customOpt.value = settings.sound
    customOpt.textContent = settings.sound
    soundSelect.appendChild(customOpt)
  }
  soundSelect.value = settings.sound || ''

  // Last push status
  const statusBox = el('last-status-box')
  if (lastStatus) {
    statusBox.innerHTML = ''
    const dot = document.createElement('span')
    dot.className = `status-dot ${lastStatus.ok ? 'dot-ok' : 'dot-err'}`
    const info = document.createElement('div')
    info.className = 'status-info'
    const line1 = document.createElement('div')
    line1.className = 'status-main'
    line1.textContent = `${lastStatus.ok ? '成功' : '失败'} · ${lastStatus.title || 'Antigravity'} (${lastStatus.event || 'hook'})`
    const line2 = document.createElement('div')
    line2.className = 'status-sub'
    line2.textContent = `${lastStatus.message || ''} · ${formatTime(lastStatus.timestamp)}`
    info.appendChild(line1)
    info.appendChild(line2)
    statusBox.appendChild(dot)
    statusBox.appendChild(info)
  } else {
    statusBox.innerHTML = '<span class="muted">暂无推送记录</span>'
  }

  renderFeedback()
}

async function refreshSnapshot() {
  try {
    const result = await app.callServerTool({ name: 'bark_get_settings', arguments: {} })
    if (result?.structuredContent) {
      state.snapshot = result.structuredContent
      state.loading = false
      render()
    }
  } catch (err) {
    state.loading = false
    showFeedback('urlFeedback', 'error', `加载配置失败：${err?.message || '未知错误'}`)
    render()
  }
}

async function savePatch(patch, feedbackTarget = 'urlFeedback') {
  state.busy = true
  render()
  try {
    const result = await app.callServerTool({
      name: 'bark_save_settings',
      arguments: patch,
    })
    const sc = result?.structuredContent
    if (sc?.ok && sc.snapshot) {
      state.snapshot = sc.snapshot
      showFeedback(feedbackTarget, 'success', '设置已保存')
    } else {
      showFeedback(feedbackTarget, 'error', sc?.error || '保存失败')
    }
  } catch (err) {
    showFeedback(feedbackTarget, 'error', `保存失败：${err?.message || '未知错误'}`)
  } finally {
    state.busy = false
    render()
  }
}

function bindEvents() {
  el('master-enabled').addEventListener('change', (e) => {
    void savePatch({ enabled: e.target.checked }, 'urlFeedback')
  })

  const saveUrl = () => {
    const input = el('bark-url-input')
    const val = input.value.trim()
    if (!val) {
      showFeedback('urlFeedback', 'error', '请先输入或粘贴 Bark 推送地址')
      return
    }
    input.value = ''
    void savePatch({ barkUrl: val }, 'urlFeedback')
  }

  el('btn-save-url').addEventListener('click', saveUrl)
  el('bark-url-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      saveUrl()
    }
  })

  el('btn-clear-url').addEventListener('click', async () => {
    state.busy = true
    render()
    try {
      const result = await app.callServerTool({ name: 'bark_clear_url', arguments: {} })
      if (result?.structuredContent?.snapshot) {
        state.snapshot = result.structuredContent.snapshot
        showFeedback('urlFeedback', 'success', '已清除 Bark 推送地址')
      }
    } catch (err) {
      showFeedback('urlFeedback', 'error', `清除失败：${err?.message || '未知错误'}`)
    } finally {
      state.busy = false
      render()
    }
  })

  el('btn-test-push').addEventListener('click', async () => {
    state.busy = true
    showFeedback('urlFeedback', 'info', '正在发送测试推送…')
    render()
    try {
      const result = await app.callServerTool({ name: 'bark_test_push', arguments: {} })
      const sc = result?.structuredContent
      if (sc?.snapshot) state.snapshot = sc.snapshot
      if (sc?.ok) {
        showFeedback('urlFeedback', 'success', sc.message || '测试推送已发送')
      } else {
        showFeedback('urlFeedback', 'error', sc?.error || '测试推送失败')
      }
    } catch (err) {
      showFeedback('urlFeedback', 'error', `测试推送失败：${err?.message || '未知错误'}`)
    } finally {
      state.busy = false
      render()
    }
  })

  el('include-assistant-text').addEventListener('change', (e) => {
    void savePatch({ includeAssistantText: e.target.checked }, 'contentFeedback')
  })

  el('btn-save-content').addEventListener('click', () => {
    const rawChars = el('max-body-chars').value.trim()
    const chars = Number(rawChars)
    if (!Number.isFinite(chars) || chars < 1 || chars > 4000) {
      showFeedback('contentFeedback', 'error', '正文长度上限需在 1 ~ 4000 之间')
      return
    }
    const group = el('bark-group').value.trim() || 'Antigravity'
    const sound = el('bark-sound').value
    void savePatch(
      {
        maxBodyChars: Math.round(chars),
        group,
        sound,
      },
      'contentFeedback',
    )
  })

  el('btn-refresh-status').addEventListener('click', () => {
    void refreshSnapshot()
  })

  el('bark-repo-link').addEventListener('click', (e) => {
    e.preventDefault()
    const caps = app.getHostCapabilities()
    if (caps?.openLinks) {
      void app.openLink({ url: 'https://github.com/Finb/Bark' })
    }
  })
}

function applyHostContext(ctx) {
  if (!ctx) return
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
}

// Register handlers BEFORE connecting so no initial tool result is missed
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
