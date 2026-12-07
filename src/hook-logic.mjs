import path from 'node:path'
import { cleanNotificationText, truncateGracefully } from './formatter.mjs'
import { getEventMeta } from './settings.mjs'

const STOP_REASON_TO_FLAG = {
  NO_TOOL_CALL: 'completed',
  TERMINAL_STEP_TYPE: 'completed',
  INJECTED_RESPONSE: 'completed',
  ERROR: 'error',
  TERMINAL_CUSTOM_HOOK: 'blocked',
  USER_CANCELED: 'aborted',
  MAX_TOKEN_BUDGET_EXCEEDED: 'maxLimits',
  MAX_INVOCATIONS: 'maxLimits',
  MAX_FORCED_INVOCATIONS: 'maxLimits',
}

/**
 * Derive a clean human-readable workspace title from hook common fields.
 */
export function workspaceTitleOf(hookPayload) {
  const candidates = [
    hookPayload?.cwd,
    Array.isArray(hookPayload?.workspacePaths) ? hookPayload.workspacePaths[0] : '',
  ]
  for (const dir of candidates) {
    if (typeof dir === 'string' && dir.trim().length > 0) {
      const base = path.basename(dir.trim().replace(/[\\/]+$/, ''))
      if (base.length > 0 && base !== path.sep) return base
    }
  }
  return 'Antigravity'
}

/**
 * Map an Antigravity hook stdin payload to a notification intent, or null if not notifiable.
 */
export function intentOfHookPayload(payload, lang = 'zh') {
  if (!payload || typeof payload !== 'object') return null
  const eventName = payload.hookEventName
  const eventMeta = getEventMeta(lang)
  const isEn = lang === 'en'

  if (eventName === 'Stop') {
    const reason = typeof payload.terminationReason === 'string' ? payload.terminationReason : 'NO_TOOL_CALL'
    const flag = STOP_REASON_TO_FLAG[reason]
    if (!flag) return null

    const meta = eventMeta[flag]
    let detail = ''
    if (reason === 'ERROR') {
      detail = typeof payload.error === 'string' && payload.error.trim().length > 0
        ? payload.error.trim()
        : (isEn ? 'Task execution failed' : '任务执行出错')
    } else if (reason === 'TERMINAL_CUSTOM_HOOK') {
      detail = isEn ? 'Execution blocked by a custom hook' : '任务被自定义钩子阻塞或终止'
    } else if (reason === 'MAX_TOKEN_BUDGET_EXCEEDED') {
      detail = isEn ? 'Token budget limit reached' : '已达到 Token 预算上限'
    } else if (reason === 'MAX_INVOCATIONS' || reason === 'MAX_FORCED_INVOCATIONS') {
      detail = isEn ? 'Max invocation limit reached' : '已达到最大执行轮次上限'
    } else if (reason === 'NO_TOOL_CALL' && payload.fullyIdle === false) {
      detail = isEn ? 'Reply completed (background tasks still running)' : '当前回复已完成（仍有后台任务运行中）'
    }

    return {
      flag,
      headline: meta.headline,
      detail,
      includeTranscript: true,
    }
  }

  if (eventName === 'PreToolUse') {
    const toolName = payload.toolCall?.name
    if (toolName === 'ask_question') {
      const questions = payload.toolCall?.args?.questions
      const firstQuestion =
        Array.isArray(questions) && typeof questions[0]?.question === 'string'
          ? questions[0].question.trim()
          : ''
      return {
        flag: 'question',
        headline: eventMeta.question.headline,
        detail: firstQuestion || (isEn ? 'Agent is waiting for your choice or answer' : 'Agent 正在等待你的选择或回答'),
        includeTranscript: false,
      }
    }
    return null
  }

  if (eventName === 'PostToolUse') {
    const toolName = payload.toolCall?.name
    if ((toolName === 'write_file' || toolName === 'edit_file') && !payload.error) {
      const artifactMeta = payload.toolCall?.args?.ArtifactMetadata
      if (artifactMeta && artifactMeta.RequestFeedback === true) {
        const summary =
          typeof artifactMeta.Summary === 'string' && artifactMeta.Summary.trim().length > 0
            ? artifactMeta.Summary.trim()
            : (isEn ? 'Agent submitted a plan for your review' : 'Agent 已提交方案，等待你的确认')
        return {
          flag: 'planReview',
          headline: eventMeta.planReview.headline,
          detail: summary,
          includeTranscript: false,
        }
      }
    }
    if (toolName === 'update_steps' && !payload.error) {
      const steps = payload.toolCall?.args?.steps
      if (!Array.isArray(steps) || steps.length === 0) return null
      const doneSteps = steps.filter((s) => s && s.status === 'done' && typeof s.title === 'string')
      // Skip initial start (0 done) and final all-done (Stop hook fires immediately after)
      if (doneSteps.length === 0 || doneSteps.length >= steps.length) return null

      const latestDone = doneSteps[doneSteps.length - 1].title.trim()
      const nextStep = steps.find((s) => s && s.status === 'in_progress' && typeof s.title === 'string')
      const progress = `${doneSteps.length}/${steps.length}`
      const headline = isEn ? `📌 Step Progress (${progress})` : `📌 步骤进度 (${progress})`
      const lines = [isEn ? `Completed: ${latestDone}` : `已完成：${latestDone}`]
      if (nextStep) {
        lines.push(isEn ? `Next: ${nextStep.title.trim()}` : `下一步：${nextStep.title.trim()}`)
      }
      return {
        flag: 'stepCompleted',
        headline,
        detail: lines.join('\n'),
        includeTranscript: false,
        stepSignature: `${doneSteps.length}/${steps.length}:${latestDone.slice(0, 40)}`,
      }
    }
    return null
  }

  return null
}

