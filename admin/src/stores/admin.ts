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
  let pending: Promise<AdminAccount | null> | undefined

  const isAuthed = computed(() => token.value.length > 0)

  function setSession(nextToken: string, account: AdminAccount): void {
    pending = undefined
    token.value = nextToken
    profile.value = account
    sessionStorage.setItem(TOKEN_KEY, nextToken)
  }

  function clear(): void {
    pending = undefined
    token.value = ''
    profile.value = null
    sessionStorage.removeItem(TOKEN_KEY)
  }

  async function login(username: string, password: string): Promise<void> {
    const session = await adminApi.login(username, password)
    setSession(session.token, session.admin)
  }

  // 同一会话的并发导航等待同一次校验，切换账号后忽略旧响应。
  async function ensureProfile(): Promise<AdminAccount | null> {
    if (!token.value) return null
    if (profile.value) return profile.value
    if (pending) return pending
    const request = adminApi
      .profile({ silent: true })
      .then((account) => {
        if (pending === request) profile.value = account
        return profile.value
      })
      .catch((error: unknown) => {
        if (
          pending === request &&
          error instanceof ApiError &&
          (error.httpStatus === 401 || error.code === 401 || error.code === 7003)
        )
          clear()
        throw error
      })
      .finally(() => {
        if (pending === request) pending = undefined
      })
    pending = request
    return request
  }

  async function logout(): Promise<void> {
    clear()
  }

  return { token, profile, isAuthed, setSession, clear, login, ensureProfile, logout }
})
