<script setup lang="ts">
/**
 * schema 驱动的筛选表单（技术方案 §6.3）
 *
 * 与 AdminTable 不耦合：页面把 SearchForm 的 submit 结果喂给 AdminTable 的 filterValues。
 * daterange 会按 rangeKeys 拆成两个后端参数（服务端只认 YYYY-MM-DD 的北京日历日，§5.8）。
 */
import { reactive, watch } from 'vue'
import { DASH } from '@/utils/format'

export type SearchFieldType = 'input' | 'select' | 'daterange' | 'number'

export interface SearchField {
  key: string
  label: string
  type: SearchFieldType
  placeholder?: string
  options?: Array<{ label: string; value: string | number }>
  /** daterange 用：[fromKey, toKey] */
  rangeKeys?: [string, string]
  width?: number
}

const props = withDefaults(
  defineProps<{
    fields: SearchField[]
    modelValue?: Record<string, unknown>
    loading?: boolean
  }>(),
  { modelValue: () => ({}), loading: false },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: Record<string, unknown>): void
  (e: 'search', value: Record<string, unknown>): void
  (e: 'reset', value: Record<string, unknown>): void
}>()

const local = reactive<Record<string, unknown>>({})

watch(
  () => props.modelValue,
  (next) => {
    for (const key of Object.keys(local)) delete local[key]
    Object.assign(local, next ?? {})
  },
  { immediate: true, deep: true },
)

/** 把表单内部形状（daterange 是数组）摊平成后端查询参数 */
function flatten(): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const field of props.fields) {
    const value = local[field.key]
    if (field.type === 'daterange') {
      const [fromKey, toKey] = field.rangeKeys ?? [`${field.key}From`, `${field.key}To`]
      const pair = Array.isArray(value) ? (value as string[]) : null
      result[fromKey] = pair?.[0] ?? ''
      result[toKey] = pair?.[1] ?? ''
      continue
    }
    result[field.key] = value === undefined || value === null ? '' : value
  }
  return result
}

function submit() {
  const payload = flatten()
  emit('update:modelValue', payload)
  emit('search', payload)
}

function reset() {
  for (const field of props.fields) {
    local[field.key] = field.type === 'daterange' ? null : ''
  }
  const payload = flatten()
  emit('update:modelValue', payload)
  emit('reset', payload)
}
</script>

<template>
  <el-form class="search-form" :inline="true" @submit.prevent="submit">
    <el-form-item v-for="field in fields" :key="field.key" :label="field.label">
      <el-input
        v-if="field.type === 'input'"
        v-model="local[field.key] as string"
        :placeholder="field.placeholder ?? '精确/模糊匹配'"
        :style="{ width: `${field.width ?? 200}px` }"
        clearable
        @keyup.enter="submit"
      />
      <el-select
        v-else-if="field.type === 'select'"
        v-model="local[field.key] as string"
        :placeholder="field.placeholder ?? DASH"
        :style="{ width: `${field.width ?? 140}px` }"
        clearable
      >
        <el-option
          v-for="option in field.options ?? []"
          :key="String(option.value)"
          :label="option.label"
          :value="option.value"
        />
      </el-select>
      <el-date-picker
        v-else-if="field.type === 'daterange'"
        v-model="local[field.key]"
        type="daterange"
        value-format="YYYY-MM-DD"
        range-separator="至"
        start-placeholder="开始日期"
        end-placeholder="结束日期"
        :style="{ width: `${field.width ?? 260}px` }"
        clearable
      />
      <el-input-number
        v-else
        v-model="local[field.key] as number"
        :min="1"
        :controls="false"
        :style="{ width: `${field.width ?? 120}px` }"
      />
    </el-form-item>

    <el-form-item>
      <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
      <el-button @click="reset">重置</el-button>
      <slot name="actions" />
    </el-form-item>
  </el-form>
</template>

<style scoped>
.search-form {
  padding: 4px 4px 0;
}

.search-form :deep(.el-form-item) {
  margin-bottom: 12px;
}
</style>
