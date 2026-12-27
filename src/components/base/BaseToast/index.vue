<script setup lang="ts">
/**
 * BaseToast —— 居中轻提示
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
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: $space-2 $space-4;
  border-radius: $radius-md;
  z-index: 1000;
  background-color: rgba(0, 0, 0, 0.75);
}

.base-toast__text {
  font-size: $font-sm;
  color: $color-text-inverse;
}
</style>
