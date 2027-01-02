<script setup lang="ts">
/**
 * 我的（tab）：账号资料 / 战绩概览 / 未读转送 / 房间设置入口
 */
import { onShow } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { getMyRooms } from '@/api/card'
import { formatScore } from '@/utils/format'
import { readLanProfile, readLocalProfile, type LocalProfile } from '@/utils/profile'
import RoomSettingsSheet from '@/components/card/RoomSettingsSheet/index.vue'
import ProfileEditSheet from '@/components/card/ProfileEditSheet/index.vue'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import { ensureRoomMode } from '@/utils/roomMode'
import { listLanRooms } from '@/room/lan/storage'
import { localMemberId, localStats } from '@/room/lan/localData'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量与顶部状态栏留白 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const tabbar = useTabBarStore()
const card = useCardStore()

const settingsVisible = ref(false)
const editVisible = ref(false)
const displayName = ref('')
const avatarUrl = ref('')
const stats = ref({ totalRounds: 0, winRate: 0, totalNetCent: 0 })
const roomsTotal = ref(0)
const refreshing = ref(false)
let loadPromise: Promise<void> | null = null

async function loadOverview(): Promise<void> {
  if (loadPromise) return loadPromise
  const task = fetchOverview()
  loadPromise = task
  try {
    await task
  } finally {
    if (loadPromise === task) loadPromise = null
  }
}

async function fetchOverview(): Promise<void> {
  const mode = await ensureRoomMode()
  if (mode === 'lan') {
    const memberId = localMemberId()
    card.authOpenId = memberId
    const rooms = listLanRooms()
    const profile = readLanProfile(memberId)
    displayName.value = profile.nickName
    avatarUrl.value = profile.avatarUrl
    roomsTotal.value = rooms.length
    const summary = localStats(rooms, memberId)
    stats.value = {
      totalRounds: summary.totalRounds,
      winRate: summary.winRate,
      totalNetCent: summary.totalNetCent,
    }
    return
  }
  if (!(await ensureAuth())) return
  const profile = readLocalProfile(card.authOpenId)
  displayName.value = profile.nickName
  avatarUrl.value = profile.avatarUrl
  try {
    const rooms = await getMyRooms()
    roomsTotal.value = rooms.total
    if (rooms.summary) stats.value = rooms.summary
  } catch {
    // ignore
  }
}

async function refreshOverview(): Promise<void> {
  if (refreshing.value) return
  refreshing.value = true
  try {
    if (loadPromise) await loadPromise
    await loadOverview()
  } finally {
    refreshing.value = false
  }
}

function onProfileSaved(profile: LocalProfile): void {
  displayName.value = profile.nickName
  avatarUrl.value = profile.avatarUrl
  editVisible.value = false
}

function openMonthly() {
  uni.navigateTo({ url: '/pages/monthly/index' })
}

function openProps() {
  uni.navigateTo({ url: '/pages/items/index' })
}

async function openFeedback(): Promise<void> {
  if ((await ensureRoomMode()) === 'lan') {
    uni.showToast({ title: '局域网模式暂不支持提交反馈', icon: 'none' })
    return
  }
  uni.navigateTo({ url: '/pages/feedback/index' })
}

function openAbout(): void {
  uni.navigateTo({ url: '/pages/about/index' })
}

onShow(async () => {
  tabbar.go('mine')
  card.clearUnreadTransfers()
  loadOverview()
})
</script>

<template>
  <view class="mine-page" :style="rootStyle">
    <BaseNavbar title="我的" />
    <scroll-view
      class="mine-scroll"
      scroll-y
      :show-scrollbar="false"
      refresher-enabled
      :refresher-triggered="refreshing"
      @refresherrefresh="refreshOverview"
    >
      <view class="mine-content">
        <view class="profile-card">
          <image class="profile-avatar" :src="avatarUrl" mode="aspectFill" />
          <view class="profile-info"
            ><text class="profile-name">{{ displayName }}</text
            ><text class="profile-sub">微信用户 · 已加入 {{ roomsTotal }} 个房间</text></view
          >
          <view class="profile-edit" @tap="editVisible = true">✎　编辑</view>
        </view>

        <view class="stat-strip card">
          <view class="stat-item"
            ><text class="stat-value">{{ stats.totalRounds }}</text
            ><text class="stat-label">总局数</text></view
          >
          <view class="stat-item"
            ><text class="stat-value">{{ Math.round(stats.winRate * 100) }}%</text
            ><text class="stat-label">胜率</text></view
          >
          <view class="stat-item"
            ><text
              :class="[
                'stat-value',
                stats.totalNetCent > 0 ? 'pos' : stats.totalNetCent < 0 ? 'neg' : '',
              ]"
              >{{ formatScore(stats.totalNetCent) }}</text
            ><text class="stat-label">累计积分</text></view
          >
        </view>

        <view class="settings-list card">
          <view class="settings-row" @tap="openMonthly">
            <view class="settings-icon green">
              <image style="width: 36rpx; height: 36rpx" src="/static/icons/calendar.svg" />
            </view>
            <text class="settings-label">月度房间记录</text>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
          <view class="settings-row" @tap="openProps">
            <view class="settings-icon blue"
              ><image style="width: 36rpx; height: 36rpx" src="/static/icons/ticket.svg"
            /></view>
            <text class="settings-label">道具卡</text><text class="settings-value">播报卡</text>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
          <view class="settings-row" @tap="settingsVisible = true">
            <view class="settings-icon blue"> <BaseIcon name="settings" tone="primary" /> </view
            ><text class="settings-label">房间设置</text
            ><text class="settings-value">提醒 · 震动</text>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
          <view class="settings-row" @tap="openFeedback">
            <view class="settings-icon green"> <BaseIcon name="feedback" tone="green" /> </view
            ><text class="settings-label">意见反馈</text><text class="settings-value"></text>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
          <view class="settings-row" @tap="openAbout">
            <view class="settings-icon gray"> <BaseIcon name="info" tone="gray" /> </view
            ><text class="settings-label">关于打牌记账</text>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
        </view>

        <view class="mine-tabbar-space" />
      </view>
    </scroll-view>

    <ProfileEditSheet :visible="editVisible" @close="editVisible = false" @saved="onProfileSaved" />

    <!-- 房间设置浮层 -->
    <RoomSettingsSheet :visible="settingsVisible" @close="settingsVisible = false" />

    <!-- 悬浮底部导航，沿用现有组件 -->
    <BaseTabBar active="mine" />
  </view>
