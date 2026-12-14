import { ref, computed, watch } from 'vue'
import { claimPot } from '@/api/card'
import { sendLanCommand } from '@/room/lan/client'
import type { RoomSession } from './useRoomSession'

export function useRoomPot(session: RoomSession, refreshLedger: () => Promise<unknown>) {
  const { room, roomId, roomMode, myOpenId, isArchived, members, avatarFor } = session
  const potConfirmVisible = ref(false)
  const potBusy = ref(false)
  const potMemberIds = computed(() => members.value.map((member) => member.openId))
  watch(
    () => room.value?.currentPot?.id,
    () => {
      potConfirmVisible.value = false
    },
  )
  const currentWinnerName = computed(
    () =>
      members.value.find((p) => p.openId === myOpenId.value)?.nickName ||
      room.value?.currentPot?.participants.find((p) => p.openId === myOpenId.value)?.nickName ||
      '我',
  )

  function memberName(openId?: string | null): string {
    return (
      members.value.find((member) => member.openId === openId)?.nickName ||
      room.value?.lastPot?.participants.find((member) => member.openId === openId)?.nickName ||
      '—'
    )
  }

  const lastWinnerAvatar = computed(() => {
    const hand = room.value?.lastPot
    if (!hand?.winnerOpenId) return ''
    return (
      avatarFor(hand.winnerOpenId) ||
      hand.participants.find((p) => p.openId === hand.winnerOpenId)?.avatarUrl ||
      ''
    )
  })

  function potScore(score: number): string {
    return String(Math.abs(score))
  }

  function openPotConfirm(): void {
    const hand = room.value?.currentPot
    if (!hand || potBusy.value || isArchived.value) return
    potConfirmVisible.value = true
  }

  async function confirmPotClaim(): Promise<void> {
    const hand = room.value?.currentPot
    if (!hand || !myOpenId.value || !roomId.value || potBusy.value) return
    potBusy.value = true
    try {
      if (roomMode.value === 'lan')
        await sendLanCommand(roomId.value, { kind: 'pot-claim', handId: hand.id })
      else await claimPot(roomId.value, hand.id)
      potConfirmVisible.value = false
      await refreshLedger()
    } catch {
      potConfirmVisible.value = false
      await refreshLedger()
    } finally {
      potBusy.value = false
    }
  }

  function onPotSettingsChanged(): void {
    void refreshLedger()
  }

  return {
    potMemberIds,
    potConfirmVisible,
    potBusy,
    currentWinnerName,
    lastWinnerAvatar,
    potScore,
    memberName,
    openPotConfirm,
    confirmPotClaim,
    onPotSettingsChanged,
  }
}
