const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const vue = require('vue')
const { parse, compileScript } = require('@vue/compiler-sfc')
const source = fs.readFileSync('src/pages/settle/index.vue', 'utf8')
const compiled = compileScript(parse(source).descriptor, { id: 'settlement-page-test' })
const js = ts.transpileModule(compiled.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const snapshot = (score = 128) => ({
  roomId: 'room',
  settlementId: 'settled',
  round: 1,
  balances: [{ openId: 'alice', netCent: score }],
  plan: [],
  matrix: [],
  createdAt: '2026-12-07T00:00:00Z',
  claimCount: 0,
})
const deferred = () => {
  let resolve, reject
  const promise = new Promise((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
function page({ score = 128, grant = true, cached = true, local = null } = {}) {
  const hooks = {},
    timers = new Set(),
    state = deferred(),
    history = deferred(),
    claims = deferred()
  const card = {
    authOpenId: 'alice',
    currentRoom: { roomId: 'room', members: [], conversionRate: 1 },
    settlement: cached ? snapshot(score) : null,
    consumeSettlementIntro: () => grant,
  }
  const socket = { connect() {}, dispose() {} }
  const dependencies = {
    vue,
    '@dcloudio/uni-app': {
      onLoad: (fn) => {
        hooks.load = fn
      },
      onHide: (fn) => {
        hooks.hide = fn
      },
      onUnload: (fn) => {
        hooks.unload = fn
      },
    },
    '@/composables/useThemeVars': { useThemeVars: () => ({ vars: vue.ref('') }) },
    '@/composables/useSafeInset': { useSafeInset: () => ({ topInset: vue.ref('0px') }) },
    '@/composables/useRoomSocket': { useRoomSocket: () => socket },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/room/lan/storage': { loadLanRoom: () => local },
    '@/room/lan/identity': { getLanIdentity: () => ({ memberId: 'alice' }) },
    '@/room/lan/localData': { localRoomClaims: (record) => record.items },
    '@/stores/card': { useCardStore: () => card },
    '@/api/card': {
      getRoomState: () => state.promise,
      listSettlements: () => history.promise,
      listClaims: () => claims.promise,
    },
    '@/utils/format': {
      formatScore: (n) => (n > 0 ? '+' + n : String(n)),
      formatDateTime: (v) => v,
    },
    '@/utils/settlementIntro': {
      settlementOutcome: (n) => (Number.isFinite(n) && n !== 0 ? (n > 0 ? 'win' : 'lose') : null),
    },
  }
  const exports = {}
  vm.runInNewContext(js, {
    exports,
    require: (id) => {
      if (id.endsWith('.vue')) return {}
      if (!dependencies[id]) throw Error(id)
      return dependencies[id]
    },
    setTimeout: (fn) => {
      timers.add(fn)
      return fn
    },
    clearTimeout: (fn) => timers.delete(fn),
    console,
  })
  const instance = exports.default.setup({}, { expose() {} })
  const start = () => hooks.load({ roomId: 'room', settlementId: 'settled', intro: '1' })
  const complete = () => {
    state.resolve({ roomId: 'room', members: [], balances: [], stateVersion: 1 })
    history.resolve([snapshot(score)])
    claims.resolve({ items: [] })
  }
  return { instance, hooks, timers, card, state, history, claims, start, complete }
}

test('first frame conceals details, cached live score starts immediately while all requests are pending', async () => {
  const p = page()
  assert.equal(p.instance.contentVisible.value, false)
  const pending = p.start()
  await flush()
  assert.equal(p.instance.introPhase.value, 'playing')
  assert.equal(p.instance.introScore.value, '+128')
  assert.equal(p.instance.detailsLoading.value, true)
  assert.equal(p.instance.contentVisible.value, false)
  p.instance.revealContent()
  assert.equal(p.instance.contentVisible.value, true)
  p.instance.finishIntro()
  p.complete()
  await pending
  assert.equal(p.instance.hasResult.value, true)
  assert.equal(p.instance.detailsLoading.value, false)
  assert.equal(p.timers.size, 0)
})
test('negative live score chooses lose, and zero skips the overlay', async () => {
  for (const score of [-64, 0]) {
    const p = page({ score })
    const pending = p.start()
    await flush()
    assert.equal(p.instance.introPhase.value, score === 0 ? 'done' : 'playing')
    if (score < 0) {
      assert.equal(p.instance.introOutcome.value, 'lose')
      assert.equal(p.instance.introScore.value, '-64')
    }
    p.hooks.unload()
    p.complete()
    await pending
  }
})
test('a history URL cannot force an intro without a session grant', async () => {
  const p = page({ grant: false })
  const pending = p.start()
  await flush()
  assert.equal(p.instance.introPhase.value, 'done')
  p.complete()
  await pending
})
test('missing own balance waits for the matching settlement, independently of claims loading', async () => {
  const p = page({ cached: false })
  const pending = p.start()
  await flush()
  assert.equal(p.instance.introPhase.value, 'preparing')
  assert.equal(p.instance.hasResult.value, false)
  p.history.resolve([snapshot(-64)])
  await flush()
  assert.equal(p.instance.introPhase.value, 'playing')
  assert.equal(p.instance.introOutcome.value, 'lose')
  assert.equal(p.instance.detailsLoading.value, true)
  p.hooks.unload()
  p.complete()
  await pending
})
test('backgrounding during data recovery cannot start an animation later', async () => {
  const p = page({ cached: false })
  const pending = p.start()
  await flush()
  p.hooks.hide()
  p.complete()
  await pending
  assert.equal(p.instance.introPhase.value, 'done')
  assert.equal(p.instance.animationVisible.value, false)
  assert.equal(p.timers.size, 0)
})
test('missing participant stays an explicit error instead of showing a draw', async () => {
  const p = page({ cached: false })
  const pending = p.start()
  await flush()
  p.history.resolve([{ ...snapshot(), balances: [{ openId: 'bob', netCent: 128 }] }])
  p.complete()
  await pending
  assert.equal(p.instance.hasResult.value, false)
  assert.match(p.instance.loadError.value, /无法读取/)
  assert.equal(p.instance.introPhase.value, 'done')
})
test('one failed details request cannot discard the confirmed result', async () => {
  const p = page()
  const pending = p.start()
  await flush()
  p.claims.reject(new Error('network'))
  p.complete()
  await pending
  assert.equal(p.instance.hasResult.value, true)
  assert.equal(p.instance.introScore.value, '+128')
  assert.match(p.instance.loadError.value, /部分/)
  p.hooks.unload()
})

test('局域网结算从本机快照读取本人得分和底池流水', async () => {
  const local = {
    state: {
      members: [{ memberId: 'alice', nickName: '甲', role: 'member', seatNo: 2 }],
      settlement: { ...snapshot(), balances: [{ memberId: 'alice', netCent: 5 }] },
    },
    items: [{ id: 'win', type: 'pot_out', toOpenId: 'alice', amountCent: 10 }],
  }
  const p = page({ local, cached: false })
  await p.hooks.load({ roomId: 'room', settlementId: 'settled', intro: '1', mode: 'lan' })
  assert.equal(p.instance.introScore.value, '+5')
  assert.equal(p.instance.claimItems.value[0].type, 'pot_out')
  assert.equal(p.instance.relatedClaimCount.value, 1)
  p.instance.finishIntro()
})
