import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ChannelSendError } from './feishu.mjs'

const execFileAsync = promisify(execFile)

/**
 * Send a native macOS notification safely using osascript argv (no AppleScript string interpolation).
 */
export async function sendMacosNotification(
  payload,
  { timeoutMs = 4000, platform = process.platform, execFileImpl = execFileAsync } = {},
) {
  if (platform !== 'darwin') {
    throw new ChannelSendError('macOS 本地通知仅支持在 macOS 环境下运行', 'UNSUPPORTED_PLATFORM')
  }

  const body = String(payload.body || payload.subtitle || 'Antigravity').slice(0, 500)
  const title = String(payload.title || 'Antigravity').slice(0, 120)
  const subtitle = String(payload.subtitle || '').slice(0, 120)
  const sound = typeof payload.sound === 'string' ? payload.sound.trim().slice(0, 64) : ''

  const scriptLines = ['on run argv']
  if (sound) {
    scriptLines.push(
      'display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv) sound name (item 4 of argv)',
    )
  } else {
    scriptLines.push(
      'display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv)',
    )
  }
  scriptLines.push('end run')

  const args = []
  for (const line of scriptLines) {
    args.push('-e', line)
  }
  args.push('--', body, title, subtitle)
  if (sound) args.push(sound)

  try {
    await execFileImpl('osascript', args, { timeout: timeoutMs })
  } catch (error) {
    if (error instanceof ChannelSendError) throw error
    throw new ChannelSendError('macOS 本地通知调用失败（请检查系统通知权限）', 'OSASCRIPT_ERROR')
  }
}
