import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps'

const app = new App({ name: 'agy-bark-toggle', version: '0.5.0' }, {})

const state = {
  busy: false,
  hostLocale: navigator.language || 'zh-CN',
  session: null,
  channels: [],
  tracking: { defaultNewConversation: true },
  globalEnabled: true,
  language: 'auto',
}

function isEn() {
  if (state.language === 'en') return true
  if (state.language === 'zh') return false
  return !String(state.hostLocale || 'zh').toLowerCase().startsWith('zh')
}

function el(id) {
  return document.getElementById(id)
}

function bellSvg(on) {
  if (on) {
    return `<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>`
  }
  return `<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><line x1="2" y1="2" x2="22" y2="22"/>`
}

function render() {
  const en = isEn()
  const sess = state.session
  const bellBtn = el('btn-bell')
  const toggleBtn = el('btn-toggle')
  const inheritBtn = el('btn-inherit')
  const channelsRow = el('channels-row')

  if (!sess) {
    el('title').textContent = en ? 'Loading conversation status…' : '正在加载对话通知状态…'
    el('sub').textContent = ''
    bellBtn.disabled = true
    toggleBtn.disabled = true
    return
  }

  const on = Boolean(sess.effectiveEnabled)
  bellBtn.disabled = state.busy
  toggleBtn.disabled = state.busy
  inheritBtn.disabled = state.busy
  bellBtn.classList.toggle('on', on)
  el('icon-bell').innerHTML = bellSvg(on)

  const displayName = sess.title || sess.workspace || (en ? 'Current Conversation' : '当前对话')
  el('title').textContent = `${on ? '🔔' : '🔕'} ${displayName}`

  let statusText
  if (!state.globalEnabled) {
    statusText = en ? 'Global notifications are paused' : '全局自动推送已暂停'
  } else if (sess.override === 'on') {
    statusText = en ? 'Tracking enabled for this chat' : '已为此对话单独开启通知跟踪'
  } else if (sess.override === 'off') {
    statusText = en ? 'Muted for this chat' : '已静音此对话通知'
  } else {
    statusText = on
      ? (en ? 'Following default (Notify ON)' : '跟随默认设置（开启通知）')
      : (en ? 'Following default (Silent)' : '跟随默认设置（静默）')
  }
  el('sub').textContent = statusText

  toggleBtn.textContent = on ? (en ? 'Mute' : '静音') : (en ? 'Track' : '开启跟踪')
  inheritBtn.textContent = en ? 'Reset Default' : '恢复默认'
  inheritBtn.classList.toggle('hidden', sess.override === null)

  const enabledChannels = (state.channels || []).filter((c) => c.enabled && c.configured)
  if (enabledChannels.length <= 1) {
    channelsRow.classList.add('hidden')
    return
  }

  channelsRow.classList.remove('hidden')
  channelsRow.innerHTML = ''

  const lbl = document.createElement('span')
  lbl.className = 'channels-label'
  lbl.textContent = en ? 'Channels:' : '推送通道：'
  channelsRow.appendChild(lbl)

  const selectedIds = Array.isArray(sess.channelIds) ? sess.channelIds : null
  const allBtn = document.createElement('button')
  allBtn.type = 'button'
  allBtn.className = `pill-btn ${!selectedIds ? 'active' : ''}`
  allBtn.textContent = en ? 'All' : '全部'
  allBtn.disabled = state.busy
  allBtn.addEventListener('click', () => void updateTracking({ channelIds: null }))
  channelsRow.appendChild(allBtn)

  for (const ch of enabledChannels) {
    const active = selectedIds ? selectedIds.includes(ch.id) : false
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `pill-btn ${active ? 'active' : ''}`
    btn.textContent = ch.name
    btn.disabled = state.busy
    btn.addEventListener('click', () => {
      const next = new Set(selectedIds || [])
      if (next.has(ch.id)) next.delete(ch.id)
      else next.add(ch.id)
      void updateTracking({ channelIds: next.size > 0 ? [...next] : null })
    })
    channelsRow.appendChild(btn)
  }
}

async function updateTracking(patch) {
  if (!state.session) return
  state.busy = true
  render()
  try {
    const res = await app.callServerTool({
      name: 'bark_set_session_tracking',
      arguments: {
        conversationId: state.session.conversationId,
        ...patch,
      },
    })
    const sc = res?.structuredContent
    if (sc?.ok && sc.session) {
      state.session = sc.session
      if (sc.snapshot) {
        state.channels = sc.snapshot.channels || state.channels
        state.tracking = sc.snapshot.settings?.tracking || state.tracking
        state.globalEnabled = Boolean(sc.snapshot.settings?.enabled)
        state.language = sc.snapshot.settings?.language || state.language
      }
    }
  } finally {
    state.busy = false
    render()
  }
}

function toggleOnOff() {
  if (!state.session) return
  const nextOverride = state.session.effectiveEnabled ? 'off' : 'on'
  void updateTracking({ override: nextOverride })
}

el('btn-bell').addEventListener('click', toggleOnOff)
el('btn-toggle').addEventListener('click', toggleOnOff)
el('btn-inherit').addEventListener('click', () => void updateTracking({ override: null }))

function applyHost(ctx) {
  if (!ctx) return
  if (ctx.locale) state.hostLocale = ctx.locale
  if (ctx.theme) applyDocumentTheme(ctx.theme)
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables)
  render()
}

app.ontoolresult = (result) => {
  const sc = result?.structuredContent
  if (sc && sc.session) {
    state.session = sc.session
    state.channels = sc.channels || []
    state.tracking = sc.tracking || state.tracking
    state.globalEnabled = sc.globalEnabled !== false
    state.language = sc.language || 'auto'
    render()
  }
}

app.onhostcontextchanged = (ctx) => applyHost(ctx)

await app.connect()
applyHost(app.getHostContext())
render()
