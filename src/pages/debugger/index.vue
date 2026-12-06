<script setup lang="ts">
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
</script>

<template>
  <view class="debugger-page">
    <BaseNavbar title="开发快乐区" show-back />
  </view>
</template>

<style lang="scss" scoped>
.debugger-page {
  min-height: 100vh;
  background-color: $color-bg-page;
}
</style>
