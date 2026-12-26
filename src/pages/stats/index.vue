<script setup lang="ts">
/**
 * 战绩（tab）：总局数 / 胜率 / 累计积分 + 局列表
 */
import { onShow } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { getMyStats } from '@/api/card'
import { formatScore, formatDateTime } from '@/utils/format'
import { cardFaceAt } from '@/constants/playingCard'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import { ensureRoomMode, isLanOnlyMode } from '@/utils/roomMode'
import { listLanRooms } from '@/room/lan/storage'
import { localMemberId, localStats } from '@/room/lan/localData'
const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量与顶部状态栏留白 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const tabbar = useTabBarStore()
const loading = ref(false)
const refreshing = ref(false)
let loadPromise: Promise<void> | null = null
const hasMore = ref(true)
const page = ref(0)
const totalRecords = ref(0)
const winRate = ref('0%')
const totalRounds = ref(0)
const totalNet = ref(0)
function groupDigits(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
const totalNetLabel = computed(() => groupDigits(formatScore(totalNet.value)))
const roundsLabel = computed(() => groupDigits(String(totalRounds.value)))

// 按 ScoreTomorrow 最宽数字 0.73em 和逗号 0.31em 估算，留出斜体边距。
function metricSize(label: string, width: number, maxSize: number): number {
  const commas = label.split(',').length - 1
  const em = (label.length - commas) * 0.73 + commas * 0.31 + 0.15
  return Math.min(maxSize, Math.floor(width / em))
}
const rooms = ref<import('@/api/card').MyStatsRes['rooms']>([])
async function load(reset = true): Promise<void> {
  if (loadPromise) return loadPromise
  if (!reset && !hasMore.value) return
  const task = fetchStats(reset)
  loadPromise = task
  try {
    await task
  } finally {
    if (loadPromise === task) loadPromise = null
  }
}
async function fetchStats(reset: boolean): Promise<void> {
  const mode = await ensureRoomMode()
  if (mode === 'lan') {
    const summary = localStats(listLanRooms(), localMemberId())
    totalRounds.value = summary.totalRounds
    winRate.value = `${Math.round(summary.winRate * 100)}%`
    totalNet.value = summary.totalNetCent
    rooms.value = summary.rooms
    page.value = 1
    totalRecords.value = summary.total
    hasMore.value = false
    loading.value = false
    return
  }
  if (!(await ensureAuth())) return
  loading.value = true
  try {
    const nextPage = reset ? 1 : page.value + 1
    const s = await getMyStats(nextPage)
    if (reset) {
      totalRounds.value = s.totalRounds
      winRate.value = `${Math.round(s.winRate * 100)}%`
      totalNet.value = s.totalNetCent
      rooms.value = s.rooms
    } else {
      rooms.value = [...rooms.value, ...s.rooms]
    }
    page.value = s.page
    totalRecords.value = s.total
    hasMore.value = s.hasMore
  } catch {
    // toast 已处理
  } finally {
    loading.value = false
  }
}
async function refreshStats(): Promise<void> {
  if (refreshing.value) return
  refreshing.value = true
  try {
    if (loadPromise) await loadPromise
    await load(true)
  } finally {
    refreshing.value = false
  }
}
function openDetail(roomId: string): void {
  uni.navigateTo({
    url: `/pages/stats/detail/index?roomId=${roomId}&mode=${isLanOnlyMode() ? 'lan' : 'server'}`,
  })
}
function gameTimeLabel(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return `今天 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return formatDateTime(iso)
}
onShow(() => {
  tabbar.go('stats')
  load()
})
</script>
<template>
  <view class="stats-page" :style="rootStyle">
    <BaseNavbar title="我的战绩" />
    <view class="summary-card card">
      <view class="metric-hero">
        <text class="hero-label">累计积分</text>
        <text
          class="metric-value hero-score"
          :class="{ pos: totalNet > 0, neg: totalNet < 0 }"
          :style="{ fontSize: metricSize(totalNetLabel, 600, 78) + 'rpx' }"
          >{{ totalNetLabel }}</text
        >
      </view>
      <view class="hero-divider" />
      <view class="metrics">
        <view class="metric">
          <text
            class="metric-value primary"
            :style="{ fontSize: metricSize(roundsLabel, 300, 46) + 'rpx' }"
            >{{ roundsLabel }}</text
          >
          <text class="metric-label">总局数</text>
        </view>
        <view class="metric">
          <text class="metric-value">{{ winRate }}</text>
          <text class="metric-label">胜率</text>
        </view>
      </view>
      <text class="summary-caveat">各房间单价不同，金额仅供参考 · 平局不计入胜率</text>
    </view>
    <view class="games-section">
      <view class="games-head"
        ><text class="games-title">对局记录</text
        ><text class="games-hint">{{ totalRecords ? `共 ${totalRecords} 局` : '' }}</text></view
      >
      <scroll-view
        class="games-scroll"
        scroll-y
        :show-scrollbar="false"
        lower-threshold="100"
        refresher-enabled
        :refresher-triggered="refreshing"
        @refresherrefresh="refreshStats"
        @scrolltolower="load(false)"
      >
        <view class="games-list">
          <view v-if="rooms.length === 0 && !loading" class="stats-empty card"
            >暂无战绩，先去打一局吧</view
          >
          <view
            v-for="(r, i) in rooms"
            :key="`${r.roomId}:${r.round}`"
            class="game-row card"
            hover-class="game-row-hover"
            @tap="openDetail(r.roomId)"
          >
            <view :class="['playing-card', cardFaceAt(i).red ? 'red' : '']"
              ><text>{{ cardFaceAt(i).rank }}</text
              ><text>{{ cardFaceAt(i).suit }}</text
              ><text class="bold">{{ cardFaceAt(i).suit }}</text></view
            >
            <view class="game-main"
              ><text class="game-name">{{ r.title || r.roomId }}</text
              ><text class="game-meta"
                >{{ gameTimeLabel(r.settledAt) }}　|　{{ r.memberCount }} 人</text
              ></view
            >
            <view class="game-side"
              ><text
                :class="['game-net', r.myNetCent > 0 ? 'pos' : r.myNetCent < 0 ? 'neg' : 'zero']"
                >{{ formatScore(r.myNetCent) }}</text
              ><text
                :class="[
                  'result-badge',
                  r.myNetCent > 0 ? 'win' : r.myNetCent < 0 ? 'lose' : 'draw',
                ]"
                >{{ r.myNetCent > 0 ? '赢' : r.myNetCent < 0 ? '输' : '平' }}</text
              >
            </view>
            <BaseIcon class="chevron" name="chevron-right" tone="muted" />
          </view>
          <view v-if="loading && rooms.length" class="stats-page-hint">加载中…</view>
          <view v-else-if="!hasMore && rooms.length" class="stats-page-hint">没有更多了</view>
          <view class="stats-tabbar-space" />
        </view>
      </scroll-view>
    </view>
    <!-- 悬浮底部导航，沿用现有组件 -->
    <BaseTabBar active="stats" />
  </view>
</template>
<style lang="scss" scoped>
.stats-page {
  min-height: 100vh;
  padding: $space-4;
  display: flex;
  flex-direction: column;
}

/* 整体 3D 卡片：包裹 hero + 三指标，随手机倾斜（真 3D 透视，JS 侧做平滑） */
.stats-page__hero3d {
  position: relative;
  overflow: hidden;
  background-color: $color-bg-card;
  border-radius: $radius-card;
  padding: $space-3;
  margin-bottom: $card-gap;
  box-shadow:
    $shadow-soft,
    inset 0 2rpx 0 rgba(255, 255, 255, 0.6);
  transform-origin: center center;
  will-change: transform;
}

/* 顶部柔光：随倾斜位移，做出"高光扫过"的纵深错觉（覆盖在蓝色 hero 带上可见） */
.stats-page__hero3d__glare {
  position: absolute;
  left: -20%;
  top: -30%;
  width: 140%;
  height: 120%;
  background: radial-gradient(55% 55% at 32% 18%, rgba(255, 255, 255, 0.55), transparent 70%);
  pointer-events: none;
  transition: transform 160ms ease-out;
}

.stats-page__hero {
  position: relative;
  z-index: 1;
  @include grad-card($grad-blue, $radius-panel);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3;
  margin-bottom: $space-3;
}

.stats-page__hero-text {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.stats-page__hero-title {
  font-size: $font-hero;
  font-weight: 800;
  color: $color-text-inverse;
}

.stats-page__hero-sub {
  font-size: $font-sm;
  color: rgba(255, 255, 255, 0.9);
}

.stats-page__hero-emoji {
  position: relative;
  z-index: 2;
  font-size: 100rpx;
  line-height: 1;
  filter: drop-shadow(0 8rpx 14rpx rgba(0, 0, 0, 0.18));
  transition: transform 160ms ease-out;
  will-change: transform;
}

/* 三指标 */
.stats-page__summary {
  position: relative;
  z-index: 1;
  display: flex;
  gap: $space-2;
  transition: transform 160ms ease-out;
  will-change: transform;
}

.stats-page__metric {
  flex: 1;
  border-radius: $radius-panel;
  padding: $space-3;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $space-1;
  box-shadow: $shadow-soft;
}

.stats-page__metric--blue {
  background: $grad-blue;
}

.stats-page__metric--green {
  background: $grad-green;
}

.stats-page__metric--pink {
  background: $grad-pink;
}

.stats-page__metric-value {
  font-size: $font-hero;
  font-weight: 800;
  color: $color-text-inverse;
  line-height: 1.1;
}

.stats-page__metric-label {
  font-size: $font-xs;
  color: rgba(255, 255, 255, 0.92);
  font-weight: $font-weight-semibold;
}

.stats-page__disclaimer {
  font-size: $font-xs;
  color: $color-text-3;
  margin-bottom: $card-gap;
}

.stats-page__list {
  flex: 1;
}

.stats-page__list-title {
  display: block;
  font-size: $font-lg;
  font-weight: 800;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.room-cell {
  @include panel;
  display: flex;
  align-items: center;
  gap: $space-3;
  padding: $space-3;
  margin-bottom: $space-3;
}

.room-cell__rank {
  width: 44rpx;
  height: 44rpx;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: $color-fill-deep;
  color: $color-text-2;
}

.room-cell__rank-num {
  font-weight: 800;
  font-size: $font-base;
}

.room-cell--a .room-cell__rank {
  background: $grad-gold;
  color: $color-text-inverse;
}

.room-cell--b .room-cell__rank {
  background: $grad-green;
  color: $color-text-inverse;
}

.room-cell--c .room-cell__rank {
  background: $grad-pink;
  color: $color-text-inverse;
}

.room-cell__left {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.room-cell__title {
  font-size: $font-base;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  @include ellipsis;
}

.room-cell__sub {
  font-size: $font-xs;
  color: $color-text-3;
}

.room-cell__net {
  @include coin($grad-gold, $color-text-inverse);
  flex-shrink: 0;
  font-weight: $font-weight-bold;
}

.room-cell__net--up {
  @include coin($grad-green, $color-text-inverse);
}

.room-cell__net--down {
  @include coin($grad-pink, $color-text-inverse);
}

.stats-page__empty {
  padding: $space-6;
  text-align: center;
}

.stats-page__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.stats-page__tabbar-space {
  height: calc(#{$tabbar-height} + #{$tabbar-bottom-gap});
}

.stats-page {
  background: $color-bg-page;
}

.stats-page .card {
  background: #fff;
  border-radius: 40rpx;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}

.stats-page__hero3d {
  padding: 0;
  background: transparent;
  box-shadow: none;
  border-radius: 0;
  margin-bottom: 18rpx;
}

.stats-page__hero3d__glare {
  display: none;
}

.stats-page__hero {
  background: transparent;
  box-shadow: none;
  padding: 12rpx 4rpx 24rpx;
  margin-bottom: 0;
}

.stats-page__hero-title {
  color: $color-text-1;
  font-size: 42rpx;
}

.stats-page__hero-sub {
  color: $color-text-3;
  font-size: $font-xs;
}

.stats-page__hero-emoji {
  font-size: 68rpx;
  filter: none;
}

.stats-page__summary {
  background: #fff;
  border-radius: 32rpx;
  padding: 24rpx 12rpx;
  gap: 0;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
}

.stats-page__metric,
.stats-page__metric--blue,
.stats-page__metric--green,
.stats-page__metric--pink {
  background: transparent;
  box-shadow: none;
  border-radius: 0;
  padding: 8rpx;
}

.stats-page__metric + .stats-page__metric {
  border-left: 1rpx solid #ebedf2;
}

.stats-page__metric-value {
  color: $color-text-1;
  font-size: 36rpx;
}

.stats-page__metric-label {
  color: $color-text-3;
  font-weight: 400;
}

.stats-page__list-title {
  font-size: 36rpx;
  font-weight: 700;
}

.room-cell {
  border-radius: 28rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  margin-bottom: 20rpx;
}

.room-cell--a .room-cell__rank,
.room-cell--b .room-cell__rank,
.room-cell--c .room-cell__rank {
  background: #f2f3f5;
  color: #52586a;
}

.room-cell__net,
.room-cell__net--up,
.room-cell__net--down {
  background: transparent;
  color: #52586a;
  font-size: 28rpx;
}

.room-cell__net--up {
  color: #2bb673;
}

.room-cell__net--down {
  color: #e8544b;
}

.stats-scroll {
  flex: 1;
  height: 0;
  min-height: calc(100vh - 176rpx);
}

.stats-content {
  padding-bottom: 20rpx;
}

.summary-card {
  padding: 12rpx;
  border-radius: 40rpx;
  margin-top: 12rpx;
  text-align: center;
}

.metric-hero {
  padding: 12rpx 0 0;
}

/* 累计积分与下方指标之间的分隔线（对齐 caveat 的 inset + 发丝线） */
.hero-divider {
  height: 1rpx;
  margin: 16rpx 18rpx;
  background: #eef1f6;
}

.hero-label {
  font-size: 28rpx;
  font-weight: 500;
  color: #536682;
}

.metrics {
  display: flex;
  margin: 0 0 20rpx;
}

.metric {
  flex: 1;
  min-width: 0;
}

.metric + .metric {
  border-left: 1rpx solid #eceff4;
}

.metric-value {
  display: block;
  @include score-display;
  font-size: 46rpx;
  line-height: 54rpx;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: #1a1d24;
}

.hero-score {
  margin-top: 8rpx;
  line-height: 84rpx;
}

.metric-value.primary {
  color: #2b6de8;
}

.metric-value.pos {
  color: #2bb673;
}

.metric-value.neg {
  color: #e8544b;
}

.metric-label {
  display: block;
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #8a8f99;
}

.summary-caveat {
  display: block;
  margin: 0 18rpx;
  padding: 14rpx 0 8rpx;
  border-top: 1rpx solid #eef1f6;
  text-align: center;
  font-size: 22rpx;
  color: #8a8f99;
}

.games-section {
  margin-top: 36rpx;
}

.games-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 12rpx 8rpx 24rpx;
}

.games-title {
  font-size: 36rpx;
  font-weight: 700;
  color: #1a1d24;
}

.games-hint {
  font-size: 22rpx;
  color: #8a8f99;
}

.game-row {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 26rpx 28rpx;
  margin-bottom: 20rpx;
  border-radius: 40rpx;
}

/* 按下反馈：整行轻微下沉，与 BaseTabBar/Navbar 的 hover-class 语言一致 */
.game-row.game-row-hover {
  background: #f7f8fa;
  box-shadow: 0 2rpx 8rpx rgba(26, 29, 36, 0.03);
}

.playing-card {
  position: relative;
  flex: none;
  width: 80rpx;
  height: 80rpx;
  border: 2rpx solid #1a1d24;
  border-radius: 12rpx;
  color: #1a1d24;
  background: #fff;
  padding: 6rpx 8rpx;
  font-family: Georgia, serif;
  box-shadow: 0 4rpx 10rpx rgba(26, 29, 36, 0.1);
}

.playing-card.red {
  color: #e8544b;
  border-color: #e8544b;
}

.playing-card text:first-child {
  display: block;
  font-size: 18rpx;
  font-weight: 700;
  line-height: 1;
}

.playing-card text:nth-child(2) {
  display: block;
  font-size: 14rpx;
  line-height: 1;
}

.playing-card .bold {
  position: absolute;
  right: 6rpx;
  bottom: 3rpx;
  font-size: 24rpx;
}

.game-main {
  flex: 1;
  min-width: 0;
}

.game-name {
  display: block;
  font-size: 30rpx;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-meta {
  display: block;
  margin-top: 10rpx;
  font-size: 22rpx;
  color: #8a8f99;
}

.game-side {
  flex: none;
  text-align: right;
}

.game-net {
  @include score-number;
  display: block;
  font-size: 36rpx;
  font-variant-numeric: tabular-nums;
}

.game-net.pos {
  color: #2bb673;
}

.game-net.neg {
  color: #e8544b;
}

.game-net.zero {
  color: #8a8f99;
}

.result-badge {
  display: inline-block;
  margin-top: 6rpx;
  padding: 2rpx 16rpx;
  border-radius: 12rpx;
  font-size: 22rpx;
  font-weight: 600;
}

.result-badge.win {
  background: #e9f7f0;
  color: #2bb673;
}

.result-badge.lose {
  background: #fdeceb;
  color: #e8544b;
}

.result-badge.draw {
  background: #f2f3f5;
  color: #52586a;
}

.stats-empty {
  padding: 40rpx;
  text-align: center;
  color: #8a8f99;
  font-size: 24rpx;
}

.stats-tabbar-space {
  height: 160rpx;
}

.stats-page {
  height: 100vh;
  min-height: 100vh;
  padding-left: 32rpx;
  padding-right: 32rpx;
  padding-bottom: 0;
  box-sizing: border-box;
  overflow: hidden;
}

.summary-card {
  flex: none;
}

.games-section {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.games-head {
  flex: none;
}

.games-scroll {
  flex: 1;
  min-height: 0;
  height: 0;
}

.games-list {
  padding-bottom: 12rpx;
}

.stats-tabbar-space {
  height: 320rpx;
  flex: none;
}

.game-row .playing-card {
  width: 56rpx;
  height: 82rpx;
  border-radius: 10rpx;
  padding: 5rpx 6rpx;
}

.game-row .playing-card text:first-child {
  font-size: 18rpx;
}

.game-row .playing-card text:nth-child(2) {
  font-size: 14rpx;
}

.game-row .playing-card .bold {
  right: 5rpx;
  bottom: 3rpx;
  font-size: 22rpx;
}

.stats-page-hint {
  padding: 16rpx;
  text-align: center;
  font-size: 22rpx;
  color: #8a8f99;
}
</style>
