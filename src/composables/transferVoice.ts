import { post } from '@/api/request'
import { isServerMode } from '@/utils/roomMode'

const indexKey = 'transfer_voice_v1'
const ttl = 7 * 86400000
type Entry = { key: string; file: string; time: number }

type VoiceSource = 'local' | 'server' | 'fresh' | 'shared'
function voicePath(room: string, id: string) {
  return '/rooms/' + encodeURIComponent(room) + '/claims/' + encodeURIComponent(id) + '/voice'
}

export function reportPlayback(room: string, id: string, roomVoice: boolean, source: VoiceSource) {
  const send = () =>
    post(voicePath(room, id) + '-played', { roomVoice, source }, { silent: true, timeout: 4000 })
  void send()
    .catch(() => send())
    .catch(() => {})
}

export type VoiceContext = { roomVoice: boolean; pot?: boolean; toName?: string }

export async function voiceFile(
  room: string,
  id: string,
  name: string,
  points: number,
  { roomVoice, pot = false, toName }: VoiceContext = { roomVoice: false },
) {
  if (!id || !isServerMode()) throw new Error('offline')
  const fs = wx.getFileSystemManager()
  const prefix = wx.env.USER_DATA_PATH + '/transfer-'
  const now = Date.now()
  const stored = uni.getStorageSync(indexKey)
  const entries: Entry[] = Array.isArray(stored)
    ? stored.filter((e) => typeof e?.file === 'string' && /^\d+-\d+\.mp3$/.test(e.file))
    : []
  const key = JSON.stringify([pot ? 'xfyun-pot-v1' : 'xfyun-v2', 'x4_yezi', name, points, toName])
  const hit = entries.find((e) => e.key === key && now - e.time < ttl)
  if (hit) {
    try {
      fs.accessSync(prefix + hit.file)
      return { path: prefix + hit.file, source: 'local' as const }
    } catch {
      /* 已清理 */
    }
  }
  const data = await post<{
    source: VoiceSource
    pot?: boolean
    audio: string
    name: string
    toName?: string
    points: number
  }>(voicePath(room, id), { roomVoice }, { silent: true, timeout: 7500 })
  if (
    !data.audio ||
    !!data.pot !== pot ||
    points !== data.points ||
    name !== data.name ||
    data.toName !== toName
  )
    throw new Error('stale transfer')
  const file = now + '-' + Math.floor(Math.random() * 1e9) + '.mp3'
  const keep = entries.filter((e) => e.key !== key && now - e.time < ttl).slice(0, 63)
  for (const entry of entries) {
    if (!keep.includes(entry)) {
      try {
        fs.unlinkSync(prefix + entry.file)
      } catch {
        /* 已清理 */
      }
    }
  }
  fs.writeFileSync(prefix + file, data.audio, 'base64')
  try {
    uni.setStorageSync(indexKey, [{ key, file, time: now }, ...keep])
  } catch (error) {
    fs.unlinkSync(prefix + file)
    throw error
  }
  return { path: prefix + file, source: data.source }
}
