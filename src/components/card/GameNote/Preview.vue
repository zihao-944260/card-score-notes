<script setup lang="ts">
import { ref, watch, getCurrentInstance, nextTick } from 'vue'
const props = defineProps<{ note: string; full?: boolean }>()
const expanded = ref(false)
const instance = getCurrentInstance()
const overflow = ref(false)
watch(
  () => props.note,
  async (value) => {
    expanded.value = false
    overflow.value = false
    if (!value || props.full || !instance?.proxy) return
    await nextTick()
    uni
      .createSelectorQuery()
      .in(instance.proxy)
      .select('.content')
      .boundingClientRect((rect) => {
        if (!Array.isArray(rect) && rect && value === props.note)
          overflow.value = (rect.height ?? 0) > uni.upx2px(132) + 1
      })
      .exec()
  },
  { immediate: true },
)
</script>
<template>
  <view v-if="note" class="body">
    <view :class="{ clamp: !full && !expanded }"
      ><text class="content">{{ note }}</text></view
    >
    <text v-if="overflow" class="toggle" @tap="expanded = !expanded">{{
      expanded ? '收起' : '展开全文'
    }}</text>
  </view>
</template>
<style scoped lang="scss">
.body {
  border-top: 1px solid rgba(65, 95, 112, 0.13);
  margin-top: 24rpx;
  padding-top: 18rpx;
}

.content {
  display: block;
  white-space: pre-wrap;
  word-break: break-all;
  color: $color-text-1;
  font-size: 28rpx;
  line-height: 44rpx;
}
.clamp {
  overflow: hidden;
  max-height: 132rpx;
}
.toggle {
  color: $color-primary;
  display: block;
  font-size: 24rpx;
  margin-top: 10rpx;
}
</style>
