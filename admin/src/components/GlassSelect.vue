<script setup lang="ts">
/** Vue port of LeiBox GlassSelect: one WebGL lens grows a list from its trigger. */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useGlassControl } from './liquid-glass/use-glass-control'

defineOptions({ inheritAttrs: false })
type Option = { value: string | number; label: string; disabled?: boolean }
const props = withDefaults(
  defineProps<{
    options: Option[]
    placeholder?: string
    clearable?: boolean
    disabled?: boolean
    label?: string
  }>(),
  { placeholder: '请选择', clearable: false, disabled: false, label: '' },
)
const value = defineModel<string | number | undefined>()
const emit = defineEmits<{ select: [value: string | number] }>()
const open = ref(false)
const instant = ref(false)
const mounted = ref(false)
const active = ref(0)
const menu = ref<HTMLElement>()
const id = `glass-select-${Math.random().toString(36).slice(2)}`
const host = useGlassControl('select', undefined, {
  menu: () => menu.value ?? null,
  expanded: () => open.value,
  instant: () => instant.value,
})
const selected = computed(() => props.options.find((option) => option.value === value.value))
let timer: ReturnType<typeof setTimeout> | undefined
let typed = ''
let typedTimer: ReturnType<typeof setTimeout> | undefined
function close(byKey = false) {
  if (!open.value && !mounted.value) return
  instant.value = byKey
  open.value = false
  clearTimeout(timer)
  timer = setTimeout(
    () => {
      mounted.value = false
    },
    byKey ? 0 : 420,
  )
}
async function show(byKey = false) {
  if (props.disabled) return
  clearTimeout(timer)
  instant.value = byKey
  mounted.value = true
  open.value = true
  const selectedIndex = props.options.findIndex(
    (option) => option.value === value.value && !option.disabled,
  )
  active.value =
    selectedIndex >= 0
      ? selectedIndex
      : Math.max(
          0,
          props.options.findIndex((option) => !option.disabled),
        )
  await nextTick()
  menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]')[active.value]?.focus()
}
function toggle() {
  if (open.value) close()
  else void show()
}
function choose(option: Option, byKey = false) {
  if (option.disabled) return
  value.value = option.value
  emit('select', option.value)
  close(byKey)
  ;(host.value as HTMLElement | undefined)
    ?.querySelector<HTMLButtonElement>('.glass-select__trigger')
    ?.focus()
}
function outside(event: PointerEvent) {
  if (!(host.value as HTMLElement | undefined)?.contains(event.target as Node)) close()
}
function keydown(event: KeyboardEvent) {
  if (!open.value) {
    if (
      event.key === 'ArrowDown' ||
      event.key === 'ArrowUp' ||
      event.key === 'Enter' ||
      event.key === ' '
    ) {
      event.preventDefault()
      void show(true)
    }
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    close(true)
    ;(host.value as HTMLElement)
      ?.querySelector<HTMLButtonElement>('.glass-select__trigger')
      ?.focus()
    return
  }
  if (event.key === 'Tab') {
    close(true)
    return
  }
  if (
    event.key === 'ArrowDown' ||
    event.key === 'ArrowUp' ||
    event.key === 'Home' ||
    event.key === 'End'
  ) {
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    let index =
      event.key === 'Home' ? 0 : event.key === 'End' ? props.options.length - 1 : active.value
    for (let i = 0; i < props.options.length; i++) {
      if (event.key !== 'Home' && event.key !== 'End')
        index = (index + direction + props.options.length) % props.options.length
      if (!props.options[index]?.disabled) break
      if (event.key === 'Home') index++
      if (event.key === 'End') index--
    }
    active.value = index
    menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]')[index]?.focus()
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    const option = props.options[active.value]
    if (option) choose(option, true)
    return
  }
  if (event.key.length === 1 && /\S/.test(event.key)) {
    typed += event.key.toLocaleLowerCase()
    clearTimeout(typedTimer)
    typedTimer = setTimeout(() => {
      typed = ''
    }, 500)
    const index = props.options.findIndex(
      (option) => !option.disabled && option.label.toLocaleLowerCase().startsWith(typed),
    )
    if (index >= 0) {
      active.value = index
      menu.value?.querySelectorAll<HTMLButtonElement>('[role="option"]')[index]?.focus()
    }
  }
}
function clear(event: MouseEvent) {
  event.stopPropagation()
  value.value = undefined
}
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) close()
  },
)
document.addEventListener('pointerdown', outside)
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', outside)
  clearTimeout(timer)
  clearTimeout(typedTimer)
})
</script>

