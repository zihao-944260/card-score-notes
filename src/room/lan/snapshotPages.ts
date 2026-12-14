import type { LanRoomState } from '@/room/contracts'
import { jsonBytes, LAN_MAX_MESSAGE_BYTES, type LanMessage } from './protocol'
import type { LanEndpoint, LanTransport } from './transport'

// 每次只请求一页，限制 UDP 突发量。切分 JSON 字符串，收齐后再解析。
const PAGE = 32 * 1024
type FullType = 'welcome' | 'snapshot' | 'settled'
type Start = { type: FullType; length: number; checksum: number }
type Request = { checksum: number; index: number }
type Page = Request & { text: string; pageChecksum: number }

function checksum(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}

// 缓存不可变文本，避免传输途中房主继续记分时混入其他版本。
export function createPageSender(transport: LanTransport) {
  const versions = new Map<number, { text: string; checksum: number }>()
  // 空闲后释放历史文本，不让已归档房间永久持有大快照。
  let expiry: ReturnType<typeof setTimeout> | undefined
  function touch() {
    clearTimeout(expiry)
    expiry = setTimeout(() => versions.clear(), 15000)
    // Node 压测不需要等待缓存过期。
    if (typeof expiry === 'object') expiry.unref?.()
  }
  return {
    send(endpoint: LanEndpoint, message: LanMessage) {
      if (
        (message.type !== 'snapshot' && message.type !== 'welcome' && message.type !== 'settled') ||
        (!versions.has(message.baseVersion) && jsonBytes(message) <= LAN_MAX_MESSAGE_BYTES)
      ) {
        transport.send(endpoint, message)
        return
      }
      let entry = versions.get(message.baseVersion)
      if (!entry) {
        const text = JSON.stringify((message.payload as { state: LanRoomState }).state)
        entry = { text, checksum: checksum(text) }
        if (versions.size >= 3) versions.delete(versions.keys().next().value)
        versions.set(message.baseVersion, entry)
      }
      touch()
      const payload: Start = {
        type: message.type,
        length: entry.text.length,
        checksum: entry.checksum,
      }
      transport.send(endpoint, { ...message, type: 'snapshot-start', payload })
    },
    respond(endpoint: LanEndpoint, message: LanMessage) {
      const entry = versions.get(message.baseVersion)
      const request = message.payload as Request
      if (!entry || request?.checksum !== entry.checksum || !Number.isSafeInteger(request.index))
        return
      const start = request.index * PAGE
      if (start < 0 || start >= entry.text.length) return
      touch()
      const text = entry.text.slice(start, start + PAGE)
      const payload: Page = {
        index: request.index,
        checksum: entry.checksum,
        text,
        pageChecksum: checksum(text),
      }
      transport.send(endpoint, { ...message, type: 'snapshot-page', sentAt: Date.now(), payload })
    },
  }
}

interface Download {
  header: LanMessage<Start>
  parts: string[]
  retries: number
  timer?: ReturnType<typeof setTimeout>
}

// 入房、对账、结算共用接收逻辑。只有校验完整后才交给原有版本判断、落盘和确认流程。
export function createPageReceiver(transport: LanTransport, memberId: string) {
  const active = new Map<string, Download>()
  function stop(id: string) {
    clearTimeout(active.get(id)?.timer)
    active.delete(id)
  }
  function request(endpoint: LanEndpoint, task: Download) {
    const { header, parts } = task
    clearTimeout(task.timer)
    task.timer = setTimeout(() => {
      if (++task.retries > 5) stop(header.operationId)
      else request(endpoint, task)
    }, 350)
    const payload: Request = { checksum: header.payload.checksum, index: parts.length }
    try {
      transport.send(endpoint, {
        ...header,
        type: 'snapshot-request',
        memberId,
        sentAt: Date.now(),
        payload,
      })
    } catch {
      // 等待本页重试。
    }
  }
  return {
    close() {
      for (const id of active.keys()) stop(id)
    },
    downloading(id: string) {
      return active.has(id)
    },
    receive(endpoint: LanEndpoint, message: LanMessage, progress: () => void): LanMessage | null {
      const id = message.operationId
      const task = active.get(id)
      if (message.type === 'snapshot-start') {
        const header = message as LanMessage<Start>
        const info = header.payload
        if (
          !info ||
          !['welcome', 'snapshot', 'settled'].includes(info.type) ||
          !Number.isSafeInteger(info.length) ||
          info.length <= 0 ||
          !Number.isInteger(info.checksum)
        )
          return null
        if (task && task.header.baseVersion >= header.baseVersion) return null
        stop(id)
        if (active.size >= 3) stop(active.keys().next().value)
        const next = { header, parts: [], retries: 0 }
        active.set(id, next)
        request(endpoint, next)
        return null
      }
      if (message.type !== 'snapshot-page') return message
      if (!task || message.baseVersion !== task.header.baseVersion) return null
      const { header, parts } = task
      const info = header.payload
      const page = message.payload as Page
      const left = info.length - parts.length * PAGE
      if (
        page?.checksum !== info.checksum ||
        page.index !== parts.length ||
        typeof page.text !== 'string' ||
        page.text.length !== Math.min(PAGE, left) ||
        checksum(page.text) !== page.pageChecksum
      )
        return null
      parts.push(page.text)
      if (header.payload.type === 'welcome') progress()
      if (left > PAGE) {
        task.retries = 0
        request(endpoint, task)
        return null
      }
      stop(id)
      const text = parts.join('')
      if (checksum(text) !== info.checksum) return null
      const state = JSON.parse(text) as LanRoomState
      if (
        state.roomId !== header.roomId ||
        state.stateVersion !== header.baseVersion ||
        !Array.isArray(state.claims)
      )
        return null
      return { ...header, type: info.type, payload: { state } }
    },
  }
}
