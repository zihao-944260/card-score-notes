const { test } = require('node:test')
const assert = require('node:assert/strict')
const vue = require('vue')
const vm = require('node:vm')
const ts = require('typescript')
const fs = require('node:fs')
const { parse, compileScript } = require('@vue/compiler-sfc')
function compile(source, scope) {
  const exports = {}
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(js, { exports, ...scope })
  return exports
}
function setup(lan, api) {
  const storage = new Map()
  const uni = {
    getStorageSync: (key) => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: (key) => storage.delete(key),
    $on: (_, fn) => (uni.handle = fn),
    $emit: (_, data) => uni.handle(data),
    getSystemInfoSync: () => ({
      windowHeight: 667,
      windowWidth: 375,
      statusBarHeight: 20,
      screenHeight: 667,
      safeArea: { bottom: 647 },
    }),
    onKeyboardHeightChange(fn) {
      uni.keyboard = fn
    },
    offKeyboardHeightChange() {
      uni.keyboard = null
    },
    hideKeyboard() {},
    showToast() {},
    showModal(opts) {
      uni.dialog = opts
    },
  }
  const local = compile(fs.readFileSync('src/room/lan/gameNote.ts', 'utf8'), { uni })
  const deps = {
    vue: { ...vue, onUnmounted() {} },
    '@/utils/format': {},
    '@/api/card': { myGameNote: api },
    '@/room/lan/gameNote': local,
    'unicode-segmenter/grapheme': require('unicode-segmenter/grapheme'),
  }
  const { descriptor } = parse(fs.readFileSync('src/components/card/GameNote/index.vue', 'utf8'))
  const instance = compile(compileScript(descriptor, { id: 'test' }).content, {
    uni,
    setTimeout,
    clearTimeout,
    wx: { enableAlertBeforeUnload() {}, disableAlertBeforeUnload() {} },
    require: (id) => deps[id],
  })
  const props = vue.reactive({
    lan,
    roomId: 'room',
    memberId: 'me',
    settlementId: 'first',
    score: 0,
    title: '',
    date: '',
  })
  const state = instance.default.setup(props, {
    expose() {},
    emit(_, v) {
      uni.preview = v
    },
  })
  return { state, local, props, uni }
}
test('随记按可见字符计数，局域网仅在本机按成员、房间和结算读写', async () => {
  const { state: s, local, props, uni } = setup(true, () => assert.fail('不应联网'))
  s.open()
  s.draft.value = '  '
  assert.equal(s.canSave.value, false)
  s.draft.value = '👩‍👧'.repeat(200)
  assert.equal(s.count.value, 200)
  assert.equal(s.canSave.value, true)
  s.draft.value += '一'
  assert.equal(s.canSave.value, false)
  s.draft.value = ' 翻盘\n开心 '
  await s.persist()
  assert.equal(local.localNote('me', 'room', 'first'), '翻盘\n开心')
  assert.equal(local.localNote('other', 'room', 'first'), '')
  assert.equal(local.localNote('me', 'other', 'first'), '')
  props.settlementId = 'second'
  await vue.nextTick()
  assert.equal(s.note.value, '')
  props.settlementId = 'first'
  await vue.nextTick()
  s.open()
  assert.equal(s.canSave.value, false)
  s.draft.value = '改动'
  s.close()
  uni.dialog.success({ confirm: false })
  assert.equal(s.editing.value, true)
  assert.equal(s.draft.value, '改动')
  s.close()
  uni.dialog.success({ confirm: true })
  assert.equal(s.editing.value, false)
  assert.equal(local.localNote('me', 'room', 'first'), '翻盘\n开心')
  s.open()
  assert.equal(s.draft.value, '翻盘\n开心')
  s.close()
  assert.equal(s.editing.value, false)
})
test('联网随记写入失败保留草稿及原文，重试时防止重复提交', async () => {
  let writes = 0
  const { state: s } = setup(false, async (id, action) => {
    if (action === 'read') return { note: '原文' }
    if (++writes === 1) throw Error('offline')
    return { note: '新内容' }
  })
  await new Promise((resolve) => setImmediate(resolve))
  s.open()
  s.draft.value = '新内容'
  await s.persist()
  assert.equal(s.editing.value, true)
  assert.equal(s.note.value, '原文')
  assert.equal(s.draft.value, '新内容')
  assert.match(s.error.value, /重试/)
  await Promise.all([s.persist(), s.persist()])
  assert.equal(writes, 2)
  assert.equal(s.note.value, '新内容')
  assert.equal(s.editing.value, false)
})

test('小屏弹窗给系统导航和键盘留出空间，收起键盘恢复高度，保存后更新入口', async () => {
  const { state: s, uni } = setup(true)
  await vue.nextTick()
  assert.equal(uni.preview.label, '写随记')
  s.open()
  await vue.nextTick()
  assert.equal(s.panelHeight.value, 392)
  uni.keyboard({ height: 325 })
  assert.equal(s.panelHeight.value, 667 - 64 - 325)
  uni.keyboard({ height: 0 })
  assert.equal(s.panelHeight.value, 392)
  s.draft.value = '好局'
  await s.persist()
  await vue.nextTick()
  assert.equal(uni.keyboard, null)
  assert.equal(uni.preview.label, '编辑随记')
  assert.equal(uni.preview.note, '好局')
})

test('高键盘压缩随记布局，收起键盘恢复原布局和草稿', async () => {
  const { state: s, uni } = setup(true)
  uni.getSystemInfoSync = () => ({
    windowHeight: 844,
    windowWidth: 390,
    statusBarHeight: 47,
    screenHeight: 844,
    safeArea: { bottom: 810 },
  })
  s.open()
  await vue.nextTick()
  const initial = s.panelHeight.value
  s.draft.value = '第一行\n第二行'
  for (const [height, compact, minimal] of [
    [300, false, false],
    [336, false, false],
    [400, false, false],
    [480, true, false],
    [540, true, true],
    [0, false, false],
  ]) {
    uni.keyboard({ height })
    assert.equal(s.compact.value, compact)
    assert.equal(s.minimal.value, minimal)
    assert.ok(s.panelHeight.value + height <= 844 - 91)
    assert.equal(s.canSave.value, true)
  }
  assert.equal(s.panelHeight.value, initial)
  assert.equal(s.draft.value, '第一行\n第二行')
  s.draft.value = ''
  s.close()
  await vue.nextTick()
})
