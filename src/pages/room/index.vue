<script setup lang="ts">
/**
 * 房间主界面：成员头像环 + 可选底池 + 本局流水 + 结算按钮（房主）
 * useRoomSocket 驱动 card.currentRoom / balances，claim.created 自动刷新
 */
import { ref } from 'vue'
import { onShareAppMessage, onShow } from '@dcloudio/uni-app'
import { useNavbarPageStyle } from '@/composables/useNavbarPageStyle'
import { useRoomSocket } from '@/composables/useRoomSocket'
import MemberRing from '@/components/card/MemberRing/index.vue'
import ClaimSheet from '@/components/card/ClaimSheet/index.vue'
import ProfileEditSheet from '@/components/card/ProfileEditSheet/index.vue'
import RoomSettingsSheet from '@/components/card/RoomSettingsSheet/index.vue'
import BaseToast from '@/components/base/BaseToast/index.vue'
import BasePopup from '@/components/base/BasePopup/index.vue'
import { formatDateTime, formatScore } from '@/utils/format'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import LoadingRing from '@/components/base/LoadingRing/index.vue'
import ClaimFilterSelect from '@/components/card/ClaimFilterSelect/index.vue'
import PotChips3D from '@/components/card/PotChips3D/index.vue'

import { useRoomSession } from '@/pages/room/useRoomSession'
import { useRoomLifecycle } from '@/pages/room/useRoomLifecycle'
import { useRoomClaims } from '@/pages/room/useRoomClaims'
import { useRoomPot } from '@/pages/room/useRoomPot'
import { useRoomSettlement } from '@/pages/room/useRoomSettlement'
import { useRoomInvite } from '@/pages/room/useRoomInvite'
import { shareContent } from '@/constants/share'

const rootStyle = useNavbarPageStyle()
const session = useRoomSession()
const {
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
  isFakeMember,
  navigateToSettlement,
  refreshRoomState,
} = session

const profileEditVisible = ref(false)
function onProfileSaved(): void {
  profileEditVisible.value = false
}

const roomSocket = useRoomSocket(roomId, {
  autoConnect: false,
  onClaimCreated: () => {
    void loadClaims()
  },
  onRoundSettled: () => {
    // 请求中的房主由 REST 完成跳转；其余在线成员共用同一入口。
    if (settling.value || !session.lifetime.visible) return
    navigateToSettlement(true)
  },
})

const {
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
} = useRoomPot(session, () => Promise.all([refreshRoomState(), loadClaims()]))

const ledger = useRoomClaims(session, roomSocket.notifyTransfer)
const {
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
} = ledger

const {
  isOwner,
  settling,
  settlementPhase,
  settlementPrompt,
  conversionPromptVisible,
  needsConversion,
  onSettle,
  confirmPotRefund,
  openConversionSettings,
  settleWithoutConversion,
} = useRoomSettlement(session, claims)

const {
  qrVisible,
  qrImageUrl,
  qrLoading,
  qrFailed,
  openQr,
  refreshQr,
  onQrImageError,
  copyRoomCode,
} = useRoomInvite(session)
const { potSceneActive } = useRoomLifecycle(session, ledger, roomSocket)

// 右上角胶囊（三个点）"转发给好友"：卡片携带房号（invCode），收件人落到首页自动进房。
// 朋友圈分享只能带当前页（房间页），房间页 onLoad 不认 invCode，故只开放好友转发。
onShareAppMessage(() => ({
  ...shareContent,
  path: `/pages/home/index${room.value?.code ? `?invCode=${room.value.code}` : ''}`,
}))

