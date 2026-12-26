<script setup lang="ts">
/**
 * BaseTabBar —— 底部悬浮胶囊导航
 * 移植自 Decide，简化（去掉 theme wave / 深色模式 / 圆盘副本）
 */
import { computed, onMounted, ref, watch } from 'vue'
import { TABBAR_ITEMS, TABBAR_SLOT_WIDTH, type TabBarKey } from '@/constants/tabbar'
import { useTabMotion } from './useTabMotion'
import { useTabBarStore } from '@/stores/tabbar'
import { useSafeInset } from '@/composables/useSafeInset'

const props = withDefaults(defineProps<{ active: TabBarKey }>(), {})

const SLIDE_START_MS = 32
const tabBar = useTabBarStore()

// setup 期认领当前 tab
tabBar.go(props.active)

const activeKey = computed(() => tabBar.active)
const icons = useTabMotion(props.active, activeKey)
const targetIndex = computed(() => tabBar.activeIndex)

// Skyline 下 env(safe-area-inset-bottom) 冷启动不可靠，胶囊会贴到屏幕最底边，
// 切页后才解析出 inset。改用 useSafeInset 的 JS 同步 safeBottom，首帧即正确。
// 16 == $tabbar-bottom-gap（16rpx）
const { safeBottom } = useSafeInset()
const tabbarBottomPx = computed(() => safeBottom.value + uni.upx2px(16))
const tabbarStyle = computed(() => ({ bottom: `${tabbarBottomPx.value}px` }))

const sliderIndex = ref(tabBar.prevIndex)
const jellySeq = ref(0)

const sliderStyle = computed(() => ({
  width: `${TABBAR_SLOT_WIDTH}%`,
  transform: `translateX(${sliderIndex.value * 100}%)`,
}))

const jellyClass = computed(() => {
  if (jellySeq.value === 0) return ['base-tabbar__jelly']
  return [
    'base-tabbar__jelly',
    jellySeq.value % 2 === 1 ? 'base-tabbar__jelly--odd' : 'base-tabbar__jelly--even',
  ]
})

function onSelect(key: TabBarKey, url: string): void {
  if (key === activeKey.value) return
  // 目标页 onShow 更新 store，避免提前在隐藏页面播放。
  uni.switchTab({ url })
}

watch(targetIndex, (to) => {
  jellySeq.value += 1
  sliderIndex.value = to
})

onMounted(() => {
  if (sliderIndex.value === targetIndex.value) return
  jellySeq.value += 1
  setTimeout(() => {
    sliderIndex.value = targetIndex.value
  }, SLIDE_START_MS)
})

function labelClass(key: TabBarKey): string[] {
  const names = ['base-tabbar__label']
  if (key === activeKey.value) names.push('base-tabbar__label--active')
  return names
}
</script>

<template>
  <view class="base-tabbar" :style="tabbarStyle">
    <view class="base-tabbar__capsule">
      <view class="base-tabbar__slider" :style="sliderStyle">
        <view :class="jellyClass" />
      </view>
      <view
        v-for="item in TABBAR_ITEMS"
        :key="item.key"
        class="base-tabbar__item"
        hover-class="base-tabbar__item--hover"
        @tap="onSelect(item.key, item.url)"
      >
        <image
          v-if="icons[item.key]"
          class="base-tabbar__icon"
          :src="icons[item.key]"
          mode="aspectFit"
        />
        <text :class="labelClass(item.key)">{{ item.text }}</text>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.base-tabbar {
  position: fixed;
  left: 0;
  right: 0;
  /* 兜底；真实 bottom 由 :style 里的 JS safeBottom + gap 覆盖（Skyline 下 env 不可靠） */
  bottom: #{$tabbar-bottom-gap};
  display: flex;
  flex-direction: column;
  padding: 0 $space-4;
}

.base-tabbar__capsule {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  overflow: hidden;
  height: $tabbar-height;
  background-color: $color-tabbar;
  border-radius: $radius-round;
  box-shadow: $shadow-tabbar;
}

.base-tabbar__slider {
  position: absolute;
  left: 0;
  top: 0;
  height: 100%;
  display: flex;
  flex-direction: row;
  padding: $tabbar-pill-inset;
  transition: transform $duration-tabbar-slide $ease-tabbar-spring;
}

.base-tabbar__jelly {
  flex: 1;
  background-color: $color-fill;
  border-radius: $radius-round;
}

.base-tabbar__jelly--odd {
  animation: base-tabbar-jelly-odd $duration-tabbar-slide linear;
}

.base-tabbar__jelly--even {
  animation: base-tabbar-jelly-even $duration-tabbar-slide linear;
}

@keyframes base-tabbar-jelly-odd {
  0% {
    transform: scale(1, 1);
  }
  22% {
    transform: scale(1.05, 0.952);
  }
  52% {
    transform: scale(0.978, 1.014);
  }
  68% {
    transform: scale(0.94, 1.056);
  }
  85% {
    transform: scale(1.024, 0.98);
  }
  100% {
    transform: scale(1, 1);
  }
}

@keyframes base-tabbar-jelly-even {
  0% {
    transform: scale(1, 1);
  }
  22% {
    transform: scale(1.05, 0.952);
  }
  52% {
    transform: scale(0.978, 1.014);
  }
  68% {
    transform: scale(0.94, 1.056);
  }
  85% {
    transform: scale(1.024, 0.98);
  }
  100% {
    transform: scale(1, 1);
  }
}

.base-tabbar__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1;
}

.base-tabbar__item--hover {
  opacity: 0.6;
}

.base-tabbar__icon {
  width: $tabbar-icon-size;
  height: $tabbar-icon-size;
}

.base-tabbar__label {
  margin-top: $space-1;
  font-size: $font-xs;
  line-height: $line-tight;
  color: $color-text-2;
}

.base-tabbar__label--active {
  font-weight: $font-weight-semibold;
  color: $color-primary-text;
}
</style>
