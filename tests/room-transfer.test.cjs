const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const vue = require('vue')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')

const compile = (source) =>
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
const room = parse(fs.readFileSync('src/pages/room/index.vue', 'utf8')).descriptor
const pageScript = compile(compileScript(room, { id: 'transfer-test' }).content)
const socketScript = compile(fs.readFileSync('src/composables/useRoomSocket.ts', 'utf8'))
const localScript = compile(fs.readFileSync('src/room/lan/localData.ts', 'utf8'))

const homeScript = compile(
  compileScript(parse(fs.readFileSync('src/pages/home/index.vue', 'utf8')).descriptor, {
    id: 'home-test',
  }).content,
)

async function openRoom(mode, { owner = false, create = false } = {}) {
  const hooks = {}
  const timers = new Set()
  const state = {
    status: 'active',
    roomId: 'r',
    ownerMemberId: owner ? 'me' : 'sender',
    balances: [],
    members: [{ memberId: 'sender', nickName: '小林' }],
    claims: [
      {
        operationId: 'old',
        fromMemberId: 'sender',
        toMemberId: 'me',
        status: 'active',
        amountCent: 1,
      },
    ],
  }
  const card = vue.reactive({
    authOpenId: 'me',
    getToken: () => 'token',
    prepareSettlementIntro: () => true,
    unreadTransferCount: 0,
    settings: { transferReminder: true, transferVibrate: true },
  })
  const submissions = []
  let vibrations = 0
  const dependencies = {
    vue: { ...vue, onUnmounted() {}, onBeforeUnmount() {} },
    '@/stores/tabbar': { useTabBarStore: () => ({}) },
    '@/utils/roomMode': { ensureRoomMode: async () => mode },
    '@dcloudio/uni-app': {
      onLoad: (fn) => {
        hooks.load = fn
      },
      onHide: (fn) => {
        hooks.hide = fn
      },
      onShow() {},
      onUnload: (fn) => {
        hooks.unload = fn
      },
    },
    '@/stores/card': { useCardStore: () => card },
    '@/api/card': {
      settle: async (id, data) => {
        submissions.push({ id, mode: 'server', data })
        return { settlementId: 's', balances: [], plan: [], matrix: [], round: 1 }
      },
      getMyActiveRooms: async () => ({ items: [] }),
      createRoom: async () => ({ roomId: 'r' }),
      getRoomState: async () => ({
        roomId: 'r',
        ownerOpenId: state.ownerMemberId,
        status: 'active',
      }),
      listClaims: async () => ({ items: [] }),
    },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/composables/useThemeVars': { useThemeVars: () => ({}) },
    '@/composables/useSafeInset': { useSafeInset: () => ({}) },
    '@/utils/runtimeEnvironment': { usesLocalApi: () => true },
    '@/utils/logger': { logger: { debug() {}, warn() {} } },
    '@/room/lan/identity': { getLanIdentity: () => ({ memberId: 'me' }) },
    '@/room/lan/host': {
      createLanHost: async () => ({ state }),
      inviteText: () => '',
      resumeLanHost: async () => {},
    },
    '@/room/lan/storage': {
      listLanRooms: () => [],
      loadLanRoom: () => ({ state }),
      subscribeLanRooms: (fn) => {
        hooks.update = fn
      },
    },
    '@/room/lan/client': {
      syncLanProfile: async () => {},
      sendLanCommand: async (id, data) => submissions.push({ id, mode: 'lan', data }),
      reconnectLanMember: async () => {},
    },
  }
  function load(script) {
    const exports = {}
    vm.runInNewContext(script, {
      exports,
      require: (id) => dependencies[id] || {},
      uni: {
        onKeyboardHeightChange() {},
        setClipboardData() {},
        showToast() {},
        navigateTo() {},
        vibrateLong: () => vibrations++,
        getStorageSync: () => '',
        connectSocket() {
          assert.equal(mode, 'server')
          return {
            onMessage: (fn) => {
              hooks.message = fn
            },
            onOpen() {},
            onClose() {},
            onError() {},
          }
        },
      },
      setInterval() {},
      clearInterval() {},
      setTimeout(fn) {
        timers.add(fn)
        return fn
      },
      clearTimeout: (fn) => timers.delete(fn),
    })
    return exports
  }
  dependencies['@/room/lan/localData'] = load(localScript)
  dependencies['@/composables/useRoomSocket'] = load(socketScript)
  if (create) {
    const home = load(homeScript).default.setup({}, { expose() {} })
    await home.onCreateRoom()
    assert.equal(card.newRoomSettingsId, 'r')
  }
  const page = load(pageScript).default.setup({}, { expose() {} })
  hooks.load({ mode, roomId: 'r' })
  await new Promise((resolve) => setImmediate(resolve))
  const push = (id, fields = {}) => {
    state.claims.push({ ...state.claims[0], operationId: id, ...fields })
    hooks.update('r')
  }
  return { hooks, card, timers, push, page, submissions, vibrations: () => vibrations }
}