<template>
  <div
    ref="host"
    class="glass-select glass-control"
    :class="{ 'glass-select--open': open }"
    :data-open="open ? '' : undefined"
    v-bind="$attrs"
  >
    <button
      class="glass-select__trigger"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="id"
      :aria-label="label || placeholder"
      :disabled="disabled"
      @click="toggle"
      @keydown="keydown"
    >
      <slot name="trigger" :selected="selected"
        ><span :class="{ 'glass-select__placeholder': !selected }">{{
          selected?.label ?? placeholder
        }}</span></slot
      >
      <svg
        aria-hidden="true"
        class="glass-select__chevron"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
    <button
      v-if="clearable && selected"
      class="glass-select__clear"
      type="button"
      aria-label="清空选择"
      @click="clear"
    >
      ×
    </button>
    <div
      v-if="mounted"
      :id="id"
      ref="menu"
      class="glass-select__menu"
      :class="{ 'glass-select__menu--open': open }"
      :data-glass-popup="''"
      :data-glass-skip="''"
      role="listbox"
      :aria-label="label || placeholder"
      @keydown="keydown"
    >
      <button
        v-for="(option, index) in options"
        :key="String(option.value)"
        class="glass-select__option"
        :class="{ 'glass-select__option--active': active === index }"
        type="button"
        role="option"
        :aria-selected="value === option.value"
        :disabled="option.disabled"
        :style="{ '--glass-i': index }"
        @pointerenter="active = index"
        @click="choose(option)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.glass-select {
  position: relative;
  display: inline-flex;
  width: 100%;
  min-height: 48px;
  overflow: visible;
  align-items: center;
  border-radius: 999px;
}
.glass-select[data-glass-ready] {
  border-color: transparent;
  box-shadow: none;
}
.glass-select__trigger {
  position: relative;
  z-index: 1;
  display: flex;
  width: 100%;
  height: 48px;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 16px 0 20px;
  border: 0;
  border-radius: inherit;
  background: transparent;
  color: var(--shell-ink);
  font-family: inherit;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}
.glass-select__trigger:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
.glass-select__trigger:focus-visible {
  outline: 2px solid var(--shell-focus-ring);
  outline-offset: 2px;
}
.glass-select__placeholder {
  color: var(--shell-muted);
}
.glass-select__chevron {
  width: 16px;
  height: 16px;
  flex: none;
  opacity: 0.6;
  transition: transform 0.25s ease;
}
.glass-select--open .glass-select__chevron {
  transform: rotate(180deg);
}
.glass-select__clear {
  position: absolute;
  z-index: 2;
  right: 34px;
  border: 0;
  background: transparent;
  color: var(--shell-muted);
  cursor: pointer;
}
.glass-select__menu {
  position: absolute;
  z-index: 100;
  top: calc(100% + 12px);
  left: 0;
  width: 100%;
  min-width: 100%;
  padding: 6px;
  border: 1px solid rgba(22, 24, 29, 0.1);
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.86);
  box-shadow:
    0 20px 48px rgba(0, 0, 0, 0.105),
    0 3px 10px rgba(0, 0, 0, 0.045);
  backdrop-filter: blur(16px);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.16s ease;
}
.glass-select__menu--open {
  opacity: 1;
  pointer-events: auto;
}
html.dark .glass-select__menu {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(23, 23, 23, 0.86);
}
.glass-select[data-glass-ready] .glass-select__menu {
  background: transparent;
  border-color: transparent;
  backdrop-filter: none;
}
.glass-select__option {
  display: block;
  width: 100%;
  min-height: 40px;
  padding: 8px 14px;
  border: 0;
  border-radius: 16px;
  background: transparent;
  color: var(--shell-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  font-weight: 500;
  opacity: clamp(
    0,
    calc(
      (var(--glass-items, 0) - var(--glass-i, 0) * var(--glass-gap, 0.06)) / var(--glass-fade, 0.22)
    ),
    1
  );
  translate: 0
    calc(
      (
          1 -
            clamp(
              0,
              calc(
                (var(--glass-items, 0) - var(--glass-i, 0) * var(--glass-gap, 0.06)) /
                  var(--glass-fade, 0.22)
              ),
              1
            )
        ) *
        6px
    );
  transition: background 0.15s ease;
}
.glass-select__option:hover,
.glass-select__option--active {
  background: rgba(0, 0, 0, 0.08);
}
html.dark .glass-select__option:hover,
html.dark .glass-select__option--active {
  background: rgba(255, 255, 255, 0.12);
}
.glass-select__option[aria-selected='true'] {
  font-weight: 600;
}
.glass-select:not([data-glass-ready]) .glass-select__option {
  opacity: 1;
  translate: none;
}
.glass-select__option:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.glass-select__option:focus-visible {
  outline: 2px solid var(--shell-focus-ring);
}
@media (prefers-reduced-motion: reduce) {
  .glass-select__menu,
  .glass-select__option,
  .glass-select__chevron {
    transition: none;
  }
}
</style>
