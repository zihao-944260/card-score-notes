<script setup lang="ts">
import { ref } from 'vue'
import SearchForm, { type SearchField } from './SearchForm/index.vue'
import AdminTable from './AdminTable/index.vue'
import type { TableColumn } from './AdminTable/types'
import FeedbackDrawer from './FeedbackDrawer.vue'
import { adminApi } from '@/api/admin'
import type { FeedbackRow } from '@/types/admin-api'
import { FEEDBACK_STATUS_TAG, mailStatus } from '@/utils/dict'

const props = defineProps<{ openId?: string }>()
const filters = ref<Record<string, unknown>>({})
const selected = ref<FeedbackRow>()
const refreshKey = ref(0)
const all = { label: '全部', value: '' }
const fields: SearchField[] = [
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '标题或正文', width: 180 },
  {
    key: 'category',
    label: '分类',
    type: 'select',
    width: 128,
    options: [
      all,
      ...['展示问题', '逻辑问题', '建议', '其他', '未分类'].map((value) => ({
        label: value,
        value,
      })),
    ],
  },
  {
    key: 'status',
    label: '状态',
    type: 'select',
    width: 120,
    options: [
      all,
      ...Object.entries(FEEDBACK_STATUS_TAG).map(([value, item]) => ({ label: item.text, value })),
    ],
  },
  {
    key: 'range',
    label: '提交时间',
    type: 'daterange',
    rangeKeys: ['createdFrom', 'createdTo'],
    width: 250,
  },
]
if (!props.openId)
  fields.push({ key: 'openId', label: '提交人', type: 'input', placeholder: '完整 openId' })
const columns: TableColumn<FeedbackRow>[] = [
  {
    prop: 'title',
    label: '标题',
    minWidth: 145,
    formatter: (row) => row.title || '无标题',
    link: true,
  },
  { prop: 'category', label: '分类', width: 104, slot: 'category' },
  { prop: 'summary', label: '内容摘要', minWidth: 180 },
  { prop: 'openId', label: '提交人', minWidth: 190, slot: 'author' },
  { prop: 'imageCount', label: '图片', width: 65, align: 'center' },
  { prop: 'notifiedAt', label: '邮件', width: 105, formatter: mailStatus },
  { prop: 'status', label: '处理状态', width: 105, tagMap: FEEDBACK_STATUS_TAG },
  { prop: 'createdAt', label: '提交时间', width: 165 },
]
const fetcher = (query: Record<string, unknown>, signal: AbortSignal) =>
  adminApi.feedbacks(query, props.openId, { signal, silent: true })
</script>

<template>
  <SearchForm :fields="fields" @search="filters = $event" @reset="filters = $event" />
  <AdminTable
    :columns="columns"
    :fetcher="fetcher"
    :filter-values="filters"
    :refresh-key="refreshKey"
    row-key="id"
    empty-text="没有符合条件的反馈"
    @row-click="selected = $event"
  >
    <template #column-category="{ row }">
      <el-tag type="info" size="small">{{ row.category || '未分类' }}</el-tag>
    </template>
    <template #column-author="{ row }">
      <div>{{ row.nickName || '（无昵称）' }}</div>
      <div class="mono muted author">{{ row.openId }}</div>
    </template>
  </AdminTable>
  <FeedbackDrawer
    v-if="selected"
    :row="selected"
    @closed="selected = undefined"
    @saved="refreshKey++"
  />
</template>

<style scoped>
.author {
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.4;
}
</style>
