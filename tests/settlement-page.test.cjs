const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const vue = require('vue')
const { parse, compileScript } = require('@vue/compiler-sfc')
const source = fs.readFileSync('src/pages/stats/detail/index.vue', 'utf8')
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
  const roomState = require('./room-state.cjs').createRoomState()
  roomState.selectRoom('room')
  const card = vue.reactive({
    ...roomState,
    authOpenId: 'alice',
    consumeSettlementIntro: () => grant,
  })
  card.currentRoom = { roomId: 'room', stateVersion: 0, members: [], conversionRate: 1 }
  card.settlement = cached ? snapshot(score) : null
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
    '@/composables/useNavbarPageStyle': { useNavbarPageStyle: () => vue.ref('') },
    '@/composables/useRoomMembers': {
      useRoomMembers: () => ({ avatarFor: () => '', isFakeMember: () => false }),
    },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/utils/roomMode': { guardRoomEntry: async () => (local ? 'lan' : 'server') },
    '@/room/lan/storage': { loadLanRoom: () => local },
    '@/room/lan/localData': {
      localMemberId: () => 'alice',
      localRoomMembers: () => [],
      localRoomClaims: (record) => record.items,
      filterLocalClaims: (items) => items,
      localRoomSettlement: ({ state: { settlement } }) => ({
        ...settlement,
        balances: settlement.balances.map(({ memberId, netCent }) => ({
          openId: memberId,
          netCent,
        })),
      }),
    },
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
    state.resolve({
      roomId: 'room',
      status: 'archived',
      members: [],
      balances: [],
      stateVersion: 1,
    })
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
      conversionRate: 3,
      members: [{ memberId: 'alice', nickName: '甲', role: 'member', seatNo: 2 }],
      settlement: { ...snapshot(), balances: [{ memberId: 'alice', netCent: 5 }] },
    },
    items: [{ id: 'win', type: 'pot_out', toOpenId: 'alice', amountCent: 10 }],
  }
  const p = page({ local, cached: false })
  await p.hooks.load({ roomId: 'room', settlementId: 'settled', intro: '1', mode: 'lan' })
  assert.equal(p.instance.introScore.value, '+5')
  assert.equal(p.instance.claims.value[0].type, 'pot_out')
  assert.equal(p.instance.conversionRate.value, 3)
  p.instance.finishIntro()
})

test('对局明细同时互转时分别显示付款人和收款人，底池只显示领取人', () => {
  const template = parse(source).descriptor.template
  const names = template.content.match(
    /<text class="claim-names"[\s\S]*?(?=<text class="claim-time")/,
  )[0]
  const render = vue.compile(names)
  const readText = (node) => {
    if (Array.isArray(node)) return node.map(readText).join('')
    if (typeof node === 'string') return node
    return !node || node.type === vue.Comment ? '' : readText(node.children)
  }
  const common = { type: 'claim', amountCent: 10, createdAt: '2026-12-13T12:13:00Z', note: '' }
  const claims = [
    { ...common, fromOpenId: 'alice', toOpenId: 'bob' },
    { ...common, fromOpenId: 'bob', toOpenId: 'alice' },
    { ...common, type: 'pot_out', fromOpenId: 'pot:1', toOpenId: 'bob', note: '第1把底池' },
  ]
  const nameOf = (id) => ({ alice: '甲', bob: '乙' })[id]
  const labels = claims.map((c) => readText(render({ c, nameOf })).replace(/\s/g, ''))
  assert.deepEqual(labels, ['甲给乙', '乙给甲', '乙领取·第1把底池'])
})

test('历史明细在累计净额前展示所选局的方案，使用该房间倍率', async () => {
  const p = page({ cached: false })
  const pending = p.hooks.load({ roomId: 'room', round: '2' })
  p.state.resolve({ members: [], conversionRate: 3 })
  const plan = [{ from: 'bob', to: 'alice', amountCent: 12 }]
  p.history.resolve([snapshot(), { ...snapshot(), round: 2, settlementId: 'second', plan }])
  p.claims.resolve({ items: [] })
  await pending
  assert.equal(p.instance.introPhase.value, 'done')
  assert.equal(p.instance.settlement.value.settlementId, 'second')
  const template = parse(source).descriptor.template.content
  assert.ok(
    template.indexOf('最少转账方案') >= 0 &&
      template.indexOf('最少转账方案') < template.indexOf('各家累计净额'),
  )
  assert.doesNotMatch(template, /查看结算方案/)
  const amount = vue.compile(template.match(/<text class="plan-amount"[\s\S]*?<\/text/)[0] + '>')
  assert.equal(
    amount({
      t: p.instance.settlement.value.plan[0],
      conversionRate: p.instance.conversionRate.value,
      formatScore: String,
    }).children.trim(),
    '36',
  )
})

test('Skyline 转账行将双方昵称和“转给”放在同一个文本节点内', () => {
  const template = parse(source).descriptor.template.content
  const row = template.match(/<view class="plan-who"[\s\S]*?<\/view\s*>/)[0]
  const render = vue.compile(row)
  const { children } = render({ t: { from: '小号', to: '段紫豪' }, nameOf: (id) => id })
  assert.equal(children.length, 1)
  assert.equal(children[0].type, 'text')
  assert.deepEqual(
    children[0].children.map((item) => item.children.trim()),
    ['小号', '转给', '段紫豪'],
  )
})
