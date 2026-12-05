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
import { getRoomState, listClaims, getQrcode, settle, type ListClaimsRes } from '@/api/card'
import MemberRing from '@/components/card/MemberRing/index.vue'
import ClaimSheet from '@/components/card/ClaimSheet/index.vue'
import BalanceBoard from '@/components/card/BalanceBoard/index.vue'
import BaseToast from '@/components/base/BaseToast/index.vue'
import BasePopup from '@/components/base/BasePopup/index.vue'
import { formatCent, formatDateTime, formatScore } from '@/utils/format'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()

const roomId = ref('')
const claims = ref<ListClaimsRes['items']>([])
const claimsLoading = ref(false)
const claimSheetVisible = ref(false)
const targetMember = ref<{ openId: string; nickName: string; avatarUrl?: string } | null>(null)
/** P1 #4：记反向流水预填（金额/备注），普通记分时保持 0/空 */
const reverseAmountCent = ref(0)
const reverseNote = ref('')
const qrVisible = ref(false)
const qrImageUrl = ref('')
const qrLoading = ref(false)
const qrFailed = ref(false)
const settling = ref(false)

const roomSocket = useRoomSocket(roomId, { autoConnect: false })

/** 当前房间状态 */
const room = computed(() => card.currentRoom)
const myOpenId = computed(() => card.authOpenId)
/** 结算 = 终态：房间归档后整场结束 */
const isArchived = computed(() => room.value?.status === 'archived')
const members = computed(() => room.value?.members ?? [])
const balances = computed(() => room.value?.balances ?? [])

function avatarFor(openId: string): string {
  const member = members.value.find((item) => item.openId === openId)
  if (member?.avatarUrl) return member.avatarUrl
  const orderedMembers = [
    ...members.value.filter((item) => item.openId === myOpenId.value),
    ...members.value.filter((item) => item.openId !== myOpenId.value)
  ]
  const index = Math.max(0, orderedMembers.findIndex((item) => item.openId === openId))
  return `/static/design/avatar-${['a', 'b', 'c', 'd'][index % 4]}.png`
}