onShow(() => {
  uni.showShareMenu({ menus: ['shareAppMessage'] })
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
        <view class="detail-card ring-card">
          <view class="detail-card-head"
            ><text>房间成员</text
            ><text class="detail-card-meta">{{
              roomMode === 'lan' ? '点自己改资料，点别人记分' : '点头像，向 TA 记一笔'
            }}</text></view
          >
          <view class="detail-card-divider" />
          <MemberRing
            v-if="members.length"
            :members="members"
            :my-open-id="myOpenId"
            :balances="balances"
            @select="onMemberSelect"
            @edit="profileEditVisible = true"
          />
          <view v-else class="detail-empty-inline">加载中…</view>
        </view>

        <view v-if="room?.potEnabled" class="detail-card pot-card">
          <view class="detail-card-head">
            <text>本把奖池</text>
            <text class="detail-card-meta">{{
              room.currentPot
                ? `第 ${room.currentPot.handNo} 把 · 进行中`
                : room.lastPot
                  ? `第 ${room.lastPot.handNo} 把已领取`
                  : '底池已开启'
            }}</text>
          </view>
          <view class="detail-card-divider" />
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

        <view class="detail-card detail-card--claims">
          <view class="detail-card-head"
            ><text>本局流水</text
            ><text class="detail-card-meta">{{
              claimsLoading ? '加载中…' : `${claimLines.length} 笔记录`
            }}</text></view
          >
          <view class="detail-card-divider" />
          <view class="detail-card-filter">
            <ClaimFilterSelect
              flush
              :filter="claimFilter"
              :members="members"
              :my-open-id="myOpenId"
              @change="claimFilter = $event"
            />
          </view>
          <view v-if="claimLines.length === 0 && !claimsLoading" class="detail-empty-inline"
            >暂无流水</view
          >
          <view
            v-for="c in claimLines"
            :key="c.id"
            :class="['history-claim', { 'claim-row--withdrawn': c.status === 'reversed' }]"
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

    <view
      v-if="isOwner && (!isArchived || settling || settlementPhase !== 'idle')"
      class="room-action-bar"
    >
      <view
        :class="[
          'room-button',
          'room-button-primary',
          'room-button--settle',
          `room-button--${settlementPhase}`,
        ]"
        @tap="settlementPhase === 'idle' && !isArchived ? onSettle() : undefined"
      >
        <view class="room-button__label"
          ><BaseIcon name="check" tone="white" />　{{ settling ? '结算中…' : '结算本局' }}</view
        >
        <LoadingRing v-if="settlementPhase === 'loading'" />
        <view v-if="settlementPhase === 'success'" class="room-button__success"
          ><BaseIcon name="check" tone="white"
        /></view>
      </view>
    </view>
    <view v-else-if="isArchived" class="room-action-bar">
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
              : '用小程序首页扫码，或输入房间号加入'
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
            <LoadingRing v-if="!qrFailed" :size="96" />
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
          <view class="qr-refresh" @tap="refreshQr">{{
            qrFailed ? '重新生成' : '刷新二维码'
          }}</view>
          <view class="qr-done" @tap="qrVisible = false">完成</view>
        </view>
      </view>
    </BasePopup>
  </view>
</template>

<style lang="scss" scoped>
@import '@/styles/detail-card.scss';

.room-page {
  min-height: 100vh;
  padding: $page-gutter;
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
  @include card-title;
  display: block;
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
  margin-bottom: $space-2-half;
}
.room-page__code {
  display: inline-flex;
  align-self: flex-start;
  padding: 6rpx $space-2;
  border-radius: $radius-badge;
  color: $color-primary;
  background: $color-primary-light;
  font-weight: $font-weight-bold;
  letter-spacing: 2rpx;
}
.room-page__members,
.room-page__balances,
.room-page__claims {
  background: $color-bg-card;
  border-radius: $radius-card;
  padding: $space-3-half $space-3;
  margin-bottom: $space-2-half;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
}
.room-page__section-title {
  @include card-title;
  margin-bottom: $space-2-half;
}
.claim-item {
  background: $color-bg-card;
  border-radius: 0;
  margin: 0;
  padding: $space-2-half 0;
  border-top: 1rpx solid $color-border;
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
  padding: 0 $page-gutter 0;
  overflow: hidden;
  background: $color-bg-page;
}
.room-meta {
  display: flex;
  align-items: center;
  gap: $space-2;
  padding: $space-2-half $space-1 $space-3;
  flex: none;
}
.room-code {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: $space-1 $space-2-half;
  border-radius: $radius-md;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-sm;
  font-weight: $font-weight-bold;
  letter-spacing: 2rpx;
}
.room-meta-info {
  font-size: $font-xs;
  color: $color-text-3;
  white-space: nowrap;
}
.room-status {
  padding: 5rpx 14rpx;
  border-radius: $radius-badge;
  background: $color-agree-light;
  color: $color-agree;
  font-size: $font-tiny;
  white-space: nowrap;
}
.room-status:before {
  content: '';
  display: inline-block;
  width: 10rpx;
  height: 10rpx;
  margin-right: $space-1;
  border-radius: 50%;
  background: $color-agree;
}
.room-status.ended {
  background: $color-fill;
  color: $color-text-2;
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
  border-radius: $radius-panel;
  background: $color-bg-card;
  border: 2rpx solid $color-border;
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
  padding-bottom: $space-2-half;
}
.room-scroll--active .room-scroll-content {
  padding-bottom: calc(128rpx + env(safe-area-inset-bottom));
}
.detail-card {
  @include card;
}
.ring-card {
  margin-top: 0;
}
.pot-card {
  background: linear-gradient(145deg, $color-bg-card, #f8faf9);
}
.pot-card__summary {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin: $space-2-half 0;
}
.pot-card__label {
  display: block;
  color: $color-text-3;
  font-size: $font-xs;
}
.pot-card__total {
  @include score-display;
  display: block;
  color: #173b2d;
  font-size: 56rpx;
  line-height: 1.15;
}
.pot-card__unit {
  margin-left: $space-1;
  color: $color-text-2;
  font-size: $font-sm;
  font-weight: $font-weight-medium;
}
.pot-card__stake {
  color: $color-text-3;
  text-align: right;
  font-size: $font-xs;
  line-height: 1.6;
}
.pot-card__stake-value {
  @include score-number;
  display: block;
  color: $color-text-1;
  font-size: $font-sm;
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
  font-size: $font-tiny;
  letter-spacing: 3rpx;
}
.pot-card__last {
  display: flex;
  align-items: center;
  gap: $space-2;
  padding: 22rpx $space-half 0;
  color: $color-text-2;
  font-size: $font-caption;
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
  background: $color-primary-light;
  color: $color-primary;
}
.pot-card__last-copy {
  flex: 1;
  min-width: 0;
  overflow-wrap: break-word;
}
.pot-card__last-name {
  color: $color-text-1;
  font-weight: $font-weight-bold;
}
.pot-button {
  height: 88rpx;
  margin-top: 22rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: $radius-round;
  background: $color-primary;
  color: $color-text-inverse;
  font-size: 29rpx;
  font-weight: $font-weight-bold;
  box-shadow: 0 10rpx 22rpx rgba(43, 109, 232, 0.22);
}
.pot-button--busy {
  opacity: 0.55;
}
.pot-card__tip {
  display: block;
  margin-top: 14rpx;
  text-align: center;
  color: $color-text-3;
  font-size: $font-tiny;
  line-height: 1.5;
}

.pot-confirm__title,
.conversion-prompt__title {
  @include popup-title;
  display: block;
  margin-bottom: $space-4;
  text-align: center;
}
.pot-confirm__description,
.conversion-prompt__copy {
  display: block;
  color: $color-text-2;
  text-align: left;
  font-size: $font-sm;
  line-height: 1.6;
}
.pot-confirm__description {
  margin-bottom: $popup-gap;
}
.pot-confirm__label {
  display: block;
  margin-bottom: 10rpx;
  color: $color-text-3;
  font-size: $font-xs;
}
.pot-confirm__winner {
  padding: 22rpx $space-3;
  border-radius: $radius-panel;
  background: $color-fill;
  color: $color-text-1;
  font-size: $font-body;
}
.pot-confirm__actions {
  display: flex;
  gap: $space-2;
  margin-top: $popup-gap;
}
.pot-confirm__cancel,
.pot-confirm__submit {
  @include popup-action;
  flex: 1;
  min-width: 0;
}
.pot-confirm__cancel {
  color: $color-text-2;
  background: $color-fill;
}
.pot-confirm__submit {
  color: $color-text-inverse;
  background: $color-primary;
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
  background: $color-agree-light;
  color: #20875b;
  font-size: $font-caption;
  font-weight: $font-weight-bold;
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
  border: 4rpx solid $color-bg-card;
  border-radius: 50%;
  object-fit: cover;
}
.claim-avatar-wrap--self .claim-avatar-image,
.claim-avatar-wrap--self .claim-avatar-fallback {
  border-color: $color-primary;
}
.claim-me-tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx $space-1-half;
  border-radius: $radius-badge;
  background: $color-primary;
  color: $color-text-inverse;
  font-size: $font-micro;
  font-weight: $font-weight-semibold;
  white-space: nowrap;
}
.claim-arrow {
  margin: 0 $space-1;
  color: $color-primary;
  font-size: $font-caption;
}
.claim-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-tiny;
}
.claim-copy {
  flex: 1;
  min-width: 0;
}
.claim-line {
  display: block;
  font-size: $font-sm;
  line-height: 1.4;
  color: $color-text-1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.claim-line .bold {
  font-weight: $font-weight-semibold;
}
.claim-time {
  display: block;
  margin-top: $space-half;
  font-size: $font-xs;
  color: $color-text-3;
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
  font-size: $font-base;
  font-weight: $font-weight-bold;
  color: $color-text-1;
  font-variant-numeric: tabular-nums;
}
.claim-amount--withdrawn {
  text-decoration: line-through;
}
.withdrawn-label {
  display: block;
  margin-top: $space-half;
  font-size: $font-micro;
  font-weight: $font-weight-normal;
  color: $color-text-3;
}
.withdraw-button {
  margin-top: 6rpx;
  padding: 6rpx 14rpx;
  border-radius: $radius-round;
  background: $color-danger;
  color: $color-text-inverse;
  font-size: 19rpx;
  font-weight: $font-weight-semibold;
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
  padding: $space-2 $page-gutter calc($space-2 + env(safe-area-inset-bottom));
  background: transparent;
}
.room-button {
  height: 96rpx;
  border-radius: $radius-round;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-body;
  font-weight: $font-weight-semibold;
}
.room-button-primary {
  width: 100%;
  background: $color-primary;
  color: $color-text-inverse;
  box-shadow:
    0 8rpx 18rpx rgba(25, 75, 170, 0.2),
    0 16rpx 36rpx rgba(43, 109, 232, 0.32);
}
.room-button--settle {
  margin: 0 auto;
  overflow: hidden;
  box-sizing: border-box;
  transition:
    width 300ms ease,
    background-color 240ms ease,
    box-shadow 240ms ease;
}
.room-button--loading,
.room-button--success {
  width: 96rpx;
}
.room-button--loading {
  box-shadow: 0 8rpx 24rpx rgba(43, 109, 232, 0.36);
}
.room-button--success {
  background-color: $color-agree;
  box-shadow: 0 8rpx 24rpx rgba(43, 182, 115, 0.38);
}
.room-button__label {
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  opacity: 1;
  transition: opacity 160ms ease;
}
.room-button--fading .room-button__label,
.room-button--loading .room-button__label,
.room-button--success .room-button__label {
  opacity: 0;
  position: absolute;
  pointer-events: none;
}
.room-button__success {
  display: flex;
  align-items: center;
  justify-content: center;
}
.refund-rate {
  display: flex;
  justify-content: space-between;
  margin-top: $space-2-half;
  color: $color-text-2;
  font-size: $font-sm;
}
.refund-rate__edit {
  color: $color-primary;
}
.conversion-prompt {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
}
.conversion-prompt__copy {
  word-break: break-all;
}
.conversion-prompt__actions {
  display: flex;
  gap: $space-2;
  width: 100%;
  box-sizing: border-box;
  margin-top: $popup-gap;
}
.conversion-prompt__cancel,
.conversion-prompt__confirm {
  @include popup-action;
  flex: 1;
  min-width: 0;
}
.conversion-prompt__cancel {
  background: $color-bg-card;
  border: 2rpx solid $color-primary;
  color: $color-primary;
}
.conversion-prompt__confirm {
  background: $color-primary;
  color: $color-text-inverse;
}
.claim-avatar-wrap--fake .claim-avatar-image,
.claim-avatar-wrap--fake .claim-avatar-fallback {
  border-color: $color-danger;
}
.claim-me-tag--fake {
  padding-left: $space-2-half;
  padding-right: $space-2-half;
  background: $color-danger;
}
.qr-sheet {
  width: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $popup-gap;
}
.sheet-grab {
  @include popup-grip;
}
.qr-heading {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.qr-title {
  @include popup-title;
}
.qr-subtitle {
  margin-top: $space-1;
  font-size: $font-caption;
  color: $color-text-3;
}
.qr-preview {
  width: 360rpx;
  height: 360rpx;
  box-sizing: border-box;
  padding: $space-2;
  border: 1rpx solid #edf0f5;
  border-radius: $radius-card;
  background: $color-bg-card;
  box-shadow: 0 12rpx 32rpx rgba(26, 29, 36, 0.07);
}
.qr-image {
  width: 100%;
  height: 100%;
  border-radius: $radius-panel;
}
.qr-placeholder {
  width: 100%;
  height: 100%;
  border-radius: $radius-panel;
  background: linear-gradient(145deg, #f5f8ff, #f8f9fb);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: $color-primary;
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
  font-weight: $font-weight-medium;
  line-height: 1;
}
.qr-placeholder-label {
  margin-top: 18rpx;
  font-size: $font-xs;
  color: $color-text-3;
}
.qr-code-panel {
  width: 100%;
  box-sizing: border-box;
  padding: $space-2-half $space-3;
  border-radius: $radius-lg;
  background: #f6f8fc;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.qr-code-copy {
  display: flex;
  flex-direction: column;
  gap: $space-half;
}
.qr-code-label {
  font-size: $font-tiny;
  color: $color-text-3;
}
.qr-code-large {
  color: $color-primary;
  font-size: $font-lg;
  font-weight: 800;
  letter-spacing: 12rpx;
  line-height: 1.2;
}
.qr-copy-button {
  padding: $space-1-half 22rpx;
  border-radius: $radius-round;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-xs;
  font-weight: $font-weight-semibold;
}
.qr-tip {
  text-align: center;
  font-size: $font-xs;
  line-height: 1.5;
  color: $color-text-3;
}
.qr-actions {
  width: 100%;
  display: flex;
  gap: $space-2;
}
.qr-refresh,
.qr-done {
  @include popup-action;
  flex: 1;
  min-width: 0;
}
.qr-refresh {
  background: $color-fill;
  color: $color-text-2;
}
.qr-done {
  background: $color-primary;
  color: $color-text-inverse;
  box-shadow: 0 10rpx 24rpx rgba(43, 109, 232, 0.22);
}
</style>
