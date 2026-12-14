// 超长记录分块写入。主键始终指向上一份完整记录，直至所有新块写完。
import type { LanRoomRecord } from './storage'
import { utf8Bytes, LAN_MAX_MESSAGE_BYTES } from './protocol'

const BLOCK = 96 * 1024
const PREFIX = 'card_lan_block_v1:'
interface Manifest {
  blocks: string[]
  length: number
}

function manifest(value: unknown): Manifest | undefined {
  const entry = value as Manifest | undefined
  if (
    Array.isArray(entry?.blocks) &&
    entry.blocks.every((name) => typeof name === 'string' && name.startsWith(PREFIX))
  )
    return entry
}

function cleanup(names: string[]) {
  for (const name of names) {
    try {
      uni.removeStorageSync(name)
    } catch {
      // 回收失败不能撤销已提交的记录。
    }
  }
}

export function removeRecord(key: string) {
  const old = manifest(uni.getStorageSync(key))
  uni.removeStorageSync(key)
  if (old) cleanup(old.blocks)
}

export function readRecord(key: string): LanRoomRecord | null {
  const value = uni.getStorageSync(key)
  const index = manifest(value)
  if (!index) return value || null
  const parts = index.blocks.map((name) => uni.getStorageSync(name))
  if (parts.some((part) => typeof part !== 'string' || !part))
    throw new Error('局域网账本数据不完整')
  const text = parts.join('')
  if (text.length !== index.length) throw new Error('局域网账本数据不完整')
  return JSON.parse(text)
}

export function writeRecord(key: string, record: LanRoomRecord) {
  const previous = manifest(uni.getStorageSync(key))?.blocks ?? []
  // 流水排在前面，余额或版本位数变化不会让全部历史块错位。
  const { state: source, ...meta } = record
  const { claims, ...state } = source
  const text = JSON.stringify({ state: { claims, ...state }, ...meta })
  // 旧版容量内仍保存原对象，小记录不必遍历字符。
  if (text.length <= BLOCK * 3 || utf8Bytes(text) <= LAN_MAX_MESSAGE_BYTES) {
    uni.setStorageSync(key, record)
    cleanup(previous)
    return
  }
  const blocks: string[] = []
  const created: string[] = []
  const generation = Date.now() + '_' + Math.random().toString(36).slice(2)
  try {
    for (let start = 0; start < text.length;) {
      let end = Math.min(text.length, start + BLOCK)
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--
      const piece = text.slice(start, end)
      const old = previous[blocks.length]
      if (old && uni.getStorageSync(old) === piece) blocks.push(old)
      else {
        const name = PREFIX + record.state.roomId + ':' + generation + ':' + blocks.length
        created.push(name)
        uni.setStorageSync(name, piece)
        blocks.push(name)
      }
      start = end
    }
    uni.setStorageSync(key, { blocks, length: text.length })
  } catch (error) {
    cleanup(created)
    throw error
  }
  cleanup(previous.filter((name) => !blocks.includes(name)))
}
