/**
 * 微信 wxacode.getUnlimited 适配（§6.4）
 * 生成小程序码（scene=4位房号）
 * access_token 缓存 + 自动刷新
 */
import fs from 'fs'
import path from 'path'

const WX_APPID = process.env.WX_APPID || ''
const WX_SECRET = process.env.WX_SECRET || ''

// access_token 缓存
let cachedToken: { token: string; expiresAt: number } | null = null

async function getAccessToken(): Promise<string> {
  if (!WX_APPID || !WX_SECRET) {
    throw new Error('未配置 WX_APPID 或 WX_SECRET')
  }
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token
  }

  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
    WX_APPID
  )}&secret=${encodeURIComponent(WX_SECRET)}`

  const resp = await fetch(url)
  const data = (await resp.json()) as { access_token?: string; expires_in?: number; errcode?: number; errmsg?: string }

  if (!data.access_token) {
    throw new Error(`获取 access_token 失败${data.errcode ? ` (${data.errcode}: ${data.errmsg || '未知错误'})` : ''}`)
  }

  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 7200) * 1000
  }

  return cachedToken.token
}

export interface QrcodeResult {
  imageUrl: string
  expiresAt: string
}

/**
 * 生成小程序码（wxacode.getUnlimited）
 * @param scene 4 位房号
 * @returns 图片访问地址 + 过期时间
 */
export async function getQrcode(scene: string, requestBaseUrl: string): Promise<QrcodeResult> {
  const token = await getAccessToken()
  const url = `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${token}`

  const body = {
    scene,
    page: 'pages/scan/index',
    check_path: false,
    env_version: process.env.NODE_ENV === 'production' ? 'release' : 'trial'
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })

  const buf = Buffer.from(await resp.arrayBuffer())
  // 微信接口业务错误也可能以 HTTP 200 返回 JSON，不能把错误响应保存成 .png。
  if (!resp.ok || !buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    const responseText = buf.toString('utf8').slice(0, 500)
    try {
      const data = JSON.parse(responseText) as { errcode?: number; errmsg?: string }
      if (typeof data.errcode === 'number') {
        throw new Error(`微信小程序码接口失败（${data.errcode}）：${data.errmsg || '未提供错误说明'}`)
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('微信小程序码接口失败')) throw err
    }
    throw new Error(`微信小程序码接口返回非图片响应（HTTP ${resp.status}）`)
  }

  // 保存临时文件
  const qrcodeDir = path.join(process.cwd(), 'public', 'qrcodes')
  if (!fs.existsSync(qrcodeDir)) {
    fs.mkdirSync(qrcodeDir, { recursive: true })
  }
  const fileName = `room-${scene}-${Date.now()}.png`
  const filePath = path.join(qrcodeDir, fileName)
  fs.writeFileSync(filePath, buf)

  const baseUrl = (process.env.BASE_URL || requestBaseUrl).replace(/\/$/, '')
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString() // 24h

  return {
    imageUrl: `${baseUrl}/public/qrcodes/${fileName}`,
    expiresAt
  }
}
