<script setup lang="ts">
/**
 * BasePopup —— 半屏浮层（sheet）
 */
defineProps<{
  visible: boolean
  position?: 'bottom' | 'center'
}>()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <view v-if="visible" class="base-popup__mask" @tap="emit('close')">
    <view :class="['base-popup__panel', `base-popup__panel--${position}`]" @tap.stop>
      <slot />
    </view>
  </view>
</template>

<style lang="scss" scoped>
.base-popup__mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: $color-mask;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  z-index: 999;
}

.base-popup__panel {
  background-color: $color-bg-sheet;
  width: 100%;
  border-radius: $radius-lg $radius-lg 0 0;
  padding: $space-4;
  box-shadow: $shadow-popup;
}

.base-popup__panel--center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  border-radius: $radius-lg;
  max-width: 80%;
}
</style>
