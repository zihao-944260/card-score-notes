import type { RouteLocationNormalized } from 'vue-router'
import { useAdminStore } from '@/stores/admin'

export async function checkSession(to: RouteLocationNormalized) {
  const store = useAdminStore()
  if (to.meta.public) {
    return store.isAuthed && to.name === 'login' ? { path: '/overview' } : true
  }
  const query = { redirect: to.fullPath }
  if (store.isAuthed) {
    try {
      if (await store.ensureProfile()) return true
    } catch {
      // 临时故障保留 token，避免登录页根据 token 再次跳回概览。
      if (store.isAuthed) return { path: '/session-error', query }
    }
  }
  return { path: '/login', query }
}
