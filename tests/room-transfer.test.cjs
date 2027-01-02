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
// 页面逻辑拆到 TS 模块后仍然运行实际页面，只有平台和边界依赖使用下方替身。
function bundlePage(contents) {
  return require('esbuild').buildSync({
    stdin: { contents, loader: 'ts', resolveDir: process.cwd() },
    platform: 'node',
    bundle: true,
    write: false,
    external: [
      'vue',
      '*.vue',
      '@dcloudio/uni-app',
      '@/stores/*',
      '@/api/card',
      '@/utils/roomMode',
      '@/utils/qr',
      '@/composables/useAuth',
      '@/composables/useThemeVars',
      '@/composables/useSafeInset',
      '@/composables/useRoomSocket',
      '@/room/lan/*',
    ],
  }).outputFiles[0].text
}
const pageScript = bundlePage(compileScript(room, { id: 'transfer-test' }).content)
const socketScript = compile(fs.readFileSync('src/composables/useRoomSocket.ts', 'utf8'))
const localScript = compile(fs.readFileSync('src/room/lan/localData.ts', 'utf8'))

const homeScript = bundlePage(
  compileScript(parse(fs.readFileSync('src/pages/home/index.vue', 'utf8')).descriptor, {
    id: 'home-test',
  }).content,
)

