<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import PageContainer from '@/components/PageContainer.vue'
import { adminApi } from '@/api/admin'
import AdminTable from '@/components/AdminTable/index.vue'
import GlassDialog from '@/components/GlassDialog.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import type { ListFetcher } from '@/composables/useTableRequest'
import type { VoiceDay, VoiceDetail } from '@/types/admin-api'

const days = ref(7)
const refresh = ref(0)
const loading = ref(false)
const error = ref('')
const start = ref('')
const rows = ref<VoiceDay[]>([])
watch(
  [days, refresh],
  async (_, __, cleanup) => {
    const controller = new AbortController()
    const signal = controller.signal
    cleanup(() => controller.abort())
    loading.value = true
    error.value = ''
    try {
      const data = await adminApi.voiceStats(days.value, { signal, silent: true })
      if (signal.aborted) return
      rows.value = data.list
      start.value = data.start
    } catch (err) {
      if (!signal.aborted) error.value = err instanceof Error ? err.message : '统计加载失败'
    } finally {
      if (!signal.aborted) loading.value = false
    }
  },
  { immediate: true },
)

const hits = (row: VoiceDay) => row.local + row.server
const rate = (count: number, plays: number) =>
  plays ? ((100 * count) / plays).toFixed(1) + '%' : '—'
const totals = computed(() => {
  const sum = rows.value.reduce(
    (a, r) => ({
      plays: a.plays + r.plays,
      hits: a.hits + hits(r),
      calls: a.calls + r.xfyun,
    }),
    { plays: 0, hits: 0, calls: 0 },
  )
  return [
    ['播报次数', sum.plays.toLocaleString()],
    ['缓存命中次数', sum.hits.toLocaleString()],
    ['缓存命中率', rate(sum.hits, sum.plays)],
    ['讯飞调用次数', sum.calls.toLocaleString()],
  ]
})

const visible = ref(false)
const day = ref('')
const filter = ref('xfyun')
const labels: Record<string, string> = {
  xfyun: '讯飞调用',
  plays: '全部播报',
  cache: '缓存命中',
  local: '本地命中',
  server: '服务端命中',
  fresh: '新合成',
  shared: '并发复用',
}
const metrics = [
  { key: 'plays', title: '播报次数' },
  { key: 'cache', title: '缓存命中' },
  { key: 'local', title: '本地命中' },
  { key: 'server', title: '服务端命中' },
  { key: 'shared', title: '并发复用' },
  { key: 'xfyun', title: '讯飞调用' },
] as const
function count(row: VoiceDay, key: (typeof metrics)[number]['key']) {
  return key === 'cache' ? hits(row) : row[key]
}
function openDetails(row: VoiceDay, key = row.xfyun ? 'xfyun' : 'plays') {
  day.value = row.day
  filter.value = key
  visible.value = true
}
const columns: TableColumn<VoiceDetail>[] = [
  {
    prop: 'recordedAt',
    label: '北京时间',
    width: 110,
    formatter: (row) =>
      row.recordedAt
        ? new Date(row.recordedAt).toLocaleTimeString('zh-CN', {
            timeZone: 'Asia/Shanghai',
            hour12: false,
          })
        : '—',
  },
  { prop: 'roomCode', label: '房间号', width: 90 },
  { prop: 'kind', label: '记录类型', width: 120, formatter: (row) => labels[row.kind] ?? '—' },
  {
    prop: 'content',
    label: '语音文本',
    minWidth: 255,
    showOverflowTooltip: false,
    formatter: (row) => row.content ?? '未记录原文',
  },
]
const fetchDetails: ListFetcher<VoiceDetail> = (query, signal) =>
  adminApi.voiceDetails(
    { page: query.page, pageSize: query.pageSize, day: day.value, filter: filter.value },
    { signal, silent: true },
  )
</script>

