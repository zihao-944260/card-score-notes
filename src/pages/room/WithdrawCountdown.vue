<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ deadline: number }>()
const emit = defineEmits<{ withdraw: [] }>()
const seconds = ref(0)

// 倒计时只刷新当前按钮。按绝对截止时间校准，过期、切页或移除流水后停止。
watch(
  () => props.deadline,
  (deadline, _, onCleanup) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function tick() {
      const remaining = Math.max(0, deadline - Date.now())
      seconds.value = Math.ceil(remaining / 1000)
      if (remaining > 0) timer = setTimeout(tick, remaining % 1000 || 1000)
    }
    tick()
    onCleanup(() => clearTimeout(timer))
  },
  { immediate: true },
)
</script>

<template>
  <view v-if="seconds > 0" class="withdraw-button" @tap.stop="emit('withdraw')">
    撤回 {{ seconds }}s
  </view>
</template>

<style scoped lang="scss">
.withdraw-button {
  margin-top: 6rpx;
  padding: 6rpx 14rpx;
  border-radius: $radius-round;
  background: $color-danger;
  color: $color-text-inverse;
  font-size: 19rpx;
  font-weight: $font-weight-semibold;
  line-height: 1.2;
}
</style>
