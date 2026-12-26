<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'
import { adminApi } from '@/api/admin'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import GlassDialog from '@/components/GlassDialog.vue'
import PageContainer from '@/components/PageContainer.vue'
import SearchForm, { type SearchField } from '@/components/SearchForm/index.vue'
import type { ListFetcher } from '@/composables/useTableRequest'
import type { ItemRow, GrantRow, UsageRow } from '@/types/admin-api'

const route = useRoute()
const filters = ref<Record<string, unknown>>({})
watch(
  () => route.query.keyword,
  (keyword) => {
    filters.value = { keyword: String(keyword ?? '') }
  },
  { immediate: true },
)
const fields: SearchField[] = [
  { key: 'keyword', label: '用户', type: 'input', placeholder: '昵称或 openId', width: 260 },
]
const columns: TableColumn<ItemRow>[] = [
  { prop: 'nickName', label: '用户', slot: 'user', minWidth: 160 },
  { prop: 'openId', label: 'openId', minWidth: 255 },
  { prop: 'remaining', label: '可用播报卡', slot: 'balance', width: 120, align: 'center' },
  { prop: 'granted', label: '累计发放', width: 100, align: 'center' },
  { prop: 'lastSeenAt', label: '最近活跃', width: 165 },
  { label: '操作', slot: 'actions', width: 250, fixed: 'right' },
]
const historyColumns: TableColumn<GrantRow>[] = [
  { prop: 'createdAt', label: '发放时间', minWidth: 165 },
  { prop: 'operator', label: '管理员', minWidth: 110 },
  { prop: 'quantity', label: '播报卡（张）', width: 115, align: 'right' },
]
const usageColumns: TableColumn<UsageRow>[] = [
  { prop: 'usedAt', label: '使用时间', slot: 'time', width: 170 },
  { prop: 'code', label: '房间号', slot: 'room', width: 90 },
  { prop: 'title', label: '房间名称', minWidth: 150 },
  {
    prop: 'scope',
    label: '首次开启模式',
    width: 140,
    formatter: ({ scope }) =>
      scope === 'room' ? '全房流水播报' : scope === 'personal' ? '个人语音播报' : '未知',
  },
]
const fetchUsage: ListFetcher<UsageRow> = (query, signal) =>
  adminApi.cardUsage(selected.value!.openId, query, { signal, silent: true })
const fetchItems: ListFetcher<ItemRow> = (query, signal) =>
  adminApi.items(query, { signal, silent: true })
const fetchHistory: ListFetcher<GrantRow> = (query, signal) =>
  adminApi.grants(selected.value!.openId, query, { signal, silent: true })
const refreshKey = ref(0)
const selected = ref<ItemRow>()
const issuing = ref(false)
const history = ref(false)
const usage = ref(false)
const saving = ref(false)
const quantity = ref(1)
let requestId = ''
let submittedQuantity = 0

function openUsage(row: ItemRow) {
  selected.value = row
  usage.value = true
}

function openHistory(row: ItemRow) {
  selected.value = row
  history.value = true
}

function openGrant(row: ItemRow) {
  selected.value = row
  quantity.value = 1
  submittedQuantity = 0
  issuing.value = true
}

async function grant() {
  const user = selected.value
  const count = quantity.value
  if (!user || saving.value || !Number.isInteger(count) || count < 1 || count > 100) return
  if (submittedQuantity !== count) {
    requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    submittedQuantity = count
  }
  saving.value = true
  try {
    const result = await adminApi.grantCards(user.openId, count, requestId)
    issuing.value = false
    ElMessage.success(`已发放 ${count} 张播报卡，当前可用 ${result.remaining} 张`)
  } catch {
    // 请求层展示错误，保留原请求编号以便安全重试。
  } finally {
    saving.value = false
    refreshKey.value++
  }
}
</script>

