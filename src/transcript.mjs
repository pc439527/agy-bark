import fs from 'node:fs'

const MAX_TAIL_BYTES = 64 * 1024

/**
 * Read the tail of an Antigravity transcript.jsonl file and extract the latest
 * visible assistant text from a PLANNER_RESPONSE entry (ignoring thinking).
 */
export function extractLastAssistantText(transcriptPath) {
  if (typeof transcriptPath !== 'string' || transcriptPath.trim().length === 0) return ''
  try {
    const stat = fs.statSync(transcriptPath)
    if (!stat.isFile() || stat.size === 0) return ''

    const readSize = Math.min(stat.size, MAX_TAIL_BYTES)
    const offset = stat.size - readSize
    const fd = fs.openSync(transcriptPath, 'r')
    let chunk
    try {
      const buffer = Buffer.allocUnsafe(readSize)
      fs.readSync(fd, buffer, 0, readSize, offset)
      chunk = buffer.toString('utf8')
    } finally {
      fs.closeSync(fd)
    }

    const lines = chunk.split('\n')
    // If we started mid-file, drop the potentially truncated first line
    const startIdx = offset > 0 ? 1 : 0

    for (let i = lines.length - 1; i >= startIdx; i -= 1) {
      const line = lines[i]?.trim()
      if (!line) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      if (entry?.type === 'PLANNER_RESPONSE' && typeof entry.content === 'string') {
        const cleaned = entry.content.trim()
        if (cleaned.length > 0) return cleaned
      }
    }
  } catch {
    // Transcript missing or unreadable
  }
  return ''
}
