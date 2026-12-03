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
import { useCardStore } from '@/stores/card'
import { getMyStats } from '@/api/card'
import { formatSignedMoney } from '@/utils/format'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import { useDeviceTilt } from '@/composables/useDeviceTilt'

const { vars } = useThemeVars()
const { topInset, bottomInset } = useSafeInset()
const tilt = useDeviceTilt()
/** 主题变量 + 顶部/底部安全区，合并为内联 style 字符串 */
const rootStyle = computed(
  () => `${vars.value}; padding-top: calc(${topInset.value} + 44px); padding-bottom: ${bottomInset.value};`
)
const tabbar = useTabBarStore()
const card = useCardStore()
const loading = ref(false)

const winRate = ref('0%')
const totalRounds = ref(0)
const totalNetLabel = ref('¥0')
const rooms = ref<import('@/api/card').MyStatsRes['rooms']>([])

async function load(): Promise<void> {
  if (!(await ensureAuth())) return
  loading.value = true
  try {
    const s = await getMyStats()
    card.myStats = s as unknown as import('@/stores/card').StatsSummary
    totalRounds.value = s.totalRounds
    winRate.value = `${Math.round(s.winRate * 100)}%`
    totalNetLabel.value = formatSignedMoney(s.totalNetCent)
    rooms.value = s.rooms
  } catch {
    // toast 已处理
  } finally {
    loading.value = false
  }
}

function openDetail(roomId: string): void {
  uni.navigateTo({ url: `/pages/stats/detail/index?roomId=${roomId}` })
}

onShow(() => {
  tabbar.go('stats')
  load()
})
</script>

<template>
  <view class="stats-page" :style="rootStyle">
    <BaseNavbar title="战绩" />

    <!-- 临时诊断：确认真机传感器是否出数（验完删掉） -->
    <text class="stats-page__tilt-debug">
      传感器={{ tilt.source }} β={{ tilt.lastBeta === null ? '-' : tilt.lastBeta.toFixed(1) }} γ={{
        tilt.lastGamma === null ? '-' : tilt.lastGamma.toFixed(1)
      }}
    </text>

    <!-- 整体卡片：hero + 三指标包在一张卡里，随手机晃动（Skyline 实测支持真 3D 透视） -->
    <view class="stats-page__hero3d" :style="tilt.cardTransform">
      <view class="stats-page__hero3d__glare" :style="tilt.parallaxFar" />
      <view class="stats-page__hero">
        <view class="stats-page__hero-text">
          <text class="stats-page__hero-title">我的战绩</text>
          <text class="stats-page__hero-sub">总局数 · 胜率 · 累计积分</text>
        </view>
        <text class="stats-page__hero-emoji" :style="tilt.parallaxNear">🏆</text>
      </view>

      <view class="stats-page__summary" :style="tilt.parallaxFar">
        <view class="stats-page__metric stats-page__metric--blue">
          <text class="stats-page__metric-value">{{ totalRounds }}</text>
          <text class="stats-page__metric-label">总局数</text>
        </view>
        <view class="stats-page__metric stats-page__metric--green">
          <text class="stats-page__metric-value">{{ winRate }}</text>
          <text class="stats-page__metric-label">胜率</text>
        </view>
        <view class="stats-page__metric stats-page__metric--pink">
          <text class="stats-page__metric-value">{{ totalNetLabel }}</text>
          <text class="stats-page__metric-label">累计积分</text>
        </view>
      </view>
    </view>

    <text class="stats-page__disclaimer">各房间单价不同，仅供参考</text>

    <!-- 局列表（排行榜风） -->
    <view class="stats-page__list">
      <text v-if="rooms.length" class="stats-page__list-title">局次排行</text>
      <view v-if="rooms.length === 0 && !loading" class="stats-page__empty">
        <text class="stats-page__empty-text">暂无战绩，先去打一局吧</text>
      </view>
      <view
        v-for="(r, i) in rooms"
        :key="`${r.roomId}:${r.round}`"
        :class="['room-cell', i === 0 ? 'room-cell--a' : i === 1 ? 'room-cell--b' : i === 2 ? 'room-cell--c' : '']"
        @tap="openDetail(r.roomId)"
      >
        <view class="room-cell__rank">
          <text class="room-cell__rank-num">{{ i + 1 }}</text>
        </view>
        <view class="room-cell__left">
          <text class="room-cell__title">{{ r.title || r.roomId }}</text>
          <text class="room-cell__sub">第 {{ r.round }} 局 · {{ r.memberCount }} 人</text>
        </view>
        <text :class="['room-cell__net', r.myNetCent > 0 ? 'room-cell__net--up' : r.myNetCent < 0 ? 'room-cell__net--down' : '']">
          {{ formatSignedMoney(r.myNetCent) }}
        </text>
      </view>
    </view>

    <!-- 底部导航占位 + 自绘 tabBar -->
    <view class="stats-page__tabbar-space" />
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

/* 临时诊断读数（验完删掉） */
.stats-page__tilt-debug {
  margin: $space-2 0;
  font-size: 20rpx;
  color: $color-text-3;
}

/* 整体 3D 卡片：包裹 hero + 三指标，随手机倾斜（真 3D 透视，JS 侧做平滑） */
.stats-page__hero3d {
  position: relative;
  overflow: hidden;
  background-color: $color-bg-card;
  border-radius: $radius-card;
  padding: $space-3;
  margin-bottom: $card-gap;
  box-shadow: $shadow-soft, inset 0 2rpx 0 rgba(255, 255, 255, 0.6);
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
</style>