</template>

<style lang="scss" scoped>
.mine-page {
  min-height: 100vh;
  padding: $space-4;
  display: flex;
  flex-direction: column;
}

.mine-page__profile {
  @include grad-card($grad-purple, $radius-card);
  padding: $space-4;
  display: flex;
  align-items: center;
  gap: $space-3;
  margin-bottom: $card-gap;
  box-shadow: $shadow-soft;
}

.mine-page__avatar {
  font-size: 96rpx;
  line-height: 1;
  filter: drop-shadow(0 6rpx 12rpx rgba(0, 0, 0, 0.16));
}

.mine-page__profile-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.mine-page__profile-name {
  font-size: $font-xl;
  font-weight: 800;
  color: $color-text-inverse;
  @include ellipsis;
}

.mine-page__profile-chip {
  align-self: flex-start;
  @include chip(rgba(255, 255, 255, 0.28), #fff);
}

.mine-page__badge {
  @include chip($grad-gold, #fff);
  flex-shrink: 0;
}

.mine-page__settings {
  @include card;
  padding: $space-3;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mine-page__settings-text {
  font-size: $font-base;
  color: $color-text-1;
}

.mine-page__settings-arrow {
  font-size: $font-lg;
  color: $color-text-3;
}

.mine-page__tabbar-space {
  height: calc(#{$tabbar-height} + #{$tabbar-bottom-gap});
}

.mine-page {
  background: $color-bg-page;
}

.mine-page .card {
  @include card;
}

.mine-page__profile {
  background: $grad-brand;
  border-radius: $radius-card;
  box-shadow: 0 12rpx 32rpx rgba(43, 109, 232, 0.2);
}

.mine-page__settings {
  border-radius: $radius-card;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
}

.mine-scroll {
  flex: 1;
  height: 0;
  min-height: calc(100vh - 176rpx);
}

.mine-content {
  padding: 0 $page-gutter $space-3;
}

.profile-card {
  display: flex;
  align-items: center;
  gap: $space-4;
  padding: $card-padding;
  margin: $space-2 0 $card-gap;
  border-radius: $radius-card;
  background: $grad-brand;
  color: $color-text-inverse;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.22);
}

.profile-avatar {
  flex: none;
  width: 132rpx;
  height: 132rpx;
  border: 6rpx solid rgba(255, 255, 255, 0.5);
  border-radius: 50%;
  background: $color-bg-card;
}

.profile-info {
  flex: 1;
  min-width: 0;
}

.profile-name {
  display: block;
  font-size: $font-lg;
  font-weight: $font-weight-bold;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-sub {
  display: block;
  margin-top: $space-1;
  font-size: $font-xs;
  opacity: 0.88;
}

.profile-edit {
  flex: none;
  padding: $space-1-half 18rpx;
  border-radius: $radius-md;
  background: rgba(255, 255, 255, 0.2);
  font-size: $font-xs;
}

.stat-strip {
  display: flex;
  padding: $space-3 $space-1-half;
  margin-bottom: $card-gap;
  border: 1rpx solid #f4f2f2;
}

.stat-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
}

.stat-item + .stat-item {
  border-left: 1rpx solid $color-border;
}

.stat-value {
  @include score-display;
  font-size: $font-xl;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  color: $color-text-1;
}

.stat-value.pos {
  color: $color-agree;
}

.stat-value.neg {
  color: $color-danger;
}

.stat-label {
  font-size: $font-xs;
  color: $color-text-3;
}

.settings-list {
  padding: 0 $card-padding;
}

.settings-row {
  display: flex;
  align-items: center;
  gap: $space-2-half;
  min-height: 104rpx;
  border-bottom: 1rpx solid $color-border;
}

.settings-row:last-child {
  border-bottom: 0;
}

.settings-icon {
  width: 64rpx;
  height: 64rpx;
  flex: none;
  border-radius: $radius-md;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-base;
}

.settings-icon.blue {
  background: $color-primary-light;
  color: $color-primary;
}

.settings-icon.gray {
  background: $color-fill;
  color: $color-text-2;
}

.settings-icon.green {
  background: $color-agree-light;
  color: $color-agree;
}

.settings-label {
  flex: 1;
  font-size: $font-body;
  color: $color-text-1;
}

.settings-value {
  font-size: $font-xs;
  color: $color-text-3;
  white-space: nowrap;
}

.mine-tabbar-space {
  height: 160rpx;
}

.mine-page {
  height: 100vh;
  min-height: 100vh;
  padding-left: 0;
  padding-right: 0;
  padding-bottom: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.mine-scroll {
  flex: 1;
  min-height: 0;
  height: 0;
}

.mine-content {
  min-height: 100%;
  display: flex;
  flex-direction: column;
}

.profile-card,
.stat-strip,
.settings-list {
  flex: none;
}

.settings-list {
  margin-bottom: $card-gap;
}

.mine-tabbar-space {
  height: 320rpx;
  flex: none;
}
</style>
