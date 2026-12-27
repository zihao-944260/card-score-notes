<script setup lang="ts">
/**
 * 功能一：用户列表（技术方案 §6.4）
 * 数据由 CardMember 聚合派生，不是独立注册表——页面必须写清口径（§5.6 已知偏差）。
 */
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import PageContainer from '@/components/PageContainer.vue'
import SearchForm, { type SearchField } from '@/components/SearchForm/index.vue'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import { adminApi } from '@/api/admin'
import { DASH } from '@/utils/format'
import type { AdminUserRow } from '@/types/admin-api'

const router = useRouter()
const filters = ref<Record<string, unknown>>({
  keyword: '',
  activeFrom: '',
  activeTo: '',
  suspicious: '',
})

const fields: SearchField[] = [
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '昵称或 openId', width: 220 },
  {
    key: 'activeRange',
    label: '最近活跃',
    type: 'daterange',
    rangeKeys: ['activeFrom', 'activeTo'],
    width: 260,
  },
  {
    key: 'suspicious',
    label: '疑似测试号',
    type: 'select',
    width: 140,
    options: [
      { label: '全部', value: '' },
      { label: '仅疑似', value: '1' },
      { label: '仅正常', value: '0' },
    ],
  },
]

const columns = computed<TableColumn<AdminUserRow>[]>(() => [
  { prop: 'nickName', label: '昵称', slot: 'nick', minWidth: 180 },
  { prop: 'openId', label: 'openId', slot: 'openId', minWidth: 270 },
  { prop: 'roomCount', label: '参与房间', width: 100, align: 'right', sortable: 'custom' },
  { prop: 'ownedRoomCount', label: '房主房间', width: 100, align: 'right' },
  {
    prop: 'rewardedAdCount',
    label: '激励广告完播次数',
    width: 160,
    align: 'right',
    sortable: 'custom',
  },
  { prop: 'firstSeenAt', label: '首次出现', width: 160, sortable: 'custom' },
  { prop: 'lastSeenAt', label: '最近活跃', width: 160, sortable: 'custom' },
  { prop: 'suspicious', label: '标记', width: 110, slot: 'flag' },
])

const fetcher = (query: Record<string, unknown>, signal: AbortSignal) =>
  adminApi.users(
    {
      keyword: String(query.keyword ?? ''),
      activeFrom: String(query.activeFrom ?? ''),
      activeTo: String(query.activeTo ?? ''),
      suspicious: (query.suspicious === '1' || query.suspicious === '0' ? query.suspicious : '') as
        '' | '1' | '0',
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 20),
      sort: query.sort ? String(query.sort) : undefined,
    },
    { signal, silent: true },
  )

function openDetail(row: AdminUserRow) {
  void router.push(`/users/${encodeURIComponent(row.openId)}`)
}

async function copyOpenId(openId: string) {
  try {
    await navigator.clipboard.writeText(openId)
    ElMessage.success('openId 已复制')
  } catch {
    ElMessage.warning('浏览器未授权剪贴板，请手动选择复制')
  }
}

function onSearch(payload: Record<string, unknown>) {
  filters.value = payload
}
</script>

<template>
  <PageContainer
    title="用户"
    description="按进房记录聚合出的用户列表"
    note="库里没有独立注册表，用户身份在进房时才落库：这里的「用户数」= 至少进过一次房间的人，「首次出现」不等于注册时间。「疑似测试号」仅按 openId 格式启发式判断，不能作为删除依据。激励广告仅统计完整观看并成功领卡的次数。"
  >
    <SearchForm :fields="fields" :model-value="filters" @search="onSearch" @reset="onSearch" />
    <AdminTable
      :columns="columns"
      :fetcher="fetcher"
      :filter-values="filters"
      row-key="openId"
      default-sort="lastSeenAt:desc"
      empty-text="没有符合条件的用户"
      @row-click="openDetail"
    >
      <template #column-nick="{ row }">
        <div class="user-cell">
          <el-avatar :size="26" :src="row.avatarUrl ?? undefined">
            {{ (row.nickName || '?').slice(0, 1) }}
          </el-avatar>
          <span>{{ row.nickName || DASH }}</span>
        </div>
      </template>
      <template #column-openId="{ row }">
        <span class="mono open-id" title="点击复制 openId" @click.stop="copyOpenId(row.openId)">
          {{ row.openId }}
        </span>
      </template>
      <template #column-flag="{ row }">
        <el-tag v-if="row.suspicious" type="warning" size="small">疑似测试号</el-tag>
        <span v-else class="muted">—</span>
      </template>
    </AdminTable>
  </PageContainer>
</template>

<style scoped>
.user-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mono {
  cursor: pointer;
}
.open-id {
  overflow-wrap: anywhere;
}
</style>
