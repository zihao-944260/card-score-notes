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
function launch() {
  const calls = []
  let probe, scan
  const uni = {
    request(options) {
      const path = options.url.split('/api/').pop()
      calls.push(path)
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
    displayCode: '1234',
    members: [],
    balances: [],
    status: 'active',
  }
  const deps = {
    vue: { ...vue, onBeforeUnmount() {}, onUnmounted() {} },
    '@dcloudio/uni-app': { onLoad() {}, onShow() {} },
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
