const assert = require('node:assert/strict')
const vm = require('node:vm')
const { buildSync } = require('esbuild')

const bundle = buildSync({
  stdin: {
    contents:
      "export * from './client'; export * from './host'; export * from './protocol'; export * from './storage'; export * from './localData'; export * from '../../utils/profile'",
    resolveDir: require('node:path').resolve(__dirname, '../src/room/lan'),
  },
  platform: 'node',
  external: ['@/utils/roomMode'],
  bundle: true,
  write: false,
}).outputFiles[0].text

// 独立小程序运行环境，没有浏览器的 TextEncoder / TextDecoder。
function device(network, ip, storage = new Map(), createSocket, schedule = setTimeout) {
  const context = {
    module: {},
    require(id) {
      assert.equal(id, '@/utils/roomMode')
      return { isLanOnlyMode: () => true }
    },
    setTimeout: schedule,
    clearTimeout,
    setInterval,
    clearInterval,
    uni: {
      getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
      getStorageSync: (key) => structuredClone(storage.get(key)),
      setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
      removeStorageSync: (key) => storage.delete(key),
    },
    wx: {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
      getLocalIPAddress: ({ success }) => success({ localip: ip }),
      createUDPSocket:
        createSocket ??
        function () {
          const socket = {
            onError(fn) {
              this.error = fn
            },
            onListening(fn) {
              this.ready = fn
            },
            onMessage(fn) {
              this.receive = fn
            },
            onClose(fn) {
              this.closed = fn
            },
            close() {
              this.closed()
            },
            bind(port) {
              if (port === 39001) return this.error({ errMsg: 'bind EADDRINUSE' })
              this.port = port
              this.ip = ip
              network.set(ip, this)
              queueMicrotask(this.ready)
            },
            send({ address, port, message, setBroadcast }) {
              for (const peer of network.values()) {
                if (peer.port !== port || (address !== peer.ip && !setBroadcast)) continue
                assert.ok(message.byteLength <= 3800)
                if (peer.drop?.(message)) continue
                queueMicrotask(() =>
                  peer.receive({ message, remoteInfo: { address: ip, port: this.port } }),
                )
              }
            },
          }
          return socket
        },
    },
  }
  vm.runInNewContext(bundle, context)
  return context.module.exports
}

module.exports = { device }