/**
 * Build a stable dedup key for a hook event.
 */
export function dedupKeyOfHookPayload(payload, intent) {
  const convId = typeof payload?.conversationId === 'string' && payload.conversationId
    ? payload.conversationId
    : 'unknown'
  const eventName = payload?.hookEventName || 'unknown'
  if (eventName === 'Stop') {
    const execNum = payload?.executionNum ?? 0
    const reason = payload?.terminationReason ?? ''
    const inputHash = typeof payload?.lastUserInput === 'string'
      ? payload.lastUserInput.slice(0, 40)
      : ''
    return `${convId}:Stop:${execNum}:${reason}:${inputHash}`
  }
  if (intent.flag === 'stepCompleted' && intent.stepSignature) {
    return `${convId}:stepCompleted:${intent.stepSignature}`
  }
  const toolId = payload?.toolCall?.id || payload?.stepIdx || ''
  return `${convId}:${eventName}:${intent.flag}:${toolId}`
}

/**
 * Compose the Bark notification body (pure text, without repeating the subtitle headline),
 * cleaning Markdown/file URLs and honoring maxBodyChars.
 */
export function composeBody(intent, settings, assistantText = '', maxCharsOverride = null) {
  const parts = []
  if (intent.detail && intent.detail.length > 0) {
    parts.push(cleanNotificationText(intent.detail))
  }
  if (intent.includeTranscript && settings.includeAssistantText && assistantText.trim().length > 0) {
    const cleanedReply = cleanNotificationText(assistantText)
    if (cleanedReply.length > 0) parts.push(cleanedReply)
  }
  const combined = parts.filter(Boolean).join('\n')
  const limit = Number.isFinite(Number(maxCharsOverride)) && Number(maxCharsOverride) > 0
    ? Number(maxCharsOverride)
    : (settings.maxBodyChars || 160)
  if (!combined) return intent.headline
  return truncateGracefully(combined, limit)
}

/**
 * Return the required stdout JSON contract for a hook event so agy-bark never
 * blocks or breaks the agent execution loop.
 */
export function hookPassThroughOutput(hookEventName) {
  if (hookEventName === 'PreToolUse') {
    return { decision: 'allow' }
  }
  if (hookEventName === 'Stop') {
    return { decision: 'allow' }
  }
  return {}
}
