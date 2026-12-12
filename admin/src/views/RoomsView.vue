<script setup lang="ts">
/**
 * 功能四：房间列表（技术方案 §6.4）
 * 状态只有 active/archived 两值，且 archived ⟺ 已结算（§5.8），
 * 所以「已结束」的语义要在筛选与列 tag 上写清楚，避免运营理解成"被删除"。
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageContainer from '@/components/PageContainer.vue'
import SearchForm, { type SearchField } from '@/components/SearchForm/index.vue'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import { adminApi } from '@/api/admin'
import { ROOM_STATUS_OPTIONS, ROOM_STATUS_TAG } from '@/utils/dict'
import type { AdminRoomRow } from '@/types/admin-api'

const route = useRoute()
const router = useRouter()

const filters = ref<Record<string, unknown>>({
  status: typeof route.query.status === 'string' ? route.query.status : 'all',
  keyword: '',
  ownerOpenId: '',
  createdFrom: '',
  createdTo: '',
  staleOnly: route.query.staleOnly === '1' ? '1' : '',
})

const fields: SearchField[] = [
  { key: 'status', label: '状态', type: 'select', options: ROOM_STATUS_OPTIONS, width: 120 },
  { key: 'keyword', label: '关键词', type: 'input', placeholder: '标题/房号/ID/房主', width: 200 },
  { key: 'ownerOpenId', label: '房主', type: 'input', placeholder: 'ownerOpenId', width: 200 },
  {
    key: 'createdRange',
    label: '创建时间',
    type: 'daterange',
    rangeKeys: ['createdFrom', 'createdTo'],
    width: 260,
  },
  {
    key: 'staleOnly',
    label: '仅滞留',
    type: 'select',
    width: 120,
    options: [
      { label: '关闭', value: '' },
      { label: '只看 >3 天未结算', value: '1' },
    ],
  },
]

const columns = computed<TableColumn<AdminRoomRow>[]>(() => [
  { prop: 'code', label: '房号', width: 90, link: true },
  { prop: 'title', label: '标题', minWidth: 150 },
  { prop: 'ownerNickName', label: '房主', slot: 'owner', minWidth: 170 },
  { prop: 'memberCount', label: '成员', width: 80, align: 'right' },
  { prop: 'claimCount', label: '流水', width: 80, align: 'right', sortable: 'custom' },
  { prop: 'potEnabled', label: '底池', width: 80, slot: 'pot' },
  { prop: 'conversionRate', label: '换算', width: 100, slot: 'rate' },
  { prop: 'status', label: '状态', width: 100, tagMap: ROOM_STATUS_TAG },
  { prop: 'createdAt', label: '创建时间', width: 160, sortable: 'custom' },
  { prop: 'archivedAt', label: '结算时间', width: 160 },
])

const fetcher = (query: Record<string, unknown>, signal: AbortSignal) =>
  adminApi.rooms(
    {
      status: (query.status || 'all') as 'active' | 'archived' | 'all',
      keyword: String(query.keyword ?? ''),
      ownerOpenId: String(query.ownerOpenId ?? ''),
      createdFrom: String(query.createdFrom ?? ''),
      createdTo: String(query.createdTo ?? ''),
      staleOnly: query.staleOnly === '1' ? '1' : '',
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 20),
      sort: query.sort ? String(query.sort) : undefined,
    },
    { signal, silent: true },
  )

function openDetail(row: AdminRoomRow) {
  void router.push(`/rooms/${row.id}`)
}

function onSearch(payload: Record<string, unknown>) {
  filters.value = payload
}
</script>

<template>
  <PageContainer
    title="房间"
    description="全部牌局，可按状态与创建时间筛选"
    note="「已结束」= 已结算归档（一间房只结算一次）；服务端没有删房与自动清理，所以进行中数量会随时间累积，配合「仅滞留」看需要人工收口的房间。"
  >
    <SearchForm :fields="fields" :model-value="filters" @search="onSearch" @reset="onSearch" />
    <AdminTable
      :columns="columns"
      :fetcher="fetcher"
      :filter-values="filters"
      row-key="id"
      default-sort="createdAt:desc"
      empty-text="没有符合条件的房间"
      @row-click="openDetail"
    >
      <template #column-owner="{ row }">
        <div class="owner">
          <span>{{ row.ownerNickName || '（无昵称）' }}</span>
          <span class="mono muted">{{ row.ownerOpenId }}</span>
        </div>
      </template>
      <template #column-pot="{ row }">
        <el-tag v-if="row.potEnabled" type="success" size="small">开启</el-tag>
        <span v-else class="muted">关闭</span>
      </template>
      <template #column-rate="{ row }">
        <span class="num">1 : {{ row.conversionRate }}</span>
        <el-tag v-if="row.conversionRateLocked" size="small" class="lock">已锁定</el-tag>
      </template>
    </AdminTable>
  </PageContainer>
</template>

<style scoped>
.owner {
  display: flex;
  flex-direction: column;
  line-height: 1.4;
  min-width: 0;
  overflow-wrap: anywhere;
}

.lock {
  margin-left: 6px;
}
</style>
