<script setup lang="ts">
/**
 * 首页（tab）：开房间 / 加入房间 / 我的房间列表
 */
import { LIGHT } from '@/styles/theme'
import { onShow, onLoad, onShareAppMessage, onShareTimeline } from '@dcloudio/uni-app'
import { ref, onBeforeUnmount } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { formatScore } from '@/utils/format'
import { useNavbarPageStyle } from '@/composables/useNavbarPageStyle'
import { isDebugEnvironment } from '@/utils/runtimeEnvironment'
import { shareContent } from '@/constants/share'
import { cardFaceAt } from '@/constants/playingCard'
import { useActiveRooms } from '@/pages/home/useActiveRooms'
import { useJoinModal } from '@/pages/home/useJoinModal'
import { useRoomEntry } from '@/pages/home/useRoomEntry'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'

const rootStyle = useNavbarPageStyle()
const tabbar = useTabBarStore()
const rooms = useActiveRooms()
const { displayRooms, activeRoomCount, refreshing, loadMyRooms, refreshRooms } = rooms
const modal = useJoinModal()
const {
  codeInput,
  joinVisible,
  joinInputFocused,
  joinOverlayStyle,
  openJoinModal,
  closeJoinModal,
} = modal
const { busy, onCreateRoom, onJoinByCode, onScan, handleShareEntry, openRoomCard } = useRoomEntry(
  rooms,
  modal,
)

const debugTapCount = ref(0)
let debugTapTimer: ReturnType<typeof setTimeout> | undefined

function onHeroTitleTap(): void {
  if (!isDebugEnvironment()) return

  debugTapCount.value += 1
  if (debugTapTimer) clearTimeout(debugTapTimer)
  debugTapTimer = setTimeout(() => {
    debugTapCount.value = 0
  }, 800)

  if (debugTapCount.value >= 5) {
    clearTimeout(debugTapTimer)
    debugTapTimer = undefined
    debugTapCount.value = 0
    uni.navigateTo({ url: '/pages/debugger/index' })
  }
}

function scoreLabel(netCent: number): string {
  return formatScore(netCent)
}

onBeforeUnmount(() => {
  if (debugTapTimer) clearTimeout(debugTapTimer)
})

onLoad((query) => {
  void handleShareEntry(query as Record<string, string | undefined>)
})

// 即使从房间邀请进入，分享首页时也不携带入房参数。
onShareAppMessage(() => ({
  ...shareContent,
  path: '/pages/home/index',
}))

onShareTimeline(() => ({
  ...shareContent,
  query: '',
}))

onShow(async () => {
  tabbar.go('home')
  loadMyRooms()
})
</script>

