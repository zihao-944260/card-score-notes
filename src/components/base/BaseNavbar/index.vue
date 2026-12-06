<script setup lang="ts">
/**
 * BaseNavbar —— 自定义导航栏（navigationStyle: custom，形态对齐 Decide）
 *
 * 结构：状态栏留白（statusBarHeight）+ 44px 标题行；标题绝对居中（左右对称，不随插槽偏移）。
 * 默认铺满且透明（让页面渐变底透出来）；页面根节点需按 `statusBarHeight + 44px` 抬高 padding-top，
 * 与 useSafeInset().topInset 配合：`padding-top: calc(${topInset} + 44px)`。
 *
 * Skyline 下 env(safe-area-inset-top) 不可靠，状态栏高用 JS 取 statusBarHeight 写死。
 */
import { computed, onMounted, ref } from 'vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'

withDefaults(defineProps<{ title: string; showBack?: boolean }>(), {
  showBack: false,
})

const NAV_BODY_PX = 44

const statusBar = ref(0)
const statusStyle = computed(() => `height: ${statusBar.value}px`)
const totalStyle = computed(() => `height: calc(${statusBar.value}px + ${NAV_BODY_PX}px)`)

onMounted(() => {
  const info = uni.getSystemInfoSync()
  statusBar.value = info.statusBarHeight || 0
})

function onBack(): void {
  const pages = getCurrentPages()
  if (pages.length > 1) uni.navigateBack({ delta: 1 })
}
</script>

<template>
  <view class="base-navbar" :style="totalStyle">
    <view class="base-navbar__status" :style="statusStyle" />
    <view class="base-navbar__body">
      <view
        v-if="showBack"
        class="base-navbar__back"
        hover-class="base-navbar__back--hover"
        @tap="onBack"
      >
        <BaseIcon name="back" />
      </view>
      <text class="base-navbar__title">{{ title }}</text>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.base-navbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  background-color: transparent;
  z-index: 100;
}

.base-navbar__status {
  width: 100%;
}

.base-navbar__body {
  position: relative;
  height: 44px;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
}

.base-navbar__back {
  position: absolute;
  left: $space-3;
  top: 50%;
  transform: translateY(-50%);
  width: 40rpx;
  height: 40rpx;
  font-size: 40rpx;
  line-height: 1;
  padding: $space-2;
  display: flex;
  align-items: center;
  justify-content: center;
}

.base-navbar__back--hover {
  opacity: 0.6;
}

.base-navbar__title {
  max-width: 70%;
  font-size: 34rpx;
  font-weight: $font-weight-semibold;
  line-height: 1.2;
  color: $color-text-1;
  text-align: center;
  @include ellipsis;
}
</style>
