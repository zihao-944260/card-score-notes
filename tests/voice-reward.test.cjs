const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const vue = require('vue')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')

const source = fs.readFileSync('src/pages/items/index.vue', 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'voice-reward' }).content
const js = ts.transpileModule(script, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const tick = () => new Promise((resolve) => setImmediate(resolve))

async function setup(failShows = 0, failClaim = false) {
  let unload
  const claims = []
  const storage = new Map()
  const ad = {
    created: 0,
    shows: 0,
    offClose(fn) {
      assert.equal(fn, this.close)
      this.close = undefined
    },
    offError(fn) {
      assert.equal(fn, this.error)
      this.error = undefined
    },
    destroy() {
      assert.fail('页面不应销毁微信管理的默认实例')
    },
    loads: 0,
    onClose(fn) {
      this.close = fn
    },
    onError(fn) {
      this.error = fn
    },
    async show() {
      if (++this.shows <= failShows) throw new Error()
    },
    async load() {
      this.loads++
    },
  }
  const deps = {
    vue,
    '@dcloudio/uni-app': { onShow: (fn) => fn(), onUnload: (fn) => (unload = fn) },
    '@/stores/card': { useCardStore: () => ({ authOpenId: 'me' }) },
    '@/composables/useSafeInset': { useSafeInset: () => ({}) },
    '@/composables/useThemeVars': { useThemeVars: () => ({}) },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/utils/roomMode': { ensureRoomMode: async () => 'server' },
    '@/api/request': { ApiError: class extends Error {} },
    '@/api/card': {
      getVoiceCards: async () => ({ remaining: 0 }),
      startVoiceCardVideo: async () => ({ ticket: 'video' }),
      claimVoiceCard: async (ticket) => {
        claims.push(ticket)
        if (failClaim && claims.length === 1) throw new Error()
        return { remaining: 1 }
      },
    },
  }
  const exports = {}
  vm.runInNewContext(js, {
    exports,
    require: (id) => deps[id] || {},
    wx: {
      createRewardedVideoAd: ({ adUnitId, multiton }) => {
        assert.equal(multiton, undefined)
        ad.created++
        assert.equal(adUnitId, 'adunit-61e795f62e2384d6')
        return ad
      },
    },
    uni: {
      showToast() {},
      getStorageSync: (key) => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: (key) => storage.delete(key),
    },
  })
  const page = exports.default.setup({}, { expose() {} })
  await tick()
  return { page, ad, claims, storage, unload }
}

test('提前关闭或缺少完播标记不发卡，连续点击与重复关闭只领一次', async () => {
  const { page, ad, claims } = await setup()
  for (const result of [undefined, { isEnded: false }]) {
    await page.earn()
    ad.close(result)
    assert.deepEqual(claims, [])
  }
  await Promise.all([page.earn(), page.earn()])
  assert.equal(ad.shows, 3)
  ad.close({ isEnded: true })
  ad.close({ isEnded: true })
  await tick()
  assert.deepEqual(claims, ['video'])
  assert.equal(page.count.value, 1)
})

test('展示失败只重载一次，重试仍失败时不发卡', async () => {
  const { page, ad, claims } = await setup(2)
  await page.earn()
  assert.equal(ad.loads, 1)
  assert.equal(ad.shows, 2)
  ad.close({ isEnded: true })
  assert.deepEqual(claims, [])
  assert.equal(page.phase.value, 'idle')
})

test('重载后完播，领取失败复用原凭证，无需再看', async () => {
  const { page, ad, claims, storage } = await setup(1, true)
  await page.earn()
  ad.close({ isEnded: true })
  await tick()
  assert.equal(storage.get('voice_reward_me'), 'video')
  await page.earn()
  assert.equal(ad.shows, 2)
  assert.deepEqual(claims, ['video', 'video'])
  assert.equal(storage.size, 0)
})

test('仅浏览道具卡后返回不创建广告', async () => {
  const { ad, unload } = await setup()
  unload()
  assert.equal(ad.created, 0)
})

test('播放请求期间返回只解绑当前页监听，异步请求结束不会弹广告', async () => {
  const { page, ad, unload, claims } = await setup()
  const request = page.earn()
  assert.equal(ad.created, 1)
  unload()
  await request
  assert.equal(ad.close, undefined)
  assert.equal(ad.error, undefined)
  assert.equal(ad.shows, 0)
  assert.deepEqual(claims, [])
})
