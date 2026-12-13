<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { GlassActionButton, type GlassActionState } from './liquid-glass/glass-action-button'
import { sweepFrom, sweepPage } from './liquid-glass/glass-sweep'

const host = ref<HTMLElement>()
let root: Root | undefined
function render(state: GlassActionState) {
  flushSync(() => root?.render(createElement(GlassActionButton, { state })))
}
onMounted(() => {
  root = createRoot(host.value!)
  render('idle')
})
onBeforeUnmount(() => {
  root?.unmount()
  root = undefined
})

async function run(work: Promise<void>) {
  const button = host.value?.querySelector('button')
  if (!button) return work
  render('pending')
  let complete!: () => void
  const finished = new Promise<void>((resolve) => {
    complete = resolve
  })
  let playing = false
  try {
    playing = sweepPage({
      ...sweepFrom(button, 'center'),
      colors: ['#0b3fb8', '#0a6cff', '#5aa9ff', '#d6e9ff'],
      tune: { finishOnClear: true },
      work,
      change: () => render('success'),
      onFinish: complete,
    })
  } catch (error) {
    console.warn('登录转场不可用', error)
  }
  try {
    await work
    if (playing) return await finished
    render('success')
    // 无 WebGL 或开启减少动态效果时，仍等实际播放的对勾和文字动画结束。
    const animations = button.getAnimations?.({ subtree: true }) ?? []
    await Promise.allSettled(
      animations
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished),
    )
  } catch (error) {
    render('idle')
    throw error
  }
}

defineExpose({ run })
</script>

<template>
  <div ref="host" class="login-action-host" />
</template>

<style>
.login-action {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  width: 100%;
  height: 48px;
  border: 0;
  border-radius: 999px;
  padding: 0 42px 0 24px;
  background: #0a6cff;
  color: white;
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}
.login-action:focus-visible {
  outline: 2px solid #3291ff;
  outline-offset: 3px;
}
.login-action[aria-disabled='true'] {
  cursor: default;
}
.login-action__label {
  flex: 1;
  text-align: center;
  padding-right: 36px;
  transition: padding-right 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.login-action [data-glass-fallback] {
  position: absolute;
  inset: 8px 48px 8px auto;
  width: 1px;
  background: currentColor;
  opacity: 0.2;
}
.login-action [data-glass-drop] {
  position: absolute;
  top: 0;
  right: 0;
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  pointer-events: none;
  transition: translate 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.login-action [data-glass-drop] svg {
  display: block;
  width: 18px;
  height: 18px;
}
.login-action__label,
.login-action [data-glass-drop] {
  scale: var(--glass-bend, 1);
}
.login-action:not([data-state='idle']) .login-action__label {
  padding-right: 0;
}
.login-action:not([data-state='idle']) [data-glass-drop] {
  translate: -3px;
}
@media (prefers-reduced-motion: reduce) {
  .login-action__label,
  .login-action [data-glass-drop] {
    transition: none;
  }
}
</style>
