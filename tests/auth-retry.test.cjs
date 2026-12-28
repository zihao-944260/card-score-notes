const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { buildSync } = require('esbuild')
const pinia = require('pinia')

const script = buildSync({
  stdin: {
    contents: `
      export * from '@/api/request'
      export { ensureAuth } from '@/composables/useAuth'
      export { submitClaim, isPendingClaim } from '@/room/submitClaim'
      export { useCardStore } from '@/stores/card'
      export { setDebugVersion } from '@/utils/runtimeEnvironment'
    `,
    resolveDir: process.cwd(),
  },
  platform: 'node',
  bundle: true,
  write: false,
  external: ['vue', 'pinia'],
}).outputFiles[0].text

const tick = () => new Promise((resolve) => setImmediate(resolve))
const ok = (req, data) => req.success({ statusCode: 200, data: { code: 0, data } })
const expired = (req, statusCode = 401) =>
  req.success({ statusCode, data: { code: 401, message: 'token 无效或过期' } })

// 使用真实请求层、模式探测和 Pinia，仅模拟微信平台，手动控制响应顺序。
function launch() {
  pinia.setActivePinia(pinia.createPinia())
  const storage = new Map([
    ['card_token', 'old'],
    ['card_openid', 'me'],
    ['card_api_target', 'online'],
  ])
  const requests = []
  const toasts = []
  const logins = []
  const uni = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    showToast: ({ title }) => toasts.push(title),
    login: (options) => logins.push(options),
    request(req) {
      if (req.url.endsWith('/capabilities')) return ok(req, { serverRoomsAvailable: true })
      requests.push(req)
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(script, {
    module,
    require,
    uni,
    console,
    process,
    wx: { getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }) },
  })
  const api = module.exports
  const card = api.useCardStore()
  card.selectRoom('r')
  return { api, card, storage, requests, toasts, logins }
}

test('并发 401 与页面登录只换一次凭证，迟到的 401 复用新 token，保留房间和原请求', async () => {
  const { api, card, storage, requests, toasts, logins } = launch()
  const inRoom = card.captureRoomSession('r')
  const body = { amountCent: 5, clientToken: 'same-claim' }
  const results = Promise.all([
    api.post('/rooms/r/claims', body, { timeout: 3210 }),
    api.get('/rooms/r/state', {}, { sinceVersion: '1' }),
    api.put('/settings', { enabled: true }),
  ])
  await tick()
  assert.equal(requests.length, 3)
  for (const req of requests) assert.equal(req.header.Authorization, 'Bearer old')
  expired(requests[0])
  expired(requests[1], 200)
  await tick()
  assert.equal(storage.has('card_token'), false)
  assert.equal(card.authOpenId, 'me')
  const pageLogin = api.ensureAuth()
  const duringLogin = api.get('/more')
  await tick()
  assert.equal(logins.length, 1)
  assert.equal(requests.length, 3)
  logins[0].success({ code: 'wx-code' })
  await tick()
  const login = requests[3]
  assert.ok(login.url.endsWith('/auth/login'))
  assert.equal(login.header.Authorization, undefined)
  assert.equal(login.data.code, 'wx-code')
  ok(login, { token: 'new', openId: 'me' })
  assert.equal(await pageLogin, true)
  expired(requests[2])
  await tick()
  assert.equal(logins.length, 1)
  assert.equal(requests.length, 8)
  assert.equal(storage.get('card_token'), 'new')
  assert.equal(inRoom(), true)
  for (const req of requests.slice(4)) {
    assert.equal(req.header.Authorization, 'Bearer new')
    const first = requests.slice(0, 3).find((original) => original.url === req.url)
    if (!req.url.endsWith('/more')) {
      assert.equal(req.method, first.method)
      assert.equal(req.timeout, first.timeout)
      assert.deepEqual(req.data, first.data)
    }
    ok(req, req.method)
  }
  assert.deepEqual(await results, ['POST', 'GET', 'PUT'])
  assert.equal(await duringLogin, 'GET')
  assert.deepEqual(toasts, [])
})

