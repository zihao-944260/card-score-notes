import { createHmac } from 'node:crypto'
import { recordXfyunCall } from './voiceMetrics'
import WebSocket from 'ws'

const host = 'tts-api.xfyun.cn'
export const voice = 'x4_yezi' // 讯飞小露

export function credentials() {
  const { XFYUN_APP_ID: appId, XFYUN_API_KEY: key, XFYUN_API_SECRET: secret } = process.env
  if (!appId || !key || !secret) throw new Error('XFYUN configuration')
  return { appId, key, secret }
}

export function synthesize(
  text: string,
  auth: ReturnType<typeof credentials>,
  roomCode?: string,
): Promise<Buffer> {
  const date = new Date().toUTCString()
  const signature = createHmac('sha256', auth.secret)
    .update(`host: ${host}\ndate: ${date}\nGET /v2/tts HTTP/1.1`)
    .digest('base64')
  const authorization = Buffer.from(
    `api_key="${auth.key}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"`,
  ).toString('base64')
  const params = new URLSearchParams({ host, date, authorization })
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('wss://' + host + '/v2/tts?' + params, { maxPayload: 1024 * 1024 })
    const parts: Buffer[] = []
    let size = 0
    let done = false
    const finish = (error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (error) {
        reject(new Error('XFYUN ' + error))
        ws.terminate()
      } else {
        resolve(Buffer.concat(parts))
        ws.close()
      }
    }
    const timer = setTimeout(() => finish('timeout'), 6000)
    ws.on('error', () => finish('connection'))
    ws.on('close', () => finish('incomplete'))
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          common: { app_id: auth.appId },
          business: { aue: 'lame', sfl: 1, auf: 'audio/L16;rate=16000', vcn: voice, tte: 'UTF8' },
          data: { status: 2, text: Buffer.from(text).toString('base64') },
        }),
        (error) => {
          if (error) finish('send')
          else recordXfyunCall(text, roomCode)
        },
      ),
    )
    ws.on('message', (raw) => {
      if (done) return
      try {
        const { code, data } = JSON.parse(raw.toString())
        if (code !== 0) return finish(Number.isInteger(code) ? String(code) : 'invalid response')
        if (data.audio) {
          const bytes = Buffer.from(data.audio, 'base64')
          size += bytes.length
          if (size > 512000) return finish('size')
          parts.push(bytes)
        }
        if (data.status === 2) finish(size ? undefined : 'empty')
      } catch {
        finish('invalid frame')
      }
    })
  })
}
