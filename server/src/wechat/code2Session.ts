/**
 * 微信 code2Session 适配（§6.4）
 * wx.login code → 服务端换 openid
 * appid/secret 从 .env 读，不硬编码
 */

const WX_APPID = process.env.WX_APPID || ''
const WX_SECRET = process.env.WX_SECRET || ''

export interface Code2SessionResult {
  openid: string
  sessionKey?: string
  unionid?: string
}

export async function code2Session(code: string): Promise<Code2SessionResult> {
  const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(
    WX_APPID,
  )}&secret=${encodeURIComponent(WX_SECRET)}&js_code=${encodeURIComponent(
    code,
  )}&grant_type=authorization_code`

  const resp = await fetch(url)
  const data = (await resp.json()) as {
    openid?: string
    session_key?: string
    unionid?: string
    errcode?: number
    errmsg?: string
  }

  if (data.errcode && data.errcode !== 0) {
    throw new Error(`code2Session 失败: ${data.errmsg || data.errcode}`)
  }
  if (!data.openid) {
    throw new Error('code2Session 返回无 openid')
  }

  return {
    openid: data.openid,
    sessionKey: data.session_key,
    unionid: data.unionid,
  }
}
