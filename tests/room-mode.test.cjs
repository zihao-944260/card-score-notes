const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const { buildSync } = require('esbuild')
const { parse, compileScript } = require('@vue/compiler-sfc')
const vue = require('vue')

const home = parse(fs.readFileSync('src/pages/home/index.vue', 'utf8')).descriptor
const script = buildSync({
  stdin: {
    contents:
      compileScript(home, { id: 'mode' }).content +
      `
      export * from '@/utils/roomMode'
      export { createLanTransport } from '@/room/lan/transport'
      export { post } from '@/api/request'
      export { ensureAuth } from '@/composables/useAuth'
      export { useRoomSocket } from '@/composables/useRoomSocket'
    `,
    loader: 'ts',
    resolveDir: process.cwd(),
  },
  platform: 'node',
  bundle: true,
  write: false,
  external: [
    '*.vue',
    'vue',
    '@dcloudio/uni-app',
    '@/stores/*',
    '@/composables/useThemeVars',
    '@/composables/useSafeInset',
    '@/room/lan/client',
    '@/room/lan/host',
    '@/room/lan/storage',
  ],
}).outputFiles[0].text

// 每次创建独立的小程序运行环境，保留服务端 token 和同号的局域网房间。
function launch({ hosted = false } = {}) {
  const calls = []
  const joins = []
  let probe, scan
  const uni = {
    request(options) {
      const path = options.url.split('/api/').pop()
      calls.push(path)
      if (path === 'rooms/join') joins.push(JSON.parse(JSON.stringify(options.data)))
      if (path === 'capabilities') {
        probe = options
        return
      }
      const data =
        path === 'rooms/join'
          ? { roomId: 'online' }
          : { items: [{ roomId: 'online', code: '1234', status: 'active' }] }
      options.success({ statusCode: 200, data: { code: 0, data } })
    },
    getStorageSync: (key) => (key === 'card_lan_identity_v1' ? { memberId: 'me' } : ''),
    onKeyboardHeightChange() {},
    hideKeyboard() {
      calls.push('hideKeyboard')
    },
    showToast: () => calls.push('toast'),
    switchTab: () => calls.push('home'),
    connectSocket: () => calls.push('socket'),
    navigateTo: ({ url }) => calls.push(url),
    scanCode: ({ success }) => {
      scan = success
    },
    login: () => calls.push('login'),
  }
  const state = {
    roomId: 'lan_saved',
    ownerMemberId: hosted ? 'me' : 'owner',
    displayCode: '1234',
    members: [],
    balances: [],
    status: 'active',
  }
  const deps = {
    vue: { ...vue, onBeforeUnmount() {}, onUnmounted() {} },
    '@dcloudio/uni-app': { onLoad() {}, onShow() {}, onShareAppMessage() {}, onShareTimeline() {} },
    '@/stores/tabbar': { useTabBarStore: () => ({}) },
    '@/stores/card': { useCardStore: () => ({ getToken: () => 'saved-token' }) },
    '@/composables/useThemeVars': { useThemeVars: () => ({}) },
    '@/composables/useSafeInset': { useSafeInset: () => ({}) },
    '@/room/lan/storage': {
      listLanRooms() {
        calls.push('storage')
        return [{ state }]
      },
    },
    '@/room/lan/host': {},
    '@/room/lan/client': {
      discoverLanRoom: () => calls.push('discover'),
      joinLanRoomWithProfile: async () => {
        calls.push('udp')
        return { state }
      },
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(script, {
    module,
    uni,
    console,
    process,
    require: (id) => {
      if (id.endsWith('.vue')) return {}
      if (!deps[id]) throw Error(id)
      return deps[id]
    },
  })
  const api = module.exports
  const page = api.default.setup({}, { expose() {} })
  return {
    api,
    page,
    calls,
    joins,
    resolve(value) {
      if (value === 'timeout') return probe.fail({ errMsg: 'timeout' })
      const statusCode = value === 404 ? 404 : 200
      probe.success({ statusCode, data: { code: 0, data: { serverRoomsAvailable: value } } })
    },
    async scan(result) {
      await page.onScan()
      await scan({ result })
    },
  }
}

const invitation =
  'card-score-lan:' +
  encodeURIComponent(
    JSON.stringify({
      protocolVersion: 1,
      mode: 'lan',
      roomId: 'lan_saved',
      displayCode: '1234',
    }),
  )

test('服务端只读在线列表，拒绝本机局域网邀请和旧链接，正常加入在线房间', async () => {
  const { api, page, calls, resolve, scan } = launch()
  const loading = page.loadMyRooms()
  const scanning = scan(invitation)
  assert.deepEqual(calls, ['capabilities'])
  assert.throws(() => api.createLanTransport(), /未启用局域网/)
  resolve(true)
  await Promise.all([loading, scanning])
  assert.throws(() => api.createLanTransport(), /未启用局域网/)
  assert.deepEqual(calls.sort(), ['capabilities', 'stats/me/rooms', 'toast'])
  assert.equal(page.displayRooms.value.length, 1)
  assert.equal(page.displayRooms.value[0].roomId, 'online')
  assert.equal(await api.guardRoomEntry('lan_saved'), null)
  assert.equal(await api.guardRoomEntry('lan_saved', 'server'), null)
  assert.equal(await api.guardRoomEntry('online', 'lan'), null)
  assert.equal(await api.guardRoomEntry('online'), 'server')
  await scan('code=1234')
  assert.deepEqual(calls.slice(-2), ['rooms/join', '/pages/room/index?roomId=online&mode=server'])
})

for (const value of [false, 404, 'timeout']) {
  test('局域网模式只探测一次，拒绝服务器入口与同号二维码，探测结果 ' + value, async () => {
    const { api, page, calls, resolve, scan } = launch()
    const loading = page.loadMyRooms()
    const request = assert.rejects(api.post('/feedback', {}), /局域网/)
    const auth = api.ensureAuth()
    assert.deepEqual(calls, ['capabilities'])
    resolve(value)
    await Promise.all([loading, request])
    assert.equal(await auth, false)
    assert.equal(page.displayRooms.value.length, 1)
    assert.equal(page.displayRooms.value[0].roomId, 'lan_saved')
    api.useRoomSocket('online').connect()
    await scan('code=1234')
    await scan('1234')
    assert.deepEqual(calls, ['capabilities', 'storage', 'toast', 'toast'])
    assert.equal(await api.guardRoomEntry('online', 'server'), null)
    assert.equal(await api.guardRoomEntry('online'), null)
    assert.equal(await api.guardRoomEntry('lan_saved', 'lan'), 'lan')
    await scan(invitation)
    assert.deepEqual(calls.slice(-3), [
      'udp',
      'storage',
      '/pages/room/index?roomId=lan_saved&mode=lan',
    ])
  })
}

test('首页并发加载复用同一请求，下拉刷新等待后重新读取，扫码兼容旧房号和房间 ID', async () => {
  const { page, calls, joins, resolve, scan } = launch()
  const pending = Promise.all([
    page.loadMyRooms(),
    page.loadMyRooms(),
    page.refreshRooms(),
    page.refreshRooms(),
  ])
  resolve(true)
  await pending
  assert.deepEqual(calls, ['capabilities', 'stats/me/rooms', 'stats/me/rooms'])
  assert.equal(page.refreshing.value, false)
  await scan('https://host/?scene=code%3D0007&roomId=old')
  await scan('?roomId=old-123')
  await scan('5678')
  await scan('?scene=%ZZ')
  assert.deepEqual(
    joins.map(({ code, roomId }) => (code ? { code } : { roomId })),
    [{ code: '0007' }, { roomId: 'old-123' }, { code: '5678' }],
  )
  assert.equal(calls.at(-1), 'toast')
  page.joinVisible.value = true
  page.codeInput.value = ' 1234 '
  await page.onJoinByCode()
  assert.equal(page.joinVisible.value, false)
  assert.equal(page.codeInput.value, '')
  assert.deepEqual(calls.slice(-3), [
    'rooms/join',
    'hideKeyboard',
    '/pages/room/index?roomId=online&mode=server',
  ])
})

test('房主开房、输入本机房号和扫描原邀请都回到原房，密钥不符仍向房主请求', async () => {
  const { page, resolve, calls, scan } = launch({ hosted: true })
  const creating = page.onCreateRoom()
  resolve(false)
  await creating
  page.codeInput.value = '1234'
  await page.onJoinByCode()
  await scan(invitation)
  const target = '/pages/room/index?roomId=lan_saved&mode=lan'
  assert.deepEqual(calls, [
    'capabilities',
    'storage',
    'storage',
    target,
    'hideKeyboard',
    target,
    target,
  ])
  const other = JSON.parse(decodeURIComponent(invitation.slice('card-score-lan:'.length)))
  await scan(
    'card-score-lan:' + encodeURIComponent(JSON.stringify({ ...other, secret: 'different' })),
  )
  assert.deepEqual(calls.slice(-3), ['udp', 'storage', target])
})

test('只允许服务端模式通过分享卡片进入，并沿用 invCode', async () => {
  for (const mode of [true, false]) {
    const { page, resolve, calls, joins } = launch()
    const entering = page.handleShareEntry({ invCode: 'inv-123' })
    resolve(mode)
    await entering
    if (mode) {
      assert.equal(joins[0].invCode, 'inv-123')
      assert.equal(calls.at(-1), '/pages/room/index?roomId=online&mode=server')
    } else {
      assert.deepEqual(calls, ['capabilities', 'storage', 'toast'])
    }
  }
})
