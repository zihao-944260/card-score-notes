import { ref } from 'vue'
import { onLoad, onUnload, onShow, onHide } from '@dcloudio/uni-app'
import type { useRoomSocket } from '@/composables/useRoomSocket'
import { guardRoomEntry } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import { loadLanRoom, subscribeLanRooms } from '@/room/lan/storage'
import { getLanIdentity } from '@/room/lan/identity'
import { resumeLanHost } from '@/room/lan/host'
import { reconnectLanMember, syncLanMember, syncLanProfile } from '@/room/lan/client'
import type { useRoomClaims } from './useRoomClaims'
import type { RoomSession } from './useRoomSession'

export function useRoomLifecycle(
  session: RoomSession,
  ledger: ReturnType<typeof useRoomClaims>,
  roomSocket: ReturnType<typeof useRoomSocket>,
) {
  const { roomId, roomMode, card, lifetime, refreshRoomState, settleNavigated } = session
  const { loadClaims, startWithdrawTimer, stopWithdrawTimer, setLanClaimCount } = ledger
  let unsubscribeLan: (() => void) | undefined
  const potSceneActive = ref(true)
  async function initRoom(): Promise<void> {
    if (roomMode.value === 'lan') {
      card.authOpenId = getLanIdentity().memberId
      unsubscribeLan = subscribeLanRooms((id) => {
        if (id !== roomId.value || !lifetime.visible) return
        void refreshRoomState()
        void loadClaims(true)
      })
      const local = loadLanRoom(roomId.value)
      setLanClaimCount(local?.state.claims.length ?? 0)
      lifetime.awaitingLanSettlement = local?.state.status === 'active'
      if (local?.state.status === 'active') {
        try {
          if (local.state.ownerMemberId === card.authOpenId) await resumeLanHost(local)
          else await reconnectLanMember(local)
          void syncLanProfile(local.state.roomId).catch(() =>
            uni.showToast({ title: '资料同步失败，请稍后重试', icon: 'none' }),
          )
        } catch (error) {
          uni.showToast({
            title: error instanceof Error ? error.message : '局域网连接失败',
            icon: 'none',
          })
        }
      }
      await refreshRoomState()
      await loadClaims()
      return
    }
    await Promise.all([refreshRoomState(), loadClaims()])
    roomSocket.connect()
  }

  onLoad(async (query) => {
    const id = query?.roomId ?? query?.id ?? ''
    if (id) {
      const mode = await guardRoomEntry(id, query?.mode)
      if (!mode || lifetime.disposed) return
      if (mode === 'server' && (!(await ensureAuth()) || lifetime.disposed)) return
      card.selectRoom(id)
      roomMode.value = mode
      roomId.value = id
      if (mode === 'lan') syncLanMember(id)
      startWithdrawTimer()
      initRoom()
    }
  })

  onShow(() => {
    lifetime.visible = true
    settleNavigated.value = false
    if (roomMode.value === 'lan') {
      syncLanMember(roomId.value)
      void refreshRoomState()
      void loadClaims()
    }
    potSceneActive.value = true
  })

  onHide(() => {
    lifetime.visible = false
    roomSocket.clearTransferToast()
    potSceneActive.value = false
  })

  onUnload(() => {
    lifetime.disposed = true
    unsubscribeLan?.()
    roomSocket.dispose()
    potSceneActive.value = false
    stopWithdrawTimer()
  })
  return { potSceneActive }
}
