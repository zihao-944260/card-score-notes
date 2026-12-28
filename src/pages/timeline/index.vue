<script setup lang="ts">
import { computed, ref } from 'vue'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import { timelineVersions, type TimelineVersion } from '@/data/timeline'

const { vars } = useThemeVars()
const { topInset, statusBar } = useSafeInset()
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const safeAreaStyle = computed(() => ({ height: `${statusBar.value}px` }))

// 一段路径结束时，下一个筹码入场。内容晚 60ms 跟上。
const stepMs = 300
const followMs = 60
const releases = timelineVersions.map((item, index) => {
  const delay = 90 + index * stepMs
  return {
    item,
    icon: `/static/icons/${item.icon || 'spade-default'}.svg`,
    nodeDelay: `${delay}ms`,
    textDelay: `${delay + followMs}ms`,
    pathStyle: {
      animationDelay: `${delay + followMs}ms`,
      animationDuration: `${stepMs - followMs}ms`,
    },
  }
})

const activeVersion = ref<TimelineVersion | null>(null)

function openDetails(item: TimelineVersion): void {
  activeVersion.value = item
}

function closeSheet(): void {
  activeVersion.value = null
}
</script>

<template>
  <view class="timeline-page" :style="rootStyle">
    <BaseNavbar title="版本时间线" show-back />

    <scroll-view class="timeline-scroll" scroll-y :show-scrollbar="false">
      <view class="timeline-list">
        <view
          v-for="(release, index) in releases"
          :key="release.item.version"
          class="timeline-item"
          aria-role="button"
          :aria-label="`查看 v${release.item.version} ${release.item.title} 的更新详情`"
          @tap="openDetails(release.item)"
        >
          <view class="route" aria-hidden="true">
            <view
              v-if="index < releases.length - 1"
              class="route__segment"
              :class="{ 'route__segment--reverse': index % 2 === 1 }"
            >
              <view class="route__reveal" :style="release.pathStyle">
                <image
                  class="route__path"
                  src="/static/icons/timeline-path.svg"
                  mode="scaleToFill"
                  :style="release.pathStyle"
                />
              </view>
            </view>
            <view
              class="route__chip"
              :class="{ 'route__chip--left': index % 2 === 1 }"
              :style="{ animationDelay: release.nodeDelay }"
            >
              <image class="route__rim" src="/static/icons/timeline-chip.svg" />
              <image class="route__icon" :src="release.icon" mode="aspectFit" />
            </view>
          </view>

          <view class="release" :style="{ animationDelay: release.textDelay }">
            <view
              class="release__body"
              :class="{ 'release__body--latest': index === 0 }"
              hover-class="release__body--pressed"
              :hover-start-time="0"
              :hover-stay-time="90"
            >
              <image
                v-if="index === 0"
                class="release__cards"
                src="/static/icons/timeline-cards.svg"
                mode="aspectFit"
                aria-hidden="true"
              />
              <view class="release__meta">
                <text class="release__version" :class="{ release__light: index === 0 }">
                  v{{ release.item.version }}
                </text>
                <text v-if="index === 0" class="release__badge">最新</text>
                <text class="release__date" :class="{ release__light: index === 0 }">
                  {{ release.item.date }}
                </text>
              </view>
              <view class="release__heading">
                <text class="release__title" :class="{ release__light: index === 0 }">
                  {{ release.item.title }}
                </text>
                <BaseIcon
                  v-if="index === 0"
                  class="release__arrow"
                  name="arrow-right"
                  tone="white"
                />
                <BaseIcon v-else class="release__arrow" name="chevron-right" tone="muted" />
              </view>
              <text class="release__desc" :class="{ release__light: index === 0 }">
                {{ release.item.description }}
              </text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>

    <view v-if="activeVersion" class="sheet-overlay">
      <view class="sheet-overlay__mask" @tap="closeSheet" />
      <scroll-view
        class="sheet-overlay__viewport"
        :scroll-y="false"
        :show-scrollbar="false"
        :bounces="false"
        @tap="closeSheet"
      >
        <draggable-sheet
          id="timeline-sheet"
          class="sheet-overlay__native"
          style="position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 1000"
          :initial-child-size="0.65"
          :min-child-size="0.35"
          :max-child-size="1"
          :snap="true"
          :snap-sizes="[0.65]"
        >
          <scroll-view
            class="sheet-overlay__scroll"
            :scroll-y="true"
            :show-scrollbar="false"
            type="list"
            associative-container="draggable-sheet"
            @tap.stop
          >
            <view class="sheet">
              <view class="sheet__safe" :style="safeAreaStyle">
                <view class="sheet__grabber">
                  <view class="sheet__grabber-pill" />
                </view>
              </view>

              <view class="sheet__head">
                <text class="sheet__title"
                  >v{{ activeVersion.version }} · {{ activeVersion.title }}</text
                >
                <text class="sheet__date">{{ activeVersion.date }}</text>
              </view>

              <view class="sheet__list">
                <view v-for="(detail, i) in activeVersion.details" :key="i" class="sheet__item">
                  <text class="sheet__item-title">{{ detail.title }}</text>
                  <text class="sheet__item-desc">{{ detail.desc }}</text>
                </view>
              </view>
            </view>
          </scroll-view>
        </draggable-sheet>
      </scroll-view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.timeline-page {
  height: 100vh;
  min-height: 100vh;
  background-color: $color-bg-card;
  background-image: linear-gradient(180deg, $color-primary-light, $color-bg-card 560rpx);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
}

.timeline-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}

.timeline-list {
  padding: $space-3 $page-gutter $space-5 $space-2;
  padding-bottom: calc($space-5 + env(safe-area-inset-bottom));
}

.timeline-item {
  display: flex;
  align-items: stretch;
}

