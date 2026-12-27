import { ref, shallowRef, computed, watch } from 'vue'
import { listClaims, withdrawClaim, type ClaimFilter, type ListClaimsRes } from '@/api/card'
import { formatDateTime, formatScore } from '@/utils/format'
import { loadLanRoom } from '@/room/lan/storage'
import { localRoomClaims, filterLocalClaims } from '@/room/lan/localData'
import { sendLanCommand } from '@/room/lan/client'
import type { useRoomSocket } from '@/composables/useRoomSocket'
import type { RoomSession } from './useRoomSession'

export function useRoomClaims(
  session: RoomSession,
  notifyTransfer: ReturnType<typeof useRoomSocket>['notifyTransfer'],
) {
  const { card, roomId, roomMode, lifetime, myOpenId, isArchived, members, refreshRoomState } =
    session
  // 两种模式都整批替换流水快照，避免为长局的每笔流水创建响应式代理。
  const claims = shallowRef<ListClaimsRes['items']>([])
  const claimsLoading = ref(false)
  const claimSheetVisible = ref(false)
  const targetMember = ref<{ openId: string; nickName: string; avatarUrl?: string } | null>(null)
  const withdrawingClaimId = ref('')
  const claimFilter = ref<ClaimFilter>({ scope: 'all' })
  const batchSize = 20
  const lineLimit = ref(batchSize)

  function withdrawDeadline(claim: ListClaimsRes['items'][number]) {
    return Date.parse(claim.createdAt) + 15_000
  }

  function canWithdraw(
    claim: ListClaimsRes['items'][number],
    deadline = withdrawDeadline(claim),
  ): boolean {
    return (
      claim.type !== 'pot' &&
      claim.status === 'active' &&
      claim.fromOpenId === myOpenId.value &&
      !isArchived.value &&
      deadline > Date.now()
    )
  }

  watch(
    claimFilter,
    () => {
      lineLimit.value = batchSize
      void loadClaims()
    },
    { deep: true },
  )
  let claimsRequest = 0

  // 服务端按 seq 倒序返回，局域网也已按新增顺序倒排。筛选时保留该顺序。
  const displayClaims = computed(() =>
    claims.value.filter((c) => c.type === 'pot_out' || !c.type.startsWith('pot_')),
  )
  const lineCount = computed(() => displayClaims.value.length)
  function showMoreClaims() {
    if (lineLimit.value < lineCount.value) lineLimit.value += batchSize
  }

  const memberById = computed(() => new Map(members.value.map((m) => [m.openId, m])))
  const claimLines = computed(() => {
    const byId = memberById.value
    return displayClaims.value.slice(0, lineLimit.value).map((claim) => {
      const c =
        claim.type === 'pot_out' ? { ...claim, fromOpenId: claim.toOpenId, type: 'pot' } : claim
      const from = byId.get(c.fromOpenId)
      const to = byId.get(c.toOpenId)
      return {
        ...c,
        fromName: from?.nickName || '我',
        toName: to?.nickName || '?',
        fromAvatar: from?.avatarUrl || '',
        toAvatar: to?.avatarUrl || '',
        fromFake: from?.role === 'fake',
        toFake: to?.role === 'fake',
        timeLabel: formatDateTime(c.createdAt),
        scoreLabel: formatScore(c.amountCent),
        deadline: withdrawDeadline(c),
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
    lineCount,
    showMoreClaims,
    canWithdraw,
    onWithdraw,
    onMemberSelect,
    onClaimSuccess,
    loadClaims,
    setLanClaimCount,
  }
}
