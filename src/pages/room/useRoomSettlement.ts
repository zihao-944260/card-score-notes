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
  const settlementPhase = ref<'idle' | 'fading' | 'loading' | 'success' | 'restoring'>('idle')
  let animationStartedAt = 0
  let fadeTimer: ReturnType<typeof setTimeout> | undefined
  const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

  function startAnimation(): void {
    animationStartedAt = Date.now()
    settlementPhase.value = 'fading'
    fadeTimer = setTimeout(() => {
      if (settlementPhase.value === 'fading') settlementPhase.value = 'loading'
    }, 180)
  }

  function resetAnimation(): void {
    clearTimeout(fadeTimer)
    if (settlementPhase.value === 'idle') return
    settlementPhase.value = 'restoring'
    setTimeout(() => {
      if (settlementPhase.value === 'restoring') settlementPhase.value = 'idle'
    }, 320)
  }

  lifetime.beforeSettlementNavigation = async () => {
    if (settlementPhase.value === 'idle' || settlementPhase.value === 'restoring') return
    await pause(Math.max(0, 520 - (Date.now() - animationStartedAt)))
    if (lifetime.disposed) return
    clearTimeout(fadeTimer)
    settlementPhase.value = 'success'
    await pause(650)
    if (lifetime.disposed) return
    settlementPhase.value = 'restoring'
    await pause(340)
    settlementPhase.value = 'idle'
  }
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
      startAnimation()
      try {
        // 房主与成员共用本地存储更新通知，统一处理结算跳转。
        await sendLanCommand(roomId.value, { kind: 'settle', expectedPot })
        await refreshRoomState()
      } catch (error) {
        uni.showToast({
          title: error instanceof Error ? error.message : '局域网结算失败',
          icon: 'none',
        })
      } finally {
        settling.value = false
        if (!isArchived.value) resetAnimation()
      }
      return
    }
    settling.value = true
    startAnimation()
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
      if (!isArchived.value) resetAnimation()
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
    settlementPhase,
    settlementPrompt,
    conversionPromptVisible,
    needsConversion,
    onSettle,
    confirmPotRefund,
    openConversionSettings,
    settleWithoutConversion,
  }
}
