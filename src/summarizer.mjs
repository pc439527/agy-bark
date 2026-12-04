import { cleanNotificationText, truncateGracefully } from './formatter.mjs'

const SYSTEM_PROMPT_ZH = [
  '你是 iOS 锁屏推送通知文案编辑。请把 AI 编程助手的原始输出提炼成极简、优雅、一眼能看懂的手机通知正文。',
  '要求：',
  '1. 严格使用纯文本，禁止任何 Markdown 符号（不要 #、**、反引号、列表符号）和文件路径/URL。',
  '2. 控制在 1~2 句、最多 75 个汉字以内，直说核心结果；若需要用户回电脑操作，简明点出要做什么。',
  '3. 不要重复标题或状态前缀（如“任务完成：”），直接输出正文。',
].join('\n')

const SYSTEM_PROMPT_EN = [
  'You are an iOS lock-screen push notification copy editor. Distill an AI coding assistant output into a crisp, elegant mobile notification body.',
  'Rules:',
  '1. Plain text only. No Markdown symbols (#, **, backticks, bullets) and no file paths or URLs.',
  '2. Keep it to 1-2 short sentences (under 140 characters). State the key outcome and whether user action is needed.',
  '3. Do not repeat the title or status prefix; output the body directly.',
].join('\n')

export function normalizeAiBaseUrl(input) {
  if (typeof input !== 'string') return ''
  const trimmed = input.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return ''
  }
}

export function buildChatCompletionsUrl(baseUrl) {
  const norm = normalizeAiBaseUrl(baseUrl)
  if (!norm) return ''
  if (norm.endsWith('/chat/completions')) return norm
  return `${norm}/chat/completions`
}

/**
 * Summarize a notification using an OpenAI-compatible chat/completions endpoint.
 * Returns { text, usedAi } — automatically falls back to cleaned local text on any error/timeout.
 */
export async function summarizeForNotification(
  { eventLabel, workspace, userInput, detail, assistantText },
  aiConfig,
  { maxBodyChars = 160, lang = 'zh', fetchImpl = fetch } = {},
) {
  const rawFallback = [detail, assistantText].filter((s) => typeof s === 'string' && s.trim()).join('\n')
  const fallbackText = truncateGracefully(cleanNotificationText(rawFallback), maxBodyChars)

  if (!aiConfig || !aiConfig.enabled) {
    return { text: fallbackText, usedAi: false }
  }

  const endpoint = buildChatCompletionsUrl(aiConfig.baseUrl)
  const model = typeof aiConfig.model === 'string' ? aiConfig.model.trim() : ''
  if (!endpoint || !model) {
    return { text: fallbackText, usedAi: false }
  }

  const contextParts = [
    `项目：${workspace || 'Antigravity'}`,
    `状态：${eventLabel || '通知'}`,
  ]
  if (userInput && userInput.trim()) {
    contextParts.push(`用户需求：${userInput.trim().slice(0, 300)}`)
  }
  if (detail && detail.trim()) {
    contextParts.push(`事件详情：${detail.trim().slice(0, 300)}`)
  }
  if (assistantText && assistantText.trim()) {
    contextParts.push(`助手回复：${assistantText.trim().slice(0, 1500)}`)
  }

  const timeoutMs = Number.isFinite(aiConfig.timeoutMs) ? aiConfig.timeoutMs : 4500
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const headers = { 'content-type': 'application/json; charset=utf-8' }
    if (aiConfig.apiKey && aiConfig.apiKey.trim().length > 0) {
      headers.authorization = `Bearer ${aiConfig.apiKey.trim()}`
    }

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 140,
        messages: [
          { role: 'system', content: lang === 'en' ? SYSTEM_PROMPT_EN : SYSTEM_PROMPT_ZH },
          { role: 'user', content: contextParts.join('\n') },
        ],
      }),
      signal: controller.signal,
    })

    if (!res.ok) {
      return { text: fallbackText, usedAi: false, aiError: `HTTP ${res.status}` }
    }

    const data = await res.json()
    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || content.trim().length === 0) {
      return { text: fallbackText, usedAi: false, aiError: 'empty response' }
    }

    const polished = truncateGracefully(cleanNotificationText(content), maxBodyChars)
    if (!polished) {
      return { text: fallbackText, usedAi: false }
    }
    return { text: polished, usedAi: true }
  } catch (err) {
    return {
      text: fallbackText,
      usedAi: false,
      aiError: controller.signal.aborted ? 'timeout' : (err?.message || 'network'),
    }
  } finally {
    clearTimeout(timer)
  }
}
