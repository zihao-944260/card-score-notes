import type { LanRoomState, RoomRef } from '@/room/contracts'
import { readRecord, removeRecord, writeRecord } from './largeRecord'

const PREFIX = 'card_lan_room_v1:'
const INDEX_KEY = 'card_lan_rooms_v1'
const MAX_LAN_ROOMS = 3

export interface LanRoomRecord {
  ref: RoomRef
  state: LanRoomState
  secret: string
  hostIp: string
  port: number
  updatedAt: string
  pagedMembers?: string[]
}

function key(roomId: string): string {
  return `${PREFIX}${roomId}`
}

function readIndexedRecords(recover = false, replacing?: string): LanRoomRecord[] {
  const index = uni.getStorageSync(INDEX_KEY)
  const ids: string[] = Array.isArray(index) ? [...index] : []
  // 索引只是缓存。重启后从独立房间键找回已落盘但未写入索引的房间。
  if (recover && typeof uni.getStorageInfoSync === 'function') {
    for (const name of uni.getStorageInfoSync().keys) {
      if (name.startsWith(PREFIX)) ids.push(name.slice(PREFIX.length))
    }
  }
  const seen = new Set<string>()
  return ids
    .filter((id) => {
      if (!id || id === replacing || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map(loadLanRoom)
    .filter((record): record is LanRoomRecord => Boolean(record?.state?.roomId))
}

function retainRecent(records: LanRoomRecord[]): LanRoomRecord[] {
  const latestByRoom = new Map<string, LanRoomRecord>()
  records.forEach((record) => {
    const previous = latestByRoom.get(record.state.roomId)
    if (
      !previous ||
      new Date(record.updatedAt).getTime() >= new Date(previous.updatedAt).getTime()
    ) {
      latestByRoom.set(record.state.roomId, record)
    }
  })
  const sorted = Array.from(latestByRoom.values()).sort((a, b) => {
    const timeDiff = new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    return timeDiff || b.state.roomId.localeCompare(a.state.roomId)
  })
  const kept = sorted.slice(0, MAX_LAN_ROOMS)
  try {
    uni.setStorageSync(
      INDEX_KEY,
      kept.map((item) => item.state.roomId),
    )
    for (const old of sorted.slice(MAX_LAN_ROOMS)) removeRecord(key(old.state.roomId))
  } catch (error) {
    console.warn('局域网房间索引待修复', error)
  }
  return kept
}

export function listLanRooms(): LanRoomRecord[] {
  return retainRecent(readIndexedRecords(true))
}

const listeners = new Set<(roomId: string) => void>()

export function subscribeLanRooms(listener: (roomId: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function saveLanRoom(record: LanRoomRecord, onCommit?: () => void): void {
  // 新记录会替换同房间的旧值，更新索引无需再读取和解析全部旧分块。
  const records = readIndexedRecords(false, record.state.roomId)
  // 唯一提交点。索引维护和界面通知失败均不能将已入账的操作报告为失败。
  writeRecord(key(record.state.roomId), record)
  onCommit?.()
  retainRecent([...records, record])
  listeners.forEach((listener) => {
    try {
      listener(record.state.roomId)
    } catch (error) {
      console.warn('局域网房间通知失败', error)
    }
  })
}

export function loadLanRoom(roomId: string): LanRoomRecord | null {
  const record = readRecord(key(roomId))
  // 旧版仅保存最后一把的赢家。只补有凭据的这一笔，不再变更余额。
  const hand = record?.state?.lastPot
  if (
    record &&
    hand?.status === 'claimed' &&
    hand.winnerMemberId &&
    hand.claimedAt &&
    !record.state.claims.some((claim) => claim.potHandId === hand.id)
  ) {
    record.state.claims.push({
      operationId: `legacy_pot_${hand.id}`,
      type: 'pot_out',
      potHandId: hand.id,
      fromMemberId: `pot:${hand.id}`,
      toMemberId: hand.winnerMemberId,
      amountCent: hand.totalCent,
      note: `第${hand.handNo}把底池`,
      createdAt: hand.claimedAt,
      status: 'active',
    })
    record.state.claims.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }
  return record
}
