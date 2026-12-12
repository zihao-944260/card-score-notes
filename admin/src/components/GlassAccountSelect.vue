<script setup lang="ts">
import { ref } from 'vue'
import GlassSelect from './GlassSelect.vue'
const props = defineProps<{ label: string }>()
const emit = defineEmits<{ password: []; logout: [] }>()
const action = ref<string | number | undefined>(undefined)
const options = [
  { value: 'password', label: '修改密码' },
  { value: 'logout', label: '退出登录' },
]
function select(value: string | number) {
  action.value = undefined
  if (value === 'password') emit('password')
  if (value === 'logout') emit('logout')
}
</script>

<template>
  <GlassSelect
    v-model="action"
    class="glass-account-select"
    :options="options"
    :placeholder="props.label"
    label="账号操作"
    @select="select"
  />
</template>

<style scoped>
.glass-account-select {
  width: auto;
  min-width: 160px;
}
</style>
