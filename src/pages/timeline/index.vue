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
        <view class="timeline-list__line" />
        <view v-for="item in timelineVersions" :key="item.version" class="timeline-item">
          <view class="timeline-item__info">
            <text class="timeline-item__version">v{{ item.version }}</text>
            <text class="timeline-item__date">{{ item.date }}</text>
          </view>

          <view class="timeline-item__line">
            <view class="timeline-item__dot" />
          </view>

          <view class="timeline-item__body" @tap="openDetails(item)">
            <text class="timeline-item__title">{{ item.title }}</text>
            <text class="timeline-item__desc">{{ item.description }}</text>
            <view class="timeline-item__more">
              <text class="timeline-item__more-label">详情</text>
              <BaseIcon class="timeline-item__more-icon" name="chevron-right" tone="muted" />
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
  background-color: $color-bg-page;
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
  position: relative;
  padding: $space-4;
  padding-bottom: calc($space-4 + env(safe-area-inset-bottom));
}

.timeline-list__line {
  position: absolute;
  left: 174rpx;
  top: $space-4;
  bottom: 0;
  width: 4rpx;
  background: $color-fill-deep;
  border-radius: 2rpx;
}

.timeline-item {
  display: flex;
  align-items: flex-start;
}

.timeline-item__info {
  width: 130rpx;
  flex-shrink: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding-right: 20rpx;
  padding-top: 28rpx;
}

.timeline-item__version {
  font-size: $font-base;
  font-weight: $font-weight-bold;
  color: $color-text-1;
  line-height: 1.2;
}

.timeline-item__date {
  font-size: $font-xs;
  color: $color-text-3;
  margin-top: 4rpx;
  line-height: 1.3;
}

.timeline-item__line {
  width: 28rpx;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.timeline-item__dot {
  width: 16rpx;
  height: 16rpx;
  flex-shrink: 0;
  border-radius: 50%;
  background: $color-primary;
  margin-top: 28rpx;
}

.timeline-item__body {
  flex: 1;
  background: $color-bg-card;
  border-radius: 20rpx;
  padding: 28rpx 24rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  display: flex;
  flex-direction: column;
  margin-bottom: $space-3;
}

.timeline-item:last-child .timeline-item__body {
  margin-bottom: 0;
}

.timeline-item__title {
  font-size: $font-base;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  line-height: 1.3;
}

.timeline-item__desc {
  font-size: $font-sm;
  color: $color-text-2;
  margin-top: 8rpx;
  line-height: 1.5;
}

.timeline-item__more {
  display: flex;
  align-items: center;
  gap: 4rpx;
  margin-top: 16rpx;
}

.timeline-item__more-label {
  font-size: $font-xs;
  color: $color-primary;
}

.timeline-item__more-icon {
  width: 28rpx;
  height: 28rpx;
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
  background: rgba(20, 25, 36, 0.48);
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
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: $space-4;
  background-color: $color-bg-page;
  border-radius: $radius-lg $radius-lg 0 0;
  box-shadow: $shadow-popup;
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
  padding-bottom: calc(env(safe-area-inset-bottom) + $space-2);
  box-sizing: border-box;
}

.sheet__safe {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding-top: 18rpx;
}

.sheet__grabber {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.sheet__grabber-pill {
  width: 80rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: $color-text-3;
}

.sheet__head {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
  padding: 20rpx 0 24rpx;
}

.sheet__title {
  font-size: $font-md;
  font-weight: $font-weight-bold;
  color: $color-text-1;
}

.sheet__date {
  font-size: $font-xs;
  color: $color-text-3;
}

.sheet__list {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.sheet__item {
  background: $color-bg-card;
  border-radius: 20rpx;
  padding: 24rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  margin-bottom: $space-2;
}

.sheet__item:last-child {
  margin-bottom: 0;
}

.sheet__item-title {
  display: block;
  font-size: $font-sm;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  margin-bottom: 8rpx;
}

.sheet__item-desc {
  display: block;
  font-size: $font-xs;
  color: $color-text-2;
  line-height: 1.6;
}
</style>
