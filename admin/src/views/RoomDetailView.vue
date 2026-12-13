<script setup lang="ts">
/**
 * 房间详情下钻（技术方案 §6.4）
 * 流水表是"我这笔没记上"类反馈的排障主战场：撤回行必须与有效行一眼分得开，
 * 因为净额只统计 active，两者混看必然算不平。
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import PageContainer from '@/components/PageContainer.vue'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import { adminApi } from '@/api/admin'
import {
  CLAIM_STATUS_TAG,
  CLAIM_TYPE_OPTIONS,
  MEMBER_ROLE_TAG,
  POT_HAND_STATUS_TAG,
  claimTypeLabel,
} from '@/utils/dict'
import { DASH, formatDateTime, formatPlainPoints, shortenId } from '@/utils/format'
import type { AdminClaimRow, AdminRoomDetail } from '@/types/admin-api'

const route = useRoute()
const router = useRouter()
const roomId = computed(() => String(route.params.id ?? ''))

const detail = ref<AdminRoomDetail | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const claimFilters = ref<Record<string, unknown>>({ type: '', status: '' })

// 旧版房间详情接口尚未返回转账双方及领取人昵称时，复用同一响应里的结算净额和成员资料。
const roomNickNames = computed(() => {
  const names: Record<string, string> = {}
  for (const member of detail.value?.members ?? []) {
    if (member.nickName) names[member.openId] = member.nickName
  }
  for (const balance of detail.value?.settlement?.balances ?? []) {
    if (balance.nickName && !names[balance.openId]) names[balance.openId] = balance.nickName
  }
  return names
})

function personName(openId: string, supplied?: string): string {
  return roomNickNames.value[openId] || supplied || DASH
}

async function load() {
  loading.value = true
  error.value = null
  try {
    detail.value = await adminApi.roomDetail(roomId.value, { silent: true })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '房间加载失败'
  } finally {
    loading.value = false
  }
}

void load()

const claimColumns = computed<TableColumn<AdminClaimRow>[]>(() => [
  { prop: 'seq', label: '序号', width: 80, align: 'right', sortable: 'custom' },
  { prop: 'type', label: '类型', width: 110, formatter: (row) => claimTypeLabel(row.type) },
  { prop: 'fromNickName', label: '支出方', slot: 'from', minWidth: 220 },
  { prop: 'toNickName', label: '收取方', slot: 'to', minWidth: 220 },
  { prop: 'amountCent', label: '积分', width: 100, align: 'right', sortable: 'custom' },
  { prop: 'status', label: '状态', width: 100, tagMap: CLAIM_STATUS_TAG },
  { prop: 'note', label: '备注', minWidth: 120 },
  { prop: 'clientToken', label: '幂等键', slot: 'token', minWidth: 150 },
  { prop: 'createdAt', label: '时间', width: 160, sortable: 'custom' },
])

const claimFetcher = (query: Record<string, unknown>, signal: AbortSignal) =>
  adminApi.roomClaims(
    roomId.value,
    {
      type: String(query.type ?? ''),
      status: (query.status === 'active' || query.status === 'reversed' ? query.status : '') as
        'active' | 'reversed' | '',
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 20),
      sort: query.sort ? String(query.sort) : undefined,
    },
    { signal, silent: true },
  )

/** §6.4：净额只统计 active，撤回行灰化加删除线，避免运营把两者加起来算不平 */
function claimRowClass(row: AdminClaimRow): string {
  return row.status === 'reversed' ? 'row-reversed' : ''
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(`${label}已复制`)
  } catch {
    ElMessage.warning('浏览器未授权剪贴板')
  }
}
</script>