.route {
  position: relative;
  flex-shrink: 0;
  width: 120rpx;
}

// 每段从本行筹码中心延伸到下一行同一高度，跟随摘要实际行数伸缩。
.route__segment {
  position: absolute;
  top: 48rpx;
  left: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

.route__segment--reverse {
  transform: scaleX(-1);
}

// 遮罩与曲线等速反向移动，露出完整路径，绘制过程中不拉伸曲线。
.route__reveal {
  width: 100%;
  height: 100%;
  overflow: hidden;
  animation: reveal-route linear both;
}

.route__path {
  display: block;
  width: 100%;
  height: 100%;
  animation: draw-route linear both;
}

.route__chip {
  position: absolute;
  z-index: 1;
  top: 12rpx;
  left: 48rpx;
  width: 72rpx;
  height: 72rpx;
  border-radius: 50%;
  box-shadow: 0 5rpx 15rpx rgba(43, 109, 232, 0.16);
  animation: land-chip 360ms ease-out both;
}

.route__chip--left {
  left: 0;
}

.route__rim {
  display: block;
  width: 100%;
  height: 100%;
}

.route__icon {
  position: absolute;
  top: 20rpx;
  left: 20rpx;
  width: 32rpx;
  height: 32rpx;
}

.release {
  flex: 1;
  min-width: 0;
  margin-left: $space-2;
  padding-bottom: $space-1;
  animation: reveal-release 320ms cubic-bezier(0.2, 0.75, 0.25, 1) both;
}

.release__body {
  position: relative;
  overflow: hidden;
  padding: $space-3-half;
  border-radius: $radius-card;
  transition:
    transform $duration-fast ease-out,
    opacity $duration-fast ease-out;
}

.release__body--latest {
  background-color: $color-primary;
  background-image: linear-gradient(115deg, #205ed6, #2e6fdf);
  box-shadow: $shadow-soft;
}

.release__body--pressed {
  transform: scale(0.976);
  opacity: 0.86;
}

.release__cards {
  position: absolute;
  width: 232rpx;
  height: 226rpx;
  bottom: -50rpx;
  right: -44rpx;
  opacity: 0.1;
}

.release__meta,
.release__heading {
  position: relative;
  display: flex;
  align-items: center;
}

.release__version {
  font-size: $font-body;
  line-height: 40rpx;
  color: $color-primary-text;
  font-weight: $font-weight-bold;
}

.release__badge {
  margin-left: $space-1-half;
  padding: 2rpx $space-1;
  border-radius: $radius-sm;
  background-color: #fff;
  font-size: 12px;
  font-weight: $font-weight-semibold;
  color: #205ed6;
  line-height: 1.35;
}

.release__date {
  flex: 1;
  text-align: right;
  font-size: $font-sm;
  color: $color-text-2;
}

.release__heading {
  margin-top: $space-1-half;
}

.release__title {
  flex: 1;
  font-weight: $font-weight-bold;
  font-size: $font-md;
  color: $color-text-1;
  line-height: $line-tight;
}

.release__arrow {
  flex-shrink: 0;
  font-size: $font-md;
  margin-left: $space-1;
}

.release__desc {
  position: relative;
  display: block;
  margin-top: $space-1;
  font-size: $font-body;
  color: $color-text-2;
  line-height: 1.5;
}

.release__light {
  color: #fff;
}

@keyframes reveal-route {
  from {
    transform: translateY(-101%);
  }
  to {
    transform: translateY(0);
  }
}

@keyframes draw-route {
  from {
    transform: translateY(101%);
  }
  to {
    transform: translateY(0);
  }
}

@keyframes land-chip {
  0% {
    transform: scale(0.25) rotate(-24deg);
    opacity: 0;
  }
  55% {
    transform: scale(1.13) rotate(4deg);
    opacity: 1;
  }
  78% {
    transform: scale(0.96) rotate(-1deg);
  }
  100% {
    transform: scale(1) rotate(0deg);
    opacity: 1;
  }
}

@keyframes reveal-release {
  from {
    opacity: 0;
    transform: translateY(18rpx);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* ── Draggable sheet ───────────────────────────────────── */

.sheet-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 999;
  overflow: hidden;
}

.sheet-overlay__mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 0;
  background: $color-mask;
  animation: sheet-overlay-mask-in 0.2s ease-out;
}

.sheet-overlay__viewport {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
}

.sheet-overlay__native {
  display: block;
  width: 100%;
  height: 100%;
}

.sheet-overlay__scroll {
  @include popup-sheet($color-bg-page, 0);
  width: 100%;
  height: 100%;
  animation: sheet-overlay-rise-in 0.24s cubic-bezier(0.22, 0.8, 0.3, 1);
}

@keyframes sheet-overlay-mask-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes sheet-overlay-rise-in {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

/* ── Sheet content ─────────────────────────────────────── */

.sheet {
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 100%;
  padding-bottom: $popup-bottom;
  box-sizing: border-box;
}

.sheet__safe {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 100%;
}

.sheet__grabber {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.sheet__grabber-pill {
  @include popup-grip;
}

.sheet__head {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  padding: $popup-gap 0;
}

.sheet__title {
  @include popup-title;
}

.sheet__date {
  font-size: $font-sm;
  color: $color-text-2;
}

.sheet__list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.sheet__item {
  @include card;
  padding: $card-compact-padding;
  margin-bottom: $card-gap;
}

.sheet__item:last-child {
  margin-bottom: 0;
}

.sheet__item-title {
  @include card-title;
  display: block;
  margin-bottom: $space-1;
}

.sheet__item-desc {
  display: block;
  font-size: $font-sm;
  color: $color-text-2;
  line-height: 1.6;
}
</style>
