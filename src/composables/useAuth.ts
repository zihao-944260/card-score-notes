/**
 * useAuth —— 鉴权引导（§6.1 wx.login → code2Session → JWT）
 * 启动时确保有 token；页面按需 ensureAuth 后再调 REST。
 */
import { ref } from 'vue'
import { ensureRoomMode } from '@/utils/roomMode'
import { sessionToken } from '@/api/auth'
import { useCardStore } from '@/stores/card'
import { logger } from '@/utils/logger'

/** 页面登录与请求层的静默续期共用同一次微信登录。 */
export async function ensureAuth(): Promise<boolean> {
  if ((await ensureRoomMode()) !== 'server') return false
  return !!(await sessionToken(false))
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
