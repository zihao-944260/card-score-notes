import type { LanRoomState } from '@/room/contracts'
import { writeLanLog } from './debug'

export const LAN_PROTOCOL_VERSION = 1
export const LAN_DISCOVERY_PORTS = [39001, 39002, 39003, 39004] as const
// 微信 UDP 类型声明要求单包小于 4096 字节，长流水按字节拆分后再传输。
export const LAN_MAX_PACKET_BYTES = 3800

export type LanMessageType =
  | 'hello'
  | 'welcome'
  | 'heartbeat'
  | 'command'
  | 'ack'
  | 'snapshot'
  | 'delta'
  | 'snapshot-start'
  | 'snapshot-request'
  | 'snapshot-page'
  | 'settled'
  | 'error'
  | 'discover'
  | 'discover-response'

export interface LanMessage<T = unknown> {
  protocolVersion: 1
  type: LanMessageType
  roomId: string
  memberId: string
  operationId: string
  baseVersion: number
  sentAt: number
  auth: string
  payload: T
}

export interface LanInvite {
  protocolVersion: 1
  mode: 'lan'
  roomId: string
  displayCode: string
  hostIp: string
  port: number
  secret: string
  /** 一次性随机号，让每次刷新生成的二维码不同；解析端忽略 */
  nonce?: string
}

export interface LanDiscoveryPayload {
  displayCode: string
}

export interface LanDiscoveryResponsePayload {
  displayCode: string
  title: string
  hostIp: string
  port: number
  secret: string
}

export interface LanSnapshotPayload {
  schemaVersion: 1
  stateVersion: number
  checksum: string
  state: LanRoomState
}

export type LanCommandPayload =
  | { kind: 'profile'; nickName: string; avatarUrl: string }
  | { kind: 'claim'; toMemberId: string; amountCent: number; note?: string }
  | { kind: 'withdraw'; claimId: string }
  | { kind: 'room-voice'; enabled: boolean }
  | { kind: 'conversion-rate'; conversionRate: number }
  | { kind: 'pot-settings'; enabled: boolean; stakeCent: number }
  | { kind: 'pot-claim'; handId: string }
  | { kind: 'settle'; expectedPot?: { handId: string; totalCent: number } | null }

const HEADER = 12
const CHUNK = LAN_MAX_PACKET_BYTES - HEADER
const MAX_PARTS = 256
export const LAN_MAX_MESSAGE_BYTES = CHUNK * MAX_PARTS

// 与 encodePackets 使用同一 JSON 表示。按 Unicode 码点计 UTF-8 字节，无需创建分片。
export function jsonBytes(value: unknown): number {
  return utf8Bytes(JSON.stringify(value))
}

export function utf8Bytes(text: string): number {
  // 长流水主要由 ASCII 字段组成，只遍历需要额外字节的码点。
  let size = text.length
  const multi = /[\u0080-\u{10ffff}]/gu
  let match: RegExpExecArray | null
  while ((match = multi.exec(text))) {
    const code = match[0].codePointAt(0)!
    size += code < 0x800 ? 1 : 2
  }
  return size
}

const MAGIC = 0x4c414e31 // LAN1
let packetId = Math.floor(Math.random() * 0xffffffff)

export function encodePackets<T>(message: LanMessage<T>): ArrayBuffer[] {
  const text = JSON.stringify(message)
  // 真机 JS 运行环境可能没有 TextEncoder / TextDecoder。
  const binary = encodeURIComponent(text).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  )
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  if (bytes.length <= LAN_MAX_PACKET_BYTES) return [bytes.buffer]
  const count = Math.ceil(bytes.length / CHUNK)
  if (count > MAX_PARTS) throw new Error('局域网房间数据过大')
  const id = ++packetId
  writeLanLog('debug', 'packet.split', { type: message.type, count })
  return Array.from({ length: count }, (_, index) => {
    const part = bytes.subarray(index * CHUNK, (index + 1) * CHUNK)
    const packet = new Uint8Array(HEADER + part.length)
    const header = new DataView(packet.buffer)
    header.setUint32(0, MAGIC)
    header.setUint32(4, id)
    header.setUint16(8, index)
    header.setUint16(10, count)
    packet.set(part, HEADER)
    return packet.buffer
  })
}

// 按发送端和消息编号重组，允许乱序、重复，限制未完成消息占用的内存。
export function createPacketDecoder() {
  const pending = new Map<
    string,
    { parts: Map<number, Uint8Array>; count: number; expires: number }
  >()
  return (data: ArrayBuffer, source: string): LanMessage | null => {
    const bytes = new Uint8Array(data)
    if (bytes.length > LAN_MAX_PACKET_BYTES) throw new Error('局域网消息超过单包限制')
    const header = new DataView(bytes.buffer)
    if (bytes.length < HEADER || header.getUint32(0) !== MAGIC) return decodeMessage(bytes)
    const key = source + '/' + header.getUint32(4)
    const index = header.getUint16(8)
    const count = header.getUint16(10)
    if (
      count < 2 ||
      count > MAX_PARTS ||
      index >= count ||
      bytes.length <= HEADER ||
      (index < count - 1 && bytes.length !== LAN_MAX_PACKET_BYTES)
    )
      return null
    const now = Date.now()
    pending.forEach((entry, id) => {
      if (entry.expires <= now) pending.delete(id)
    })
    let entry = pending.get(key)
    if (!entry) {
      if (pending.size >= 12) pending.delete(pending.keys().next().value)
      entry = { parts: new Map(), count, expires: now + 5000 }
      pending.set(key, entry)
    }
    if (entry.count !== count) return null
    entry.parts.set(index, bytes.subarray(HEADER))
    if (entry.parts.size !== count) return null
    pending.delete(key)
    const complete = new Uint8Array((count - 1) * CHUNK + entry.parts.get(count - 1)!.length)
    entry.parts.forEach((part, i) => complete.set(part, i * CHUNK))
    return decodeMessage(complete)
  }
}

function decodeMessage(bytes: Uint8Array): LanMessage {
  const text = decodeURIComponent(
    Array.from(bytes, (byte) => '%' + byte.toString(16).padStart(2, '0')).join(''),
  )
  const message = JSON.parse(text) as LanMessage
  if (
    message.protocolVersion !== LAN_PROTOCOL_VERSION ||
    (!message.roomId && message.type !== 'discover') ||
    !message.type
  ) {
    throw new Error('不兼容的局域网消息')
  }
  writeLanLog('debug', 'packet.decode', {
    type: message.type,
    roomId: message.roomId,
    operationId: message.operationId,
  })
  return message
}

export function encodeInvite(invite: LanInvite): string {
  return `card-score-lan:${encodeURIComponent(JSON.stringify(invite))}`
}

export function decodeInvite(value: string): LanInvite | null {
  if (!value.startsWith('card-score-lan:')) return null
  try {
    const invite = JSON.parse(
      decodeURIComponent(value.slice('card-score-lan:'.length)),
    ) as LanInvite
    return invite.protocolVersion === LAN_PROTOCOL_VERSION && invite.mode === 'lan' ? invite : null
  } catch {
    return null
  }
}
