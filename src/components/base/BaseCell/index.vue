<script setup lang="ts">
import BaseIcon from '@/components/base/BaseIcon/index.vue'
/**
 * BaseCell —— 列表项（标题+副标题+右箭头）
 */
defineProps<{
  title: string
  subtitle?: string
  arrow?: boolean
}>()

const emit = defineEmits<{ tap: [] }>()
</script>

<template>
  <view class="base-cell" @tap="emit('tap')">
    <view class="base-cell__content">
      <text class="base-cell__title">{{ title }}</text>
      <text v-if="subtitle" class="base-cell__subtitle">{{ subtitle }}</text>
    </view>
    <BaseIcon v-if="arrow" class="base-cell__arrow" name="arrow-right" />
  </view>
</template>

<style lang="scss" scoped>
.base-cell {
  @include tap-target;
  padding: $space-3 $space-4;
  background-color: $color-bg-card;
  gap: $space-3;
}

.base-cell__content {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.base-cell__title {
  font-size: $font-base;
  color: $color-text-1;
  font-weight: $font-weight-medium;
}

.base-cell__subtitle {
  font-size: $font-sm;
  color: $color-text-3;
}

.base-cell__arrow {
  font-size: $font-md;
  color: $color-text-3;
}
</style>
