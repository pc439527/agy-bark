/**
 * Clean Markdown / file:// links / code fences into crisp plain text
 * suitable for iOS lock-screen push notifications.
 */
export function cleanNotificationText(raw) {
  if (typeof raw !== 'string') return ''
  let text = raw.replace(/\r\n/g, '\n')

  // Collapse fenced code blocks to a compact marker
  text = text.replace(/```[\s\S]*?```/g, '[代码片段]')

  // Replace markdown links [label](url) -> label (strip ugly file:/// paths)
  text = text.replace(/\[([^\]]+)\]\((?:file|https?|customization|sidecar):\/\/[^)]+\)/gi, '$1')

  // Strip bare file:// URLs
  text = text.replace(/file:\/\/[^\s)]+/gi, '')

  // Strip headings, bold/italic, inline code, blockquotes, list markers
  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '· ')
    .replace(/^\s*\d+\.\s+/gm, '')

  // Collapse excessive blank lines and trim each line
  text = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim()

  return text
}

/**
 * Truncate text cleanly at a character limit, preferring sentence boundaries when close.
 */
export function truncateGracefully(text, maxChars = 160) {
  const cleaned = typeof text === 'string' ? text.trim() : ''
  if (cleaned.length <= maxChars) return cleaned
  const slice = cleaned.slice(0, maxChars)
  // Try to break at a natural Chinese/English punctuation near the end
  const lastBreak = Math.max(
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
    slice.lastIndexOf('\n'),
    slice.lastIndexOf('. '),
  )
  if (lastBreak >= Math.floor(maxChars * 0.55)) {
    return `${slice.slice(0, lastBreak + 1).trim()}`
  }
  return `${slice.trim()}…`
}
