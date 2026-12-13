<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { GlassSelect } from './liquid-glass/glass-select'

const props = defineProps<{ label: string }>()
const emit = defineEmits<{ password: []; logout: [] }>()
const host = ref<HTMLElement | null>(null)
let root: Root | undefined

const options = [
  { value: 'password', label: '修改密码' },
  { value: 'logout', label: '退出登录' },
]

function render() {
  root?.render(
    createElement(GlassSelect, {
      label: '账号操作',
      placeholder: props.label,
      options,
      value: null,
      className: 'admin-account-glass',
      onValueChange: (value: string | null) => {
        if (value === 'password') emit('password')
        if (value === 'logout') emit('logout')
      },
    }),
  )
}

onMounted(() => {
  if (!host.value) return
  root = createRoot(host.value)
  render()
})
watch(() => props.label, render)
onBeforeUnmount(() => root?.unmount())
</script>

<template>
  <div ref="host" class="glass-account-select" />
</template>

<style>
.glass-account-select {
  position: relative;
  flex: none;
  width: min(224px, calc(100vw - 144px));
  z-index: 40;
}
.glass-account-select .admin-account-glass {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
}
.glass-account-select .admin-account-glass > div:first-child {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.glass-account-select [data-glass-host] {
  position: relative;
  display: flex;
  width: 100%;
  height: 42px;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px 0 16px;
  border: 1px solid rgba(0, 0, 0, 0.1);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.6);
  color: #171717;
  font:
    500 14px/1.5 system-ui,
    sans-serif;
  cursor: pointer;
  outline: none;
  user-select: none;
}
.glass-account-select [data-glass-host]:focus-visible {
  outline: 2px solid #3291ff;
  outline-offset: 2px;
}
.glass-account-select [data-glass-host][data-glass-ready] {
  border-color: transparent;
  background: transparent;
}
.glass-account-select [data-glass-host] svg {
  width: 14px;
  height: 14px;
  flex: none;
  opacity: 0.6;
}
html.dark .glass-account-select [data-glass-host] {
  border-color: rgba(255, 255, 255, 0.15);
  background: rgba(255, 255, 255, 0.1);
  color: white;
}
html.dark .glass-account-select [data-glass-host][data-glass-ready] {
  border-color: transparent;
  background: transparent;
}
[data-glass-popup] {
  z-index: 2100;
  box-sizing: border-box;
  padding: 5px;
  border: 0;
  border-radius: 21px;
  color: #171717;
  font:
    14px/1.5 system-ui,
    sans-serif;
  outline: none;
}
html.dark [data-glass-popup] {
  color: white;
}
[data-glass-popup] [role='listbox'] {
  max-height: 288px;
  overflow-y: auto;
  border-radius: 16px;
  outline: none;
}
[data-glass-popup] [role='option'] {
  position: relative;
  display: flex;
  min-height: 36px;
  align-items: center;
  padding: 0 12px;
  border-radius: 14px;
  font-weight: 500;
  cursor: pointer;
  outline: none;
  user-select: none;
}
[data-glass-popup] [role='option'][data-highlighted] {
  background: rgba(0, 0, 0, 0.08);
}
html.dark [data-glass-popup] [role='option'][data-highlighted] {
  background: rgba(255, 255, 255, 0.12);
}
[data-glass-popup] [role='option'][data-selected] {
  font-weight: 600;
}
[data-glass-popup] [role='option'][data-disabled] {
  cursor: not-allowed;
  opacity: 0.4;
}
</style>
