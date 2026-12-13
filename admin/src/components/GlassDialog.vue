<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { mountGlassCard } from './liquid-glass/mount-glass-card'

withDefaults(
  defineProps<{
    title: string
    width?: string
    closeOnClickModal?: boolean
  }>(),
  {
    width: '420px',
    closeOnClickModal: false,
  },
)

const visible = defineModel<boolean>({ required: true })
const dialogRef = ref<{ dialogContentRef?: { $el?: HTMLElement } } | null>(null)
let cleanup: (() => void) | undefined
let canvas: HTMLCanvasElement | undefined

function opened() {
  const host = dialogRef.value?.dialogContentRef?.$el
  if (!(host instanceof HTMLElement)) return
  canvas = document.createElement('canvas')
  canvas.className = 'glass-dialog__canvas'
  canvas.setAttribute('aria-hidden', 'true')
  host.prepend(canvas)
  cleanup = mountGlassCard(host, canvas)
}

function closed() {
  cleanup?.()
  cleanup = undefined
  canvas?.remove()
  canvas = undefined
}
onBeforeUnmount(closed)
</script>

<template>
  <el-dialog
    ref="dialogRef"
    v-model="visible"
    class="glass-dialog"
    :title="title"
    :width="width"
    :close-on-click-modal="closeOnClickModal"
    align-center
    @opened="opened"
    @closed="closed"
  >
    <slot />
    <template v-if="$slots.footer" #footer><slot name="footer" /></template>
  </el-dialog>
</template>

<style>
.el-overlay:has(.glass-dialog) {
  background: rgba(16, 31, 38, 0.18);
}

.el-dialog.glass-dialog {
  position: relative;
  isolation: isolate;
  max-width: calc(100vw - 32px);
  padding: 20px;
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

.glass-dialog__canvas {
  position: absolute;
  z-index: -1;
  width: 0;
  height: 0;
  max-width: none;
  pointer-events: none;
}

.el-dialog.glass-dialog[data-glass-ready] {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.glass-dialog .el-dialog__title {
  color: var(--shell-ink);
  font-weight: 650;
}
.glass-dialog .el-dialog__body {
  padding-top: 20px;
}

html.dark .el-dialog.glass-dialog {
  border-color: rgba(255, 255, 255, 0.45);
  background: rgba(40, 40, 40, 0.62);
  box-shadow:
    0 16.5px 36px rgba(0, 0, 0, 0.22),
    0 26.4px 55.9px rgba(0, 0, 0, 0.24);
}

html.dark .el-dialog.glass-dialog[data-glass-ready] {
  border-color: transparent;
  background: transparent;
}

@media (prefers-reduced-transparency: reduce) {
  .el-dialog.glass-dialog {
    background: var(--shell-card);
  }
  .glass-dialog__canvas {
    visibility: hidden;
  }
}
</style>
