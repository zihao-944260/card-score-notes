<script setup lang="ts" generic="T extends Record<string, any>">
/**
 * 统一表格组件（技术方案 §6.3）
 *
 * 不发起业务请求、不认识业务字段：只吃 columns + fetcher。
 * 内置 loading / 错误重试 / 分页 / 服务端排序 / 时间列与积分列格式 / 列插槽逃生口。
 * 页面若发现需要改这个组件才能接入新业务，说明组件里混进了业务假设，优先修组件。
 */
import { computed, nextTick, ref, watch } from 'vue'
import type { TableInstance } from 'element-plus'
import { useTableRequest, type ListFetcher } from '@/composables/useTableRequest'
import { formatDateTime, formatPoints } from '@/utils/format'
import type { TableColumn } from './types'

const props = withDefaults(
  defineProps<{
    columns: TableColumn<T>[]
    fetcher: ListFetcher<T>
    /** SearchForm 传下来的筛选值，变化即回第 1 页重查 */
    filterValues?: Record<string, unknown>
    rowKey?: string | ((row: T) => string)
    height?: string | number
    emptyText?: string
    /** 外部自增一下即可强制刷新（保留当前页） */
    refreshKey?: number
    defaultPageSize?: number
    defaultSort?: string
    immediate?: boolean
    /** 行级 class，用于撤回流水灰化这类页面语义 */
    rowClass?: (row: T) => string
  }>(),
  {
    emptyText: '暂无数据',
    defaultPageSize: 20,
    immediate: true,
    // 以下均为可选透传项，默认值刻意保持「未传即无该行为」，不改变现有调用方语义
    filterValues: () => ({}),
    rowKey: undefined,
    height: undefined,
    refreshKey: 0,
    defaultSort: undefined,
    rowClass: undefined,
  },
)

const emit = defineEmits<{
  (e: 'row-click', row: T): void
  (e: 'loaded', rows: T[]): void
}>()

const tableRef = ref<TableInstance>()
const state = useTableRequest<T>(props.fetcher, {
  defaultPageSize: props.defaultPageSize,
  defaultSort: props.defaultSort,
  defaultFilters: props.filterValues ?? {},
  immediate: props.immediate,
})
const { loading, error, list, total, page, pageSize } = state

// el-table 固定列 + height 在数据异步回来后偶发表头错位，数据变更后补一次布局
watch(
  () => state.list.value,
  async (rows) => {
    await nextTick()
    tableRef.value?.doLayout()
    emit('loaded', rows as T[])
  },
)

watch(
  () => props.filterValues,
  (next) => {
    void state.setFilters({ ...(next ?? {}) })
  },
  { deep: true },
)

watch(
  () => props.refreshKey,
  () => void state.refresh(),
)

function cellValue(row: T, column: TableColumn<T>): unknown {
  return column.prop ? row[column.prop] : undefined
}

/** 时间列 / 积分列按命名约定自动格式化，页面不用再写 formatter */
function cellText(row: T, column: TableColumn<T>): string {
  const value = cellValue(row, column)
  if (column.formatter) return column.formatter(row, value)
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number' && /Cent$/.test(column.prop ?? '')) return formatPoints(value)
  if (typeof value === 'string' && /At$/.test(column.prop ?? '') && value.includes('T')) {
    return formatDateTime(value)
  }
  return String(value)
}

function tagOf(row: T, column: TableColumn<T>) {
  if (!column.tagMap) return null
  const value = String(cellValue(row, column) ?? '')
  return column.tagMap[value] ?? { text: value || '—', type: 'info' as const }
}

const cellClass = (column: TableColumn<T>) =>
  computed(() => [column.link ? 'link-cell' : '', /Cent$/.test(column.prop ?? '') ? 'num' : ''])
    .value

const rowClassName = ({ row }: { row: T }) => (props.rowClass ? props.rowClass(row) : '')

function onSortChange(payload: { prop: string; order: string | null }) {
  const direction =
    payload.order === 'ascending' ? 'asc' : payload.order === 'descending' ? 'desc' : ''
  void state.setSort(payload.prop && direction ? `${payload.prop}:${direction}` : undefined)
}

function onPage(next: number) {
  void state.setPage(next)
}

function onSize(next: number) {
  void state.setPageSize(next)
}

function onRowClick(row: T) {
  emit('row-click', row)
}

defineExpose({
  loading,
  data: list,
  total,
  query: state.query,
  refresh: state.refresh,
  reload: state.reload,
  reset: state.reset,
})
</script>

<template>
  <div class="admin-table">
    <el-alert v-if="error" type="error" :closable="false" show-icon class="admin-table__error">
      <template #title>加载失败：{{ error }}</template>
      <template #default>
        <el-button size="small" type="primary" plain @click="state.run()">重试</el-button>
      </template>
    </el-alert>

    <el-table
      v-else
      ref="tableRef"
      v-loading="loading"
      :data="list"
      :row-key="rowKey"
      :height="height"
      :empty-text="emptyText"
      :row-class-name="rowClassName"
      border
      stripe
      @row-click="onRowClick"
      @sort-change="onSortChange"
    >
      <el-table-column
        v-for="(column, index) in columns"
        :key="column.prop ?? column.slot ?? `${column.label}-${index}`"
        :prop="column.prop"
        :label="column.label"
        :width="column.width"
        :min-width="column.minWidth"
        :align="column.align"
        :sortable="column.sortable"
        :fixed="column.fixed"
        :show-overflow-tooltip="column.showOverflowTooltip ?? true"
      >
        <template #default="{ row }">
          <slot
            v-if="column.slot"
            :name="`column-${column.slot}`"
            :row="row as T"
            :column="column"
            :text="cellText(row as T, column)"
          />
          <el-tag v-else-if="column.tagMap" :type="tagOf(row as T, column)!.type" size="small">
            {{ tagOf(row as T, column)!.text }}
          </el-tag>
          <span v-else :class="cellClass(column)">{{ cellText(row as T, column) }}</span>
        </template>
      </el-table-column>
    </el-table>

    <div v-if="total > 0" class="admin-table__pagination">
      <el-pagination
        background
        layout="total, sizes, prev, pager, next, jumper"
        :total="total"
        :current-page="page"
        :page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        @current-change="onPage"
        @size-change="onSize"
      />
    </div>
  </div>
</template>

<style scoped>
.admin-table__error {
  margin-bottom: 12px;
}

.admin-table :deep(.link-cell) {
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
