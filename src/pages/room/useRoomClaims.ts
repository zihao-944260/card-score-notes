import { ref, computed, watch } from 'vue'
import { listClaims, withdrawClaim, type ClaimFilter, type ListClaimsRes } from '@/api/card'
import { loadLanRoom } from '@/room/lan/storage'
import { localRoomClaims, filterLocalClaims } from '@/room/lan/localData'
import { sendLanCommand } from '@/room/lan/client'
import type { useRoomSocket } from '@/composables/useRoomSocket'
import type { RoomSession } from './useRoomSession'

export function useRoomClaims(
  session: RoomSession,
  notifyTransfer: ReturnType<typeof useRoomSocket>['notifyTransfer'],
) {
  const {
    card,
    roomId,
    roomMode,
    lifetime,
    myOpenId,
    isArchived,
    members,
    avatarFor,
    refreshRoomState,
  } = session
  const claims = ref<ListClaimsRes['items']>([])
  const claimsLoading = ref(false)
  const claimSheetVisible = ref(false)
  const targetMember = ref<{ openId: string; nickName: string; avatarUrl?: string } | null>(null)
  const nowMs = ref(Date.now())
  const withdrawingClaimId = ref('')
  const claimFilter = ref<ClaimFilter>({ scope: 'all' })
  let withdrawTimer: ReturnType<typeof setInterval> | null = null

  function startWithdrawTimer() {
    withdrawTimer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1_000)
  }
  function stopWithdrawTimer() {
    if (withdrawTimer) clearInterval(withdrawTimer)
  }

  function withdrawRemainingSeconds(claim: ListClaimsRes['items'][number]): number {
    const deadline = new Date(claim.createdAt).getTime() + 15_000
    return Math.max(0, Math.ceil((deadline - nowMs.value) / 1000))
  }

  function canWithdraw(claim: ListClaimsRes['items'][number]): boolean {
    return (
      claim.type !== 'pot' &&
      claim.status === 'active' &&
      claim.fromOpenId === myOpenId.value &&
      !isArchived.value &&
      withdrawRemainingSeconds(claim) > 0
    )
  }

  watch(
    claimFilter,
    () => {
      void loadClaims()
    },
    { deep: true },
  )
  let claimsRequest = 0

  const claimLines = computed(() => {
    const ordinary = claims.value.filter((claim) => !claim.type.startsWith('pot_'))
    const potClaims = claims.value
      .filter((claim) => claim.type === 'pot_out')
      .map((claim) => ({ ...claim, fromOpenId: claim.toOpenId, type: 'pot' }))
    return [...ordinary, ...potClaims]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((c) => {
        const fromMember = members.value.find((m) => m.openId === c.fromOpenId)
        const toMember = members.value.find((m) => m.openId === c.toOpenId)
        const fromName = fromMember?.nickName || '我'
        const toName = toMember?.nickName || '?'
        const dir =
          c.fromOpenId === myOpenId.value ? 'out' : c.toOpenId === myOpenId.value ? 'in' : 'other'
        return {
          ...c,
          fromName,
          toName,
          fromAvatar: avatarFor(c.fromOpenId),
          toAvatar: avatarFor(c.toOpenId),
          dir,
        }
      })
  })

  // 局域网流水只追加，撤回仅更新状态。进房、切换筛选和返回前台只更新已有笔数。
  let lanClaimCount = 0
  function setLanClaimCount(count: number) {
    lanClaimCount = count
  }

  async function loadClaims(liveUpdate = false): Promise<void> {
    if (lifetime.disposed || !card.isCurrentRoom(roomId.value)) return
    if (roomMode.value === 'lan') {
      const local = loadLanRoom(roomId.value)
      const items = local ? localRoomClaims(local) : []
      const added = items.length - lanClaimCount
      lanClaimCount = items.length
      if (liveUpdate && lifetime.visible && local?.state.status === 'active' && added > 0) {
        // localRoomClaims 按新到旧排列。先处理收款，再按界面筛选流水。
        for (const item of items.slice(0, added).reverse()) {
          if (
            item.type !== 'claim' ||
            item.status !== 'active' ||
            item.toOpenId !== myOpenId.value ||
            item.fromOpenId === myOpenId.value
          )
            continue
          notifyTransfer(item.id, item.fromOpenId, item.amountCent)
        }
      }
      claims.value = filterLocalClaims(items, claimFilter.value, myOpenId.value)
      return
    }
    const request = ++claimsRequest
    claimsLoading.value = true
    try {
      const res = await listClaims(roomId.value, 1, 50, claimFilter.value)
      if (!lifetime.disposed && request === claimsRequest && card.isCurrentRoom(roomId.value))
        claims.value = res.items
    } catch {
      // toast 已处理
    } finally {
      if (request === claimsRequest) claimsLoading.value = false
    }
  }

  function onMemberSelect(m: { openId: string; nickName: string }): void {
    if (isArchived.value) return // 已结束，不可再记分
    targetMember.value = {
      ...m,
      avatarUrl: members.value.find((member) => member.openId === m.openId)?.avatarUrl,
    }
    claimSheetVisible.value = true
  }

  async function onClaimSuccess(): Promise<void> {
    claimSheetVisible.value = false
    targetMember.value = null
    await Promise.all([loadClaims(), refreshRoomState()])
  }

  async function onWithdraw(claim: ListClaimsRes['items'][number]): Promise<void> {
    if (!roomId.value || !canWithdraw(claim) || withdrawingClaimId.value) return
    withdrawingClaimId.value = claim.id
    try {
      if (roomMode.value === 'lan')
        await sendLanCommand(roomId.value, { kind: 'withdraw', claimId: claim.id })
      else await withdrawClaim(roomId.value, claim.id)
      await Promise.all([loadClaims(), refreshRoomState()])
    } catch {
      // ApiError 已 toast
    } finally {
      withdrawingClaimId.value = ''
    }
  }

  return {
    claims,
    claimsLoading,
    claimSheetVisible,
    targetMember,
    claimFilter,
    claimLines,
    withdrawRemainingSeconds,
    canWithdraw,
    onWithdraw,
    onMemberSelect,
    onClaimSuccess,
    loadClaims,
    startWithdrawTimer,
    stopWithdrawTimer,
    setLanClaimCount,
  }
}