const claimLines = computed(() =>
  claims.value
    .map((c) => {
      const fromMember = members.value.find((m) => m.openId === c.fromOpenId)
      const toMember = members.value.find((m) => m.openId === c.toOpenId)
      const fromName = fromMember?.nickName || '我'
      const toName = toMember?.nickName || '?'
      const dir = c.fromOpenId === myOpenId.value ? 'out' : c.toOpenId === myOpenId.value ? 'in' : 'other'
      return { ...c, fromName, toName, fromAvatar: avatarFor(c.fromOpenId), toAvatar: avatarFor(c.toOpenId), dir }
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
  await refreshRoomState()
  roomSocket.connect()
  await loadClaims()
}

/** 转积分后无条件拉最新全量净额，保证头像下数值不受 WS/版本对账时序影响。 */
async function refreshRoomState(): Promise<void> {
  if (!roomId.value) return
  try {
    const state = await getRoomState(roomId.value)
    card.currentRoom = state as unknown as import('@/stores/card').RoomState
    card.lastKnownVersion = state.stateVersion
  } catch {
    // request layer displays the error
  }
}

function onMemberSelect(m: { openId: string; nickName: string }): void {
  if (isArchived.value) return // 已结束，不可再记分
  targetMember.value = { ...m, avatarUrl: members.value.find((member) => member.openId === m.openId)?.avatarUrl }
  // 普通记分时不带反向预填
  reverseAmountCent.value = 0
  reverseNote.value = ''
  claimSheetVisible.value = true
}

async function onClaimSuccess(): Promise<void> {
  claimSheetVisible.value = false
  targetMember.value = null
  reverseAmountCent.value = 0
  reverseNote.value = ''
  await Promise.all([loadClaims(), refreshRoomState()])
}

async function onSettle(): Promise<void> {
  if (!roomId.value || isArchived.value || settling.value) return
  settling.value = true
  try {
    const res = await settle(roomId.value)
    card.settlement = {
      settlementId: res.settlementId,
      roomId: roomId.value,
      round: res.round,
      balances: res.balances,
      plan: res.plan,
      matrix: res.matrix,
      claimCount: claims.value.length,
      createdAt: new Date().toISOString()
    }
    if (card.currentRoom) card.currentRoom.status = 'archived'
    uni.navigateTo({ url: `/pages/settle/index?roomId=${roomId.value}` })
  } catch {
    // ApiError 已 toast
  } finally {
    settling.value = false
  }
}

async function openQr(): Promise<void> {
  if (!roomId.value || room.value?.ownerOpenId !== myOpenId.value) return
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

function onQrImageError(): void {
  qrImageUrl.value = ''
  qrFailed.value = true
}

function copyRoomCode(): void {
  if (!room.value?.code) return
  uni.setClipboardData({ data: room.value.code, success: () => uni.showToast({ title: '房号已复制', icon: 'none' }) })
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
  targetMember.value = { openId: c.fromOpenId, nickName: c.fromName, avatarUrl: payer.avatarUrl }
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
    <BaseNavbar :title="room?.title || '房间'" show-back />
    <view class="room-meta">
      <view class="room-code" @tap="copyRoomCode">{{ room?.code || '----' }} <text>▢</text></view>
      <text class="room-meta-info">第 {{ room?.round ?? 1 }} 局 · {{ members.length }} 人</text>
      <text :class="['room-status', isArchived ? 'ended' : '']">{{ isArchived ? '已结束' : '进行中' }}</text>
      <view class="room-meta-grow" />
      <view v-if="room?.ownerOpenId === myOpenId && !isArchived" class="qr-open" @tap="openQr">▦</view>
    </view>

    <scroll-view :class="['room-scroll', { 'room-scroll--active': !isArchived }]" scroll-y :show-scrollbar="false">
      <view class="room-scroll-content">
        <view class="ring-card card">
          <view class="card-cap"><text class="card-title">房间成员</text><text class="card-hint">点头像，向 TA 记一笔</text></view>
          <MemberRing v-if="members.length" :members="members" :my-open-id="myOpenId" :balances="balances" @select="onMemberSelect" />
          <view v-else class="room-empty">加载中…</view>
        </view>

        <view class="board-card card">
          <view class="card-cap"><text class="card-title">实时净额</text><text class="card-hint">本局</text></view>
          <BalanceBoard :members="members" :balances="balances" :my-open-id="myOpenId" />
        </view>

        <view class="claims-card card">
          <view class="card-cap"><text class="card-title">本局流水</text><text class="card-hint">{{ claimsLoading ? '加载中…' : `${claims.length} 笔` }}</text></view>
          <view v-if="claimLines.length === 0 && !claimsLoading" class="claims-empty">暂无流水</view>
          <view v-for="c in claimLines" :key="c.id" class="claim-row">
            <view class="claim-pair">
              <view :class="['claim-avatar-wrap', { 'claim-avatar-wrap--self': c.fromOpenId === myOpenId }]">
                <text v-if="c.fromOpenId === myOpenId" class="claim-me-tag">我</text>
                <image v-if="c.fromAvatar" class="claim-avatar-image" :src="c.fromAvatar" mode="aspectFill" />
                <view v-else class="claim-avatar-fallback">{{ c.fromName.slice(0, 1) }}</view>
              </view>
              <text class="claim-arrow">→</text>
              <view :class="['claim-avatar-wrap', { 'claim-avatar-wrap--self': c.toOpenId === myOpenId }]">
                <text v-if="c.toOpenId === myOpenId" class="claim-me-tag">我</text>
                <image v-if="c.toAvatar" class="claim-avatar-image" :src="c.toAvatar" mode="aspectFill" />
                <view v-else class="claim-avatar-fallback">{{ c.toName.slice(0, 1) }}</view>
              </view>
            </view>
            <view class="claim-copy"><text class="claim-line"><text class="bold">{{ c.fromName }}</text> 给 <text class="bold">{{ c.toName }}</text><text v-if="c.note"> · {{ c.note }}</text></text><text class="claim-time">{{ formatDateTime(c.createdAt) }}</text></view>
            <view class="claim-amount"><text>{{ formatScore(c.amountCent) }}</text><text v-if="c.dir === 'in' && c.status === 'active' && !isArchived" class="reverse-link" @tap="onReversal(c)">记反向流水</text></view>
          </view>
        </view>
        <view class="room-bottom-space" />
      </view>
    </scroll-view>

    <view v-if="!isArchived" class="room-action-bar">
      <view class="room-button room-button-primary" @tap="onSettle">✓　{{ settling ? '正在计算方案…' : '结算本局' }}</view>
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

    <BasePopup :visible="qrVisible" position="bottom" @close="qrVisible = false">
      <view class="qr-sheet">
        <view class="sheet-grab" />
        <view class="qr-heading">
          <text class="qr-title">邀请朋友进房</text>
          <text class="qr-subtitle">微信扫一扫，或输入房间号加入</text>
        </view>
        <view class="qr-preview">
          <image v-if="qrImageUrl" class="qr-image" :src="qrImageUrl" mode="aspectFit" @error="onQrImageError" />
          <view v-else :class="['qr-placeholder', { 'qr-placeholder--failed': qrFailed }]">
            <text class="qr-placeholder-icon">{{ qrFailed ? '!' : '▦' }}</text>
            <text class="qr-placeholder-label">{{ qrLoading ? '正在生成二维码…' : qrFailed ? '二维码暂不可用' : '准备生成二维码' }}</text>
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

.room-page { background:$color-bg-page; }
.room-page__header { margin-bottom:20rpx; }
.room-page__code { display:inline-flex; align-self:flex-start; padding:6rpx 16rpx; border-radius:14rpx; color:$color-primary; background:$color-primary-light; font-weight:700; letter-spacing:2rpx; }
.room-page__members,.room-page__balances,.room-page__claims { background:#fff; border-radius:32rpx; padding:28rpx 24rpx; margin-bottom:20rpx; box-shadow:0 4rpx 16rpx rgba(26,29,36,.04); }
.room-page__section-title { font-size:30rpx; margin-bottom:20rpx; }
.claim-item { background:#fff; border-radius:0; margin:0; padding:20rpx 0; border-top:1rpx solid #ebedf2; }
.room-page__settle-btn { min-height:92rpx; box-shadow:0 8rpx 20rpx rgba(43,109,232,.22); }
.room-page {height:100vh;min-height:100vh;box-sizing:border-box;display:flex;flex-direction:column;padding:0 32rpx 0;overflow:hidden;background:#f5f6f8;}
.room-meta {display:flex;align-items:center;gap:16rpx;padding:20rpx 8rpx 24rpx;flex:none;}
.room-code {display:flex;align-items:center;gap:10rpx;padding:8rpx 20rpx;border-radius:16rpx;background:#eaf1fe;color:#2b6de8;font-size:26rpx;font-weight:700;letter-spacing:2rpx;}
.room-meta-info {font-size:22rpx;color:#8a8f99;white-space:nowrap;}.room-status {padding:5rpx 14rpx;border-radius:12rpx;background:#e9f7f0;color:#2bb673;font-size:20rpx;white-space:nowrap;}.room-status:before {content:'';display:inline-block;width:10rpx;height:10rpx;margin-right:8rpx;border-radius:50%;background:#2bb673;}.room-status.ended {background:#f2f3f5;color:#52586a;}.room-status.ended:before {display:none;}.room-meta-grow {flex:1;}.qr-open {width:68rpx;height:68rpx;border-radius:20rpx;background:#fff;border:2rpx solid #ebedf2;display:flex;align-items:center;justify-content:center;color:#52586a;font-size:34rpx;}
.room-scroll {flex:1;min-height:0;height:0;}.room-scroll--active {margin-bottom:0;}.room-scroll-content {padding-bottom:20rpx;}.room-scroll--active .room-scroll-content {padding-bottom:calc(128rpx + env(safe-area-inset-bottom));}.ring-card,.board-card,.claims-card {overflow:hidden;margin-bottom:24rpx;border-radius:32rpx;background:#fff;box-shadow:0 4rpx 16rpx rgba(0,0,0,.04);}.card-cap {display:flex;align-items:center;justify-content:space-between;padding:24rpx 32rpx 10rpx;}.card-title {font-size:30rpx;font-weight:700;color:#1a1d24;}.card-hint {font-size:22rpx;color:#8a8f99;}.ring-card :deep(.member-ring) {gap:30rpx 0;padding:22rpx 18rpx 28rpx;}.room-empty,.claims-empty {padding:40rpx 0;text-align:center;font-size:24rpx;color:#8a8f99;}
.board-card :deep(.balance-board__row:last-child) {border-bottom:none;}.board-card :deep(.balance-board__name) {flex:1;max-width:none;font-size:28rpx;color:#1a1d24;}.board-card :deep(.balance-board__net) {font-size:32rpx;font-variant-numeric:tabular-nums;}
.claims-card {padding-bottom:8rpx;}.claim-row {display:flex;align-items:center;gap:18rpx;padding:22rpx 28rpx;border-top:1rpx solid #ebedf2;}.claim-pair {flex:none;display:flex;align-items:center;}.claim-avatar-wrap {position:relative;width:56rpx;height:56rpx;flex:none;}.claim-avatar-image,.claim-avatar-fallback {width:56rpx;height:56rpx;box-sizing:border-box;border:4rpx solid #fff;border-radius:50%;object-fit:cover;}.claim-avatar-wrap--self .claim-avatar-image,.claim-avatar-wrap--self .claim-avatar-fallback {border-color:#2b6de8;}.claim-me-tag {position:absolute;left:50%;top:-14rpx;z-index:2;transform:translateX(-50%);padding:2rpx 12rpx;border-radius:12rpx;background:#2b6de8;color:#fff;font-size:18rpx;font-weight:600;white-space:nowrap;}.claim-arrow {margin:0 8rpx;color:#2b6de8;font-size:24rpx;}.claim-avatar-fallback {display:flex;align-items:center;justify-content:center;background:#eaf1fe;color:#2b6de8;font-size:20rpx;}.claim-copy {flex:1;min-width:0;}.claim-line {display:block;font-size:26rpx;line-height:1.4;color:#1a1d24;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.claim-line .bold {font-weight:600;}.claim-time {display:block;margin-top:4rpx;font-size:22rpx;color:#8a8f99;}.claim-amount {flex:none;text-align:right;font-size:30rpx;font-weight:700;color:#1a1d24;font-variant-numeric:tabular-nums;}.claim-amount .small-text {font-size:20rpx;font-weight:400;color:#8a8f99;}.reverse-link {display:block;margin-top:6rpx;font-size:18rpx;font-weight:400;color:#2b6de8;}.room-bottom-space {height:20rpx;}
.room-action-bar {position:fixed;left:0;right:0;bottom:0;z-index:10;padding:16rpx 32rpx calc(16rpx + env(safe-area-inset-bottom));background:transparent;}.room-button {height:96rpx;border-radius:999rpx;display:flex;align-items:center;justify-content:center;font-size:28rpx;font-weight:600;}.room-button-primary {width:100%;background:#2b6de8;color:#fff;box-shadow:0 8rpx 18rpx rgba(25,75,170,.20),0 16rpx 36rpx rgba(43,109,232,.32);}
:deep(.base-popup__panel) {padding:0;border-radius:40rpx 40rpx 0 0;}
.qr-sheet {width:100%;box-sizing:border-box;padding:24rpx 32rpx calc(24rpx + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:20rpx;}
.sheet-grab {align-self:center;width:72rpx;height:8rpx;border-radius:8rpx;background:#d9dce2;margin-bottom:4rpx;}
.qr-heading {width:100%;display:flex;flex-direction:column;align-items:center;}
.qr-title {font-size:38rpx;line-height:1.35;font-weight:800;color:#1a1d24;}
.qr-subtitle {margin-top:8rpx;font-size:24rpx;color:#8a8f99;}
.qr-preview {width:360rpx;height:360rpx;box-sizing:border-box;padding:16rpx;border:1rpx solid #edf0f5;border-radius:32rpx;background:#fff;box-shadow:0 12rpx 32rpx rgba(26,29,36,.07);}
.qr-image {width:100%;height:100%;border-radius:20rpx;}
.qr-placeholder {width:100%;height:100%;border-radius:20rpx;background:linear-gradient(145deg,#f5f8ff,#f8f9fb);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#2b6de8;}
.qr-placeholder--failed {background:#fff7f5;color:#e16b57;}
.qr-placeholder-icon {width:116rpx;height:116rpx;border:4rpx dashed currentColor;border-radius:28rpx;display:flex;align-items:center;justify-content:center;font-size:76rpx;font-weight:500;line-height:1;}
.qr-placeholder-label {margin-top:18rpx;font-size:22rpx;color:#8a8f99;}
.qr-code-panel {width:100%;box-sizing:border-box;padding:20rpx 24rpx;border-radius:24rpx;background:#f6f8fc;display:flex;align-items:center;justify-content:space-between;}
.qr-code-copy {display:flex;flex-direction:column;gap:4rpx;}
.qr-code-label {font-size:20rpx;color:#8a8f99;}
.qr-code-large {color:#2b6de8;font-size:40rpx;font-weight:800;letter-spacing:12rpx;line-height:1.2;}
.qr-copy-button {padding:12rpx 22rpx;border-radius:999rpx;background:#eaf1fe;color:#2b6de8;font-size:22rpx;font-weight:600;}
.qr-tip {text-align:center;font-size:22rpx;line-height:1.5;color:#8a8f99;}
.qr-actions {width:100%;display:flex;gap:20rpx;}
.qr-refresh,.qr-done {flex:1;height:92rpx;border-radius:24rpx;display:flex;align-items:center;justify-content:center;font-size:28rpx;font-weight:600;}
.qr-refresh {background:#f2f3f5;color:#52586a;}
.qr-done {background:#2b6de8;color:#fff;box-shadow:0 10rpx 24rpx rgba(43,109,232,.22);}
</style>
