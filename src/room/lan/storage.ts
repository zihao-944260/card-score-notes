import type { LanRoomState, RoomRef } from '@/room/contracts'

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
}

function key(roomId: string): string {
  return `${PREFIX}${roomId}`
}

function readIndexedRecords(): LanRoomRecord[] {
  const ids = Array.isArray(uni.getStorageSync(INDEX_KEY))
    ? (uni.getStorageSync(INDEX_KEY) as string[])
    : []
  const seen = new Set<string>()
  return ids
    .filter((id) => {
      if (!id || seen.has(id)) return false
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
  const keptIds = new Set(kept.map((item) => item.state.roomId))
  sorted.slice(MAX_LAN_ROOMS).forEach((item) => {
    if (!keptIds.has(item.state.roomId)) uni.removeStorageSync(key(item.state.roomId))
  })
  uni.setStorageSync(
    INDEX_KEY,
    kept.map((item) => item.state.roomId),
  )
  return kept
}

export function listLanRooms(): LanRoomRecord[] {
  return retainRecent(readIndexedRecords())
}

const listeners = new Set<(roomId: string) => void>()

export function subscribeLanRooms(listener: (roomId: string) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function saveLanRoom(record: LanRoomRecord): void {
  uni.setStorageSync(key(record.state.roomId), record)
  retainRecent([...readIndexedRecords(), record])
  listeners.forEach((listener) => listener(record.state.roomId))
}

export function loadLanRoom(roomId: string): LanRoomRecord | null {
  const record = (uni.getStorageSync(key(roomId)) || null) as LanRoomRecord | null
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