<template>
  <PageContainer
    title="语音播报统计"
    description="按北京时间汇总个人语音和全房流水播报。"
    :loading="loading"
  >
    <template #actions>
      <el-radio-group v-model="days" aria-label="统计周期">
        <el-radio-button v-for="n in [7, 30, 90]" :key="n" :value="n"
          >近 {{ n }} 天</el-radio-button
        >
      </el-radio-group>
      <GlassButton :disabled="loading" @click="refresh++">刷新</GlassButton>
    </template>
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    <template v-else-if="start">
      <div class="summary">
        <div v-for="[label, value] in totals" :key="label" class="metric">
          <span>{{ label }}</span><strong>{{ value }}</strong>
        </div>
      </div>
      <header>
        <h2>每日明细</h2>
        <span>自 {{ start }} 开始采集，首日仅含启用后的数据</span>
      </header>
      <el-table
        :data="rows"
        row-key="day"
        max-height="560"
        empty-text="暂无统计数据"
        @row-click="(row: VoiceDay) => openDetails(row)"
      >
        <el-table-column prop="day" label="日期" width="130" fixed />
        <el-table-column
          v-for="metric in metrics"
          :key="metric.key"
          :label="metric.title"
          min-width="100"
          align="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="count(row, metric.key)"
              link
              type="primary"
              :aria-label="row.day + ' ' + metric.title + ' ' + count(row, metric.key) + ' 次'"
              @click.stop="openDetails(row, metric.key)"
              >{{ count(row, metric.key) }}</el-button
            >
            <template v-else>0</template>
          </template>
        </el-table-column>
        <el-table-column label="命中率" min-width="90" align="right">
          <template #default="{ row }">{{ rate(hits(row), row.plays) }}</template>
        </el-table-column>
        <el-table-column label="操作" fixed="right" width="98" align="center">
          <template #default="{ row }">
            <el-button type="primary" link @click.stop="openDetails(row)">查看详情</el-button>
          </template>
        </el-table-column>
      </el-table>
      <footer>
        <p>播报次数按小程序上报的播放开始事件统计，同一笔流水只计一次，不含提示音。</p>
        <p>缓存命中为本地和服务端命中之和。多个请求共用一次新合成时，额外的播放计入并发复用。</p>
        <p>讯飞调用按成功发出的合成请求计数，包含发出后失败的请求，不含额度拦截。</p>
      </footer>
    </template>
  </PageContainer>
  <GlassDialog v-model="visible" :title="day + ' · 语音播报详情'" width="860px">
    <template v-if="visible">
      <el-radio-group v-model="filter" size="small" aria-label="记录类型">
        <el-radio-button v-for="(label, key) in labels" :key="key" :value="key">{{
          label
        }}</el-radio-button>
      </el-radio-group>
      <p class="hint">
        {{
          filter === 'xfyun'
            ? '以下为实际发给讯飞的合成文本，包含发出后失败的请求。'
            : '以下为播放开始时记录的播报内容。'
        }}
      </p>
      <AdminTable
        :key="day + filter"
        :columns="columns"
        :fetcher="fetchDetails"
        row-key="id"
        :default-page-size="10"
        height="min(420px, 48vh)"
        empty-text="当天暂无此类记录"
      />
    </template>
  </GlassDialog>
</template>

<style scoped>
.hint {
  margin: 14px 0 8px;
  font-size: 13px;
  color: var(--shell-muted);
}
:deep(.el-table__body tr) {
  cursor: pointer;
}

.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
  gap: 14px;
}
.metric {
  background: var(--shell-field);
  border-radius: 14px;
  padding: 18px 20px;
  display: grid;
  gap: 8px;
}
.metric:last-child {
  background: var(--shell-accent-soft);
}
strong {
  font-size: 28px;
  font-variant-numeric: tabular-nums;
  color: var(--shell-ink);
}
header {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 12px;
  margin: 26px 0 12px;
}
h2 {
  font-size: 16px;
  margin: 0;
  color: var(--shell-ink);
}
span,
footer {
  font-size: 13px;
  color: var(--shell-muted);
}
footer {
  margin-top: 18px;
  line-height: 1.7;
}
p {
  margin: 3px 0;
}
</style>
