const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const vue = require('vue')
const { parse, compileScript } = require('@vue/compiler-sfc')
const source = fs.readFileSync('src/pages/stats/index.vue', 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'stats-score' }).content
const js = ts.transpileModule(script, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

for (const [mode, score, label] of [
  ['server', -12340, '-12,340'],
  ['lan', 56789, '+56,789'],
  ['server', 0, '0'],
]) {
  test(mode + ' 累计积分首次滚动到 ' + label + '，返回和刷新不重播', async () => {
    const hooks = {}
    const summary = { totalNetCent: score, totalRounds: 0, winRate: 0, rooms: [] }
    const deps = {
      vue,
      '@dcloudio/uni-app': { onShow: (fn) => (hooks.show = fn), onHide: (fn) => (hooks.hide = fn) },
      '@/stores/tabbar': { useTabBarStore: () => ({ go() {} }) },
      '@/composables/useSafeInset': { useSafeInset: () => ({}) },
      '@/composables/useThemeVars': { useThemeVars: () => ({}) },
      '@/composables/useAuth': { ensureAuth: async () => true },
      '@/utils/roomMode': { ensureRoomMode: async () => mode },
      '@/api/card': { getMyStats: async () => summary },
      '@/room/lan/storage': { listLanRooms: () => [] },
      '@/room/lan/localData': { localMemberId() {}, localStats: () => summary },
      '@/utils/format': { formatScore: (n) => (n > 0 ? '+' : '') + n },
    }
    const exports = {}
    vm.runInNewContext(js, { exports, require: (id) => deps[id] || {} })
    const page = exports.default.setup({}, { expose() {} })
    hooks.show()
    await page.load()
    assert.equal(page.rolling.value, true)
    const columns = page.scoreColumns.value
    assert.equal(columns.map((c) => c.digits.at(-1) ?? c.char).join(''), label)
    const reels = columns.filter((column) => column.digits.length)
    reels.forEach((column, index) => assert.equal(column.delay, index * 120))
    hooks.hide()
    assert.equal(page.rolling.value, false)
    assert.equal(page.scoreColumns.value, columns)
    summary.totalNetCent = 42
    hooks.show()
    await page.load()
    assert.equal(page.rolling.value, false)
    assert.equal(page.totalNetLabel.value, '+42')
    await page.refreshStats()
    assert.equal(page.rolling.value, false)
  })
}
