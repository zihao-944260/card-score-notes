import { credentials, synthesize, voice } from './xfyun'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, unlink, writeFile, open } from 'node:fs/promises'
import { join } from 'node:path'

type VoiceResult = { audio: string; source: 'server' | 'fresh' | 'shared' }
const pending = new Map<string, Promise<VoiceResult>>()
const ttl = 7 * 86400000
let nextCleanup = 0

function spokenName(name: string) {
  return name.replace(/[^\p{L}\p{N}]/gu, '') || '牌友'
}
function spokenPoints(points: number) {
  const digits = '零一二三四五六七八九'
  function number(n: number): string {
    if (n < 10) return digits[n]
    for (const [base, unit] of [
      [10000, '万'],
      [1000, '千'],
      [100, '百'],
      [10, '十'],
    ] as const) {
      if (n < base) continue
      const rest = n % base
      return (
        number(Math.floor(n / base)) +
        unit +
        (rest ? (rest < base / 10 ? '零' : '') + number(rest) : '')
      )
    }
    throw new Error('Invalid points')
  }
  return number(points).replace(/^一十/, '十')
}

export function potAnnouncement(recipient: string, points: number) {
  return spokenName(recipient) + '领取本次底池积分' + spokenPoints(points) + '分。'
}

export function announcement(name: string, points: number, toName?: string) {
  const nick = spokenName(name)
  const value = spokenPoints(points)
  return toName
    ? nick + '转给' + spokenName(toName) + value + '积分。'
    : '收到' + nick + '转送' + value + '分。'
}

// 单实例部署，按北京时间累计实际发给讯飞的请求，失败也占额度。
async function reserve(dir: string) {
  const limit = Number(process.env.TTS_DAILY_LIMIT ?? 490)
  const day = new Date(Date.now() + 28800000).toISOString().slice(0, 10)
  const file = await open(join(dir, day + '.count'), 'a')
  try {
    await file.write('1')
    if (!Number.isSafeInteger(limit) || (await file.stat()).size > limit) throw new Error('quota')
  } finally {
    await file.close()
  }
}

async function load(
  dir: string,
  key: string,
  text: string,
  roomCode?: string,
): Promise<VoiceResult> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const now = Date.now()
  if (now >= nextCleanup) {
    nextCleanup = now + 3600000
    void readdir(dir)
      .then(async (files) => {
        for (const f of files) {
          if (/^\d+-[a-f0-9]{64}\.mp3/.test(f) && Number(f.split('-')[0]) < now - ttl)
            await unlink(join(dir, f)).catch(() => {})
        }
      })
      .catch(() => {})
  }
  // 以周为单位轮换文件名，避免长期保存昵称音频。
  const path = join(dir, Math.floor(now / ttl) * ttl + '-' + key + '.mp3')
  const cached = await readFile(path).catch(() => null)
  if (cached) return { audio: cached.toString('base64'), source: 'server' }
  const auth = credentials()
  await reserve(dir)
  const bytes = await synthesize(text, auth, roomCode)
  const temp = path + '.' + randomUUID()
  await writeFile(temp, bytes, { mode: 0o600 })
  await rename(temp, path)
  return { audio: bytes.toString('base64'), source: 'fresh' }
}

export function transferVoice(text: string, roomCode?: string) {
  const dir = process.env.TTS_CACHE_DIR || '.transfer-voice'
  const key = createHash('sha256')
    .update(JSON.stringify(['xfyun-v2', voice, text]))
    .digest('hex')
  const current = pending.get(key)
  if (current)
    return current.then(({ audio, source }): VoiceResult => ({
      audio,
      source: source === 'server' ? 'server' : 'shared',
    }))
  const task = load(dir, key, text, roomCode).finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}
