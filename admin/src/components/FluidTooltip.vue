<script setup lang="ts">
// Adapted from LeiBox FluidTooltipEngine (src/lib/motion-core/fluid-tooltip.mjs).
// https://leibox.pantoria.cn/docs/animations/fluid-tooltip
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { gsap } from 'gsap'

const props = defineProps<{ labels: string[] }>()
const tip = ref<HTMLDivElement>()
const track = ref<HTMLDivElement>()
const state = { y: 0, width: 0, opacity: 0 }
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
let timer: number | undefined
let active: { target: HTMLElement; index: number } | undefined

function paint() {
  if (!tip.value || !track.value) return
  tip.value.style.transform = `translateY(${state.y}px)`
  tip.value.style.width = `${state.width}px`
  tip.value.style.opacity = String(state.opacity)
  // 文字固定在对应菜单行，胶囊移动时只露出裁切范围内的部分。
  track.value.style.transform = `translateY(${-state.y}px)`
}

function show(event: PointerEvent | FocusEvent, index: number) {
  if ('pointerType' in event && event.pointerType === 'touch') return
  const target = event.currentTarget as HTMLElement
  if (event.type === 'focus' && !target.matches(':focus-visible')) return
  clearTimeout(timer)
  active = { target, index }
  position(target, index)
}

function position(target: HTMLElement, index: number) {
  if (!tip.value || !track.value || !target.parentElement) return
  const items = target.parentElement.querySelectorAll(':scope > [role="menuitem"]')
  const rows = track.value.children
  const rect = target.getBoundingClientRect()
  tip.value.style.setProperty('--menu-row-height', `${rect.height}px`)
  items.forEach((item, i) => {
    const box = item.getBoundingClientRect()
    const row = rows[i] as HTMLElement
    row.style.top = `${box.top}px`
  })
  const width = (rows[index] as HTMLElement).offsetWidth
  const y = rect.top
  tip.value.style.left = `${Math.min(rect.right + 16, innerWidth - width - 8)}px`
  const first = state.opacity < 0.01
  if (first) Object.assign(state, { y, width })
  gsap.to(state, {
    y,
    width,
    opacity: 1,
    duration: reduced.matches ? 0 : first ? 0.15 : 0.43,
    ease: first ? 'power2.out' : 'expo.out',
    overwrite: true,
    onUpdate: paint,
  })
}

function hide() {
  clearTimeout(timer)
  active = undefined
  gsap.killTweensOf(state)
  state.opacity = 0
  paint()
}

function leave() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    active = undefined
    gsap.to(state, {
      opacity: 0,
      duration: reduced.matches ? 0 : 0.15,
      ease: 'power2.out',
      overwrite: true,
      onUpdate: paint,
    })
  }, 75)
}

function resize() {
  if (active) position(active.target, active.index)
}

watch(() => props.labels, hide)
onMounted(() => window.addEventListener('resize', resize))
onBeforeUnmount(() => {
  window.removeEventListener('resize', resize)
  hide()
})
defineExpose({ show, leave, hide })
</script>

<template>
  <Teleport to="body">
    <div ref="tip" class="fluid-tip" aria-hidden="true">
      <div ref="track" class="fluid-tip__track">
        <span v-for="(label, i) in labels" :key="i">{{ label }}</span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.fluid-tip {
  position: fixed;
  top: 0;
  z-index: 1999;
  height: var(--menu-row-height);
  overflow: hidden;
  border-radius: 999px;
  background: var(--shell-ink);
  color: var(--shell-on-ink);
  box-shadow: var(--shell-shadow);
  opacity: 0;
  pointer-events: none;
  will-change: transform, width, opacity;
}
.fluid-tip__track {
  position: absolute;
  inset: 0;
}
.fluid-tip__track span {
  position: absolute;
  left: 0;
  width: max-content;
  padding: 0 14px;
  font-size: 13px;
  font-weight: 600;
  line-height: var(--menu-row-height);
  white-space: nowrap;
}
</style>
