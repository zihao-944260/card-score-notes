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
const totalNetLabel = ref('¥0')
const rooms = ref<import('@/api/card').MyStatsRes['rooms']>([])

// 翻转卡：正面=积分（数字滚动），反面=局数+胜率
const flipped = ref(false)
const totalNetNum = ref(0)
const netAnim = ref(0)
let netTimer: any = null
function runCount(dur = 1000): void {
  if (netTimer) {
    clearTimeout(netTimer)
    netTimer = null
  }
  const target = totalNetNum.value
  const start = Date.now()
  const step = (): void => {
    const t = Math.min(1, (Date.now() - start) / dur)
    const e = 1 - Math.pow(1 - t, 3)
    netAnim.value = Math.round(target * e)
    if (t < 1) netTimer = setTimeout(step, 16)
    else {
      netAnim.value = target
      netTimer = null
    }
  }
  netAnim.value = 0
  step()
}
function onCardTap(): void {
  flipped.value = !flipped.value
  if (!flipped.value) runCount()
}
const netClass = computed(() =>
  totalNetNum.value > 0 ? 'pos' : totalNetNum.value < 0 ? 'neg' : '',
)
const netDisplay = computed(() => formatScore(netAnim.value))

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
    totalNetLabel.value = formatScore(summary.totalNetCent)
    totalNetNum.value = summary.totalNetCent
    rooms.value = summary.rooms
    page.value = 1
    totalRecords.value = summary.total
    hasMore.value = false
    loading.value = false
    runCount()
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
      totalNetLabel.value = formatScore(s.totalNetCent)
      totalNetNum.value = s.totalNetCent
      rooms.value = s.rooms
      runCount()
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
    <view class="flipcard" :class="{ flipped }" @tap="onCardTap">
      <view class="flip-inner">
        <!-- 正面：积分 -->
        <view class="flip-face flip-front">
          <text class="flip-cap">累计积分</text>
          <text :class="['flip-num', netClass]">{{ netDisplay }}</text>
          <view class="flip-rule"></view>
          <text class="flip-sub">共 {{ totalRounds }} 局</text>
          <text class="flip-hint">↻ 轻点翻转</text>
        </view>
        <!-- 反面：局数 + 胜率 -->
        <view class="flip-face flip-back">
          <text class="flip-cap">对局统计</text>
          <view class="flip-cells">
            <view class="flip-cell">
              <text class="flip-cv">{{ totalRounds }}</text><text class="flip-ck">总局数</text>
            </view>
            <view class="flip-cell">
              <text class="flip-cv win">{{ winRate }}</text><text class="flip-ck">胜率</text>
            </view>
          </view>
          <text class="flip-hint">↻ 轻点翻转</text>
        </view>
      </view>
    </view>
    <text class="summary-caveat">各房间单价不同，累计金额仅供参考 · 平局不计入胜率</text>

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
            @tap="openDetail(r.roomId)"
          >
            <view :class="['playing-card', i % 2 ? 'red' : '']"
              ><text>{{ ['A', 'Q', '7', 'K'][i % 4] }}</text
              ><text>{{ ['♠', '♦', '♣', '♥'][i % 4] }}</text
              ><text class="bold">{{ ['♠', '♦', '♣', '♥'][i % 4] }}</text></view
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
              ></view
            ><BaseIcon class="chevron" name="chevron-right" tone="muted" />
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
/* 翻转卡：正面=积分（数字滚动），反面=局数+胜率 */
.flipcard {
  position: relative;
  margin-top: 12rpx;
  height: 400rpx;
  perspective: 1400px;
  cursor: pointer;
}
.flip-inner {
  position: relative;
  width: 100%;
  height: 100%;
  transform-style: preserve-3d;
  transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.flipcard.flipped .flip-inner {
  transform: rotateY(180deg);
}
.flip-face {
  position: absolute;
  inset: 0;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
  border-radius: 40rpx;
  overflow: hidden;
  background: #fff;
  border: 2rpx solid #eceef2;
  box-shadow: 0 8rpx 24rpx rgba(40, 60, 120, 0.1);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.flip-back {
  transform: rotateY(180deg);
}
.flip-cap {
  padding-top: 34rpx;
  font-size: 26rpx;
  font-weight: 700;
  color: #52586a;
  letter-spacing: 2rpx;
}
.flip-num {
  @include score-display;
  margin: 26rpx 0 0;
  font-size: 76rpx;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: #1a1d24;
}
.flip-num.pos {
  color: #2bb673;
}
.flip-num.neg {
  color: #e8544b;
}
.flip-rule {
  width: 60rpx;
  height: 1rpx;
  background: #ebedf2;
  margin: 28rpx 0 0;
}
.flip-sub {
  margin: 22rpx 0 0;
  font-size: 24rpx;
  color: #8a8f99;
}
.flip-cells {
  display: flex;
  gap: 22rpx;
  width: 100%;
  box-sizing: border-box;
  padding: 0 32rpx;
  margin: 30rpx 0 0;
}
.flip-cell {
  flex: 1;
  background: #f5f6f8;
  border-radius: 24rpx;
  padding: 22rpx 8rpx;
  text-align: center;
}
.flip-cv {
  @include score-display;
  display: block;
  font-size: 48rpx;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: #1a1d24;
}
.flip-cv.win {
  color: #2bb673;
}
.flip-ck {
  display: block;
  margin-top: 10rpx;
  font-size: 22rpx;
  color: #8a8f99;
}
.flip-hint {
  margin: auto 0 22rpx;
  font-size: 22rpx;
  color: #c3c8d2;
}
.summary-caveat {
  display: block;
  margin: 20rpx 8rpx 0;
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
