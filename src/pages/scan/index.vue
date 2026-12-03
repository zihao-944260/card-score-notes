<script setup lang="ts">
/**
 * 扫码中转页：uni.scanCode → /rooms/join → 跳转房间页
 * 页面外壳阶段，功能在阶段 4 实现。
 */
import { computed } from 'vue'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: ${topInset.value};`)
</script>

<template>
  <view class="scan-page" :style="rootStyle">
    <text class="scan-page__hint">请使用微信「扫一扫」扫描房间二维码</text>
  </view>
</template>

<style lang="scss" scoped>
.scan-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: $color-bg-page;
}

.scan-page__hint {
  font-size: $font-base;
  color: $color-text-2;
}
</style>
