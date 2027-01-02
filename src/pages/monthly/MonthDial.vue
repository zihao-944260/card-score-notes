<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { dialPosition } from './model'

const props = defineProps<{ index: number; today: number }>()

// 参考帧中圆半径约 530，月间夹角 18°，每月四格。圆心在屏幕右侧。
const degrees = 18
const scale = 0.726
const pitch = uni.upx2px(820 * scale) * Math.sin((degrees * Math.PI) / 180)
const origin = props.index
const position = ref(origin)
const dragging = ref(false)
// 圆盘整体转动，辐条始终固定在对应月份的角度。只渲染视口附近的月份。
const rotation = computed(() => (position.value - origin) * degrees)
const labels = computed(() =>
  Array.from({ length: 9 }, (_, i) => {
    const offset = i - 4
    const key = props.index + offset
    const distance = Math.abs(key - position.value)
    const focus = Math.max(0, 1 - distance)
    const opacity = Math.max(0, 1 - Math.min(1, distance) * 0.54 - Math.max(0, distance - 1) * 0.36)
    return {
      key,
      label: String((key % 12) + 1).padStart(2, '0'),
      angle: `transform: rotate(${(origin - key) * degrees}deg)`,
      digit: `transform: scale(${0.48 + 0.52 * focus});opacity:${opacity}`,
      marks: Math.min(1, Math.max(0, 2.2 - distance)),
    }
  }),
)
function follow(dy: number) {
  dragging.value = true
  position.value = props.index + dialPosition(dy, pitch)
}
function settle(step = 0) {
  dragging.value = false
  position.value = props.index + step
}

watch(
  () => props.index,
  (index) => {
    if (!dragging.value) position.value = index
  },
)
defineExpose({ follow, settle })
</script>
<template>
  <view :class="['dial', { dragging }]" :style="'transform:scale(' + scale + ')'">
    <view class="rim"><view class="bevel" /></view>
    <view class="rotor" :style="'transform:rotate(' + rotation + 'deg)'">
      <view v-for="item in labels" :key="item.key" class="spoke" :style="item.angle">
        <view class="marks" :style="'opacity:' + item.marks">
          <view
            v-for="tick in 3"
            :key="tick"
            class="tick"
            :style="'transform:rotate(' + tick * 4.5 + 'deg)'"
          />
          <view :class="['dot', { today: item.key === today }]" />
        </view>
        <text class="digit" :style="item.digit">{{ item.label }}</text>
      </view>
    </view>
    <view class="indicator" />
  </view>
</template>
<style scoped lang="scss">
.dial {
  position: fixed;
  right: 0;
  bottom: env(safe-area-inset-bottom);
  transform-origin: right bottom;
  /* 圆心距右边缘 590rpx，半径 740rpx，指示点和刻度共享圆周。 */
  width: 390rpx;
  height: 1120rpx;
  overflow: hidden;
  pointer-events: none;
  z-index: 4;
  opacity: 0.18;
  transition: opacity 0.2s ease-out;
}
.dragging {
  opacity: 1;
  transition-duration: 0.08s;
}
.rim {
  position: absolute;
  left: 240rpx;
  top: calc(50% - 740rpx);
  width: 1480rpx;
  height: 1480rpx;
  border-radius: 50%;
  background: #f2f3f5;
  box-shadow:
    -18rpx 0 48rpx rgba(36, 46, 65, 0.24),
    inset 3rpx 0 5rpx white;
}
.bevel {
  position: absolute;
  left: 46rpx;
  top: 46rpx;
  width: 1388rpx;
  height: 1388rpx;
  border-radius: 50%;
  background: #eff0f2;
  box-shadow: -7rpx 0 18rpx #fff;
}
.rotor,
.spoke,
.marks {
  position: absolute;
  width: 0;
  height: 0;
  overflow: visible;
  transform-origin: 0 0;
}
.rotor {
  left: 980rpx;
  top: 50%;
  transition: transform 0.32s cubic-bezier(0.19, 0.85, 0.24, 1.06);
}
.digit {
  position: absolute;
  right: 758rpx;
  top: -90rpx;
  width: 216rpx;
  line-height: 180rpx;
  text-align: center;
  color: #17191d;
  font-size: 138rpx;
  font-weight: 900;
  font-family: Arial, sans-serif;
  letter-spacing: -4rpx;
  transform-origin: 100% 50%;
  transition:
    transform 0.29s ease,
    opacity 0.28s ease;
}
.marks {
  transition: opacity 0.26s ease;
}
.dragging .rotor,
.dragging .digit,
.dragging .marks {
  transition: none;
}
.tick {
  position: absolute;
  left: -730rpx;
  top: -1rpx;
  width: 16rpx;
  height: 2rpx;
  background: #c5c8cc;
  transform-origin: 730rpx 50%;
}
.dot,
.indicator {
  position: absolute;
  border-radius: 50%;
}
.dot {
  left: -745rpx;
  top: -5rpx;
  width: 10rpx;
  height: 10rpx;
  background: #c7c9cc;
}
.today {
  left: -750rpx;
  top: -10rpx;
  width: 20rpx;
  height: 20rpx;
  box-sizing: border-box;
  background: #f2f3f5;
  border: 3rpx solid #5bd359;
}
.indicator {
  top: calc(50% - 12rpx);
  left: 228rpx;
  width: 24rpx;
  height: 24rpx;
  background: #59d35a;
  box-shadow: 0 0 29rpx 13rpx rgba(84, 213, 88, 0.34);
}
</style>