test('重试仍为 401 时停止并移除无效凭证，只提示最终错误', async () => {
  const { api, card, requests, toasts, logins } = launch()
  const result = assert.rejects(api.get('/stats'), { code: 401 })
  await tick()
  requests[0].success({ statusCode: 401, data: '' })
  await tick()
  logins[0].success({ code: 'wx-code' })
  await tick()
  ok(requests[1], { token: 'rejected', openId: 'me' })
  await tick()
  expired(requests[2])
  await result
  assert.equal(card.getToken(), '')
  assert.equal(logins.length, 1)
  assert.equal(requests.length, 3)
  assert.deepEqual(toasts, ['token 无效或过期'])
})

test('登录接口 401 不递归，静默请求不弹窗，下次可重新登录', async () => {
  const { api, requests, toasts, logins } = launch()
  const failed = assert.rejects(api.get('/stats', { silent: true }), { code: 401 })
  await tick()
  expired(requests[0])
  await tick()
  logins[0].success({ code: 'wx-code' })
  await tick()
  expired(requests[1])
  await failed
  assert.equal(requests.length, 2)
  assert.equal(logins.length, 1)
  assert.deepEqual(toasts, [])
  const next = api.get('/stats')
  await tick()
  logins[1].success({ code: 'next-code' })
  await tick()
  ok(requests[2], { token: 'fresh', openId: 'me' })
  await tick()
  assert.equal(requests[3].header.Authorization, 'Bearer fresh')
  ok(requests[3], 'done')
  assert.equal(await next, 'done')
})

test('登录超时不额外查询流水，手动重试记分沿用原 clientToken', async () => {
  const { api, requests, logins, toasts } = launch()
  const payment = { mode: 'server', roomId: 'r', from: 'me', toOpenId: 'peer', amountCent: 5 }
  const failed = assert.rejects(api.submitClaim(payment), { code: 401 })
  await tick()
  expired(requests[0])
  await tick()
  logins[0].success({ code: 'wx-code' })
  await tick()
  requests[1].fail({ errMsg: 'timeout' })
  await failed
  assert.equal(api.isPendingClaim(payment), true)
  assert.equal(requests.length, 2)
  assert.equal(logins.length, 1)
  const next = api.submitClaim(payment)
  await tick()
  logins[1].success({ code: 'new-code' })
  await tick()
  ok(requests[2], { token: 'new', openId: 'me' })
  await tick()
  assert.ok(requests[0].data.clientToken)
  assert.equal(requests[3].data.clientToken, requests[0].data.clientToken)
  ok(requests[3], { seq: 7 })
  assert.equal(await next, 7)
  assert.deepEqual(toasts, [])
})

test('公开请求和非 401 业务错误不触发登录或重试', async () => {
  const { api, requests, logins, card } = launch()
  const first = assert.rejects(api.get('/public', { noAuth: true }), { code: 401 })
  const second = assert.rejects(api.post('/rooms'), { code: 6003 })
  await tick()
  assert.equal(requests[0].header.Authorization, undefined)
  expired(requests[0])
  requests[1].success({ statusCode: 403, data: { code: 6003 } })
  await Promise.all([first, second])
  assert.equal(requests.length, 2)
  assert.equal(logins.length, 0)
  assert.equal(card.getToken(), 'old')
})

for (const change of ['账号', '环境']) {
  test('续期时切换' + change + '，不重放原记分请求', async () => {
    const { api, card, requests, logins } = launch()
    const failed = assert.rejects(api.post('/rooms/r/claims', {}), { code: 401 })
    await tick()
    expired(requests[0])
    await tick()
    logins[0].success({ code: 'wx-code' })
    await tick()
    if (change === '环境') {
      api.setDebugVersion('develop')
      card.setToken('')
    }
    ok(requests[1], { token: 'other-token', openId: 'other' })
    await failed
    assert.equal(requests.length, 2)
    assert.equal(card.getToken(), change === '环境' ? '' : 'other-token')
  })
}
