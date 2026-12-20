<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { loadAnimation, setup } from 'lottie-miniprogram'
import motion from './motion.json'

const props = defineProps<{ size?: number }>()
const frameUrl = ref('')
const boxStyle = computed(() => ({
  width: `${props.size ?? 34}rpx`,
  height: `${props.size ?? 34}rpx`,
}))
let timer: ReturnType<typeof setTimeout> | undefined
let player: ReturnType<typeof loadAnimation> | undefined
let disposed = false

onMounted(() => {
  try {
    const canvas = wx.createOffscreenCanvas({
      type: '2d',
      width: motion.w,
      height: motion.h,
    }) as WechatMiniprogram.OffscreenCanvas & { toDataURL(): string }
    if (!canvas.toDataURL) return
    setup(canvas)
    player = loadAnimation({
      animationData: JSON.parse(JSON.stringify(motion)),
      loop: false,
      autoplay: false,
      rendererSettings: { context: canvas.getContext('2d') },
    })

    const startedAt = Date.now()
    const draw = () => {
      if (disposed || !player) return
      const frame = Math.floor(((Date.now() - startedAt) * motion.fr) / 1000) % 30
      try {
        player.goToAndStop(frame, true)
        frameUrl.value = canvas.toDataURL()
      } catch (error) {
        console.warn('结算加载动画不可用', error)
        frameUrl.value = ''
        return
      }
      timer = setTimeout(draw, 33)
    }
    draw()
  } catch (error) {
    console.warn('结算加载动画初始化失败', error)
  }
})

onUnmounted(() => {
  disposed = true
  clearTimeout(timer)
  player?.destroy()
})
</script>

<template>
  <image v-if="frameUrl" class="loading-ring" :style="boxStyle" :src="frameUrl" mode="aspectFit" />
  <image
    v-else
    class="loading-ring loading-ring--fallback"
    :style="boxStyle"
    src="/static/icons/settle-loading-ring.svg"
    mode="aspectFit"
  />
</template>

<style scoped>
.loading-ring {
  display: block;
  flex: none;
  width: 34rpx;
  height: 34rpx;
}
.loading-ring--fallback {
  animation: loading-ring-rotate 750ms linear infinite;
}
@keyframes loading-ring-rotate {
  to {
    transform: rotate(360deg);
  }
}
</style>
