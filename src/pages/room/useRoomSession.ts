import { ref, computed, watch } from 'vue'
import { useCardStore } from '@/stores/card'
import type { RoomMode } from '@/room/contracts'
import { useRoomMembers } from '@/composables/useRoomMembers'
import { getRoomState } from '@/api/card'
import { loadLanRoom } from '@/room/lan/storage'
import { getLanIdentity } from '@/room/lan/identity'
import { localRoomSettlement, localRoomState } from '@/room/lan/localData'

export type RoomSession = ReturnType<typeof useRoomSession>

// 每个页面实例独立持有会话标记，异步回包仍由 store 校验房间和版本。
export function useRoomSession() {
  const card = useCardStore()

  const roomId = ref('')
  const roomMode = ref<RoomMode>('server')
  const settingsVisible = ref(false)
  const settleNavigated = ref(false)
  // 只在当前房间从进行中变成已结算时自动进入结果页，返回房间或查看历史不重复跳转。
  const lifetime: {
    visible: boolean
    disposed: boolean
    awaitingLanSettlement: boolean
    beforeSettlementNavigation?: () => Promise<void>
  } = { visible: true, disposed: false, awaitingLanSettlement: false }

  /** 当前房间状态 */
  const room = computed(() => (card.currentRoom?.roomId === roomId.value ? card.currentRoom : null))
  const myOpenId = computed(() => card.authOpenId)

  // 等待本房间的实际状态，避免沿用上一桌的设置或在后续同步时重复弹出。
  watch([room, myOpenId], ([state, me]) => {
    if (!state || state.roomId !== roomId.value || card.newRoomSettingsId !== state.roomId) return
    if (!me) return
    card.newRoomSettingsId = ''
    if (state.ownerOpenId === me && state.status === 'active') settingsVisible.value = true
  })
  /** 结算 = 终态：房间归档后整场结束 */
  const isArchived = computed(() => room.value?.status === 'archived')
  const members = computed(() => room.value?.members ?? [])
  const balances = computed(() => room.value?.balances ?? [])
  const { avatarFor, isFakeMember } = useRoomMembers(members)

  /** 转积分后无条件拉最新全量净额，保证头像下数值不受 WS/版本对账时序影响。 */
  async function refreshRoomState(): Promise<void> {
    if (lifetime.disposed || !card.isCurrentRoom(roomId.value)) return
    if (roomMode.value === 'lan') {
      const local = loadLanRoom(roomId.value)
      if (!local) {
        uni.showToast({ title: '本机没有这个局域网房间', icon: 'none' })
        return
      }
      if (!card.beginRoomRead(roomId.value)(localRoomState(local))) return
      if (lifetime.visible && lifetime.awaitingLanSettlement && local.state.status === 'archived') {
        const settlement = localRoomSettlement(local)
        if (settlement) {
          lifetime.awaitingLanSettlement = false
          card.authOpenId = getLanIdentity().memberId
          card.archiveRoom({ ...settlement, roomId: roomId.value })
          navigateToSettlement(true)
        }
      }
      return
    }
    try {
      const apply = card.beginRoomRead(roomId.value)
      const state = await getRoomState(roomId.value)
      if (!lifetime.disposed) apply(state)
    } catch {
      // request layer displays the error
    }
  }

  async function navigateToSettlement(playIntro = false): Promise<void> {
    if (lifetime.disposed || !card.isCurrentRoom(roomId.value) || settleNavigated.value) return
    const snapshot = card.settlement
    const settlementId = snapshot?.roomId === roomId.value ? snapshot.settlementId : ''
    if (playIntro && (!isArchived.value || !settlementId)) return
    const intro = playIntro && card.prepareSettlementIntro(roomId.value, settlementId)
    if (playIntro && !intro) return
    settleNavigated.value = true
    if (intro) await lifetime.beforeSettlementNavigation?.()
    if (lifetime.disposed || !lifetime.visible || !card.isCurrentRoom(roomId.value)) {
      settleNavigated.value = false
      return
    }
    uni.navigateTo({
      url: `/pages/stats/detail/index?roomId=${encodeURIComponent(roomId.value)}&mode=${roomMode.value}&settlementId=${encodeURIComponent(settlementId)}&intro=${intro ? '1' : '0'}`,
      fail: () => {
        settleNavigated.value = false
        uni.showToast({ title: '结算已完成，请重新打开结果', icon: 'none' })
      },
    })
  }

  function openRoomSettings(): void {
    settingsVisible.value = true
  }

  return {
    card,
    roomId,
    roomMode,
    room,
    myOpenId,
    members,
    balances,
    isArchived,
    settingsVisible,
    openRoomSettings,
    avatarFor,
    isFakeMember,
    lifetime,
    settleNavigated,
    refreshRoomState,
    navigateToSettlement,
  }
}
