<script setup lang="ts">
/**
 * BaseAvatar —— 圆形头像（含占位首字母）
 */
defineProps<{
  src?: string
  name?: string
  size?: 'sm' | 'md' | 'lg'
}>()
</script>

<template>
  <view :class="['base-avatar', `base-avatar--${size}`]">
    <image v-if="src" :src="src" class="base-avatar__img" mode="aspectFill" />
    <text v-else class="base-avatar__placeholder">{{ name ? name[0] : '?' }}</text>
  </view>
</template>

<style lang="scss" scoped>
.base-avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 50%;
  background-color: $color-fill;
}

.base-avatar--sm { width: $avatar-sm; height: $avatar-sm; }
.base-avatar--md { width: $avatar-md; height: $avatar-md; }
.base-avatar--lg { width: $avatar-lg; height: $avatar-lg; }

.base-avatar__img {
  width: 100%;
  height: 100%;
}

.base-avatar__placeholder {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-2;
}
</style>
