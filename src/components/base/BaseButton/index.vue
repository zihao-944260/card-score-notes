<script setup lang="ts">
/**
 * BaseButton —— 通用按钮（主色/描边/禁用态）
 */
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger'
    disabled?: boolean
  }>(),
  { variant: 'primary', disabled: false }
)

const emit = defineEmits<{ tap: [] }>()

function onTap(): void {
  if (props.disabled) return
  emit('tap')
}
</script>

<template>
  <view
    :class="[
      'base-button',
      `base-button--${variant}`,
      { 'base-button--disabled': disabled }
    ]"
    @tap="onTap"
  >
    <slot />
  </view>
</template>

<style lang="scss" scoped>
.base-button {
  @include capsule;
  padding: $space-3 $space-6;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: $min-tap-height;
}

.base-button--primary {
  background-color: $color-primary;
  color: $color-text-inverse;
  font-weight: $font-weight-semibold;
}

.base-button--secondary {
  background-color: $color-bg-card;
  border: 2rpx solid $color-primary;
  color: $color-primary;
  font-weight: $font-weight-medium;
}

.base-button--danger {
  background-color: $color-danger;
  color: $color-text-inverse;
  font-weight: $font-weight-semibold;
}

.base-button--disabled {
  opacity: 0.4;
}
</style>