<template>
  <PageContainer
    :title="detail ? `房间 ${detail.room.code}` : '房间详情'"
    :description="detail?.room.title || ''"
    :loading="loading"
    note="流水按 roomId 全取，不按 round 过滤（服务端 round 恒为 1，历史数据不保证，§5.6）。已撤回流水灰化加删除线：净额只统计有效流水。"
  >
    <template #actions>
      <GlassButton @click="router.push('/rooms')">返回列表</GlassButton>
      <GlassButton type="primary" plain :loading="loading" @click="load">刷新</GlassButton>
    </template>

    <el-alert v-if="error" type="error" :closable="false" show-icon>
      <template #title>{{ error }}</template>
      <template #default
        ><GlassButton size="small" type="primary" plain @click="load">重试</GlassButton></template
      >
    </el-alert>

    <template v-else-if="detail">
      <el-descriptions :column="3" border size="small" class="base">
        <el-descriptions-item label="状态">
          <el-tag :type="detail.room.status === 'active' ? 'success' : 'info'" size="small">
            {{ detail.room.status === 'active' ? '进行中' : '已结束（已结算）' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="房主">
          {{ personName(detail.room.ownerOpenId, detail.room.ownerNickName) }}
          <span class="mono muted open-id">{{ detail.room.ownerOpenId }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="成员 / 流水">
          {{ detail.room.memberCount }} / {{ detail.room.claimCount }}
        </el-descriptions-item>
        <el-descriptions-item label="换算比例">
          1 : {{ detail.room.conversionRate }}
          <el-tag v-if="detail.room.conversionRateLocked" size="small">已锁定</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="底池">
          {{
            detail.room.potEnabled
              ? `开启 · 每把 ${formatPlainPoints(detail.room.potStakeCent)}`
              : '关闭'
          }}
        </el-descriptions-item>
        <el-descriptions-item label="创建 / 结算">
          {{ formatDateTime(detail.room.createdAt) }} / {{ formatDateTime(detail.room.archivedAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="房间 ID" :span="3">
          <span class="mono">{{ detail.room.id }}</span>
          <el-button link type="primary" size="small" @click="copy(detail.room.id, '房间 ID ')">
            复制
          </el-button>
        </el-descriptions-item>
      </el-descriptions>

      <h2 class="section">成员</h2>
      <el-table :data="detail.members" size="small" border>
        <el-table-column prop="seatNo" label="座位" width="70" align="center" />
        <el-table-column prop="nickName" label="昵称" min-width="140" />
        <el-table-column label="openId" min-width="270">
          <template #default="{ row }">
            <span
              class="mono open-id copyable"
              title="点击复制 openId"
              @click="copy(row.openId, 'openId ')"
              >{{ row.openId }}</span
            >
          </template>
        </el-table-column>
        <el-table-column label="角色" width="90">
          <template #default="{ row }">
            <el-tag :type="MEMBER_ROLE_TAG[row.role]?.type ?? 'info'" size="small">
              {{ MEMBER_ROLE_TAG[row.role]?.text ?? row.role }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="进房" width="160">
          <template #default="{ row }">{{ formatDateTime(row.joinedAt) }}</template>
        </el-table-column>
        <el-table-column label="离开" width="160">
          <template #default="{ row }">{{ formatDateTime(row.leftAt) }}</template>
        </el-table-column>
        <el-table-column label="净额" width="110" align="right">
          <template #default="{ row }">
            <span :class="row.netCent > 0 ? 'pos' : row.netCent < 0 ? 'neg' : ''">
              {{ row.netCent === null ? DASH : row.netCent }}
            </span>
          </template>
        </el-table-column>
      </el-table>

      <h2 class="section">流水明细</h2>
      <el-form :inline="true" class="claim-filter">
        <el-form-item label="类型">
          <el-select v-model="claimFilters.type" style="width: 140px" clearable>
            <el-option
              v-for="option in CLAIM_TYPE_OPTIONS.slice(1)"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="claimFilters.status" style="width: 120px" clearable>
            <el-option label="有效" value="active" />
            <el-option label="已撤回" value="reversed" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="claimFilters = { ...claimFilters }">查询</el-button>
          <el-button @click="claimFilters = { type: '', status: '' }">重置</el-button>
        </el-form-item>
      </el-form>
      <AdminTable
        :columns="claimColumns"
        :fetcher="claimFetcher"
        :filter-values="claimFilters"
        row-key="id"
        default-sort="seq:asc"
        :row-class="claimRowClass"
        empty-text="这间房还没有流水"
      >
        <template #column-from="{ row }">
          <div class="identity">
            <span>{{ row.fromNickName || DASH }}</span>
            <span class="mono muted">{{ row.fromOpenId }}</span>
          </div>
        </template>
        <template #column-to="{ row }">
          <div class="identity">
            <span>{{ row.toNickName || DASH }}</span>
            <span class="mono muted">{{ row.toOpenId }}</span>
          </div>
        </template>
        <template #column-token="{ row }">
          <span class="mono" title="点击复制幂等键" @click="copy(row.clientToken, '幂等键 ')">
            {{ shortenId(row.clientToken, 10) }}
          </span>
        </template>
      </AdminTable>

      <h2 class="section">结算结果</h2>
      <el-empty v-if="!detail.settlement" description="尚未结算" :image-size="60" />
      <template v-else>
        <div class="settle">
          <div class="settle__col">
            <p class="settle__title">净额（{{ detail.settlement.claimCount }} 笔流水参与）</p>
            <el-table :data="detail.settlement.balances" size="small" border>
              <el-table-column label="成员" min-width="220">
                <template #default="{ row }">
                  <div class="identity">
                    <span>{{ personName(row.openId, row.nickName) }}</span>
                    <span class="mono muted">{{ row.openId }}</span>
                  </div>
                </template>
              </el-table-column>
              <el-table-column label="净额" width="110" align="right">
                <template #default="{ row }">
                  <span :class="row.netCent > 0 ? 'pos' : row.netCent < 0 ? 'neg' : ''">
                    {{ row.netCent }}
                  </span>
                </template>
              </el-table-column>
            </el-table>
          </div>
          <div class="settle__col">
            <p class="settle__title">转账方案（贪心最少笔）</p>
            <el-table
              :data="detail.settlement.plan"
              size="small"
              border
              empty-text="全员净额为 0，无需转账"
            >
              <el-table-column label="付款 → 收款" min-width="290">
                <template #default="{ row }">
                  <div class="transfer">
                    <div class="identity">
                      <span>{{ personName(row.from, row.fromNickName) }}</span>
                      <span class="mono muted">{{ row.from }}</span>
                    </div>
                    <span class="muted">→</span>
                    <div class="identity">
                      <span>{{ personName(row.to, row.toNickName) }}</span>
                      <span class="mono muted">{{ row.to }}</span>
                    </div>
                  </div>
                </template>
              </el-table-column>
              <el-table-column prop="amountCent" label="金额" width="110" align="right" />
            </el-table>
            <p class="settle__meta">结算时间 {{ formatDateTime(detail.settlement.createdAt) }}</p>
          </div>
        </div>
      </template>

      <template v-if="detail.potHands.length">
        <h2 class="section">底池把次（{{ detail.potHands.length }}）</h2>
        <el-table :data="detail.potHands" size="small" border>
          <el-table-column prop="handNo" label="把次" width="80" align="center" />
          <el-table-column prop="stakeCent" label="每注" width="90" align="right" />
          <el-table-column prop="totalCent" label="底池" width="90" align="right" />
          <el-table-column prop="participantCount" label="参与者" width="90" align="right" />
          <el-table-column label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="POT_HAND_STATUS_TAG[row.status]?.type ?? 'info'" size="small">
                {{ POT_HAND_STATUS_TAG[row.status]?.text ?? row.status }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="领取人" min-width="220">
            <template #default="{ row }">
              <div v-if="row.claimantOpenId" class="identity">
                <span>{{ personName(row.claimantOpenId, row.claimantNickName) }}</span>
                <span class="mono muted">{{ row.claimantOpenId }}</span>
              </div>
              <span v-else>{{ DASH }}</span>
            </template>
          </el-table-column>
          <el-table-column label="开把 / 领取" width="300">
            <template #default="{ row }">
              {{ formatDateTime(row.createdAt) }} / {{ formatDateTime(row.claimedAt) }}
            </template>
          </el-table-column>
        </el-table>
      </template>
    </template>
  </PageContainer>
</template>

<style scoped>
.base {
  margin-bottom: 8px;
}

.base :deep(.el-descriptions__cell) {
  padding: 13px 12px;
}
.identity {
  display: flex;
  flex-direction: column;
  line-height: 1.45;
  min-width: 0;
  overflow-wrap: anywhere;
}
.open-id {
  overflow-wrap: anywhere;
}
.copyable {
  cursor: pointer;
}
.transfer {
  display: flex;
  align-items: center;
  gap: 12px;
}

.section {
  margin: 20px 0 10px;
  font-size: 15px;
  font-weight: 700;
  color: var(--shell-ink);
}

.claim-filter {
  margin-bottom: 4px;
}

.settle {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 16px;
}

.settle__title {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--shell-muted);
}

.settle__meta {
  margin: 8px 0 0;
  color: var(--shell-muted);
  font-size: 12px;
}
</style>
