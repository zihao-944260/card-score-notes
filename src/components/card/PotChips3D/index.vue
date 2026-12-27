<script setup lang="ts">
import { getCurrentInstance, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { onResize } from '@dcloudio/uni-app'
import { createChipScene, type ChipScene } from './renderer'
import { createChipMotion, smoothTilt } from './motion'
import { createMotionInput } from './sensors'

const props = defineProps<{
  memberIds: string[]
  seed: string
  stake: number
  active: boolean
}>()
let motionSeed = props.seed
let motion = createChipMotion(0, motionSeed)
const instance = getCurrentInstance()
const failed = ref(false)
let scene: ChipScene | null = null
let context: WebGLRenderingContext | null = null
let disposed = false
let inViewport = true
let observer: ReturnType<typeof uni.createIntersectionObserver> | undefined
type FrameCanvas = HTMLCanvasElement & {
  requestAnimationFrame?: (callback: () => void) => number
  cancelAnimationFrame?: (id: number) => void
}
let frameCanvas: FrameCanvas | null = null
let frame: number | null = null
let frameTimer: ReturnType<typeof setTimeout> | null = null
let target = { x: 0, y: 0 }
let current = { x: 0, y: 0 }
let lastFrame = 0
const input = createMotionInput((tilt) => {
  if (Math.abs(target.x - tilt.x) + Math.abs(target.y - tilt.y) < 0.0001) return
  target = tilt
  scheduleFrame()
})
function cancelFrame() {
  if (frame !== null) frameCanvas?.cancelAnimationFrame?.(frame)
  if (frameTimer) clearTimeout(frameTimer)
  frame = null
  frameTimer = null
  lastFrame = 0
}
function renderFrame() {
  frame = null
  frameTimer = null
  if (!props.active || disposed || !scene) return
  const now = Date.now(),
    elapsed = lastFrame ? Math.min(64, now - lastFrame) : 16.67
  lastFrame = now
  current = smoothTilt(current, target, elapsed)
  const moving = scene.draw(current.x, current.y, elapsed)
  if (moving || current.x !== target.x || current.y !== target.y) scheduleFrame()
  else lastFrame = 0
}
function scheduleFrame() {
  if (frame !== null || frameTimer || !props.active || !scene || disposed) return
  if (frameCanvas?.requestAnimationFrame) frame = frameCanvas.requestAnimationFrame(renderFrame)
  else frameTimer = setTimeout(renderFrame, 16)
}
function syncActivity() {
  if (inViewport && props.active && props.memberIds.length > 0 && scene && !failed.value) {
    input.start()
    scheduleFrame()
  } else {
    input.stop()
    cancelFrame()
    target = { x: 0, y: 0 }
    current = { x: 0, y: 0 }
  }
}
let retry: ReturnType<typeof setTimeout> | null = null

function rebuild() {
  scene?.dispose()
  scene = null
  if (!context || context.isContextLost()) {
    syncActivity()
    return
  }
  try {
    if (motionSeed !== props.seed) {
      motionSeed = props.seed
      motion = createChipMotion(0, motionSeed)
    }
    motion.setMembers(props.memberIds)
    scene = createChipScene(context, motion.chips.length, props.seed, props.stake, motion)
    scene.draw(current.x, current.y, 0)
    failed.value = false
  } catch (error) {
    failed.value = true
    console.warn('[pot-chips] 3D renderer unavailable', error)
  }
  syncActivity()
}

function initialize(attempt = 0) {
  if (disposed) return
  uni
    .createSelectorQuery()
    .in(instance?.proxy)
    .select('#pot-chips-canvas')
    .fields({ node: true, size: true }, (result) => {
      if (disposed) return
      const info = result as unknown as { node?: FrameCanvas; width: number; height: number }
      if (!info?.node || !info.width || !info.height) {
        if (attempt < 4) retry = setTimeout(() => initialize(attempt + 1), 120)
        else failed.value = true
        return
      }
      const canvas = info.node
      cancelFrame()
      frameCanvas = canvas
      const ratio = Math.min(uni.getWindowInfo().pixelRatio || 1, 2)
      const width = Math.round(info.width * ratio)
      const height = Math.round(info.height * ratio)
      // Assigning either dimension clears WebGL's drawing buffer, even when unchanged.
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      try {
        context = canvas.getContext('webgl', {
          alpha: true,
          antialias: true,
          depth: true,
          preserveDrawingBuffer: true,
        })
      } catch (error) {
        failed.value = true
        console.warn('[pot-chips] WebGL context unavailable', error)
        syncActivity()
        return
      }
      if (!context) {
        failed.value = true
        syncActivity()
        return
      }
      rebuild()
    })
    .exec()
}

function onContextLost(event: { preventDefault?: () => void }) {
  event.preventDefault?.()
  input.stop()
  cancelFrame()
  scene?.dispose()
  scene = null
  failed.value = true
}

watch(
  [() => JSON.stringify([...props.memberIds].sort()), () => props.seed, () => props.stake],
  rebuild,
)
watch(() => props.active, syncActivity)
onResize(() => initialize())
onMounted(async () => {
  await nextTick()
  if (disposed) return
  initialize()
  // 只在进出可视区域时切换传感器和绘制，避免逐帧监听房间滚动。
  if (typeof uni.createIntersectionObserver !== 'function') return
  observer = uni.createIntersectionObserver(instance?.proxy, { thresholds: [0, 0.01] })
  observer.relativeToViewport().observe('.pot-chips-scene', ({ intersectionRatio }) => {
    const visible = intersectionRatio >= 0.01
    if (disposed || inViewport === visible) return
    inViewport = visible
    syncActivity()
  })
})
onUnmounted(() => {
  disposed = true
  observer?.disconnect()
  input.stop()
  cancelFrame()
  if (retry) clearTimeout(retry)
  scene?.dispose()
  scene = null
  context = null
})
</script>

<template>
  <view class="pot-chips-scene">
    <canvas
      id="pot-chips-canvas"
      type="webgl"
      class="pot-chips-scene__canvas"
      @webglcontextlost="onContextLost"
      @webglcontextrestored="rebuild"
    />
    <view v-if="failed" class="pot-chips-scene__fallback">
      <image
        v-for="(memberId, index) in memberIds"
        :key="memberId"
        class="pot-chips-scene__fallback-chip"
        :src="`/static/icons/pot-chip-${['gold', 'red', 'blue'][index % 3]}.svg`"
      />
    </view>
  </view>
</template>

<style scoped lang="scss">
.pot-chips-scene,
.pot-chips-scene__canvas {
  width: 100%;
  height: 100%;
}
.pot-chips-scene {
  position: relative;
}
.pot-chips-scene__fallback {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
}
.pot-chips-scene__fallback-chip {
  width: 80rpx;
  height: 86rpx;
}
</style>
