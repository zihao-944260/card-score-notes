<script setup lang="ts">
/**
 * 意见反馈（本期占位，技术方案 §6.4 / 附录 A）
 *
 * 故意不做成 404 或隐藏菜单：路由、菜单、面包屑、权限守卫都已就位，
 * SearchForm 与 AdminTable 的骨架也先摆上并验证组件通用性，
 * 附录 A 落地时改动面收敛成「换掉 fetcher + 补列定义」。
 * 取数函数不请求任何后端接口，避免 Network 里留一个必然 404 的调用。
 */
import { ref } from 'vue'
import PageContainer from '@/components/PageContainer.vue'
import SearchForm, { type SearchField } from '@/components/SearchForm/index.vue'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'

interface FeedbackPlaceholder {
  id: string
  content: string
  contact: string
  status: string
  createdAt: string
}

const filters = ref<Record<string, unknown>>({ keyword: '', status: '' })

const fields: SearchField[] = [
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '内容 / 联系方式', width: 220 },
  {
    key: 'status',
    label: '处理状态',
    type: 'select',
    width: 140,
    options: [
      { label: '全部', value: '' },
      { label: '待处理', value: 'pending' },
      { label: '已回复', value: 'replied' },
      { label: '已关闭', value: 'closed' },
    ],
  },
]

const columns: TableColumn<FeedbackPlaceholder>[] = [
  { prop: 'createdAt', label: '提交时间', width: 170 },
  { prop: 'content', label: '内容', minWidth: 260 },
  { prop: 'contact', label: '联系方式', width: 180 },
  { prop: 'status', label: '状态', width: 110 },
]

function fetcher(query: Record<string, unknown>): Promise<{
  list: FeedbackPlaceholder[]
  total: number
  page: number
  pageSize: number
}> {
  return Promise.resolve({
    list: [],
    total: 0,
    page: Number(query.page ?? 1),
    pageSize: Number(query.pageSize ?? 20),
  })
}

function onSearch(payload: Record<string, unknown>) {
  filters.value = payload
}
</script>

<template>
  <PageContainer
    title="意见反馈"
    description="用户提交的反馈与处理进度"
    note="功能未接入：数据依赖 codex/feedback-email 分支（含 Feedback 表与图片存储），该分支尚未合并到 main，本期不请求后端接口。接口与页面规格已写在技术方案附录 A。"
  >
    <SearchForm :fields="fields" :model-value="filters" @search="onSearch" @reset="onSearch" />
    <AdminTable
      :columns="columns"
      :fetcher="fetcher"
      :filter-values="filters"
      row-key="id"
      empty-text="意见反馈功能接入后在此展示"
    />
    <el-alert type="info" :closable="false" show-icon class="notice">
      <template #title>当前为骨架状态</template>
      <template #default>
        表格与筛选已按统一契约（§5.4 / §6.3）就位，接入时只需替换取数函数与列声明；
        服务端对应接口见附录 A.2。
      </template>
    </el-alert>
  </PageContainer>
</template>

<style scoped>
.notice {
  margin-top: 12px;
}
</style>
