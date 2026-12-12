<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs } from 'vue'
import { useGlassControl } from './liquid-glass/use-glass-control'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ clearable?: boolean }>(), { clearable: true })
const value = defineModel<string | number | undefined>()
const attrs = useAttrs()
const input = ref<{ focus?: () => void }>()
const canClear = computed(() => props.clearable && attrs.type !== 'password')
const filled = computed(
  () => canClear.value && value.value !== '' && value.value !== undefined && value.value !== null,
)
const host = useGlassControl('input', undefined, { filled: () => filled.value })
let invalidObserver: MutationObserver | undefined
let shake: Animation | undefined
onMounted(async () => {
  await nextTick()
  const el = host.value as HTMLElement | undefined
  const field = el?.closest<HTMLElement>('.el-form-item') ?? el
  if (!field) return
  let wasInvalid = field.classList.contains('is-error')
  invalidObserver = new MutationObserver(() => {
    const invalid = field.classList.contains('is-error')
    if (invalid && !wasInvalid && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shake?.cancel()
      shake = field.animate(
        [0, -2, 2, -2, 2, 0].map((x) => ({
          transform: `translateX(${x}px)`,
          easing: 'cubic-bezier(.42,0,1,1)',
        })),
        { duration: 200 },
      )
    }
    wasInvalid = invalid
  })
  invalidObserver.observe(field, { attributes: true, attributeFilter: ['class'] })
})
onBeforeUnmount(() => {
  invalidObserver?.disconnect()
  shake?.cancel()
})
function clear() {
  value.value = ''
  input.value?.focus?.()
}
</script>

<template>
  <div ref="host" class="glass-input glass-control" :style="$attrs.style">
    <el-input ref="input" v-model="value" :clearable="false" v-bind="$attrs" />
    <button
      v-if="canClear"
      type="button"
      class="glass-input__drop"
      :class="{ 'glass-input__drop--out': filled }"
      :aria-hidden="!filled"
      :tabindex="filled ? 0 : -1"
      aria-label="清空输入"
      @click="clear"
    >
      ×
    </button>
  </div>
</template>
