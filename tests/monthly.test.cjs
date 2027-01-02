const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const model = {}
const js = ts.transpileModule(fs.readFileSync('src/pages/monthly/model.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
require('node:vm').runInNewContext(js, { exports: model })
test('滑动只切一月，支持跨年，过滤抖动与横向滑动', () => {
  const jan = model.monthIndex(new Date(2027, 0, 3))
  const dec = model.monthRange(jan + model.swipeStep(0, 420))
  assert.equal(dec.year, 2026)
  assert.equal(dec.month, 12)
  assert.equal(dec.end, model.monthRange(jan).start)
  assert.equal(model.swipeStep(1, -200), 1)
  assert.equal(model.swipeStep(1, 4), 0)
  assert.equal(model.swipeStep(80, 40), 0)
})
test('同房多局按房间去重，平局和未结算不计胜率', () => {
  const result = model.summarize(
    [10, 0, -3, 5, null].map((net, i) => ({ roomId: i === 4 ? 'b' : 'a', net })),
  )
  assert.deepEqual(
    { ...result },
    { rooms: 2, total: 12, rounds: 4, wins: 2, losses: 1, rate: '67%' },
  )
})
test('局域网按结算时间归月，包含月初，不含下月初', () => {
  const { start, end } = model.monthRange(model.monthIndex(new Date(2028, 1, 1)))
  const rooms = [start - 1, start, end - 1, end].map((time) => ({
    updatedAt: new Date(end).toISOString(),
    state: {
      roomId: String(time),
      members: [],
      settlement: {
        createdAt: new Date(time).toISOString(),
        balances: [{ memberId: 'me', netCent: 1 }],
      },
    },
  }))
  assert.equal(model.localRecords(rooms, 'me', start, end).length, 2)
  assert.equal(model.localRecords(rooms, 'another', start, end).length, 0)
})
test('热区内点击按滚动后卡片位置命中，排除间隙、列表外与边缘空白', () => {
  const list = { left: 16, right: 374, top: 280, bottom: 810 }
  const cards = [
    { ...list, top: 210, bottom: 305 },
    { ...list, top: 318, bottom: 455 },
  ]
  assert.equal(model.recordAtPoint(320, 300, list, cards), 0)
  assert.equal(model.recordAtPoint(320, 440, list, cards), 1)
  assert.equal(model.recordAtPoint(320, 310, list, cards), -1)
  assert.equal(model.recordAtPoint(320, 240, list, cards), -1)
  assert.equal(model.recordAtPoint(388, 420, list, cards), -1)
})
test('刻度随手指移动，超过一格后有阻力', () => {
  assert.equal(model.dialPosition(-40, 80), 0.5)
  assert.equal(model.dialPosition(80, 80), -1)
  assert.ok(model.dialPosition(-400, 80) > 1 && model.dialPosition(-400, 80) < 1.13)
})

test('详情返回保留原列表和汇总，仅更新本人随记，进行中房间返回仍刷新', async () => {
  const { parse, compileScript } = require('@vue/compiler-sfc')
  const vue = require('vue')
  const source = fs.readFileSync('src/pages/monthly/index.vue', 'utf8')
  const script = compileScript(parse(source).descriptor, { id: 'monthly-return' }).content
  const code = ts.transpileModule(script, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  let show,
    hide,
    unload,
    requestCount = 0,
    nav
  const events = new (require('node:events').EventEmitter)()
  const uni = {
    $on: events.on.bind(events),
    $off: events.off.bind(events),
    navigateTo: (options) => {
      nav = options
    },
  }
  const deps = {
    vue,
    './model': model,
    '@dcloudio/uni-app': {
      onShow: (fn) => (show = fn),
      onHide: (fn) => (hide = fn),
      onUnload: (fn) => (unload = fn),
    },
    '@/composables/useSafeInset': { useSafeInset: () => ({}) },
    '@/composables/useThemeVars': { useThemeVars: () => ({}) },
    '@/composables/useAuth': { ensureAuth: async () => true },
    '@/utils/roomMode': { ensureRoomMode: async () => 'server' },
    '@/stores/card': { useCardStore: () => ({ authOpenId: 'me' }) },
    '@/api/card': {
      getMonthlyRecords: async () => {
        requestCount++
        return [
          { roomId: 'room', settlementId: 'settled', net: 12, note: 'old', at: '2027-01-03' },
          { roomId: 'active', settlementId: null, net: null, at: '2027-01-02' },
        ]
      },
    },
  }
  const exports = {}
  require('node:vm').runInNewContext(code, { exports, uni, require: (id) => deps[id] || {} })
  const page = exports.default.setup({}, { expose() {} })
  show()
  await new Promise((resolve) => setImmediate(resolve))
  const rows = page.rows.value
  assert.equal(rows.length, 2)
  page.open(rows[0])
  hide()
  const note = (user, text) =>
    events.emit('private-note-changed', {
      key: JSON.stringify([false, user, 'room', 'settled']),
      text,
    })
  note('other', 'hidden')
  assert.equal(rows[0].note, 'old')
  note('me', 'updated')
  show()
  assert.equal(page.state.value, 'ready')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requestCount, 1)
  assert.equal(page.rows.value, rows)
  assert.equal(rows[0].note, 'updated')
  assert.equal(events.listenerCount('private-note-changed'), 0)
  page.open(rows[0])
  nav.fail()
  assert.equal(events.listenerCount('private-note-changed'), 0)
  page.open(rows[1])
  hide()
  show()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(requestCount, 2)
  page.open(page.rows.value[0])
  unload()
  assert.equal(events.listenerCount('private-note-changed'), 0)
})
