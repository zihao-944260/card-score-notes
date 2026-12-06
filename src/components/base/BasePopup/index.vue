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
  animation: base-popup-mask-in 0.2s ease-out;
}

.base-popup__panel {
  background-color: $color-bg-sheet;
  width: 100%;
  border-radius: $radius-lg $radius-lg 0 0;
  padding: $space-4;
  box-shadow: $shadow-popup;
  animation: base-popup-rise-in 0.24s cubic-bezier(0.22, 0.8, 0.3, 1);
}

@keyframes base-popup-mask-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes base-popup-rise-in {
  from {
    transform: translateY(100%);
  }
  to {
    transform: translateY(0);
  }
}

.base-popup__panel--center {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  border-radius: $radius-lg;
  max-width: 80%;
  opacity: 1;
  animation-name: base-popup-center-in;
}

@keyframes base-popup-center-in {
  from {
    transform: translate(-50%, -46%);
  }
  to {
    transform: translate(-50%, -50%);
  }
}
</style>