async function openRoom(mode, { owner = false, create = false } = {}) {
  const hooks = {}
  const timers = new Set()
  const state = {
    status: 'active',
    stateVersion: 1,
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
    ...require('./room-state.cjs').createRoomState(),
    authOpenId: 'me',
    getToken: () => 'token',
    prepareSettlementIntro: () => true,
    unreadTransferCount: 0,
    settings: { transferReminder: true, transferVibrate: true },
  })
  const submissions = []
  const navigation = []
  const qrGenerated = []
  let vibrations = 0
  hooks.voices = []
  hooks.reports = []
  const dependencies = {
    './transferVoice': {
      reportPlayback: (...args) => hooks.reports.push(args),
      voiceFile: async (...args) => {
        hooks.voices.push(args)
        return { path: 'test.mp3', source: 'local' }
      },
    },
    vue: { ...vue, onUnmounted() {}, onBeforeUnmount() {} },
    '@/stores/tabbar': { useTabBarStore: () => ({}) },
    '@/utils/roomMode': {
      ensureRoomMode: async () => mode,
      isServerMode: () => mode === 'server',
      guardRoomEntry: async (_, requested) => (requested === mode ? mode : null),
    },
    '@dcloudio/uni-app': {
      onLoad: (fn) => {
        hooks.load = fn
      },
      onHide: (fn) => {
        hooks.hide = fn
      },
      onShow(fn) {
        // uni-app 允许注册多个 onShow，全部执行；测试里以堆栈模拟。
        ;(hooks.showStack ??= []).push(fn)
      },
      onUnload: (fn) => {
        hooks.unload = fn
      },
      onShareAppMessage: (fn) => {
        hooks.share = fn
      },
      onShareTimeline: (fn) => {
        hooks.shareTimeline = fn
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
        stateVersion: 0,
        members: [],
        ownerOpenId: state.ownerMemberId,
        status: 'active',
      }),
      listClaims: async () => ({ items: [] }),
    },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/composables/useThemeVars': { useThemeVars: () => ({}) },
    '@/composables/useSafeInset': { useSafeInset: () => ({}) },
    '@/utils/runtimeEnvironment': { usesLocalApi: () => true },
    '@/utils/logger': { logger: { info() {}, debug() {}, warn() {} } },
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
        return () => {
          hooks.update = undefined
        }
      },
    },
    '@/room/lan/client': {
      syncLanMember() {},
      syncLanProfile: async () => {},
      sendLanCommand: async (id, data) => submissions.push({ id, mode: 'lan', data }),
      reconnectLanMember: async () => {},
    },
    '@/utils/qr': {
      createQrImage: (value) => {
        qrGenerated.push(value)
        return 'qr:' + value
      },
    },
  }
  function load(script) {
    const exports = {}
    const module = { exports }
    vm.runInNewContext(script, {
      exports,
      module,
      require: (id) => dependencies[id] || {},
      uni: {
        createInnerAudioContext() {
          let end, start
          return {
            onPlay(fn) {
              start = fn
            },
            onEnded(fn) {
              end = fn
            },
            onError() {},
            play() {
              start?.()
              start?.()
              end()
            },
            destroy() {},
          }
        },
        onKeyboardHeightChange() {},
        setClipboardData() {},
        showToast() {},
        showShareMenu() {},
        navigateTo({ url }) {
          navigation.push(url)
        },
        vibrateLong: () => vibrations++,
        getStorageSync: () => '',
        connectSocket() {
          assert.equal(mode, 'server')
          return {
            onMessage: (fn) => {
              hooks.message = fn
            },
            onOpen() {},
            onClose(fn) {
              hooks.close = fn
            },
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
    return module.exports
  }
  dependencies['@/room/lan/localData'] = load(localScript)
  dependencies['@/composables/useRoomSocket'] = load(socketScript)
  if (create) {
    const home = load(homeScript).default.setup({}, { expose() {} })
    await home.onCreateRoom()
    assert.equal(card.newRoomSettingsId, 'r')
  }
  const page = load(pageScript).default.setup({}, { expose() {} })
  hooks.show = () => hooks.showStack?.forEach((fn) => fn())
  hooks.load({ mode, roomId: 'r' })
  await new Promise((resolve) => setImmediate(resolve))
  const push = (id, fields = {}) => {
    state.claims.push({ ...state.claims[0], operationId: id, ...fields })
    state.stateVersion++
    hooks.update('r')
  }
  return {
    api: dependencies['@/api/card'],
    hooks,
    card,
    qrGenerated,
    timers,
    push,
    page,
    submissions,
    navigation,
    vibrations: () => vibrations,
  }
}

test('局域网双方流水排除第三人转账及底池，相关流水保留自己领取的底池', async () => {
  const { page, hooks, push } = await openRoom('lan')
  push('third', { toMemberId: 'other' })
  push('pot', { type: 'pot_out', fromMemberId: 'pot:1', toMemberId: 'sender' })
  push('mine', { type: 'pot_out', fromMemberId: 'pot:2' })
  page.claimFilter.value = { scope: 'peer', peerOpenId: 'sender' }
  await vue.nextTick()
  const ids = () => Array.from(page.claimLines.value, (line) => line.id).sort()
  assert.deepEqual(ids(), ['old'])
  page.claimFilter.value = { scope: 'related' }
  await vue.nextTick()
  assert.deepEqual(ids(), ['mine', 'old'])
  hooks.unload()
})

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
    card.currentRoom = { roomId: 'r', ownerOpenId: 'me', currentPot: hand, status: 'active' }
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
    card.currentRoom = { roomId: 'r', ownerOpenId: 'me', currentPot: null, status: 'active' }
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

function snapshot(version, name = '小林') {
  return {
    roomId: 'r',
    stateVersion: version,
    status: 'active',
    members: [{ openId: 'sender', nickName: name }],
    balances: [{ openId: 'me', netCent: version * 10 }],
    currentPot: { id: 'hand-' + version },
  }
}

function emitRoomEvent(hooks, event, payload) {
  hooks.message({ data: JSON.stringify({ event, payload }) })
}

test('刷新和首次推送晚于记分，保留最新余额、底池和同版本资料', async () => {
  const { page, hooks, card, api } = await openRoom('server')
  let resolve
  api.getRoomState = () =>
    new Promise((done) => {
      resolve = done
    })
  const pending = page.refreshRoomState()
  emitRoomEvent(hooks, 'claim.created', { roomState: snapshot(11) })
  emitRoomEvent(hooks, 'room.state', snapshot(10))
  assert.equal(card.lastKnownVersion, 11)
  resolve(snapshot(9))
  await pending
  assert.equal(card.currentRoom.balances[0].netCent, 110)
  assert.equal(card.currentRoom.currentPot.id, 'hand-11')
  const slow = card.beginRoomRead('r')
  const equal = page.refreshRoomState()
  emitRoomEvent(hooks, 'member.updated', { openId: 'sender', nickName: '新昵称' })
  resolve(snapshot(11))
  await equal
  emitRoomEvent(hooks, 'claim.created', { roomState: snapshot(11) })
  assert.equal(card.currentRoom.members[0].nickName, '新昵称')
  assert.equal(slow(snapshot(12)), true)
  assert.equal(card.currentRoom.members[0].nickName, '新昵称')
  assert.equal(card.currentRoom.balances[0].netCent, 120)
  hooks.unload()
})

test('断线对账过程中换房，旧响应和推送均不能覆盖新房间', async () => {
  const { hooks, card, api } = await openRoom('server')
  let resolve
  api.getRoomState = () =>
    new Promise((done) => {
      resolve = done
    })
  hooks.close({ code: 1006 })
  card.selectRoom('other')
  assert.equal(card.lastKnownVersion, 0)
  card.beginRoomRead('other')({ ...snapshot(1), roomId: 'other' })
  resolve(snapshot(99))
  await new Promise((done) => setImmediate(done))
  emitRoomEvent(hooks, 'round.settled', { settlementId: 'old', balances: [] })
  assert.equal(card.currentRoom.roomId, 'other')
  assert.equal(card.lastKnownVersion, 1)
  assert.equal(card.settlement, null)
  hooks.unload()
})

test('房间归档后不能被进行中快照重新打开，换算比例回包不重复增加版本', async () => {
  const { hooks, card } = await openRoom('server')
  emitRoomEvent(hooks, 'room.state', snapshot(2))
  emitRoomEvent(hooks, 'room.conversion-rate.updated', {
    conversionRate: 3,
    conversionRateLocked: true,
    stateVersion: 3,
  })
  card.confirmRoomRate('r', 3, 3)
  assert.equal(card.lastKnownVersion, 3)
  emitRoomEvent(hooks, 'room.conversion-rate.updated', {
    conversionRate: 1,
    conversionRateLocked: true,
    stateVersion: 1,
  })
  assert.equal(card.currentRoom.conversionRate, 3)
  emitRoomEvent(hooks, 'round.settled', {
    settlementId: 'final',
    round: 1,
    balances: [{ openId: 'me', netCent: 55 }],
    plan: [],
    matrix: [],
    status: 'archived',
  })
  emitRoomEvent(hooks, 'claim.withdrawn', { roomState: snapshot(4) })
  assert.equal(card.currentRoom.status, 'archived')
  assert.equal(card.currentRoom.currentPot, null)
  assert.equal(card.currentRoom.balances[0].netCent, 55)
  assert.equal(card.beginRoomRead('r')({ ...snapshot(5), status: 'archived' }), true)
  assert.equal(card.lastKnownVersion, 5)
  assert.equal(card.currentRoom.balances[0].netCent, 55)
  hooks.unload()
})

test('同房间重复进入后拒绝上次会话的响应，仍接受当前请求的高版本', async () => {
  const { card, hooks, page, api } = await openRoom('server')
  const previous = card.beginRoomRead('r')
  card.selectRoom('other')
  card.selectRoom('r')
  assert.equal(previous(snapshot(99)), false)
  emitRoomEvent(hooks, 'claim.created', { roomState: snapshot(99) })
  assert.equal(card.lastKnownVersion, 0)
  const earlier = card.beginRoomRead('r')
  card.beginRoomRead('r')(snapshot(4))
  assert.equal(earlier(snapshot(5)), true)
  let resolve
  api.getRoomState = () =>
    new Promise((done) => {
      resolve = done
    })
  const pending = page.refreshRoomState()
  hooks.unload()
  resolve(snapshot(6))
  await pending
  assert.equal(card.lastKnownVersion, 5)
})

test('局域网后台忽略推送，前台补流水不震动，卸载清理订阅和筹码渲染', async () => {
  const { hooks, page, push, vibrations } = await openRoom('lan')
  assert.equal(page.claims.value.length, 1)
  hooks.hide()
  assert.equal(page.roomVisible.value, false)
  push('hidden')
  assert.equal(page.claims.value.length, 1)
  hooks.show()
  assert.equal(page.claims.value.length, 2)
  assert.equal(page.roomVisible.value, true)
  assert.equal(vibrations(), 0)
  push('foreground')
  assert.equal(vibrations(), 1)
  hooks.unload()
  assert.equal(page.roomVisible.value, false)
  assert.equal(hooks.update, undefined)
})

test('切换流水筛选丢弃旧回包，撤回仅允许本人有效普通流水并防止重复请求', async () => {
  const { hooks, page, api } = await openRoom('server')
  const requests = []
  api.listClaims = (id, p, size, filter) =>
    new Promise((resolve) => requests.push({ id, p, size, filter, resolve }))
  page.claimFilter.value = { scope: 'related' }
  await vue.nextTick()
  page.claimFilter.value = { scope: 'peer', peerOpenId: 'sender' }
  await vue.nextTick()
  assert.deepEqual(
    requests.map((r) => [r.id, r.p, r.size, r.filter.scope]),
    [
      ['r', 1, 50, 'related'],
      ['r', 1, 50, 'peer'],
    ],
  )
  const item = {
    id: 'paid',
    type: 'pay',
    status: 'active',
    fromOpenId: 'me',
    toOpenId: 'sender',
    createdAt: new Date().toISOString(),
  }
  requests[1].resolve({ items: [item] })
  await new Promise((resolve) => setImmediate(resolve))
  requests[0].resolve({ items: [] })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(page.claimLines.value[0].id, 'paid')
  assert.equal(page.claimsLoading.value, false)
  assert.equal(page.canWithdraw(item), true)
  for (const change of [
    { fromOpenId: 'sender' },
    { status: 'reversed' },
    { type: 'pot' },
    { createdAt: '2000-01-01' },
  ])
    assert.equal(page.canWithdraw({ ...item, ...change }), false)
  let withdrawals = 0
  api.withdrawClaim = async (id, claimId) => {
    withdrawals++
    assert.equal(id, 'r')
    assert.equal(claimId, 'paid')
  }
  api.listClaims = async () => ({ items: [] })
  await Promise.all([page.onWithdraw(item), page.onWithdraw(item)])
  assert.equal(withdrawals, 1)
  assert.equal(page.claims.value.length, 0)
  hooks.unload()
})

test('底池换把关闭领取确认，失败后对账，房间码可重试，归档后不可打开', async () => {
  const { hooks, page, api, card, qrGenerated } = await openRoom('server')
  card.currentRoom = { ...snapshot(4), code: '1234' }
  await vue.nextTick()
  page.openPotConfirm()
  assert.equal(page.potConfirmVisible.value, true)
  card.currentRoom = { ...snapshot(5), code: '1234' }
  await vue.nextTick()
  assert.equal(page.potConfirmVisible.value, false)
  const calls = []
  api.claimPot = async (id, handId) => {
    calls.push(handId)
    throw Error('changed')
  }
  api.getRoomState = async () => {
    calls.push('state')
    return { ...snapshot(6), code: '1234' }
  }
  api.listClaims = async () => {
    calls.push('claims')
    return { items: [] }
  }
  await Promise.all([page.confirmPotClaim(), page.confirmPotClaim()])
  assert.deepEqual(calls, ['hand-5', 'state', 'claims'])
  assert.equal(page.potBusy.value, false)
  // 二维码改为本机生成：打开弹窗生成一张；刷新=删除当前二维码，再重新生成一张。
  // 内容带一次性 nonce，每次生成都不同；扫码端按 code= 字段解析。
  await page.openQr()
  assert.equal(page.qrVisible.value, true)
  assert.match(page.qrImageUrl.value, /^qr:code=1234&nonce=\w+$/)
  const first = qrGenerated.length
  page.refreshQr()
  assert.match(page.qrImageUrl.value, /^qr:code=1234&nonce=\w+$/)
  assert.equal(qrGenerated.length, first + 1)
  assert.notEqual(qrGenerated[0], qrGenerated[1])
  page.onQrImageError()
  assert.equal(page.qrImageUrl.value, '')
  assert.equal(page.qrFailed.value, true)
  page.qrVisible.value = false
  card.currentRoom = { ...card.currentRoom, status: 'archived' }
  await vue.nextTick()
  page.openQr()
  assert.equal(page.qrVisible.value, false)
  page.refreshQr()
  assert.equal(qrGenerated.length, 2)
  hooks.unload()
})

test('房主结算期间广播先到，HTTP 成功后只跳转一次，历史入口不播放动画', async () => {
  const { hooks, page, api, card, navigation, timers } = await openRoom('server', { owner: true })
  card.currentRoom.conversionRateLocked = true
  let finish
  api.settle = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  const pending = page.onSettle()
  const result = {
    settlementId: 'final',
    round: 1,
    balances: [],
    plan: [],
    matrix: [],
    status: 'archived',
  }
  emitRoomEvent(hooks, 'round.settled', result)
  assert.equal(navigation.length, 0)
  finish(result)
  await pending
  // 请求完成后，逐轮触发模拟定时器，等待成功动效和按钮复位。
  for (const phase of ['fading', 'success', 'restoring']) {
    assert.equal(page.settlementPhase.value, phase)
    assert.equal(navigation.length, 0)
    for (const fn of [...timers]) {
      if (timers.delete(fn)) fn()
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.equal(page.settlementPhase.value, 'idle')
  assert.deepEqual(navigation, [
    '/pages/stats/detail/index?roomId=r&mode=server&settlementId=final&intro=1',
  ])
  hooks.show()
  await page.navigateToSettlement(false)
  assert.match(navigation[1], /intro=0$/)
  hooks.unload()
})

for (const mode of ['server', 'lan']) {
  test(mode + ' 普通成员不能通过按钮或确认回调提交结算', async () => {
    const { page, hooks, submissions, navigation } = await openRoom(mode)
    assert.equal(page.isOwner.value, false)
    await page.onSettle()
    page.settleWithoutConversion()
    assert.equal(submissions.length, 0)
    assert.equal(navigation.length, 0)
    hooks.unload()
  })
}

test('房主提交失败不启动动画或跳转', async () => {
  const { page, hooks, api, card, navigation } = await openRoom('server', { owner: true })
  assert.equal(page.isOwner.value, true)
  card.currentRoom.conversionRateLocked = true
  api.settle = async () => {
    throw new Error('提交失败')
  }
  const pending = page.onSettle()
  assert.equal(page.settlementPhase.value, 'idle')
  await pending
  assert.equal(page.settlementPhase.value, 'idle')
  assert.equal(navigation.length, 0)
  hooks.unload()
})

test('成员仅在收到有效结算广播后播放一次动画', async () => {
  const { page, hooks, navigation } = await openRoom('server')
  emitRoomEvent(hooks, 'round.settled', {})
  assert.equal(page.isArchived.value, false)
  const result = {
    settlementId: 'final',
    round: 1,
    balances: [],
    plan: [],
    matrix: [],
    status: 'archived',
  }
  emitRoomEvent(hooks, 'round.settled', result)
  emitRoomEvent(hooks, 'round.settled', result)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(navigation, [
    '/pages/stats/detail/index?roomId=r&mode=server&settlementId=final&intro=1',
  ])
  hooks.unload()
})

test('全房播报优先于个人开关，仅房主读双方姓名，关闭后恢复个人语音', async () => {
  const { hooks, card, vibrations } = await openRoom('server')
  card.currentRoom = {
    roomId: 'r',
    ownerOpenId: 'me',
    roomVoice: true,
    status: 'active',
    members: [
      { openId: 'other', nickName: '小红' },
      { openId: 'me', nickName: '房主', personalVoice: true },
    ],
  }
  const send = async (claimId, to) => {
    hooks.message({
      data: JSON.stringify({
        event: 'claim.created',
        payload: {
          claimId,
          from: 'sender',
          fromName: '小明',
          to,
          amountCent: 20,
          roomState: { ...card.currentRoom, stateVersion: 1 },
        },
      }),
    })
    await new Promise((resolve) => setImmediate(resolve))
  }
  card.settings.transferReminder = false
  await send('a', 'other')
  await send('a', 'other')
  assert.deepEqual(hooks.voices[0].slice(0, 4), ['r', 'a', '小明', 20])
  assert.equal(hooks.voices[0][4].toName, '小红')
  card.settings.transferReminder = true
  await send('b', 'me')
  assert.equal(hooks.voices.length, 2)
  assert.equal(hooks.voices[1][4].toName, '房主')
  card.currentRoom.ownerOpenId = 'other'
  await send('c', 'me')
  assert.equal(hooks.voices.length, 2)
  assert.equal(vibrations(), 2)
  card.currentRoom.roomVoice = false
  await send('d', 'me')
  assert.equal(hooks.voices.length, 3)
  assert.equal(hooks.voices[2][4].roomVoice, false)
  assert.deepEqual(hooks.reports, [
    ['r', 'a', true, 'local'],
    ['r', 'b', true, 'local'],
    ['r', 'd', false, 'local'],
  ])
  hooks.unload()
})

test('长局流水只生成首批展示数据，触底追加，切换筛选重置，原始流水不截断', async () => {
  const { page, api } = await openRoom('server')
  const items = Array.from({ length: 4000 }, (_, i) => ({
    id: String(i),
    type: i === 0 ? 'pot_in' : i === 1 ? 'pot_out' : 'pay',
    status: 'active',
    amountCent: 10,
    fromOpenId: 'me',
    toOpenId: 'sender',
    createdAt: new Date(1700000000000 - i * 1000).toISOString(),
  }))
  page.claims.value = items
  assert.equal(page.lineCount.value, 3999)
  assert.equal(page.claimLines.value.length, 20)
  assert.equal(page.claimLines.value[0].type, 'pot')
  assert.equal(page.claimLines.value[0].id, '1')
  assert.equal(page.claimLines.value[19].id, '20')
  page.showMoreClaims()
  assert.equal(page.claimLines.value.length, 40)
  assert.equal(page.claimLines.value[39].id, '40')
  assert.equal(page.claims.value.length, 4000)
  api.listClaims = async () => ({ items: items.slice(0, 24) })
  page.claimFilter.value = { scope: 'related' }
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(page.claimLines.value.length, 20)
  page.showMoreClaims()
  page.showMoreClaims()
  assert.equal(page.claimLines.value.length, 23)
})

test('撤回倒计时按截止时间更新，过期或组件卸载后不再调度', () => {
  const source = fs.readFileSync('src/pages/room/WithdrawCountdown.vue', 'utf8')
  const script = compile(compileScript(parse(source).descriptor, { id: 'countdown' }).content)
  let now = 0
  const timers = new Map()
  const exports = {}
  vm.runInNewContext(script, {
    exports,
    require: () => vue,
    Date: { now: () => now },
    setTimeout(fn, ms) {
      timers.set(fn, ms)
      return fn
    },
    clearTimeout(fn) {
      timers.delete(fn)
    },
  })
  const mount = () => exports.default.setup({ deadline: 15000 }, { expose() {}, emit() {} })
  const scope = vue.effectScope()
  const button = scope.run(mount)
  assert.equal(button.seconds.value, 15)
  function advance(time) {
    now = time
    const [fn] = timers.keys()
    timers.delete(fn)
    fn()
  }
  advance(14500)
  assert.equal(button.seconds.value, 1)
  assert.deepEqual([...timers.values()], [500])
  advance(15000)
  assert.equal(button.seconds.value, 0)
  assert.equal(timers.size, 0)
  now = 0
  scope.run(mount)
  assert.equal(timers.size, 1)
  scope.stop()
  assert.equal(timers.size, 0)
})

test('领取底池只播报一次，全房优先，个人仅播本人，扣注不播报', async () => {
  const { hooks, card, api, vibrations } = await openRoom('server')
  api.getRoomState = async () => ({ changed: false })
  card.currentRoom = {
    roomId: 'r',
    ownerOpenId: 'me',
    roomVoice: true,
    status: 'active',
    members: [
      { openId: 'other', nickName: '小红' },
      { openId: 'me', nickName: '房主', personalVoice: false },
    ],
  }
  const push = async (id, toOpenId) => {
    emitRoomEvent(hooks, 'room.pot.updated', id ? { payout: { id, toOpenId, amountCent: 20 } } : {})
    await new Promise((resolve) => setImmediate(resolve))
  }
  card.settings.transferReminder = false
  await push('a', 'other')
  await push('a', 'other')
  await push()
  assert.equal(hooks.voices.length, 1)
  assert.equal(hooks.voices[0][4].pot, true)
  assert.equal(hooks.voices[0][4].toName, '小红')
  card.currentRoom.members[1].personalVoice = true
  card.settings.transferReminder = true
  card.currentRoom.ownerOpenId = 'other'
  await push('b', 'me')
  card.currentRoom.roomVoice = false
  await push('c', 'other')
  await push('d', 'me')
  card.currentRoom.members[1].personalVoice = false
  await push('e', 'me')
  assert.equal(hooks.voices.length, 2)
  assert.deepEqual(hooks.voices[1].slice(0, 4), ['r', 'd', '房主', 20])
  assert.equal(hooks.voices[1][4].pot, true)
  assert.deepEqual(hooks.reports, [
    ['r', 'a', true, 'local'],
    ['r', 'd', false, 'local'],
  ])
  assert.equal(vibrations(), 0)
  hooks.unload()
})