<template>
  <view class="home-page" :style="rootStyle">
    <BaseNavbar title="打牌记账" />

    <scroll-view
      class="home-scroll"
      scroll-y
      :show-scrollbar="false"
      refresher-enabled
      :refresher-triggered="refreshing"
      @refresherrefresh="refreshRooms"
    >
      <view class="home-content">
        <view class="home-fixed">
          <view class="hero">
            <view class="hero-copy">
              <text class="hero-title" @tap="onHeroTitleTap">开一桌，</text>
              <text class="hero-title"><text class="hero-mark">每一分都算清</text>。</text>
              <text class="hero-sub">进房间，点头像记分</text>
              <text class="hero-sub">散场一键算清谁给谁</text>
            </view>
            <view class="hero-art">
              <image
                class="hero-illustration"
                src="https://img.cdn1.vip/i/6b14cb07d28f5_1796524807.webp"
                mode="aspectFit"
              />
              <!-- <view class="hero-net"><text>我的净额</text><text class="hero-net-value">{{ scoreLabel(activeRooms[0]?.myNetCent ?? 0) }}</text></view> -->
              <view class="hero-live"><text>进入房间后与牌友实时记分</text></view>
            </view>
          </view>

          <view class="create-room" @tap="onCreateRoom">
            <view class="create-plus"><BaseIcon name="plus" tone="primary" /></view>
            <view class="create-copy"
              ><text class="create-title">{{ busy ? '创建中…' : '开房间' }}</text
              ><text class="create-sub">生成 4 位房号，发给朋友</text></view
            >
            <view class="create-arrow"><BaseIcon name="arrow-right" tone="white" /></view>
          </view>

          <view class="join-room card">
            <view class="join-icon"><BaseIcon name="room" tone="primary" /></view>
            <view class="join-label"
              ><text class="join-title">加入房间</text
              ><text class="join-sub-input">输入 4 位房号</text></view
            >
            <view class="scan-button" @tap="onScan"><BaseIcon name="scan" /></view>
            <view class="join-button" @tap="openJoinModal"
              ><text>进房</text><BaseIcon name="arrow-right" tone="white"
            /></view>
          </view>
        </view>

        <view class="home-rooms">
          <view class="section-head"
            ><text>进行中的房间</text
            ><text class="room-count"
              >共 <text class="bold">{{ activeRoomCount }}</text> 个</text
            ></view
          >
          <view class="home-room-list">
            <view v-if="displayRooms.length === 0" class="room-empty card"
              ><text>还没有房间，开一局吧</text></view
            >
            <open-container
              v-for="(r, i) in displayRooms"
              :key="r.roomId"
              class="room-open-container"
              :closed-color="LIGHT['bg-card']"
              :closed-elevation="2"
              :closed-border-radius="24"
              :open-color="LIGHT['bg-page']"
              :open-elevation="0"
              :open-border-radius="0"
              transition-type="fade"
              :transition-duration="300"
              @tap="openRoomCard(r)"
            >
              <view class="room-card card">
                <view class="playing-card" :class="cardFaceAt(i).red ? 'red' : ''"
                  ><text>{{ cardFaceAt(i).rank }}</text
                  ><text>{{ cardFaceAt(i).suit }}</text
                  ><text class="bold">{{ cardFaceAt(i).suit }}</text></view
                >
                <view class="room-main"
                  ><view class="room-title-line"
                    ><text class="room-title">{{ r.title }}</text
                    ><text v-if="r.mode === 'lan'" class="badge live">局域网</text
                    ><text :class="['badge', r.status === 'active' ? 'live' : 'done']">{{
                      r.status === 'active' ? '进行中' : '已结算'
                    }}</text></view
                  ><view class="room-meta"
                    ><text
                      >{{ r.code }}{{ r.status === 'active' ? '' : ` · 共 ${r.round} 局` }}</text
                    ><view class="room-members-stack"
                      ><template v-for="member in r.members || []" :key="member.openId">
                        <image v-if="member.avatarUrl" :src="member.avatarUrl" mode="aspectFill" />
                        <view v-else class="room-member-fallback">{{
                          (member.nickName || '?').slice(0, 1)
                        }}</view></template
                      ></view
                    ></view
                  ></view
                >
                <view class="room-score"
                  ><text
                    :class="[
                      'room-net',
                      r.myNetCent > 0 ? 'pos' : r.myNetCent < 0 ? 'neg' : 'zero',
                    ]"
                    >{{ scoreLabel(r.myNetCent) }}</text
                  ><text class="room-score-cap">{{
                    r.status === 'active' ? '我的净额' : '已结清'
                  }}</text></view
                ><BaseIcon class="chevron" name="chevron-right" tone="muted" />
              </view>
            </open-container>
          </view>
        </view>
        <view class="home-foot">ⓘ　仅作记账 · 不涉及真实资金</view>
        <view class="home-tabbar-space" />
      </view>
    </scroll-view>

    <!-- 悬浮底部导航，沿用现有组件 -->
    <BaseTabBar active="home" />
    <view
      v-if="joinVisible"
      class="join-overlay"
      :style="joinOverlayStyle"
      @tap.self="closeJoinModal"
    >
      <view class="join-sheet" @tap.stop
        ><view class="join-grabber" /><view class="join-sheet-close" @tap.stop="closeJoinModal"
          >×</view
        ><text class="join-sheet-title">加入房间</text
        ><text class="join-sheet-desc">输入朋友分享的 4 位房间号</text
        ><view class="join-digits"
          ><view
            v-for="i in 4"
            :key="i"
            :class="['join-digit', { active: codeInput.length === i - 1 && joinInputFocused }]"
            ><text>{{ codeInput[i - 1] || '' }}</text></view
          ><input
            v-model="codeInput"
            class="join-hidden-input"
            type="number"
            maxlength="4"
            :adjust-position="false"
            :focus="joinInputFocused"
            @focus="joinInputFocused = true"
            @input="joinInputFocused = true" /></view
        ><text class="join-sheet-hint">房间号由 4 位数字组成</text
        ><view
          :class="['join-submit', { disabled: codeInput.length !== 4 }]"
          @tap.stop="onJoinByCode"
          >加入房间　→</view
        ></view
      >
    </view>
  </view>
