<script setup lang="ts">
/**
 * 房间主界面：成员头像环 + 可选底池 + 本局流水 + 结算按钮（房主）
 * useRoomSocket 驱动 card.currentRoom / balances，claim.created 自动刷新
 */
import { ref, computed, watch } from 'vue'
import { onLoad, onUnload, onShow, onHide } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { useRoomSocket } from '@/composables/useRoomSocket'
import { guardRoomEntry } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import {
  getRoomState,
  listClaims,
  getQrcode,
  settle,
  withdrawClaim,
  claimPot,
  type ClaimFilter,
  type ListClaimsRes,
} from '@/api/card'
import MemberRing from '@/components/card/MemberRing/index.vue'
import ClaimSheet from '@/components/card/ClaimSheet/index.vue'
import ProfileEditSheet from '@/components/card/ProfileEditSheet/index.vue'
import RoomSettingsSheet from '@/components/card/RoomSettingsSheet/index.vue'
import BaseToast from '@/components/base/BaseToast/index.vue'
import BasePopup from '@/components/base/BasePopup/index.vue'
import { formatDateTime, formatScore } from '@/utils/format'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import ClaimFilterSelect from '@/components/card/ClaimFilterSelect/index.vue'
import PotChips3D from '@/components/card/PotChips3D/index.vue'
import { loadLanRoom, subscribeLanRooms } from '@/room/lan/storage'
import { encodeInvite } from '@/room/lan/protocol'
import { getLanIdentity } from '@/room/lan/identity'
import { resumeLanHost } from '@/room/lan/host'
import {
  reconnectLanMember,
  sendLanCommand,
  syncLanMember,
  syncLanProfile,
} from '@/room/lan/client'
import { localRoomClaims, localRoomSettlement, localRoomState } from '@/room/lan/localData'
import { createQrImage } from '@/utils/qr'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()

const roomId = ref('')
const roomMode = ref<'server' | 'lan'>('server')
const claims = ref<ListClaimsRes['items']>([])
const claimsLoading = ref(false)
const claimSheetVisible = ref(false)
const profileEditVisible = ref(false)
const settingsVisible = ref(false)
const targetMember = ref<{ openId: string; nickName: string; avatarUrl?: string } | null>(null)
const qrVisible = ref(false)
const qrImageUrl = ref('')
let unsubscribeLan: (() => void) | undefined
const qrLoading = ref(false)
const qrFailed = ref(false)
const settling = ref(false)
const settleNavigated = ref(false)
let roomVisible = true
const potSceneActive = ref(true)
const settlementPrompt = ref<{
  handId: string
  handNo: number
  totalCent: number
  stakeCent: number
  count: number
} | null>(null)
const conversionPromptVisible = ref(false)
const nowMs = ref(Date.now())
const withdrawingClaimId = ref('')
const potConfirmVisible = ref(false)
const potBusy = ref(false)
const claimFilter = ref<ClaimFilter>({ scope: 'all' })
let withdrawTimer: ReturnType<typeof setInterval> | null = null

const roomSocket = useRoomSocket(roomId, {
  autoConnect: false,
  onClaimCreated: () => {
    void loadClaims()
  },
  onRoundSettled: () => {
    // 请求中的房主由 REST 完成跳转；其余在线成员共用同一入口。
    if (settling.value || !roomVisible) return
    navigateToSettlement(true)
  },
})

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
const potMemberIds = computed(() => members.value.map((member) => member.openId))
const balances = computed(() => room.value?.balances ?? [])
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

function avatarFor(openId: string): string {
  const member = members.value.find((item) => item.openId === openId)
  return member?.avatarUrl || ''
}

function isFakeMember(openId: string): boolean {
  return members.value.find((member) => member.openId === openId)?.role === 'fake'
}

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
async function loadClaims(liveUpdate = false): Promise<void> {
  if (disposed || !card.isCurrentRoom(roomId.value)) return
  if (roomMode.value === 'lan') {
    const local = loadLanRoom(roomId.value)
    const items = local ? localRoomClaims(local) : []
    const added = items.length - lanClaimCount
    lanClaimCount = items.length
    if (liveUpdate && roomVisible && local?.state.status === 'active' && added > 0) {
      // localRoomClaims 按新到旧排列。先处理收款，再按界面筛选流水。
      for (const item of items.slice(0, added).reverse()) {
        if (
          item.type !== 'claim' ||
          item.status !== 'active' ||
          item.toOpenId !== myOpenId.value ||
          item.fromOpenId === myOpenId.value
        )
          continue
        roomSocket.notifyTransfer(item.id, item.fromOpenId, item.amountCent)
      }
    }
    const filter = claimFilter.value
    const who = filter.scope === 'peer' ? filter.peerOpenId : myOpenId.value
    claims.value =
      filter.scope === 'all'
        ? items
        : items.filter((c) => c.fromOpenId === who || c.toOpenId === who)
    return
  }
  const request = ++claimsRequest
  claimsLoading.value = true
  try {
    const res = await listClaims(roomId.value, 1, 50, claimFilter.value)
    if (!disposed && request === claimsRequest && card.isCurrentRoom(roomId.value))
      claims.value = res.items
  } catch {
    // toast 已处理
  } finally {
    if (request === claimsRequest) claimsLoading.value = false
  }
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
    await Promise.all([refreshRoomState(), loadClaims()])
  } catch {
    potConfirmVisible.value = false
    await Promise.all([refreshRoomState(), loadClaims()])
  } finally {
    potBusy.value = false
  }
}

