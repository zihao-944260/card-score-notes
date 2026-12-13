import {
  LAN_DISCOVERY_PORTS,
  createPacketDecoder,
  encodePackets,
  type LanMessage,
} from './protocol'
import { isLanOnlyMode } from '@/utils/roomMode'
import { writeLanLog } from './debug'

export interface LanEndpoint {
  ip: string
  port: number
}

export interface LanTransport {
  bind(): Promise<number>
  send<T>(endpoint: LanEndpoint, message: LanMessage<T>, broadcast?: boolean): void
  onMessage(listener: (message: LanMessage, endpoint: LanEndpoint) => void): void
  close(): void
}

export function isLanTransportSupported(): boolean {
  return typeof wx !== 'undefined' && !!wx.createUDPSocket
}

interface SharedTransportState {
  socket: UniNamespace.UDPSocket | null
  port: number
  bindPromise: Promise<number> | null
  closePromise: Promise<void> | null
  listeners: Set<(message: LanMessage, endpoint: LanEndpoint) => void>
}

const runtime = globalThis as typeof globalThis & { __cardScoreLanTransport?: SharedTransportState }
const shared: SharedTransportState = (runtime.__cardScoreLanTransport ??= {
  socket: null,
  port: 0,
  bindPromise: null,
  closePromise: null,
  listeners: new Set(),
})

const LAN_BUSY = '局域网连接正忙，请稍后重试'
const LAN_UNAVAILABLE = '无法连接局域网，请检查 Wi-Fi 后重试'

function listen(port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let socket: UniNamespace.UDPSocket
    try {
      socket = wx.createUDPSocket()
    } catch (error) {
      writeLanLog('warn', 'transport.create_failed', String(error))
      reject(new Error(/already created/i.test(String(error)) ? LAN_BUSY : LAN_UNAVAILABLE))
      return
    }
    // 开发者工具在已有 UDP 实例时可能直接返回空值。
    if (!socket || typeof socket.onError !== 'function') {
      writeLanLog('warn', 'transport.create_failed', 'createUDPSocket returned no usable socket')
      reject(new Error(LAN_BUSY))
      return
    }
    let finished = false
    const timer = setTimeout(() => fail('UDP 监听超时'), 2000)
    function fail(reason: string) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      writeLanLog('warn', 'transport.bind_failed', { port, reason })
      // 等微信释放单例后再试下一个端口。
      shared.closePromise = new Promise<void>((done) => {
        setTimeout(done, 350)
        try {
          socket.onClose(() => done())
          socket.close()
        } catch {
          done()
        }
      })
      reject(new Error(reason))
    }
    socket.onError((error) => {
      if (!finished) fail(error.errMsg || 'UDP 绑定失败')
      else writeLanLog('error', 'transport.error', error.errMsg)
    })
    socket.onListening(() => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      shared.socket = socket
      shared.port = port
      writeLanLog('info', 'transport.listening', { port })
      resolve(port)
    })
    const decode = createPacketDecoder()
    socket.onMessage((event) => {
      const endpoint = { ip: event.remoteInfo.address, port: event.remoteInfo.port }
      let message: LanMessage
      try {
        const decoded = decode(event.message, endpoint.ip + ':' + endpoint.port)
        if (!decoded) return
        message = decoded
      } catch {
        writeLanLog('warn', 'transport.invalid_packet')
        return
      }
      writeLanLog('info', 'transport.received', { type: message.type, from: endpoint })
      shared.listeners.forEach((next) => {
        try {
          next(message, endpoint)
        } catch (error) {
          writeLanLog('error', 'transport.handler_failed', String(error))
        }
      })
    })
    try {
      socket.bind(port)
    } catch (error) {
      fail(String(error))
    }
  })
}

async function bindAvailablePort(): Promise<number> {
  if (!isLanTransportSupported()) throw new Error('当前环境不支持局域网，请用手机微信重试')
  for (const port of LAN_DISCOVERY_PORTS) {
    if (shared.closePromise) await shared.closePromise
    shared.closePromise = null
    try {
      return await listen(port)
    } catch (error) {
      if (/EADDRINUSE|in use|占用|绑定失败/i.test(String(error))) continue
      if (error instanceof Error && error.message === LAN_BUSY) throw error
      writeLanLog('warn', 'transport.listen_failed', String(error))
      throw Object.assign(new Error(LAN_UNAVAILABLE), { cause: error })
    }
  }
  throw new Error(LAN_BUSY)
}

// 微信只允许一个 UDP 实例。开房、发现、扫码都复用同一个可发现的端口。
export function createLanTransport(): LanTransport {
  if (!isLanOnlyMode()) throw new Error('当前未启用局域网模式')
  let listener: ((message: LanMessage, endpoint: LanEndpoint) => void) | null = null
  let closed = false
  let bound = false
  return {
    async bind() {
      if (!shared.socket) {
        shared.bindPromise ??= bindAvailablePort().finally(() => {
          shared.bindPromise = null
        })
        await shared.bindPromise
      }
      if (closed) throw new Error('局域网连接已关闭')
      bound = true
      if (listener) shared.listeners.add(listener)
      return shared.port
    },
    send(endpoint, message, broadcast = false) {
      if (!bound || closed || !shared.socket) throw new Error('UDP 尚未绑定')
      writeLanLog('info', 'transport.send', {
        type: message.type,
        to: endpoint,
        operationId: message.operationId,
      })
      for (const packet of encodePackets(message)) {
        shared.socket.send({
          address: endpoint.ip,
          port: endpoint.port,
          message: packet,
          setBroadcast: broadcast,
        })
      }
    },
    onMessage(next) {
      if (listener) shared.listeners.delete(listener)
      listener = next
      if (!closed && bound) shared.listeners.add(next)
    },
    close() {
      closed = true
      if (listener) shared.listeners.delete(listener)
    },
  }
}

export function getLocalIp(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof wx === 'undefined' || !wx.getLocalIPAddress) {
      reject(new Error('当前环境无法获取局域网地址，请使用真机预览'))
      return
    }
    const timer = setTimeout(() => reject(new Error('获取局域网地址超时，请检查 Wi-Fi')), 3000)
    wx.getLocalIPAddress({
      success: ({ localip }) => {
        clearTimeout(timer)
        if (!localip || localip === '0.0.0.0' || localip.startsWith('127.'))
          reject(new Error('请连接 Wi-Fi 后重试'))
        else resolve(localip)
      },
      fail: () => {
        clearTimeout(timer)
        reject(new Error('无法获取局域网地址，请检查 Wi-Fi 和权限'))
      },
    })
  })
}
