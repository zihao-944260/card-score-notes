/**
 * useAuth —— 鉴权引导（§6.1 wx.login → code2Session → JWT）
 * 启动时确保有 token；页面按需 ensureAuth 后再调 REST。
 */
import { ref } from 'vue'
import { ensureRoomMode } from '@/utils/roomMode'
import { login } from '@/api/card'
import { useCardStore } from '@/stores/card'
import { logger } from '@/utils/logger'

let _authPromise: Promise<void> | null = null

/** 获取 code（uni.login） */
function getCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    uni.login({
      provider: 'weixin',
      success: (res) => {
        if (res.code) resolve(res.code)
        else reject(new Error('uni.login 未返回 code'))
      },
      fail: (err) => reject(new Error(err.errMsg || 'uni.login 失败')),
    })
  })
}

/** 确保已登录（幂等，避免并发重复登录）。返回是否持有有效 token。 */
export async function ensureAuth(): Promise<boolean> {
  if ((await ensureRoomMode()) !== 'server') return false
  const card = useCardStore()
  if (card.getToken()) return true
  if (_authPromise) {
    await _authPromise
    return !!card.getToken()
  }

  _authPromise = (async () => {
    try {
      const code = await getCode()
      const res = await login({ code })
      card.setToken(res.token)
      card.authOpenId = res.openId
      // P0 #1：openId 持久化（与 card_token 同处），保证冷启动 to==我 判断不失效
      uni.setStorageSync('card_openid', res.openId)
      logger.info('useAuth', '登录成功')
    } finally {
      _authPromise = null
    }
  })()
  await _authPromise
  return !!card.getToken()
}

export function useAuth() {
  const card = useCardStore()
  const authed = ref(false)

  async function ready(): Promise<boolean> {
    try {
      await ensureAuth()
      authed.value = !!card.getToken()
      return authed.value
    } catch (err) {
      logger.warn('useAuth', '鉴权失败', err)
      authed.value = false
      return false
    }
  }

  return { authed, ready }
}
