const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const vue = require('vue')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const source = fs.readFileSync('src/components/card/RoomSettingsSheet/index.vue', 'utf8')
const script = compileScript(parse(source).descriptor, { id: 'voice-cards' }).content
const js = ts.transpileModule(script, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
for (const scope of ['personal', 'room']) {
  test(scope + ' 首次开启要确认，取消不扣，已解锁房间不会再请求扣卡', async () => {
    const calls = [],
      dialogs = []
    let confirm = false
    const card = vue.reactive({
      authOpenId: 'me',
      currentRoom: {
        roomId: 'r',
        status: 'active',
        ownerOpenId: 'me',
        members: [{ openId: 'me', personalVoice: null }],
      },
      captureRoomSession: () => () => true,
      beginRoomRead: () => () => {
        const [, enabled, target] = calls.at(-1)
        if (target === 'room') card.currentRoom.roomVoice = enabled
        card.currentRoom.members[0].personalVoice = target === 'personal' && enabled
      },
    })
    const deps = {
      vue: { ...vue, onBeforeUnmount() {} },
      '@/utils/roomMode': { isLanOnlyMode: () => false },
      '@/stores/card': { useCardStore: () => card },
      '@/composables/useSafeInset': { useSafeInset: () => ({ statusBar: vue.ref(0) }) },
      '@/api/card': {
        getVoiceCards: async () => ({ remaining: 3 }),
        setRoomVoice: async (...args) => calls.push(args),
      },
    }
    const exports = {}
    vm.runInNewContext(js, {
      exports,
      require: (id) => deps[id] || {},
      uni: {
        getSystemInfoSync: () => ({}),
        showToast() {},
        showModal(opts) {
          dialogs.push(opts)
          if (confirm) opts.success({ confirm })
        },
      },
    })
    const lan = exports.default.setup(
      { visible: true, roomId: 'r', mode: 'lan' },
      { expose() {}, emit() {} },
    )
    assert.equal(lan.voiceAvailable.value, false)
    assert.equal(lan.lanVoiceDisabled.value, true)
    await lan.changeVoice(true, scope)
    assert.equal(dialogs.length, 0)
    assert.equal(calls.length, 0)
    const sheet = exports.default.setup(
      { visible: true, roomId: 'r', mode: 'server' },
      { expose() {}, emit() {} },
    )
    const checked = scope === 'room' ? sheet.roomVoice : sheet.personalChecked
    const pending = sheet.changeVoice(true, scope)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(checked.value, false)
    dialogs[0].success({ confirm: false })
    await pending
    assert.equal(checked.value, false)
    assert.equal(calls.length, 0)
    assert.match(dialogs[0].title, /1 张播报卡/)
    confirm = true
    await Promise.all([sheet.changeVoice(true, scope), sheet.changeVoice(true, scope)])
    assert.equal(checked.value, true)
    assert.deepEqual(calls, [['r', true, scope, true]])
    await sheet.changeVoice(false, scope)
    const other = scope === 'room' ? 'personal' : 'room'
    await sheet.changeVoice(true, other)
    assert.equal(other === 'room' ? sheet.roomVoice.value : sheet.personalChecked.value, true)
    await sheet.changeVoice(false, other)
    await sheet.changeVoice(true, scope)
    assert.equal(dialogs.length, 2)
    assert.deepEqual(calls.slice(1), [
      ['r', false, scope, false],
      ['r', true, other, false],
      ['r', false, other, false],
      ['r', true, scope, false],
    ])
  })
}
