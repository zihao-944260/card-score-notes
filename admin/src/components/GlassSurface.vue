<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { mountGlassCard } from './liquid-glass/mount-glass-card'

const props = withDefaults(defineProps<{ as?: string; light?: boolean; live?: boolean }>(), {
  as: 'div',
  light: false,
  live: false,
})
const host = ref<HTMLElement>()
const canvas = ref<HTMLCanvasElement>()
let cleanup: (() => void) | undefined

onMounted(() => {
  if (host.value && canvas.value)
    cleanup = mountGlassCard(host.value, canvas.value, {
      light: props.light,
      live: props.live,
      backdrop: host.value.closest('.login') ?? document.body,
      backdropCanvas: () =>
        host.value
          ?.closest('.login')
          ?.querySelector('[data-motion-component="ascii-sharks"]')
          ?.querySelector('[data-motion-surface]')
          ?.shadowRoot?.querySelector<HTMLCanvasElement>('.ao-canvas') ?? null,
    })
})
onBeforeUnmount(() => cleanup?.())
</script>

<template>
  <component :is="as" ref="host" class="glass-surface" :class="{ 'glass-surface--light': light }">
    <canvas ref="canvas" aria-hidden="true" class="glass-surface__canvas" />
    <slot />
  </component>
</template>

<style scoped>
.glass-surface {
  position: relative;
  isolation: isolate;
  color: var(--shell-ink);
  border: 1px solid transparent;
  border-radius: 28px;
  background: rgba(255, 255, 255, 0.62);
  box-shadow:
    0 16.5px 36px rgba(0, 0, 0, 0.08),
    0 26.4px 55.9px rgba(0, 0, 0, 0.08);
  backdrop-filter: blur(3px) saturate(1.5);
  -webkit-backdrop-filter: blur(3px) saturate(1.5);
}

.glass-surface__canvas {
  position: absolute;
  z-index: -1;
  width: 0;
  height: 0;
  max-width: none;
  pointer-events: none;
}

.glass-surface[data-glass-ready] {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

html.dark .glass-surface:not(.glass-surface--light) {
  background: rgba(40, 40, 40, 0.62);
}
html.dark .glass-surface:not(.glass-surface--light)[data-glass-ready] {
  background: transparent;
}

@media (prefers-reduced-transparency: reduce) {
  .glass-surface,
  html.dark .glass-surface:not(.glass-surface--light) {
    background: var(--shell-card);
  }
  .glass-surface__canvas {
    visibility: hidden;
  }
}
</style>