function onPotSettingsChanged(): void {
  void Promise.all([refreshRoomState(), loadClaims()])
}

// 只在当前房间从进行中变成已结算时自动进入结果页，返回房间或查看历史不重复跳转。
let awaitingLanSettlement = false

async function initRoom(): Promise<void> {
  if (roomMode.value === 'lan') {
    card.authOpenId = getLanIdentity().memberId
    unsubscribeLan = subscribeLanRooms((id) => {
      if (id !== roomId.value || !roomVisible) return
      void refreshRoomState()
      void loadClaims(true)
    })
    const local = loadLanRoom(roomId.value)
    lanClaimCount = local?.state.claims.length ?? 0
    awaitingLanSettlement = local?.state.status === 'active'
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

/** 转积分后无条件拉最新全量净额，保证头像下数值不受 WS/版本对账时序影响。 */
async function refreshRoomState(): Promise<void> {
  if (disposed || !card.isCurrentRoom(roomId.value)) return
  if (roomMode.value === 'lan') {
    const local = loadLanRoom(roomId.value)
    if (!local) {
      uni.showToast({ title: '本机没有这个局域网房间', icon: 'none' })
      return
    }
    if (!card.beginRoomRead(roomId.value)(localRoomState(local))) return
    if (roomVisible && awaitingLanSettlement && local.state.status === 'archived') {
      const settlement = localRoomSettlement(local)
      if (settlement) {
        awaitingLanSettlement = false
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
    if (!disposed) apply(state)
  } catch {
    // request layer displays the error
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

function onProfileSaved(): void {
  profileEditVisible.value = false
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

function navigateToSettlement(playIntro = false): void {
  if (disposed || !card.isCurrentRoom(roomId.value) || settleNavigated.value) return
  const snapshot = card.settlement
  const settlementId = snapshot?.roomId === roomId.value ? snapshot.settlementId : ''
  const intro = playIntro && card.prepareSettlementIntro(roomId.value, settlementId)
  if (playIntro && settlementId && !intro) return
  settleNavigated.value = true
  uni.navigateTo({
    url: `/pages/settle/index?roomId=${encodeURIComponent(roomId.value)}&mode=${roomMode.value}&settlementId=${encodeURIComponent(settlementId)}&intro=${intro ? '1' : '0'}`,
    fail: () => {
      settleNavigated.value = false
      uni.showToast({ title: '结算已完成，请重新打开结果', icon: 'none' })
    },
  })
}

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
    if (disposed || !active()) return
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

async function openQr(): Promise<void> {
  if (!roomId.value || isArchived.value) return
  if (roomMode.value === 'lan') {
    const local = loadLanRoom(roomId.value)
    if (!local) return
    const invite = encodeInvite({
      protocolVersion: 1,
      mode: 'lan',
      roomId: roomId.value,
      displayCode: local.state.displayCode,
      hostIp: local.hostIp,
      port: local.port,
      secret: local.secret,
    })
    qrVisible.value = true
    qrLoading.value = true
    qrFailed.value = false
    qrImageUrl.value = ''
    try {
      qrImageUrl.value = createQrImage(invite)
    } catch {
      qrFailed.value = true
    } finally {
      qrLoading.value = false
    }
    return
  }
  qrVisible.value = true
  qrLoading.value = true
  qrFailed.value = false
  qrImageUrl.value = ''
  try {
    const qr = await getQrcode(roomId.value)
    qrImageUrl.value = qr.imageUrl
  } catch {
    qrFailed.value = true
  } finally {
    qrLoading.value = false
  }
}

function openConversionSettings(): void {
  settlementPrompt.value = null
  conversionPromptVisible.value = false
  settingsVisible.value = true
}

function openRoomSettings(): void {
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

function onQrImageError(): void {
  qrImageUrl.value = ''
  qrFailed.value = true
}

function copyRoomCode(): void {
  if (!room.value?.code) return
  uni.setClipboardData({
    data: room.value.code,
    success: () => uni.showToast({ title: '房号已复制', icon: 'none' }),
  })
}

let disposed = false
onLoad(async (query) => {
  const id = query?.roomId ?? query?.id ?? ''
  if (id) {
    const mode = await guardRoomEntry(id, query?.mode)
    if (!mode || disposed) return
    if (mode === 'server' && (!(await ensureAuth()) || disposed)) return
    card.selectRoom(id)
    roomMode.value = mode
    roomId.value = id
    if (mode === 'lan') syncLanMember(id)
    withdrawTimer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1_000)
    initRoom()
  }
})

onShow(() => {
  roomVisible = true
  settleNavigated.value = false
  if (roomMode.value === 'lan') {
    syncLanMember(roomId.value)
    void refreshRoomState()
    void loadClaims()
  }
  potSceneActive.value = true
})

onHide(() => {
  roomVisible = false
  roomSocket.clearTransferToast()
  potSceneActive.value = false
})

onUnload(() => {
  disposed = true
  unsubscribeLan?.()
  roomSocket.dispose()
  potSceneActive.value = false
  if (withdrawTimer) clearInterval(withdrawTimer)
})
</script>

<template>
  <view v-if="roomId" class="room-page" :style="rootStyle">
    <BaseNavbar :title="room?.title || '房间'" show-back />
    <view class="room-meta">
      <view class="room-code" @tap="copyRoomCode"
        >{{ room?.code || '----' }} <BaseIcon name="copy"
      /></view>
      <text class="room-meta-info">{{ members.length }} 人</text>
      <text :class="['room-status', isArchived ? 'ended' : '']">{{
        isArchived ? '已结束' : '进行中'
      }}</text>
      <view class="room-meta-grow" />
      <view v-if="!isArchived" class="qr-open" @tap="openQr"><BaseIcon name="qrcode" /></view>
      <view class="room-settings-open" @tap.stop="openRoomSettings"
        ><BaseIcon name="settings" tone="primary"
      /></view>
    </view>

    <scroll-view
      :class="['room-scroll', { 'room-scroll--active': !isArchived }]"
      scroll-y
      :show-scrollbar="false"
    >
      <view class="room-scroll-content">
        <view class="ring-card card">
          <view class="card-cap"
            ><text class="card-title">房间成员</text
            ><text class="card-hint">{{
              roomMode === 'lan' ? '点自己改资料，点别人记分' : '点头像，向 TA 记一笔'
            }}</text></view
          >
          <MemberRing
            v-if="members.length"
            :members="members"
            :my-open-id="myOpenId"
            :balances="balances"
            @select="onMemberSelect"
            @edit="profileEditVisible = true"
          />
          <view v-else class="room-empty">加载中…</view>
        </view>

        <view v-if="room?.potEnabled" class="pot-card card">
          <view class="pot-card__head">
            <text class="card-title">本把奖池</text>
            <text class="pot-card__round">{{
              room.currentPot
                ? `第 ${room.currentPot.handNo} 把 · 进行中`
                : room.lastPot
                  ? `第 ${room.lastPot.handNo} 把已领取`
                  : '底池已开启'
            }}</text>
          </view>
          <view class="pot-card__summary">
            <view
              ><text class="pot-card__label">当前底池</text
              ><text class="pot-card__total"
                >{{ potScore(room.currentPot?.totalCent ?? 0)
                }}<text class="pot-card__unit">分</text></text
              ></view
            >
            <text class="pot-card__stake"
              >每人本把投入<text class="pot-card__stake-value"
                >{{ potScore(room.currentPot?.stakeCent ?? room.potStakeCent) }} 分<text
                  v-if="room.currentPot"
                >
                  × {{ room.currentPot.participants.length }} 人</text
                ></text
              ></text
            >
          </view>
          <view class="pot-table">
            <view class="pot-table__background">
              <image
                class="pot-table__felt"
                src="/static/textures/pot-felt.jpg"
                mode="aspectFill"
              />
            </view>
            <view class="pot-table__line" />
            <view class="pot-table__inner">
              <PotChips3D
                :member-ids="potMemberIds"
                :seed="room.currentPot?.id ?? 'idle'"
                :stake="room.currentPot?.stakeCent ?? room.potStakeCent"
                :active="potSceneActive"
              />
            </view>
            <text class="pot-table__caption">共享奖池</text>
          </view>
          <view v-if="room.lastPot" class="pot-card__last">
            <image
              v-if="lastWinnerAvatar"
              class="pot-card__last-avatar"
              :src="lastWinnerAvatar"
              mode="aspectFill"
            />
            <view v-else class="pot-card__last-avatar pot-card__last-avatar--fallback">{{
              memberName(room.lastPot.winnerOpenId).slice(0, 1)
            }}</view>
            <text class="pot-card__last-copy"
              >上一把赢家：<text class="pot-card__last-name">{{
                memberName(room.lastPot.winnerOpenId)
              }}</text
              >　领取人：<text class="pot-card__last-name">{{
                memberName(room.lastPot.claimantOpenId)
              }}</text>
              · {{ potScore(room.lastPot.totalCent) }} 分</text
            >
          </view>
          <view
            v-if="room.currentPot"
            class="pot-button"
            :class="{ 'pot-button--busy': potBusy || isArchived }"
            @tap="openPotConfirm"
            >{{
              potBusy ? '处理中…' : `领取底池 · ${potScore(room.currentPot.totalCent)} 分`
            }}</view
          >
          <text class="pot-card__tip">{{
            room.currentPot
              ? '领取后自动扣注开始下一把；结束本局将退回未领取底注'
              : isArchived
                ? '本局已结束，未领取底注已退回'
                : '底池开启后自动扣除底注'
          }}</text>
        </view>

        <view class="claims-card card">
          <view class="card-cap"
            ><text class="card-title">本局流水</text
            ><text class="card-hint">{{
              claimsLoading ? '加载中…' : `${claimLines.length} 笔记录`
            }}</text></view
          >
          <ClaimFilterSelect
            :filter="claimFilter"
            :members="members"
            :my-open-id="myOpenId"
            @change="claimFilter = $event"
          />
          <view v-if="claimLines.length === 0 && !claimsLoading" class="claims-empty"
            >暂无流水</view
          >
          <view
            v-for="c in claimLines"
            :key="c.id"
            :class="['claim-row', { 'claim-row--withdrawn': c.status === 'reversed' }]"
          >
            <view v-if="c.type === 'pot'" class="claim-pair claim-pair--pot">
              <view class="claim-pot-icon">底</view>
            </view>
            <view v-else class="claim-pair">
              <view
                :class="[
                  'claim-avatar-wrap',
                  {
                    'claim-avatar-wrap--self': c.fromOpenId === myOpenId,
                    'claim-avatar-wrap--fake': isFakeMember(c.fromOpenId),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(c.fromOpenId) || c.fromOpenId === myOpenId"
                  :class="['claim-me-tag', { 'claim-me-tag--fake': isFakeMember(c.fromOpenId) }]"
                  >{{ isFakeMember(c.fromOpenId) ? '假' : '我' }}</text
                >
                <image
                  v-if="c.fromAvatar"
                  class="claim-avatar-image"
                  :src="c.fromAvatar"
                  mode="aspectFill"
                />
                <view v-else class="claim-avatar-fallback">{{ c.fromName.slice(0, 1) }}</view>
              </view>
              <BaseIcon class="claim-arrow" name="arrow-right" />
              <view
                :class="[
                  'claim-avatar-wrap',
                  {
                    'claim-avatar-wrap--self': c.toOpenId === myOpenId,
                    'claim-avatar-wrap--fake': isFakeMember(c.toOpenId),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(c.toOpenId) || c.toOpenId === myOpenId"
                  :class="['claim-me-tag', { 'claim-me-tag--fake': isFakeMember(c.toOpenId) }]"
                  >{{ isFakeMember(c.toOpenId) ? '假' : '我' }}</text
                >
                <image
                  v-if="c.toAvatar"
                  class="claim-avatar-image"
                  :src="c.toAvatar"
                  mode="aspectFill"
                />
                <view v-else class="claim-avatar-fallback">{{ c.toName.slice(0, 1) }}</view>
              </view>
            </view>
            <view class="claim-copy"
              ><text v-if="c.type === 'pot'" class="claim-line"
                ><text class="bold">{{ c.toName }}</text> 领取{{ c.note || '底池' }}</text
              ><text v-else class="claim-line"
                ><text class="bold">{{ c.fromName }}</text> 给
                <text class="bold">{{ c.toName }}</text><text v-if="c.note">
                  · {{ c.note }}</text
                ></text
              ><text class="claim-time">{{ formatDateTime(c.createdAt) }}</text></view
            >
            <view class="claim-amount">
              <text
                class="claim-score"
                :class="{ 'claim-amount--withdrawn': c.status === 'reversed' }"
                >{{ formatScore(c.amountCent) }}</text
              >
              <text v-if="c.status === 'reversed'" class="withdrawn-label">已撤回</text>
              <view v-else-if="canWithdraw(c)" class="withdraw-button" @tap.stop="onWithdraw(c)"
                >撤回 {{ withdrawRemainingSeconds(c) }}s</view
              >
            </view>
          </view>
        </view>
        <view class="room-bottom-space" />
      </view>
    </scroll-view>

    <view v-if="!isArchived" class="room-action-bar">
      <view class="room-button room-button-primary" @tap="onSettle"
        ><BaseIcon name="check" tone="white" />　{{ settling ? '正在计算方案…' : '结算本局' }}</view
      >
    </view>
    <view v-else class="room-action-bar">
      <view class="room-button room-button-primary" @tap="navigateToSettlement(false)"
        >查看结算结果</view
      >
    </view>

    <!-- 记分面板 -->
    <ClaimSheet
      :visible="claimSheetVisible"
      :target-member="targetMember"
      :room-id="roomId"
      :mode="roomMode"
      @close="claimSheetVisible = false"
      @success="onClaimSuccess"
    />

    <ProfileEditSheet
      :visible="profileEditVisible"
      :room-mode="roomMode"
      :room-id="roomId"
      @close="profileEditVisible = false"
      @saved="onProfileSaved"
    />

    <RoomSettingsSheet
      id="room-settings-component"
      :visible="settingsVisible"
      :room-id="roomId"
      :can-edit-conversion-rate="room?.ownerOpenId === myOpenId && !isArchived"
      :conversion-rate="room?.conversionRate ?? 1"
      :conversion-rate-locked="room?.conversionRateLocked ?? false"
      :pot-enabled="room?.potEnabled ?? false"
      :pot-stake-cent="room?.potStakeCent ?? 1"
      :can-edit-pot-settings="room?.ownerOpenId === myOpenId && !isArchived"
      :pot-locked="!!room?.currentPot"
      :mode="roomMode"
      @close="settingsVisible = false"
      @pot-change="onPotSettingsChanged"
    />

    <BasePopup :visible="potConfirmVisible" position="center" @close="potConfirmVisible = false">
      <view class="pot-confirm">
        <text class="pot-confirm__title">确认领取底池？</text>
        <text class="pot-confirm__description"
          >将
          {{ potScore(room?.currentPot?.totalCent ?? 0) }}
          分记入你名下。领取后不可撤销，并自动扣除每位在场玩家的底注，开始下一把。</text
        >
        <text class="pot-confirm__label">本把赢家</text>
        <view class="pot-confirm__winner">{{ currentWinnerName }}</view>
        <view class="pot-confirm__actions"
          ><view class="pot-confirm__cancel" @tap="potConfirmVisible = false">再想想</view
          ><view class="pot-confirm__submit" @tap="confirmPotClaim">{{
            potBusy ? '提交中…' : '确认领取'
          }}</view></view
        >
      </view>
    </BasePopup>

    <BasePopup :visible="!!settlementPrompt" position="center" @close="settlementPrompt = null">
      <view v-if="settlementPrompt" class="conversion-prompt">
        <text class="conversion-prompt__title">退还底池并结算？</text>
        <text class="conversion-prompt__copy"
          >第 {{ settlementPrompt.handNo }} 把底池还有
          {{ settlementPrompt.totalCent }} 分未领取。确认后，本把投入底注的
          {{ settlementPrompt.count }} 人将各收回
          {{ settlementPrompt.stakeCent }} 分底注，再按退还后的积分结算。</text
        >
        <view v-if="needsConversion" class="refund-rate" @tap="openConversionSettings">
          <text>当前换算比例 ×{{ room?.conversionRate ?? 1 }}</text>
          <text class="refund-rate__edit">修改比例</text>
        </view>
        <view class="conversion-prompt__actions">
          <view class="conversion-prompt__cancel" @tap="settlementPrompt = null">取消</view>
          <view class="conversion-prompt__confirm" @tap="confirmPotRefund">退还并结算</view>
        </view>
      </view>
    </BasePopup>

    <BasePopup
      :visible="conversionPromptVisible"
      position="center"
      @close="conversionPromptVisible = false"
    >
      <view class="conversion-prompt">
        <text class="conversion-prompt__title">请先确认换算比例</text>
        <text class="conversion-prompt__copy"
          >当前比例为
          {{ room?.conversionRate ?? 1 }}
          倍。确认后比例将锁定，房间内所有成员都会按此比例查看结算方案。</text
        >
        <view class="conversion-prompt__actions">
          <view class="conversion-prompt__cancel" @tap="settleWithoutConversion">直接结算</view>
          <view class="conversion-prompt__confirm" @tap="openConversionSettings">打开设置</view>
        </view>
      </view>
    </BasePopup>

    <!-- 转账提醒浮层：显示转账人的用户名，必须挂在实际页面节点下 -->
    <BaseToast
      :visible="!!card.activeTransferToast"
      :message="
        card.activeTransferToast
          ? `收到 ${card.activeTransferToast.fromName} 转来的 ${card.activeTransferToast.amountCent} 分`
          : ''
      "
    />

    <BasePopup :visible="qrVisible" position="bottom" @close="qrVisible = false">
      <view class="qr-sheet">
        <view class="sheet-grab" />
        <view class="qr-heading">
          <text class="qr-title">邀请朋友进房</text>
          <text class="qr-subtitle">{{
            roomMode === 'lan'
              ? '连接同一 Wi-Fi，用小程序首页扫码或输入房号'
              : '微信扫一扫，或输入房间号加入'
          }}</text>
        </view>
        <view class="qr-preview">
          <image
            v-if="qrImageUrl"
            class="qr-image"
            :src="qrImageUrl"
            mode="aspectFit"
            @error="onQrImageError"
          />
          <view v-else :class="['qr-placeholder', { 'qr-placeholder--failed': qrFailed }]">
            <BaseIcon v-if="!qrFailed" class="qr-placeholder-icon" name="qrcode" />
            <text v-else class="qr-placeholder-icon">!</text>
            <text class="qr-placeholder-label">{{
              qrLoading ? '正在生成二维码…' : qrFailed ? '二维码暂不可用' : '准备生成二维码'
            }}</text>
          </view>
        </view>
        <view class="qr-code-panel" @tap="copyRoomCode">
          <view class="qr-code-copy">
            <text class="qr-code-label">房间号</text>
            <text class="qr-code-large">{{ room?.code || '----' }}</text>
          </view>
          <view class="qr-copy-button">复制</view>
        </view>
        <text class="qr-tip">二维码暂不可用时，也可以复制房间号发给朋友</text>
        <view class="qr-actions">
          <view class="qr-refresh" @tap="openQr">{{ qrFailed ? '重新生成' : '刷新二维码' }}</view>
          <view class="qr-done" @tap="qrVisible = false">完成</view>
        </view>
      </view>
    </BasePopup>
  </view>
</template>

<style lang="scss" scoped>
.room-page {
  min-height: 100vh;
  padding: $space-4;
  padding-bottom: $space-6;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
}

.room-page__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: $card-gap;
}

.room-page__header-left,
.room-page__header-right {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.room-page__header-right {
  align-items: flex-end;
}

.room-page__title {
  font-size: $font-lg;
  font-weight: $font-weight-bold;
  color: $color-text-1;
}

.room-page__code {
  font-size: $font-xs;
  color: $color-text-3;
}

.room-page__round {
  font-size: $font-sm;
  color: $color-text-2;
}

.room-page__conn {
  font-size: $font-xs;
  color: $color-text-3;
}

.room-page__conn--on {
  color: $color-agree;
}

.room-page__conn--off {
  color: $color-danger;
}

.room-page__members,
.room-page__balances,
.room-page__claims {
  margin-bottom: $card-gap;
}

.room-page__section-title {
  display: block;
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.room-page__hint {
  padding: $space-4;
}

.room-page__hint-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.claim-item {
  padding: $space-3;
  background-color: $color-bg-card;
  border-radius: $radius-md;
  margin-bottom: $space-2;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.claim-item__meta {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.claim-item__names {
  font-size: $font-base;
  color: $color-text-1;
}

.claim-item__time {
  font-size: $font-xs;
  color: $color-text-3;
}

.claim-item__right {
  display: flex;
  align-items: center;
  gap: $space-3;
}

.claim-item__amount {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}

.claim-item__amount--in {
  color: $color-agree;
}

.claim-item__amount--out {
  color: $color-danger;
}

.room-page__actions {
  margin-top: auto;
  padding-top: $space-4;
}

.room-page__settle-btn {
  @include card;
  @include capsule;
  background-color: $color-primary;
  padding: $space-3 $space-6;
  display: flex;
  align-items: center;
  justify-content: center;
}

.room-page__settle-text {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-inverse;
}

.room-page__ended {
  margin-top: auto;
  padding: $space-4;
  text-align: center;
  background-color: $color-bg-card;
  border-radius: $radius-md;
}

.room-page__ended-text {
  font-size: $font-base;
  font-weight: $font-weight-semibold;
  color: $color-text-3;
}

.room-page__round--ended {
  color: $color-danger;
}

.room-page {
  background: $color-bg-page;
}
.room-page__header {
  margin-bottom: 20rpx;
}
.room-page__code {
  display: inline-flex;
  align-self: flex-start;
  padding: 6rpx 16rpx;
  border-radius: 14rpx;
  color: $color-primary;
  background: $color-primary-light;
  font-weight: 700;
  letter-spacing: 2rpx;
}
.room-page__members,
.room-page__balances,
.room-page__claims {
  background: #fff;
  border-radius: 32rpx;
  padding: 28rpx 24rpx;
  margin-bottom: 20rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
}
.room-page__section-title {
  font-size: 30rpx;
  margin-bottom: 20rpx;
}
.claim-item {
  background: #fff;
  border-radius: 0;
  margin: 0;
  padding: 20rpx 0;
  border-top: 1rpx solid #ebedf2;
}
.room-page__settle-btn {
  min-height: 92rpx;
  box-shadow: 0 8rpx 20rpx rgba(43, 109, 232, 0.22);
}
.room-page {
  height: 100vh;
  min-height: 100vh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 0 32rpx 0;
  overflow: hidden;
  background: #f5f6f8;
}
.room-meta {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 20rpx 8rpx 24rpx;
  flex: none;
}
.room-code {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 8rpx 20rpx;
  border-radius: 16rpx;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 26rpx;
  font-weight: 700;
  letter-spacing: 2rpx;
}
.room-meta-info {
  font-size: 22rpx;
  color: #8a8f99;
  white-space: nowrap;
}
.room-status {
  padding: 5rpx 14rpx;
  border-radius: 12rpx;
  background: #e9f7f0;
  color: #2bb673;
  font-size: 20rpx;
  white-space: nowrap;
}
.room-status:before {
  content: '';
  display: inline-block;
  width: 10rpx;
  height: 10rpx;
  margin-right: 8rpx;
  border-radius: 50%;
  background: #2bb673;
}
.room-status.ended {
  background: #f2f3f5;
  color: #52586a;
}
.room-status.ended:before {
  display: none;
}
.room-meta-grow {
  flex: 1;
}
.qr-open,
.room-settings-open {
  width: 68rpx;
  height: 68rpx;
  border-radius: 20rpx;
  background: #fff;
  border: 2rpx solid #ebedf2;
  display: flex;
  align-items: center;
  justify-content: center;
}
.qr-open .base-icon,
.room-settings-open .base-icon {
  width: 34rpx;
  height: 34rpx;
}
.room-scroll {
  flex: 1;
  min-height: 0;
  height: 0;
}
.room-scroll--active {
  margin-bottom: 0;
}
.room-scroll-content {
  padding-bottom: 20rpx;
}
.room-scroll--active .room-scroll-content {
  padding-bottom: calc(128rpx + env(safe-area-inset-bottom));
}
.ring-card,
.claims-card {
  overflow: hidden;
  margin-bottom: 24rpx;
  border-radius: 32rpx;
  background: #fff;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.pot-card {
  margin-bottom: 24rpx;
  padding: 28rpx;
  border-radius: 32rpx;
  background: linear-gradient(145deg, #fff, #f8faf9);
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.pot-card__head,
.pot-card__summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.pot-card__round {
  padding: 8rpx 14rpx;
  border-radius: 999rpx;
  background: #e9f7f0;
  color: #20875b;
  font-size: 20rpx;
}
.pot-card__summary {
  align-items: flex-end;
  margin: 16rpx 4rpx 20rpx;
}
.pot-card__label {
  display: block;
  color: #8a8f99;
  font-size: 21rpx;
}
.pot-card__total {
  @include score-display;
  display: block;
  color: #173b2d;
  font-size: 56rpx;
  line-height: 1.15;
}
.pot-card__unit {
  margin-left: 8rpx;
  color: #52586a;
  font-size: 26rpx;
  font-weight: 500;
}
.pot-card__stake {
  color: #8a8f99;
  text-align: right;
  font-size: 21rpx;
  line-height: 1.6;
}
.pot-card__stake-value {
  @include score-number;
  display: block;
  color: #1a1d24;
  font-size: 25rpx;
}
.pot-table {
  height: 360rpx;
  position: relative;
  overflow: hidden;
  border-radius: 42rpx;
  background-color: #d7b879;
  box-shadow: 0 12rpx 28rpx rgba(18, 59, 43, 0.16);
}
.pot-table__background {
  position: absolute;
  top: 12rpx;
  left: 12rpx;
  right: 12rpx;
  bottom: 12rpx;
  border: 6rpx solid #f1ddae;
  border-radius: 30rpx;
  background-color: #126144;
  overflow: hidden;
}
.pot-table__felt {
  display: block;
  width: 100%;
  height: 100%;
}
.pot-table__line {
  position: absolute;
  top: 30rpx;
  left: 30rpx;
  right: 30rpx;
  bottom: 30rpx;
  border: 2rpx solid rgba(255, 255, 255, 0.22);
  border-radius: 50%;
}
.pot-table__inner {
  position: absolute;
  top: 18rpx;
  left: 18rpx;
  right: 18rpx;
  height: 324rpx;
  box-sizing: border-box;
}
.pot-table__caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 16rpx;
  text-align: center;
  color: #e4f5eb;
  font-size: 20rpx;
  letter-spacing: 3rpx;
}
.pot-card__last {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 22rpx 4rpx 0;
  color: #52586a;
  font-size: 24rpx;
}
.pot-card__last-avatar {
  flex-shrink: 0;
  width: 48rpx;
  height: 48rpx;
  border-radius: 50%;
}
.pot-card__last-avatar--fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf1fe;
  color: #2b6de8;
}
.pot-card__last-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: break-word;
}
.pot-card__last-name {
  color: #1a1d24;
  font-weight: 700;
}
.pot-button {
  height: 88rpx;
  margin-top: 22rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 999rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 29rpx;
  font-weight: 700;
  box-shadow: 0 10rpx 22rpx rgba(43, 109, 232, 0.22);
}
.pot-button--busy {
  opacity: 0.55;
}
.pot-card__tip {
  display: block;
  margin-top: 14rpx;
  text-align: center;
  color: #8a8f99;
  font-size: 20rpx;
  line-height: 1.5;
}
.pot-confirm {
  padding: 34rpx 32rpx 26rpx;
}
.pot-confirm__title {
  display: block;
  text-align: center;
  color: #1a1d24;
  font-size: 34rpx;
  font-weight: 700;
}
.pot-confirm__description {
  display: block;
  margin: 20rpx 0 24rpx;
  color: #52586a;
  text-align: center;
  font-size: 25rpx;
  line-height: 1.6;
}
.pot-confirm__label {
  display: block;
  margin-bottom: 10rpx;
  color: #8a8f99;
  font-size: 22rpx;
}
.pot-confirm__winner {
  padding: 22rpx 24rpx;
  border-radius: 20rpx;
  background: #f2f3f5;
  color: #1a1d24;
  font-size: 28rpx;
}
.pot-confirm__actions {
  display: flex;
  gap: 18rpx;
  margin-top: 26rpx;
}
.pot-confirm__cancel,
.pot-confirm__submit {
  flex: 1;
  padding: 22rpx;
  border-radius: 999rpx;
  text-align: center;
  font-size: 27rpx;
  font-weight: 600;
}
.pot-confirm__cancel {
  color: #52586a;
  background: #f2f3f5;
}
.pot-confirm__submit {
  color: #fff;
  background: #2b6de8;
}
.card-cap {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 32rpx 10rpx;
}
.card-title {
  font-size: 30rpx;
  font-weight: 700;
  color: #1a1d24;
}
.card-hint {
  font-size: 22rpx;
  color: #8a8f99;
}
.ring-card :deep(.member-ring) {
  gap: 30rpx 0;
  padding: 22rpx 18rpx 28rpx;
}
.room-empty,
.claims-empty {
  padding: 40rpx 0;
  text-align: center;
  font-size: 24rpx;
  color: #8a8f99;
}
.claims-card {
  overflow: visible;
  position: relative;
  z-index: 100000;
  padding-bottom: 8rpx;
}
.claim-row {
  display: flex;
  position: relative;
  z-index: 0;
  align-items: center;
  gap: 18rpx;
  padding: 22rpx 28rpx;
  border-top: 1rpx solid #ebedf2;
}
.claim-row--withdrawn {
  opacity: 0.5;
}
.claim-pair {
  flex: none;
  display: flex;
  align-items: center;
}
.claim-pot-icon {
  width: 56rpx;
  height: 56rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #e9f7f0;
  color: #20875b;
  font-size: 24rpx;
  font-weight: 700;
}
.claim-avatar-wrap {
  position: relative;
  width: 56rpx;
  height: 56rpx;
  flex: none;
}
.claim-avatar-image,
.claim-avatar-fallback {
  width: 56rpx;
  height: 56rpx;
  box-sizing: border-box;
  border: 4rpx solid #fff;
  border-radius: 50%;
  object-fit: cover;
}
.claim-avatar-wrap--self .claim-avatar-image,
.claim-avatar-wrap--self .claim-avatar-fallback {
  border-color: #2b6de8;
}
.claim-me-tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx 12rpx;
  border-radius: 12rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 18rpx;
  font-weight: 600;
  white-space: nowrap;
}
.claim-arrow {
  margin: 0 8rpx;
  color: #2b6de8;
  font-size: 24rpx;
}
.claim-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 20rpx;
}
.claim-copy {
  flex: 1;
  min-width: 0;
}
.claim-line {
  display: block;
  font-size: 26rpx;
  line-height: 1.4;
  color: #1a1d24;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.claim-line .bold {
  font-weight: 600;
}
.claim-time {
  display: block;
  margin-top: 4rpx;
  font-size: 22rpx;
  color: #8a8f99;
}
.claim-score {
  @include score-number;
}
.claim-amount {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
  font-size: 30rpx;
  font-weight: 700;
  color: #1a1d24;
  font-variant-numeric: tabular-nums;
}
.claim-amount--withdrawn {
  text-decoration: line-through;
}
.withdrawn-label {
  display: block;
  margin-top: 4rpx;
  font-size: 18rpx;
  font-weight: 400;
  color: #8a8f99;
}
.withdraw-button {
  margin-top: 6rpx;
  padding: 6rpx 14rpx;
  border-radius: 999rpx;
  background: #e8544b;
  color: #fff;
  font-size: 19rpx;
  font-weight: 600;
  line-height: 1.2;
}
.room-bottom-space {
  height: 20rpx;
}
.room-action-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  padding: 16rpx 32rpx calc(16rpx + env(safe-area-inset-bottom));
  background: transparent;
}
.room-button {
  height: 96rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  font-weight: 600;
}
.room-button-primary {
  width: 100%;
  background: #2b6de8;
  color: #fff;
  box-shadow:
    0 8rpx 18rpx rgba(25, 75, 170, 0.2),
    0 16rpx 36rpx rgba(43, 109, 232, 0.32);
}
.refund-rate {
  display: flex;
  justify-content: space-between;
  margin-top: 20rpx;
  color: #52586a;
  font-size: 25rpx;
}
.refund-rate__edit {
  color: #2b6de8;
}
.conversion-prompt {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  padding: 36rpx 32rpx 28rpx;
}
.conversion-prompt__title {
  display: block;
  text-align: center;
  font-size: 34rpx;
  font-weight: 700;
  color: #1a1d24;
  white-space: nowrap;
}
.conversion-prompt__copy {
  display: block;
  width: 100%;
  box-sizing: border-box;
  margin-top: 20rpx;
  font-size: 25rpx;
  line-height: 1.6;
  color: #52586a;
  word-break: break-all;
}
.conversion-prompt__actions {
  display: flex;
  gap: 16rpx;
  width: 100%;
  box-sizing: border-box;
  margin-top: 32rpx;
}
.conversion-prompt__cancel,
.conversion-prompt__confirm {
  flex: 1;
  min-width: 0;
  height: 80rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26rpx;
  font-weight: 600;
  white-space: nowrap;
}
.conversion-prompt__cancel {
  background: #fff;
  border: 2rpx solid #2b6de8;
  color: #2b6de8;
}
.conversion-prompt__confirm {
  background: #2b6de8;
  color: #fff;
}
.claim-avatar-wrap--fake .claim-avatar-image,
.claim-avatar-wrap--fake .claim-avatar-fallback {
  border-color: #e8544b;
}
.claim-me-tag--fake {
  padding-left: 20rpx;
  padding-right: 20rpx;
  background: #e8544b;
}
:deep(.base-popup__panel--bottom) {
  padding: 0;
  border-radius: 40rpx 40rpx 0 0;
}
:deep(.base-popup__panel--center) {
  padding: 0;
  border-radius: 40rpx;
  background: #fff;
  box-shadow: 0 20rpx 60rpx rgba(26, 29, 36, 0.18);
}
.qr-sheet {
  width: 100%;
  box-sizing: border-box;
  padding: 24rpx 32rpx calc(24rpx + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20rpx;
}
.sheet-grab {
  align-self: center;
  width: 72rpx;
  height: 8rpx;
  border-radius: 8rpx;
  background: #d9dce2;
  margin-bottom: 4rpx;
}
.qr-heading {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.qr-title {
  font-size: 38rpx;
  line-height: 1.35;
  font-weight: 800;
  color: #1a1d24;
}
.qr-subtitle {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #8a8f99;
}
.qr-preview {
  width: 360rpx;
  height: 360rpx;
  box-sizing: border-box;
  padding: 16rpx;
  border: 1rpx solid #edf0f5;
  border-radius: 32rpx;
  background: #fff;
  box-shadow: 0 12rpx 32rpx rgba(26, 29, 36, 0.07);
}
.qr-image {
  width: 100%;
  height: 100%;
  border-radius: 20rpx;
}
.qr-placeholder {
  width: 100%;
  height: 100%;
  border-radius: 20rpx;
  background: linear-gradient(145deg, #f5f8ff, #f8f9fb);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #2b6de8;
}
.qr-placeholder--failed {
  background: #fff7f5;
  color: #e16b57;
}
.qr-placeholder-icon {
  width: 116rpx;
  height: 116rpx;
  border: 4rpx dashed currentColor;
  border-radius: 28rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 76rpx;
  font-weight: 500;
  line-height: 1;
}
.qr-placeholder-label {
  margin-top: 18rpx;
  font-size: 22rpx;
  color: #8a8f99;
}
.qr-code-panel {
  width: 100%;
  box-sizing: border-box;
  padding: 20rpx 24rpx;
  border-radius: 24rpx;
  background: #f6f8fc;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.qr-code-copy {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.qr-code-label {
  font-size: 20rpx;
  color: #8a8f99;
}
.qr-code-large {
  color: #2b6de8;
  font-size: 40rpx;
  font-weight: 800;
  letter-spacing: 12rpx;
  line-height: 1.2;
}
.qr-copy-button {
  padding: 12rpx 22rpx;
  border-radius: 999rpx;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 22rpx;
  font-weight: 600;
}
.qr-tip {
  text-align: center;
  font-size: 22rpx;
  line-height: 1.5;
  color: #8a8f99;
}
.qr-actions {
  width: 100%;
  display: flex;
  gap: 20rpx;
}
.qr-refresh,
.qr-done {
  flex: 1;
  height: 92rpx;
  border-radius: 24rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  font-weight: 600;
}
.qr-refresh {
  background: #f2f3f5;
  color: #52586a;
}
.qr-done {
  background: #2b6de8;
  color: #fff;
  box-shadow: 0 10rpx 24rpx rgba(43, 109, 232, 0.22);
}
</style>
