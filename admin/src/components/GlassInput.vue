<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import { useGlassControl } from './liquid-glass/use-glass-control'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ clearable?: boolean; passwordDrop?: boolean }>(), {
  clearable: true,
})
const value = defineModel<string | number | undefined>()
const attrs = useAttrs()
const input = ref<{ focus?: () => void }>()
const revealed = ref(false)
const canClear = computed(() => props.clearable && attrs.type !== 'password')
const filled = computed(
  () =>
    (canClear.value || props.passwordDrop) &&
    value.value !== '' &&
    value.value !== undefined &&
    value.value !== null,
)
watch(filled, (hasValue) => {
  if (!hasValue) revealed.value = false
})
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
function activateDrop() {
  if (props.passwordDrop) revealed.value = !revealed.value
  else value.value = ''
  input.value?.focus?.()
}
</script>

<template>
  <div ref="host" class="glass-input glass-control" :style="$attrs.style">
    <el-input
      ref="input"
      v-model="value"
      :clearable="false"
      v-bind="$attrs"
      :type="props.passwordDrop ? (revealed ? 'text' : 'password') : $attrs.type"
    />
    <button
      v-if="canClear || props.passwordDrop"
      type="button"
      class="glass-input__drop"
      :class="{ 'glass-input__drop--out': filled }"
      :aria-hidden="!filled"
      :tabindex="filled ? 0 : -1"
      :aria-label="props.passwordDrop ? (revealed ? '隐藏密码' : '显示密码') : '清空输入'"
      @mousedown.prevent
      @click="activateDrop"
    >
      <el-icon v-if="props.passwordDrop" aria-hidden="true"
        ><View v-if="revealed" /><Hide v-else
      /></el-icon>
      <el-icon v-else aria-hidden="true"><Close /></el-icon>
    </button>
  </div>
</template>
