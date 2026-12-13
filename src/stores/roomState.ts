import { computed, ref } from 'vue'
import type { RoomStateRes } from '@/api/card'
import type { RoomState, SettlementItem } from './card'

/** 只在明确进房时更换目标。异步回包不能自行切换房间。 */
export function createRoomState() {
  const currentRoom = ref<RoomState | null>(null)
  const settlement = ref<SettlementItem | null>(null)
  const lastKnownVersion = computed(() => currentRoom.value?.stateVersion ?? 0)
  let selected = ''
  let generation = 0
  let sequence = 0
  let applied = 0
  const profileUpdates = new Map<string, number>()

  function selectRoom(id: string): void {
    if (id && selected === id) return
    selected = id
    generation++
    currentRoom.value = null
    settlement.value = null
    applied = 0
    profileUpdates.clear()
  }

  function isCurrentRoom(id: string): boolean {
    return !!id && selected === id
  }

  function captureRoomSession(id: string) {
    const session = generation
    return () => session === generation && isCurrentRoom(id)
  }

  // 发请求或建立连接时捕获房间和顺序。优先比较服务端版本，同版本再按发起顺序处理。
  function beginRoomRead(id: string) {
    const active = captureRoomSession(id)
    const order = ++sequence
    return (snapshot: RoomStateRes): boolean => {
      if (!active() || snapshot.roomId !== id) return false
      const version = snapshot.stateVersion
      if (!Number.isSafeInteger(version) || version < lastKnownVersion.value) return false
      const previous = currentRoom.value
      if (previous && version === lastKnownVersion.value && order < applied) return false
      if ((previous?.status === 'archived' || settlement.value) && snapshot.status !== 'archived')
        return false

      const next = { ...snapshot } as RoomState
      // 请求在昵称变更前发出，即使带来更新的积分，也要保留期间收到的资料变更。
      if (previous && profileUpdates.size && order < applied) {
        next.members = next.members.map((member) => {
          if ((profileUpdates.get(member.openId) ?? 0) <= order) return member
          const latest = previous.members.find((item) => item.openId === member.openId)
          return latest
            ? { ...member, nickName: latest.nickName, avatarUrl: latest.avatarUrl }
            : member
        })
      }
      if (settlement.value) {
        next.currentPot = null
        next.balances = settlement.value.balances
      }
      if (previous?.conversionRateLocked) {
        next.conversionRate = previous.conversionRate
        next.conversionRateLocked = true
      }
      currentRoom.value = next
      applied = Math.max(applied, order)
      return true
    }
  }

  function updateRoomMember(
    id: string,
    openId: string,
    nickName?: string,
    avatarUrl?: string,
  ): boolean {
    if (!isCurrentRoom(id)) return false
    const member = currentRoom.value?.members.find((item) => item.openId === openId)
    if (!member) return false
    if (nickName !== undefined) member.nickName = nickName
    if (avatarUrl !== undefined) member.avatarUrl = avatarUrl
    // 资料变更不增加账本版本，阻止在它之前发起的同版本读取覆盖新资料。
    applied = ++sequence
    profileUpdates.set(openId, applied)
    return true
  }

  function confirmRoomRate(id: string, rate: number, version: number): void {
    const room = currentRoom.value
    if (!isCurrentRoom(id) || !room || room.status === 'archived' || room.conversionRateLocked)
      return
    if (
      !Number.isSafeInteger(version) ||
      version < room.stateVersion ||
      !Number.isInteger(rate) ||
      rate < 1
    )
      return
    room.conversionRate = rate
    room.conversionRateLocked = true
    // 跳号说明中间可能有未到达的流水，部分事件不能替代全量对账。
    if (version === room.stateVersion + 1) room.stateVersion = version
  }

  function archiveRoom(result: SettlementItem): boolean {
    if (!isCurrentRoom(result.roomId)) return false
    if (settlement.value && settlement.value.settlementId !== result.settlementId) return false
    settlement.value = result
    const room = currentRoom.value
    if (room) {
      room.status = 'archived'
      room.currentPot = null
      room.balances = result.balances
      room.round = result.round
    }
    return true
  }

  return {
    currentRoom,
    settlement,
    lastKnownVersion,
    selectRoom,
    isCurrentRoom,
    captureRoomSession,
    beginRoomRead,
    updateRoomMember,
    confirmRoomRate,
    archiveRoom,
  }
}
