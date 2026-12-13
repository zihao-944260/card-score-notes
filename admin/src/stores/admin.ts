/**
 * 会话状态（技术方案 §6.1、§7.4）
 *
 * token 存 sessionStorage：关标签页即失效，不在磁盘长期驻留。
 * 8 小时过期不做静默续期，由接口 401 自然踢出。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { adminApi } from '@/api/admin'
import { ApiError } from '@/api/http'
import type { AdminAccount } from '@/types/admin-api'

const TOKEN_KEY = 'admin_token'

export const useAdminStore = defineStore('admin', () => {
  const token = ref<string>(sessionStorage.getItem(TOKEN_KEY) ?? '')
  const profile = ref<AdminAccount | null>(null)
  /** 守卫等待 profile 校验时用来挡重复请求 */
  const verifying = ref(false)

  const isAuthed = computed(() => token.value.length > 0)

  function setSession(nextToken: string, account: AdminAccount): void {
    token.value = nextToken
    profile.value = account
    sessionStorage.setItem(TOKEN_KEY, nextToken)
  }

  function clear(): void {
    token.value = ''
    profile.value = null
    sessionStorage.removeItem(TOKEN_KEY)
  }

  async function login(username: string, password: string): Promise<void> {
    const session = await adminApi.login(username, password)
    setSession(session.token, session.admin)
  }

  /** 守卫用：有 token 无 profile 时先验一次有效性（§6.1），失败即清会话 */
  async function ensureProfile(): Promise<AdminAccount | null> {
    if (!token.value) return null
    if (profile.value) return profile.value
    if (verifying.value) return profile.value
    verifying.value = true
    try {
      const account = await adminApi.profile({ silent: true })
      profile.value = account
      return account
    } catch (error) {
      const unauthorized = error instanceof ApiError && (error.code === 401 || error.code === 7003)
      if (unauthorized || error instanceof TypeError) clear()
      throw error
    } finally {
      verifying.value = false
    }
  }

  async function logout(): Promise<void> {
    clear()
  }

  return { token, profile, isAuthed, verifying, setSession, clear, login, ensureProfile, logout }
})
