import { computed, ref, type Ref } from 'vue'
import { settle, type ListClaimsRes } from '@/api/card'
import { sendLanCommand } from '@/room/lan/client'
import type { RoomSession } from './useRoomSession'

export function useRoomSettlement(session: RoomSession, claims: Ref<ListClaimsRes['items']>) {
  const {
    card,
    roomId,
    roomMode,
    room,
    myOpenId,
    isArchived,
    settingsVisible,
    lifetime,
    navigateToSettlement,
    refreshRoomState,
  } = session
  const settling = ref(false)
  const settlementPrompt = ref<{
    handId: string
    handNo: number
    totalCent: number
    stakeCent: number
    count: number
  } | null>(null)
  const conversionPromptVisible = ref(false)

  async function settleRoom(
    expectedPot: { handId: string; totalCent: number } | null = null,
  ): Promise<void> {
    if (!roomId.value || isArchived.value || settling.value) return
    if (roomMode.value === 'lan') {
      if (room.value?.ownerOpenId !== myOpenId.value) {
        uni.showToast({ title: '请等待房主结算', icon: 'none' })
        return
      }
      settling.value = true
      try {
        // 房主与成员共用本地存储更新通知，统一处理结算跳转。
        await sendLanCommand(roomId.value, { kind: 'settle', expectedPot })
      } catch (error) {
        uni.showToast({
          title: error instanceof Error ? error.message : '局域网结算失败',
          icon: 'none',
        })
      } finally {
        settling.value = false
      }
      return
    }
    settling.value = true
    try {
      const active = card.captureRoomSession(roomId.value)
      const res = await settle(roomId.value, { expectedPot })
      if (lifetime.disposed || !active()) return
      if (
        !card.archiveRoom({
          settlementId: res.settlementId,
          roomId: roomId.value,
          round: res.round,
          balances: res.balances,
          plan: res.plan,
          matrix: res.matrix,
          claimCount: claims.value.length,
          createdAt: new Date().toISOString(),
        })
      )
        return
      navigateToSettlement(true)
    } catch (error) {
      if ((error as { code?: number })?.code === 6012) await refreshRoomState()
      // 即使 HTTP 回包丢失，已收到的结算广播仍是服务端成功的凭据。
      if (isArchived.value && card.settlement?.roomId === roomId.value) navigateToSettlement(true)
    } finally {
      settling.value = false
    }
  }

  const needsConversion = computed(
    () => roomMode.value === 'server' && room.value?.conversionRateLocked !== true,
  )

  async function onSettle(): Promise<void> {
    if (!roomId.value || isArchived.value || settling.value || !room.value) return
    if (room.value.ownerOpenId !== myOpenId.value) {
      uni.showToast({ title: '请等待房主结算', icon: 'none' })
      return
    }
    const hand = room.value.currentPot
    if (hand?.status === 'open' && hand.totalCent > 0) {
      settlementPrompt.value = {
        handId: hand.id,
        handNo: hand.handNo,
        totalCent: hand.totalCent,
        stakeCent: hand.stakeCent,
        count: hand.participants.length,
      }
      return
    }
    if (needsConversion.value) {
      conversionPromptVisible.value = true
      return
    }
    await settleRoom()
  }

  async function confirmPotRefund(): Promise<void> {
    const confirmed = settlementPrompt.value
    settlementPrompt.value = null
    if (!confirmed || settling.value || isArchived.value) return
    const hand = room.value?.currentPot
    if (hand?.id !== confirmed.handId || hand.totalCent !== confirmed.totalCent) {
      uni.showToast({ title: '底池已变化，请重新确认结算', icon: 'none' })
      return
    }
    await settleRoom({ handId: confirmed.handId, totalCent: confirmed.totalCent })
  }

  function openConversionSettings(): void {
    settlementPrompt.value = null
    conversionPromptVisible.value = false
    settingsVisible.value = true
  }

  function settleWithoutConversion(): void {
    conversionPromptVisible.value = false
    if (room.value?.currentPot?.status === 'open' && room.value.currentPot.totalCent > 0) {
      void onSettle()
      return
    }
    void settleRoom()
  }

  return {
    settling,
    settlementPrompt,
    conversionPromptVisible,
    needsConversion,
    onSettle,
    confirmPotRefund,
    openConversionSettings,
    settleWithoutConversion,
  }
}