</template>

<style lang="scss" scoped>
.home-page {
  min-height: 100vh;
  padding: $space-4;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
}

.home-page__cta {
  margin-bottom: $card-gap;
}

.home-page__cta-card {
  @include panel;
  padding: $space-4;
}

.home-page__cta-card--primary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: $grad-hero;
  box-shadow: $shadow-soft;
  border-radius: $radius-card;
}

.home-page__cta-hero {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.home-page__cta-title {
  font-size: $font-hero;
  font-weight: 800;
  color: $color-text-inverse;
  letter-spacing: 1rpx;
}

.home-page__cta-desc {
  font-size: $font-sm;
  color: rgba(255, 255, 255, 0.9);
}

.home-page__cta-emoji {
  font-size: 108rpx;
  line-height: 1;
  filter: drop-shadow(0 8rpx 14rpx rgba(0, 0, 0, 0.18));
}

.home-page__entry,
.home-page__rooms,
.home-page__settings {
  @include panel;
  padding: $space-4;
  margin-bottom: $card-gap;
}

.home-page__entry-title,
.home-page__rooms-title {
  display: block;
  font-size: $font-lg;
  font-weight: 800;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.home-page__entry-row {
  display: flex;
  align-items: center;
  gap: $space-3;
}

.home-page__entry-row--sub {
  margin-top: $space-3;
  justify-content: space-between;
}

.home-page__code-input {
  flex: 1;
  padding: $space-3;
  background-color: $color-fill-light;
  border-radius: $radius-panel;
  font-size: $font-md;
  letter-spacing: 8rpx;
  text-align: center;
}

.home-page__entry-btn {
  @include capsule;
  background: $grad-blue;
  box-shadow: $shadow-soft;
  padding: $space-2 $space-4;
  display: flex;
  align-items: center;
  justify-content: center;
}

.home-page__entry-btn--ghost {
  background-color: transparent;
  border: 2rpx solid $color-primary;
}

.home-page__entry-btn-text {
  font-size: $font-sm;
  font-weight: $font-weight-medium;
  color: $color-text-inverse;
}

.home-page__entry-btn--ghost .home-page__entry-btn-text {
  color: $color-primary;
}

.home-page__entry-hint {
  font-size: $font-xs;
  color: $color-text-3;
}

.home-room-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3;
  margin-bottom: $space-2;
  background-color: $color-fill-light;
  border-radius: $radius-panel;
}

.home-room-cell:last-child {
  margin-bottom: 0;
}

.home-room-cell__left {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.home-room-cell__title {
  @include card-title;
}

.home-room-cell__sub {
  font-size: $font-xs;
  color: $color-text-3;
}

.home-room-cell__status {
  @include chip($color-fill, $color-text-2);
}

.home-room-cell__status.on {
  @include chip($color-agree-light, $color-agree);
}

.home-room-cell__status.off {
  @include chip($color-fill-deep, $color-text-3);
}

.home-page__empty {
  padding: $space-4 0;
}

.home-page__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.home-page__settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.home-page__settings-text {
  font-size: $font-base;
  color: $color-text-1;
}

.home-page__settings-arrow {
  font-size: $font-lg;
  color: $color-text-3;
}

.home-page__tabbar-space {
  height: calc(#{$tabbar-height} + #{$tabbar-bottom-gap});
}

.home-page {
  background: $color-bg-page;
}
.home-page__hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-1 $space-half $space-3;
}
.home-page__hero-copy {
  flex: 1;
  min-width: 0;
  padding-right: $space-1;
}
.home-page__hero-title {
  display: block;
  font-size: 42rpx;
  line-height: 1.35;
  font-weight: 800;
  color: $color-text-1;
}
.home-page__hero-mark {
  color: $color-primary;
}
.home-page__hero-sub {
  display: block;
  margin-top: 14rpx;
  font-size: $font-xs;
  line-height: 1.6;
  color: $color-text-2;
}
.home-page__hero-art {
  flex: none;
  width: 240rpx;
  height: 240rpx;
  border-radius: 50%;
  background: $color-bg-card;
  box-shadow: 0 12rpx 36rpx rgba(43, 109, 232, 0.14);
}
.home-page__cta {
  margin-bottom: $space-2-half;
}
.home-page__cta-card--primary {
  min-height: 176rpx;
  padding: 0 $space-4;
  background: $grad-brand;
  border-radius: $radius-card;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.24);
}
.home-page__cta-title {
  font-size: $font-lg;
}
.home-page__cta-emoji {
  font-size: 82rpx;
}
.home-page__entry,
.home-page__rooms,
.home-page__settings {
  border-radius: $radius-card;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  margin-bottom: $space-2-half;
  padding: $space-3-half;
}
.home-page__entry-title,
.home-page__rooms-title {
  font-size: $font-action;
  font-weight: $font-weight-bold;
  margin-bottom: $space-2-half;
}
.home-page__entry-btn {
  background: $color-primary;
  box-shadow: none;
  min-height: 72rpx;
}
.home-page__entry-btn--ghost {
  background: $color-bg-card;
  border: 2rpx solid $color-border;
}
.home-page__entry-btn--ghost .home-page__entry-btn-text {
  color: $color-text-2;
}
.home-room-cell {
  background: $color-bg-card;
  border: 1rpx solid $color-border;
  border-radius: $radius-lg;
}

.home-scroll {
  flex: 1;
  height: 0;
  min-height: calc(100vh - 176rpx);
}
.home-content {
  padding: 0 $page-gutter $space-3;
}
.hero {
  position: relative;
  min-height: 300rpx;
  display: block;
  padding: $space-2 $space-1 $space-3;
}
.hero-copy {
  position: relative;
  z-index: 2;
  width: 100%;
  box-sizing: border-box;
  padding-right: 0;
}
.hero-title {
  display: block;
  font-size: 50rpx;
  line-height: 1.34;
  font-weight: 800;
  letter-spacing: 1rpx;
  color: $color-text-1;
}
.hero-mark {
  background: linear-gradient(to top, rgba(43, 109, 232, 0.3) 0 38%, transparent 38%);
}
.hero-sub {
  display: block;
  margin-top: 14rpx;
  font-size: $font-caption;
  line-height: 1.6;
  color: $color-text-2;
}
.hero-sub + .hero-sub {
  margin-top: $space-half;
}
.hero-art {
  position: absolute;
  z-index: 1;
  right: -80rpx;
  top: 0;
  width: 440rpx;
  height: 280rpx;
  pointer-events: none;
}
.hero-illustration {
  position: absolute;
  left: -20rpx;
  top: -42rpx;
  width: 450rpx;
  height: 380rpx;
}
.hero-net {
  position: absolute;
  right: 70rpx;
  top: -8rpx;
  padding: $space-1-half $space-2-half;
  background: $color-text-1;
  color: $color-text-inverse;
  border-radius: $radius-lg;
  font-size: $font-sm;
  font-weight: $font-weight-bold;
  box-shadow: 0 12rpx 32rpx rgba(26, 29, 36, 0.18);
}
.hero-net text {
  display: block;
}
.hero-net text:first-child {
  font-size: $font-micro;
  font-weight: $font-weight-normal;
  opacity: 0.75;
}
.hero-net-value {
  color: #7af0b6;
}
.hero-live {
  position: absolute;
  left: -60rpx;
  bottom: 5rpx;
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 10rpx $space-2-half 10rpx $space-1-half;
  background: $color-bg-card;
  border-radius: $radius-round;
  box-shadow: 0 8rpx 28rpx rgba(26, 29, 36, 0.1);
  font-size: $font-xs;
  color: $color-text-2;
  white-space: nowrap;
  transform: translateX(50%);
}
.hero-live .bold {
  color: $color-text-1;
}
.avatar-stack {
  display: flex;
  align-items: center;
}
.avatar-stack image {
  width: 36rpx;
  height: 36rpx;
  border: 3rpx solid white;
  border-radius: 50%;
  margin-left: -12rpx;
}
.avatar-stack image:first-child {
  margin-left: 0;
}
.create-room {
  display: flex;
  align-items: center;
  gap: $space-3-half;
  height: 176rpx;
  padding: 0 36rpx;
  border-radius: $radius-card;
  background: $grad-brand;
  color: $color-text-inverse;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.28);
}
.create-plus {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background: $color-bg-card;
  display: flex;
  align-items: center;
  justify-content: center;
  color: $color-primary;
  font-size: 60rpx;
  font-weight: 300;
}
.create-copy {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.create-title {
  font-size: $font-lg;
  font-weight: $font-weight-bold;
  letter-spacing: 1rpx;
}
.create-sub {
  margin-top: 6rpx;
  font-size: $font-caption;
  opacity: 0.84;
}
.create-arrow {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-section;
}
.card {
  @include card;
}
.join-room {
  position: relative;
  display: flex;
  align-items: center;
  gap: $space-2-half;
  height: 120rpx;
  margin-top: $card-gap;
  padding: 0 $space-2-half 0 $space-3-half;
  overflow: hidden;
}
.join-icon {
  width: 68rpx;
  height: 68rpx;
  flex: none;
  border-radius: $radius-panel;
  background: $color-primary-light;
  color: $color-primary;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-lg;
}
.join-label {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2rpx;
}
.join-title {
  @include card-title;
}
.join-sub-input {
  width: 100%;
  height: 34rpx;
  font-size: $font-xs;
  color: $color-text-2;
  line-height: 34rpx;
}
.scan-button,
.join-button {
  flex: none;
  height: 80rpx;
  border-radius: $radius-round;
  display: flex;
  align-items: center;
  justify-content: center;
}
.scan-button {
  width: 80rpx;
  background: $color-fill;
  color: $color-text-1;
  font-size: $font-section;
}
.join-button {
  width: 120rpx;
  gap: $space-1;
  background: $color-primary;
  color: $color-text-inverse;
  font-size: $font-sm;
  font-weight: $font-weight-semibold;
}
.join-button-arrow {
  font-size: $font-body;
  line-height: 1;
}
.section {
  margin-top: $card-gap;
}
.section-head {
  @include section-title;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: $space-1-half $space-1 $space-3;
}
.room-count {
  font-size: $font-xs;
  font-weight: $font-weight-normal;
  color: $color-text-3;
}
.room-count .bold {
  color: $color-text-2;
  font-weight: $font-weight-semibold;
}
.room-open-container {
  display: block;
  margin-bottom: $card-gap;
}
.room-card {
  display: flex;
  align-items: center;
  gap: $space-2-half;
  padding: $card-compact-padding;
  margin-bottom: 0;
}
.playing-card {
  position: relative;
  flex: none;
  width: 88rpx;
  height: 88rpx;
  border: 2rpx solid $color-text-1;
  border-radius: $radius-badge;
  color: $color-text-1;
  background: $color-bg-card;
  font-family: Georgia, serif;
  padding: 6rpx $space-1;
  box-shadow: 0 4rpx 10rpx rgba(26, 29, 36, 0.1);
}
.playing-card.red {
  color: $color-danger;
  border-color: $color-danger;
}
.playing-card text:first-child {
  display: block;
  font-size: $font-tiny;
  font-weight: $font-weight-bold;
  line-height: 1;
}
.playing-card text:nth-child(2) {
  display: block;
  font-size: 16rpx;
  line-height: 1.1;
}
.playing-card .bold {
  position: absolute;
  right: 8rpx;
  bottom: 4rpx;
  font-size: $font-body;
}
.room-main {
  flex: 1;
  min-width: 0;
}
.room-title-line {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.room-title {
  @include card-title;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6rpx;
  padding: $space-half $space-2;
  border-radius: $radius-badge;
  font-size: $font-xs;
  white-space: nowrap;
}
.badge.live {
  background: $color-agree-light;
  color: $color-agree;
}
.badge.live:before {
  content: '';
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: $color-agree;
}
.badge.done {
  background: $color-fill;
  color: $color-text-2;
}
.room-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-1;
  margin-top: 14rpx;
  font-size: $font-xs;
  color: $color-text-3;
}
.room-members-stack {
  display: flex;
  align-items: center;
  flex: none;
}
.room-members-stack image {
  width: 40rpx;
  height: 40rpx;
  border: 3rpx solid $color-bg-card;
  border-radius: 50%;
  margin-left: -14rpx;
}
.room-members-stack image:first-child {
  margin-left: 0;
}
.room-member-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 40rpx;
  height: 40rpx;
  margin-left: -14rpx;
  border: 3rpx solid $color-bg-card;
  border-radius: 50%;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-tiny;
  overflow: hidden;
}
.room-member-fallback:first-child {
  margin-left: 0;
}
.room-score {
  flex: none;
  text-align: right;
}
.room-net {
  @include score-number;
  font-size: $font-section;
  line-height: 1.1;
}
.room-score-cap {
  display: block;
  margin-top: 6rpx;
  font-size: $font-tiny;
  color: $color-text-3;
}
.pos {
  color: $color-agree;
}
.neg {
  color: $color-danger;
}
.zero {
  color: $color-text-3;
}
.chevron {
  flex: none;
  color: #c3c7cf;
  font-size: $font-section;
}
.room-empty {
  padding: 36rpx;
  text-align: center;
  color: $color-text-3;
  font-size: $font-caption;
}
.home-foot {
  display: flex;
  justify-content: center;
  align-items: center;
  margin-top: $space-3-half;
  color: $color-text-3;
  font-size: $font-tiny;
}
.home-tabbar-space {
  height: 160rpx;
  flex: none;
}
.home-page {
  height: 100vh;
  min-height: 100vh;
  padding-left: 0;
  padding-right: 0;
  padding-bottom: 0;
  box-sizing: border-box;
  overflow: hidden;
}
.home-scroll {
  flex: 1;
  min-height: 0;
  height: 0;
}
.home-content {
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.home-fixed {
  flex: none;
}
.home-rooms {
  flex: none;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin-top: $card-gap;
}
.home-rooms > .section-head {
  flex: none;
  padding: $space-1-half $space-1 $space-3;
}
.home-room-list {
  padding-bottom: 0;
}
.home-foot {
  flex: none;
  height: 34rpx;
  margin-top: $space-2-half;
  margin-bottom: 0;
}
.home-tabbar-space {
  height: 320rpx;
  flex: none;
}
.join-icon text {
  font-size: 42rpx;
  font-weight: $font-weight-semibold;
  line-height: 1;
}
.scan-glyph {
  position: relative;
  width: 34rpx;
  height: 34rpx;
}
.scan-glyph view {
  position: absolute;
  width: 9rpx;
  height: 9rpx;
  border-color: $color-text-2;
  border-style: solid;
  box-sizing: border-box;
}
.scan-glyph view:nth-child(1) {
  left: 0;
  top: 0;
  border-width: 3rpx 0 0 3rpx;
}
.scan-glyph view:nth-child(2) {
  right: 0;
  top: 0;
  border-width: 3rpx 3rpx 0 0;
}
.scan-glyph view:nth-child(3) {
  left: 0;
  bottom: 0;
  border-width: 0 0 3rpx 3rpx;
}
.scan-glyph view:nth-child(4) {
  right: 0;
  bottom: 0;
  border-width: 0 3rpx 3rpx 0;
}
.scan-glyph:after {
  content: '';
  position: absolute;
  left: 4rpx;
  right: 4rpx;
  top: 16rpx;
  height: 3rpx;
  background: $color-text-2;
  border-radius: 3rpx;
}
.home-room-list .playing-card {
  width: 56rpx;
  height: 82rpx;
  border-radius: $radius-badge;
  padding: 5rpx 6rpx;
}
.home-room-list .playing-card text:first-child {
  font-size: $font-micro;
}
.home-room-list .playing-card text:nth-child(2) {
  font-size: 14rpx;
}
.home-room-list .playing-card .bold {
  right: 5rpx;
  bottom: 3rpx;
  font-size: $font-xs;
}
.join-sheet {
  @include popup-sheet;
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
}
.join-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  box-sizing: border-box;
  z-index: 100;
  background: $color-mask;
  display: flex;
  align-items: flex-end;
}
.join-grabber {
  @include popup-grip;
  margin-bottom: $popup-gap;
}
.join-sheet-close {
  position: absolute;
  z-index: 5;
  right: $popup-padding-x;
  top: $popup-padding-y + $popup-gap;
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: $color-fill;
  color: $color-text-1;
  font-size: $font-xl;
  line-height: 58rpx;
  text-align: center;
}
.join-sheet-title {
  @include popup-title;
}
.join-sheet-desc,
.join-sheet-hint {
  font-size: $font-sm;
  color: $color-text-3;
  margin-top: $space-2;
}
.join-digits {
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: $space-2-half;
  margin-top: $popup-gap;
}
.join-digit {
  flex: 1;
  height: 132rpx;
  border: 2rpx solid #dfe2e8;
  border-radius: $radius-lg;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-xl;
  color: $color-text-1;
}
.join-digit.active {
  border-color: $color-primary;
}
.join-sheet-hint {
  margin-top: $space-3-half;
}
.join-hidden-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 2;
  opacity: 0;
}
.join-submit {
  @include popup-submit;
  margin-top: $popup-gap;
}
.join-submit.disabled {
  @include popup-submit-disabled;
}
</style>