test('局域网只对新增收款长震动，不受流水筛选影响，遵守提醒和震动开关', async () => {
  const { card, hooks, push, page, vibrations, timers } = await openRoom('lan')
  push('sent', { fromMemberId: 'me', toMemberId: 'sender' })
  push('pot', { type: 'pot_out' })
  push('withdrawn', { status: 'reversed' })
  assert.equal(vibrations(), 0)
  page.claimFilter.value = { scope: 'peer', peerOpenId: 'other' }
  await vue.nextTick()
  push('new', { amountCent: 15 })
  hooks.update('r')
  assert.equal(page.claims.value.length, 0)
  assert.equal(card.activeTransferToast.fromName, '小林')
  assert.equal(card.activeTransferToast.amountCent, 15)
  assert.equal(vibrations(), 1)
  card.settings.transferVibrate = false
  push('silent', { amountCent: 9 })
  assert.equal(card.activeTransferToast.amountCent, 9)
  assert.equal(timers.size, 1)
  for (const fn of timers) fn()
  assert.equal(card.activeTransferToast, null)
  card.settings.transferVibrate = true
  card.settings.transferReminder = false
  push('disabled')
  assert.equal(card.activeTransferToast, null)
  assert.equal(vibrations(), 1)
  hooks.unload()
})

test('服务端只对本人收到的转账长震动，重复推送不重复提醒', async () => {
  const { hooks, card, vibrations, timers } = await openRoom('server')
  const emit = (event, to) =>
    hooks.message({
      data: JSON.stringify({
        event,
        payload: {
          claimId: 'id',
          from: 'sender',
          fromName: '小林',
          to,
          amountCent: 20,
          roomState: { members: [] },
        },
      }),
    })
  emit('claim.created', 'other')
  emit('claim.withdrawn', 'me')
  assert.equal(vibrations(), 0)
  emit('claim.created', 'me')
  emit('claim.created', 'me')
  assert.equal(vibrations(), 1)
  assert.equal(card.activeTransferToast.amountCent, 20)
  hooks.hide()
  assert.equal(timers.size, 0)
  assert.equal(card.activeTransferToast, null)
  hooks.unload()
})

for (const mode of ['lan', 'server']) {
  test(mode + ' 有底池时确认后才结算，取消或底池变化均不提交', async () => {
    const { page, card, submissions, hooks } = await openRoom(mode)
    const hand = {
      id: 'first',
      status: 'open',
      handNo: 1,
      totalCent: 10,
      stakeCent: 5,
      participants: [{}, {}],
    }
    card.currentRoom = { ownerOpenId: 'me', currentPot: hand, status: 'active' }
    await page.onSettle()
    assert.equal(page.settlementPrompt.value.count, 2)
    assert.equal(page.settlementPrompt.value.totalCent, 10)
    assert.equal(page.needsConversion.value, mode === 'server')
    page.settlementPrompt.value = null
    await page.confirmPotRefund()
    assert.equal(submissions.length, 0)
    await page.onSettle()
    hand.id = 'second'
    await page.confirmPotRefund()
    assert.equal(submissions.length, 0)
    await page.onSettle()
    await Promise.all([page.confirmPotRefund(), page.confirmPotRefund()])
    assert.equal(submissions.length, 1)
    assert.equal(submissions[0].mode, mode)
    assert.equal(submissions[0].data.expectedPot.handId, 'second')
    assert.equal(submissions[0].data.expectedPot.totalCent, 10)
    hooks.unload()
  })

  test(mode + ' 没有底池时沿用原结算流程', async () => {
    const { page, card, submissions, hooks } = await openRoom(mode)
    card.currentRoom = { ownerOpenId: 'me', currentPot: null, status: 'active' }
    await page.onSettle()
    assert.equal(page.settlementPrompt.value, null)
    if (mode === 'server') {
      assert.equal(page.conversionPromptVisible.value, true)
      page.settleWithoutConversion()
    }
    assert.equal(submissions.length, 1)
    assert.equal(submissions[0].data.expectedPot, null)
    hooks.unload()
  })
}

for (const mode of ['lan', 'server']) {
  test(mode + ' 仅新建房间的房主自动打开一次设置', async () => {
    const { page, card, hooks } = await openRoom(mode, { create: true, owner: true })
    assert.equal(page.settingsVisible.value, true)
    assert.equal(card.newRoomSettingsId, '')
    page.settingsVisible.value = false
    card.currentRoom = { ...card.currentRoom, stateVersion: 2 }
    await vue.nextTick()
    assert.equal(page.settingsVisible.value, false)
    hooks.unload()
    for (const owner of [true, false]) {
      const existing = await openRoom(mode, { owner })
      assert.equal(existing.page.settingsVisible.value, false)
      existing.hooks.unload()
    }
  })
}
