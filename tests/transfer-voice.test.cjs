const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

test('转送语音按昵称和积分复用，局域网禁用缓存播放及网络请求', async () => {
  const source = fs.readFileSync('src/composables/transferVoice.ts', 'utf8')
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const files = new Map()
  const api = {}
  let index,
    online = true,
    requests = 0
  const deps = {
    '@/api/request': {
      post: async (path) => {
        requests++
        assert.equal(path, '/rooms/r/claims/c/voice')
        return { source: 'server', audio: 'bXAz', name: '小明', points: 20 }
      },
    },
    '@/utils/roomMode': { isServerMode: () => online },
  }
  vm.runInNewContext(code, {
    exports: api,
    require: (id) => deps[id],
    uni: {
      getStorageSync: () => index,
      setStorageSync: (_, value) => {
        index = value
      },
    },
    wx: {
      env: { USER_DATA_PATH: '/user' },
      getFileSystemManager: () => ({
        accessSync: (path) => assert.ok(files.has(path)),
        writeFileSync: (path, data) => files.set(path, data),
        unlinkSync: (path) => files.delete(path),
      }),
    },
  })
  const file = await api.voiceFile('r', 'c', '小明', 20)
  assert.equal(files.get(file.path), 'bXAz')
  assert.equal(file.source, 'server')
  const cached = await api.voiceFile('r', 'd', '小明', 20)
  assert.equal(cached.path, file.path)
  assert.equal(cached.source, 'local')
  deps['@/api/request'].post = async (_, body) => {
    assert.equal(body.roomVoice, false)
    return { source: 'server', audio: 'cG90', name: '小明', points: 20, pot: true }
  }
  const pot = await api.voiceFile('r', 'pot', '小明', 20, { roomVoice: false, pot: true })
  assert.equal(files.get(pot.path), 'cG90')
  assert.notEqual(file.path, pot.path)
  online = false
  await assert.rejects(api.voiceFile('lan', 'e', '小明', 20), /offline/)
  await assert.rejects(api.voiceFile('lan', 'f', '小明', 21), /offline/)
  await assert.rejects(api.voiceFile('lan', 'g', '小王', 20), /offline/)
  assert.equal(requests, 1)
})
