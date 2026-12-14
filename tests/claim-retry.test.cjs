const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { buildSync } = require('esbuild')

const bundle = buildSync({
  stdin: {
    contents: "export * from './src/room/submitClaim'; export {post} from './src/api/request'",
    resolveDir: process.cwd(),
  },
  platform: 'node',
  bundle: true,
  write: false,
  external: ['@/utils/roomMode', '@/stores/card', '@/room/lan/client', 'vue'],
}).outputFiles[0].text

function launch(request) {
  const context = {
    module: {},
    process: { env: { NODE_ENV: 'production' } },
    uni: { request, showToast() {}, getStorageSync: () => 'me' },
    require(id) {
      if (id === 'vue') return require('vue')
      if (id === '@/utils/roomMode') return { ensureRoomMode: async () => 'server' }
      if (id === '@/stores/card') return { useCardStore: () => ({ getToken: () => 'jwt' }) }
      if (id === '@/room/lan/client') return {}
      throw Error(id)
    },
  }
  vm.runInNewContext(bundle, context)
  return context.module.exports
}
const input = {
  roomId: 'abc',
  mode: 'server',
  from: 'me',
  toOpenId: 'peer',
  amountCent: 10,
  note: 'test',
}
const reply = (options, code, data) => options.success({ statusCode: 200, data: { code, data } })
test('请求丢失保留原 token，确认后同额另记一笔', async () => {
  const tokens = []
  const app = launch((o) => {
    if (o.method === 'GET') return reply(o, 0, { items: [] })
    tokens.push(o.data.clientToken)
    if (tokens.length === 1) return o.fail({ errMsg: 'timeout' })
    reply(o, 0, { seq: tokens.length - 1 })
  })
  await assert.rejects(app.submitClaim(input))
  assert.equal(app.isPendingClaim(input), true)
  assert.equal(app.isPendingClaim({ ...input, amountCent: 11 }), false)
  assert.equal(await app.submitClaim(input), 1)
  assert.equal(app.isPendingClaim(input), false)
  assert.equal(await app.submitClaim(input), 2)
  assert.equal(tokens[0], tokens[1])
  assert.notEqual(tokens[1], tokens[2])
})

test('记分丢回执和 6007 都按原流水核对，其他接口保留错误', async () => {
  let token,
    code = 0,
    amountCent = 10
  const app = launch((o) => {
    if (o.method === 'GET') {
      assert.equal(new URL(o.url).searchParams.get('clientToken'), token)
      return reply(o, 0, {
        items: [
          {
            type: 'pay',
            fromOpenId: 'me',
            toOpenId: 'peer',
            note: 'test',
            clientToken: token,
            seq: 7,
            amountCent,
          },
        ],
      })
    }
    token = o.data?.clientToken
    if (code === 0) return o.fail({ errMsg: 'timeout' })
    reply(o, code, { seq: 7 })
  })
  assert.equal(await app.submitClaim(input), 7)
  code = 6007
  assert.equal(await app.submitClaim(input), 7)
  amountCent = 20
  await assert.rejects(app.submitClaim(input))
  await assert.rejects(app.post('/other', {}), (e) => e.code === 6007)
})
