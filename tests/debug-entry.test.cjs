const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const { buildSync } = require('esbuild')
const { parse, compileScript } = require('@vue/compiler-sfc')
const vue = require('vue')

// 直接打包真实源码，不复制实现，避免测试与代码各跑一套判断。
function bundle(contents, external) {
  return buildSync({
    stdin: { contents, loader: 'ts', resolveDir: process.cwd() },
    platform: 'node',
    bundle: true,
    write: false,
    external,
  }).outputFiles[0].text
}

const runtime = bundle(`export * from '@/utils/runtimeEnvironment'`)

// envVersion 不传表示非微信环境（H5 / 单测），此时才回落到构建模式。
function loadRuntime({ envVersion, nodeEnv }) {
  const module = { exports: {} }
  vm.runInNewContext(runtime, {
    module,
    wx: envVersion ? { getAccountInfoSync: () => ({ miniProgram: { envVersion } }) } : undefined,
    process: { env: { NODE_ENV: nodeEnv } },
  })
  return module.exports
}

// 上传 dev 产物是这次线上版被放开的真实成因：构建期 NODE_ENV 是 development，
// 但运行时 envVersion 是 release。判断必须只认后者。
test('线上版即使跑的是 dev 构建产物，调试入口依然关闭', () => {
  assert.equal(
    loadRuntime({ envVersion: 'release', nodeEnv: 'development' }).isDebugEnvironment(),
    false,
  )
})

test('线上版在正式构建下关闭调试入口', () => {
  assert.equal(
    loadRuntime({ envVersion: 'release', nodeEnv: 'production' }).isDebugEnvironment(),
    false,
  )
})

test('开发版与体验版仍可进入调试入口', () => {
  assert.equal(
    loadRuntime({ envVersion: 'develop', nodeEnv: 'production' }).isDebugEnvironment(),
    true,
  )
  assert.equal(
    loadRuntime({ envVersion: 'trial', nodeEnv: 'production' }).isDebugEnvironment(),
    true,
  )
})

test('非微信环境按构建模式兜底', () => {
  assert.equal(loadRuntime({ nodeEnv: 'development' }).isDebugEnvironment(), true)
  assert.equal(loadRuntime({ nodeEnv: 'production' }).isDebugEnvironment(), false)
})

const debuggerPage = bundle(
  compileScript(parse(fs.readFileSync('src/pages/debugger/index.vue', 'utf8')).descriptor, {
    id: 'debugger',
  }).content,
  [
    '*.vue',
    'vue',
    '@dcloudio/uni-app',
    '@/stores/card',
    '@/api/card',
    '@/composables/useThemeVars',
    '@/composables/useSafeInset',
    '@/room/lan/debug',
    '@/utils/roomMode',
  ],
)

function mountDebugger({ envVersion }) {
  const calls = []
  const lifecycle = {}
  const deps = {
    vue,
    '@dcloudio/uni-app': {
      onLoad: (fn) => {
        lifecycle.load = fn
      },
      onShow: (fn) => {
        lifecycle.show = fn
      },
      onHide: () => {},
    },
    '@/stores/card': { useCardStore: () => ({ setToken() {} }) },
    '@/api/card': { injectFakeUser: async () => ({}) },
    '@/composables/useThemeVars': { useThemeVars: () => ({ vars: { value: '' } }) },
    '@/composables/useSafeInset': { useSafeInset: () => ({ topInset: { value: 0 } }) },
    '@/room/lan/debug': {
      clearLanDebugLogs() {},
      isLanLoggingEnabled: () => false,
      readLanDebugLogs: () => [],
      setLanLoggingEnabled() {},
      subscribeLanDebugLogs: () => () => {},
    },
    '@/utils/roomMode': { ensureRoomMode: async () => 'server' },
  }
  const module = { exports: {} }
  vm.runInNewContext(debuggerPage, {
    module,
    wx: { getAccountInfoSync: () => ({ miniProgram: { envVersion } }) },
    process: { env: { NODE_ENV: 'production' } },
    console,
    require: (id) => {
      if (id.endsWith('.vue')) return {}
      if (!deps[id]) throw Error(`未打桩的依赖: ${id}`)
      return deps[id]
    },
    uni: {
      reLaunch: ({ url }) => calls.push(['reLaunch', url]),
      navigateTo: ({ url }) => calls.push(['navigateTo', url]),
      showToast: () => calls.push(['toast']),
      getStorageInfoSync: () => {
        calls.push(['storage'])
        return { currentSize: 0, limitSize: 0, keys: [] }
      },
      getStorageSync: () => '',
    },
  })
  // 生命周期是在 setup 里注册的，不跑 setup 就等不到 onLoad/onShow。
  module.exports.default.setup({}, { expose() {} })
  return { calls, lifecycle }
}

// 首页 5 连点之外的第二条路：直接跳 /pages/debugger/index。
test('线上版直跳 debugger 页会被弹回首页且不加载调试数据', () => {
  const { calls, lifecycle } = mountDebugger({ envVersion: 'release' })
  lifecycle.load()
  lifecycle.show()
  assert.deepEqual(calls, [['reLaunch', '/pages/home/index']])
})

test('开发版直跳 debugger 页正常加载', () => {
  const { calls, lifecycle } = mountDebugger({ envVersion: 'develop' })
  lifecycle.load()
  lifecycle.show()
  assert.equal(
    calls.some(([name]) => name === 'reLaunch'),
    false,
  )
  assert.equal(
    calls.some(([name]) => name === 'storage'),
    true,
  )
})
