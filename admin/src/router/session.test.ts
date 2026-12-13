import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { adminApi } from '@/api/admin'
import { ApiError } from '@/api/http'
import { useAdminStore } from '@/stores/admin'
import { checkSession } from './session'

vi.mock('@/api/admin', () => ({ adminApi: { profile: vi.fn() } }))
const profile = vi.mocked(adminApi.profile)
const account = { id: '1', username: 'test', displayName: 'test', lastLoginAt: null }

function makeRouter() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['overview', 'feedbacks', 'login', 'session-error'].map((name) => ({
      name,
      path: '/' + name,
      component: {},
      meta: { public: ['login', 'session-error'].includes(name) },
    })),
  })
  router.beforeEach(checkSession)
  return router
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.stubGlobal('sessionStorage', { getItem: () => 'test-token', removeItem: vi.fn() })
  profile.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

it('连续 500 时每次手动重试只请求一次，恢复后回原页面', async () => {
  const router = makeRouter()
  profile
    .mockRejectedValueOnce(new ApiError(500, 'error', 500))
    .mockRejectedValueOnce(new ApiError(500, 'error', 500))
    .mockResolvedValue(account)
  const target = '/feedbacks?page=2'
  await router.push(target)
  expect(router.currentRoute.value.path).toBe('/session-error')
  expect(router.currentRoute.value.query.redirect).toBe(target)
  expect(profile).toHaveBeenCalledTimes(1)
  expect(useAdminStore().isAuthed).toBe(true)
  await router.replace(target)
  expect(profile).toHaveBeenCalledTimes(2)
  expect(router.currentRoute.value.path).toBe('/session-error')
  await router.replace(target)
  expect(router.currentRoute.value.fullPath).toBe(target)
  await router.push('/overview')
  expect(profile).toHaveBeenCalledTimes(3)
})

it('401 时清会话并停在登录页', async () => {
  const router = makeRouter()
  profile.mockRejectedValueOnce(new ApiError(401, 'expired', 401))
  await router.push('/overview')
  expect(router.currentRoute.value.path).toBe('/login')
  expect(useAdminStore().isAuthed).toBe(false)
  expect(profile).toHaveBeenCalledTimes(1)
})

it('并发校验共享请求和结果', async () => {
  const store = useAdminStore()
  profile.mockResolvedValueOnce(account)
  expect(await Promise.all([store.ensureProfile(), store.ensureProfile()])).toEqual([
    account,
    account,
  ])
  expect(profile).toHaveBeenCalledTimes(1)
})
