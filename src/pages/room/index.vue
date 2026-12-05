<script setup lang="ts">
/**
 * 房间主界面：成员头像环 + 实时净额榜 + 本局流水 + 结算按钮（房主）
 * useRoomSocket 驱动 card.currentRoom / balances，claim.created 自动刷新
 */
import { ref, computed } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { useRoomSocket } from '@/composables/useRoomSocket'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { getRoomState, listClaims, type ListClaimsRes } from '@/api/card'
import MemberRing from '@/components/card/MemberRing/index.vue'
import ClaimSheet from '@/components/card/ClaimSheet/index.vue'
import BalanceBoard from '@/components/card/BalanceBoard/index.vue'
import BaseToast from '@/components/base/BaseToast/index.vue'
import { formatCent, formatDateTime } from '@/utils/format'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: ${topInset.value};`)
const card = useCardStore()

const roomId = ref('')
const claims = ref<ListClaimsRes['items']>([])
const claimsLoading = ref(false)
const claimSheetVisible = ref(false)
const targetMember = ref<{ openId: string; nickName: string } | null>(null)
/** P1 #4：记反向流水预填（金额/备注），普通记分时保持 0/空 */
const reverseAmountCent = ref(0)
const reverseNote = ref('')

const roomSocket = useRoomSocket(roomId, { autoConnect: false })

/** 当前房间状态 */
const room = computed(() => card.currentRoom)
const myOpenId = computed(() => card.authOpenId)
const isOwner = computed(() => !!room.value && room.value.ownerOpenId === myOpenId.value)
/** 结算 = 终态：房间归档后整场结束 */
const isArchived = computed(() => room.value?.status === 'archived')
const members = computed(() => room.value?.members ?? [])
const balances = computed(() => room.value?.balances ?? [])

const claimLines = computed(() =>
  claims.value
    .map((c) => {
      const fromName = members.value.find((m) => m.openId === c.fromOpenId)?.nickName || '我'
      const toName = members.value.find((m) => m.openId === c.toOpenId)?.nickName || '?'
      const dir = c.fromOpenId === myOpenId.value ? 'out' : c.toOpenId === myOpenId.value ? 'in' : 'other'
      return { ...c, fromName, toName, dir }
    })
    .reverse()
)

async function loadClaims(): Promise<void> {
  if (!roomId.value) return
  claimsLoading.value = true
  try {
    const res = await listClaims(roomId.value, 1, 50)
    claims.value = res.items
  } catch {
    // toast 已处理
  } finally {
    claimsLoading.value = false
  }
}

async function initRoom(): Promise<void> {
  await ensureAuth()
  await getRoomState(roomId.value).then((s) => {
    card.currentRoom = s as unknown as import('@/stores/card').RoomState
    card.lastKnownVersion = s.stateVersion
  }).catch(() => {})
  roomSocket.connect()
  await loadClaims()
}

function onMemberSelect(m: { openId: string; nickName: string }): void {
  if (isArchived.value) return // 已结束，不可再记分
  targetMember.value = m
  // 普通记分时不带反向预填
  reverseAmountCent.value = 0
  reverseNote.value = ''
  claimSheetVisible.value = true
}

function onClaimSuccess(): void {
  claimSheetVisible.value = false
  targetMember.value = null
  reverseAmountCent.value = 0
  reverseNote.value = ''
  loadClaims()
  roomSocket.syncState()
}

function onSettle(): void {
  if (!isOwner.value || !roomId.value) return
  uni.navigateTo({ url: `/pages/settle/index?roomId=${roomId.value}` })
}

/**
 * P1 #4：记反向流水（非冲销/无取消语义，§2.3）。
 * 账本只允许「本人向他人支付」，故仅当我本人是收款方（dir === 'in'）时，
 * 我可向原付款方支付等额流水以抵消该笔。打开记分面板并预填反向金额。
 */
function onReversal(c: ListClaimsRes['items'][number] & { fromName: string; toName: string; dir: string }): void {
  if (isArchived.value) return // 已结束，不可再记分
  if (c.dir !== 'in') return
  const payer = members.value.find((m) => m.openId === c.fromOpenId)
  if (!payer) return
  targetMember.value = { openId: c.fromOpenId, nickName: c.fromName }
  reverseAmountCent.value = c.amountCent
  reverseNote.value = `反向流水（抵消第 ${c.seq} 笔 ${c.fromName}→${c.toName}）`
  claimSheetVisible.value = true
}

onLoad((query) => {
  const id = query?.roomId ?? query?.id ?? ''
  if (id) {
    roomId.value = id
    initRoom()
  }
})

onUnload(() => {
  roomSocket.dispose()
})
</script>

<template>
  <view class="room-page" :style="rootStyle">
    <!-- 房间标题 -->
    <view class="room-page__header">
      <view class="room-page__header-left">
        <text class="room-page__title">{{ room?.title || '房间' }}</text>
        <text v-if="room" class="room-page__code">房号 {{ room.code }}</text>
      </view>
      <view class="room-page__header-right">
        <text v-if="isArchived" class="room-page__round room-page__round--ended">已结束</text>
        <text v-else class="room-page__round">第 {{ room?.round ?? 1 }} 局</text>
        <text :class="['room-page__conn', `room-page__conn--${roomSocket.connected.value ? 'on' : 'off'}`]">
          {{ roomSocket.connected.value ? '在线' : '连接中' }}
        </text>
      </view>
    </view>

    <!-- 成员头像环 -->
    <view class="room-page__members">
      <text class="room-page__section-title">{{ isArchived ? '玩家' : '玩家（点击记分）' }}</text>
      <MemberRing v-if="members.length" :members="members" :my-open-id="myOpenId" @select="onMemberSelect" />
      <text v-else class="room-page__hint">加载中…</text>
    </view>

    <!-- 实时净额榜 -->
    <view class="room-page__balances">
      <text class="room-page__section-title">实时净额</text>
      <BalanceBoard :members="members" :balances="balances" />
    </view>

    <!-- 本局流水 -->
    <view class="room-page__claims">
      <text class="room-page__section-title">本局流水</text>
      <view v-if="claimLines.length === 0 && !claimsLoading" class="room-page__hint">
        <text class="room-page__hint-text">暂无流水</text>
      </view>
      <view v-for="c in claimLines" :key="c.id" class="claim-item">
        <view class="claim-item__meta">
          <text class="claim-item__names">{{ c.fromName }} → {{ c.toName }}</text>
          <text class="claim-item__time">{{ formatDateTime(c.createdAt) }}</text>
        </view>
        <view class="claim-item__right">
          <text :class="['claim-item__amount', `claim-item__amount--${c.dir}`]">
            {{ c.dir === 'in' ? '+' : c.dir === 'out' ? '-' : '' }}{{ formatCent(c.amountCent) }}
          </text>
          <text v-if="c.dir === 'in' && c.status === 'active' && !isArchived" class="claim-item__reverse" @tap="onReversal(c)">记反向流水</text>
        </view>
      </view>
    </view>

    <!-- 已结束 / 结算按钮（房主） -->
    <view v-if="isArchived" class="room-page__ended">
      <text class="room-page__ended-text">本场已结束</text>
    </view>
    <view v-else-if="isOwner" class="room-page__actions">
      <view class="room-page__settle-btn" @tap="onSettle">
        <text class="room-page__settle-text">结束本场</text>
      </view>
    </view>

    <!-- 记分面板 -->
    <ClaimSheet
      :visible="claimSheetVisible"
      :target-member="targetMember"
      :room-id="roomId"
      :prefill-amount-cent="reverseAmountCent"
      :prefill-note="reverseNote"
      @close="claimSheetVisible = false"
      @success="onClaimSuccess"
    />

    <!-- 转送提醒浮层（Phase 5 接入） -->
    <BaseToast
      :visible="!!card.activeTransferToast"
      :message="card.activeTransferToast ? `收到 ${card.activeTransferToast.fromName} 转送 ¥${formatCent(card.activeTransferToast.amountCent)}` : ''"
    />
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

.claim-item__reverse {
  font-size: $font-xs;
  color: $color-primary;
  padding: 0 $space-2;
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
</style>
