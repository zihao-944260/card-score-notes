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
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token
  }

  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
    WX_APPID
  )}&secret=${encodeURIComponent(WX_SECRET)}`

  const resp = await fetch(url)
  const data = (await resp.json()) as { access_token?: string; expires_in?: number }

  if (!data.access_token) {
    throw new Error('获取 access_token 失败')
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
 * @returns base64 图片 + 过期时间
 */
export async function getQrcode(scene: string): Promise<QrcodeResult> {
  const token = await getAccessToken()
  const url = `https://api.weixin.qq.com/cgi-bin/wxacode/getUnlimited?access_token=${token}`

  const body = {
    scene,
    page: 'pages/scan/index',
    checkPath: false,
    envVersion: process.env.NODE_ENV === 'production' ? 'release' : 'trial'
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })

  if (!resp.ok) {
    const errText = await resp.text()
    throw new Error(`wxacode.getUnlimited 失败: ${errText}`)
  }

  const buf = Buffer.from(await resp.arrayBuffer())

  // 保存临时文件
  const qrcodeDir = path.join(process.cwd(), 'public', 'qrcodes')
  if (!fs.existsSync(qrcodeDir)) {
    fs.mkdirSync(qrcodeDir, { recursive: true })
  }
  const fileName = `room-${scene}-${Date.now()}.png`
  const filePath = path.join(qrcodeDir, fileName)
  fs.writeFileSync(filePath, buf)

  const baseUrl = process.env.BASE_URL || 'http://localhost:3000'
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString() // 24h

  return {
    imageUrl: `${baseUrl}/public/qrcodes/${fileName}`,
    expiresAt
  }
}
