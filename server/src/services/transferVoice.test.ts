import { EventEmitter } from 'node:events'
import WebSocket from 'ws'
vi.mock('ws', () => ({ default: vi.fn() }))
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { recordXfyunCall } from './voiceMetrics'
vi.mock('./voiceMetrics', () => ({ recordXfyunCall: vi.fn() }))
import { announcement, potAnnouncement, transferVoice } from './transferVoice'

it('按积分原值播报并清理昵称', () => {
  expect(potAnnouncement('小明🐱', 20)).toBe('小明领取本次底池积分二十分。')
  expect(potAnnouncement('小红', 105)).toBe('小红领取本次底池积分一百零五分。')
  expect(announcement('底池', 20, '小红')).toBe('底池转给小红二十积分。')
  expect(announcement('小明🐱', 20)).toBe('收到小明转送二十分。')
  expect(announcement('小明', 20, '小红')).toBe('小明转给小红二十积分。')
  expect(announcement('🚀', 10010)).toBe('收到牌友转送一万零一十分。')
  expect(announcement('甲', 1000000)).toBe('收到甲转送一百万分。')
})

it('并发和重复播报只合成一次，超过上限仍可读取缓存', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'card-voice-'))
  const send = vi.fn((_packet: string, callback: () => void) => callback())
  function socket() {
    const ws = Object.assign(new EventEmitter(), { send, close: vi.fn(), terminate: vi.fn() })
    queueMicrotask(() => {
      ws.emit('open')
      ws.emit('message', JSON.stringify({ code: 0, data: { status: 1, audio: 'bQ==' } }))
      ws.emit('message', JSON.stringify({ code: 0, data: { status: 2, audio: 'cDM=' } }))
    })
    return ws as unknown as WebSocket
  }
  vi.mocked(WebSocket).mockImplementation(socket)
  vi.stubEnv('XFYUN_APP_ID', 'test')
  vi.stubEnv('XFYUN_API_KEY', 'key')
  vi.stubEnv('XFYUN_API_SECRET', 'secret')
  vi.stubEnv('TTS_CACHE_DIR', dir)
  vi.stubEnv('TTS_DAILY_LIMIT', '1')
  try {
    const text = announcement('甲', 10)
    const audio = Buffer.from('mp3').toString('base64')
    expect(await Promise.all([transferVoice(text, '1234'), transferVoice(text, '5678')])).toEqual([
      { audio, source: 'fresh' },
      { audio, source: 'shared' },
    ])
    await expect(transferVoice(announcement('甲', 11))).rejects.toThrow('quota')
    expect(await transferVoice(text)).toEqual({ audio, source: 'server' })
    expect(recordXfyunCall).toHaveBeenCalledTimes(1)
    expect(recordXfyunCall).toHaveBeenCalledWith(text, '1234')
    expect(send).toHaveBeenCalledTimes(1)
    const packet = JSON.parse(send.mock.calls[0][0])
    expect(packet.business).toMatchObject({ vcn: 'x4_yezi', aue: 'lame', sfl: 1 })
    expect(Buffer.from(packet.data.text, 'base64').toString()).toBe(text)
    vi.stubEnv('TTS_DAILY_LIMIT', '5')
    vi.mocked(WebSocket).mockImplementationOnce(function () {
      const ws = Object.assign(new EventEmitter(), { terminate: vi.fn() })
      queueMicrotask(() => {
        ws.emit('message', JSON.stringify({ code: 0, data: { status: 1, audio: 'bQ==' } }))
        ws.emit('close')
      })
      return ws as unknown as WebSocket
    })
    await expect(transferVoice('中断')).rejects.toThrow('incomplete')
    expect(await transferVoice('中断')).toEqual({ audio, source: 'fresh' })
    expect(recordXfyunCall).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true })
  }
})
