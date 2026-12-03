<script setup lang="ts">
/**
 * BaseToast —— 顶部轻提示
 */
defineProps<{
  visible: boolean
  message: string
  variant?: 'info' | 'success' | 'error'
}>()
</script>

<template>
  <view v-if="visible" :class="['base-toast', `base-toast--${variant}`]">
    <text class="base-toast__text">{{ message }}</text>
  </view>
</template>

<style lang="scss" scoped>
.base-toast {
  position: fixed;
  top: $space-6;
  left: 50%;
  transform: translateX(-50%);
  padding: $space-2 $space-4;
  border-radius: $radius-md;
  z-index: 1000;
  background-color: rgba(0, 0, 0, 0.75);
}

.base-toast__text {
  font-size: $font-sm;
  color: #ffffff;
}
</style>