<template>
  <PageContainer
    title="道具卡管理"
    description="每个账号初始有 3 张播报卡。累计发放仅统计后台发放的张数。"
  >
    <template #actions><GlassButton @click="refreshKey++">刷新</GlassButton></template>
    <SearchForm v-model="filters" :fields="fields" />
    <AdminTable
      :columns="columns"
      :fetcher="fetchItems"
      :filter-values="filters"
      :refresh-key="refreshKey"
      row-key="openId"
      empty-text="没有符合条件的用户"
    >
      <template #column-user="{ row }">
        <router-link
          v-if="row.openId"
          class="user"
          :to="{ name: 'user-detail', params: { openId: row.openId } }"
        >
          <el-avatar :size="28" :src="row.avatarUrl || undefined">{{
            (row.nickName || '?').slice(0, 1)
          }}</el-avatar>
          {{ row.nickName || '未设置昵称' }}
        </router-link>
      </template>
      <template #column-balance="{ row }">
        <el-tag round :type="row.remaining ? 'success' : 'info'">{{ row.remaining }} 张</el-tag>
      </template>
      <template #column-actions="{ row }">
        <el-button link type="primary" :disabled="saving" @click="openGrant(row)"
          >发放播报卡</el-button
        >
        <el-button link :disabled="saving" @click="openUsage(row)">使用记录</el-button>
        <el-button link :disabled="saving" @click="openHistory(row)">发放记录</el-button>
      </template>
    </AdminTable>
  </PageContainer>
  <GlassDialog v-model="issuing" title="发放播报卡">
    <div v-if="selected" class="recipient">
      <strong>{{ selected.nickName || '未设置昵称' }}</strong>
      <span class="mono">{{ selected.openId }}</span>
      <label
        >发放数量
        <el-input-number
          v-model="quantity"
          :min="1"
          :max="100"
          step-strictly
          :disabled="saving"
          aria-label="发放数量"
        />
        张
      </label>
      <span
        >当前可用 {{ selected.remaining }} 张<template v-if="quantity"
          >，发放后预计 {{ selected.remaining + quantity }} 张</template
        ></span
      >
    </div>
    <template #footer>
      <GlassButton :disabled="saving" @click="issuing = false">取消</GlassButton>
      <GlassButton type="primary" :loading="saving" :disabled="!quantity" @click="grant"
        >确认发放</GlassButton
      >
    </template>
  </GlassDialog>
  <GlassDialog v-model="usage" title="播报卡使用记录" width="720px">
    <template v-if="usage && selected">
      <p>{{ selected.nickName || '未设置昵称' }} · {{ selected.openId }}</p>
      <p class="muted">每条记录消耗 1 张播报卡，同一房间切换模式不重复计入。</p>
      <AdminTable
        :columns="usageColumns"
        :fetcher="fetchUsage"
        row-key="roomId"
        :default-page-size="10"
        empty-text="暂无播报卡使用记录"
      >
        <template #column-time="{ row, text }">
          <span v-if="row.usedAt">{{ text }}</span>
          <span v-else class="muted">历史时间未知</span>
        </template>
        <template #column-room="{ row }">
          <router-link
            v-if="row.roomId"
            :to="{ name: 'room-detail', params: { id: row.roomId } }"
            >{{ row.code }}</router-link
          >
        </template>
      </AdminTable>
    </template>
  </GlassDialog>
  <GlassDialog v-model="history" title="播报卡发放记录" width="680px">
    <template v-if="history && selected">
      <p>{{ selected.nickName || '未设置昵称' }} · {{ selected.openId }}</p>
      <AdminTable
        :columns="historyColumns"
        :fetcher="fetchHistory"
        row-key="requestId"
        :default-page-size="10"
        empty-text="暂无后台发放记录"
      />
    </template>
  </GlassDialog>
</template>

<style scoped>
.user,
label {
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  text-decoration: none;
}
.user:hover {
  color: var(--el-color-primary);
}
.recipient {
  display: grid;
  gap: 14px;
  overflow-wrap: anywhere;
}
.recipient strong {
  font-size: 18px;
  color: var(--el-text-color-primary);
}
.mono {
  margin-top: -8px;
  color: var(--el-text-color-secondary);
}
</style>
