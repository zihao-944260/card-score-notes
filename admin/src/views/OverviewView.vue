<script setup lang="ts">
/**
 * 数据概览（技术方案 §6.4）
 * - 指标卡 + 近 7 日趋势；趋势用自绘 SVG，两条线不值得引 300KB 图表库
 * - 「滞留未结算房间数」是核心信号：没有删房和清理任务，active 只增不减（§5.8）
 * - 结算率不做：archived ⟺ settled，等价条件没有信息量
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { adminApi } from '@/api/admin'
import { ApiError } from '@/api/http'
import PageContainer from '@/components/PageContainer.vue'
import { formatDateTime, formatAgo } from '@/utils/format'
import type { AdminOverview } from '@/types/admin-api'

const router = useRouter()
const data = ref<AdminOverview | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = null
  try {
    data.value = await adminApi.overview(undefined, { silent: true })
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : '概览加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)

const cards = computed(() => {
  const value = data.value
  if (!value) return []
  return [
    {
      key: 'todayNewUsers',
      label: '今日新增用户',
      value: value.todayNewUsers,
      hint: `近 7 日 ${value.newUsers7d} 人`,
      tone: 'primary' as const,
    },
    {
      key: 'activeRooms',
      label: '进行中的房间',
      value: value.activeRooms,
      hint: `累计 ${value.totalRooms} 间 · 已结束 ${value.settledRooms} 间`,
      tone: 'success' as const,
      to: '/rooms?status=active',
    },
    {
      key: 'staleRooms',
      label: `滞留未结算（>${value.staleDays} 天）`,
      value: value.staleRooms,
      hint: '建了没结算的房间，需人工确认或提醒房主',
      tone: value.staleRooms > 0 ? ('danger' as const) : ('info' as const),
      to: '/rooms?status=active&staleOnly=1',
    },
    {
      key: 'totalUsers',
      label: '总用户',
      value: value.totalUsers,
      hint: '至少进过一次房间的人（库里无注册表）',
      tone: 'info' as const,
      to: '/users',
    },
    {
      key: 'totalClaims',
      label: '累计流水笔数',
      value: value.totalClaims,
      hint: '含已撤回流水',
      tone: 'info' as const,
    },
  ]
})

/** SVG 折线：把 7 天两组数按同一 y 轴画出来 */
const chart = computed(() => {
  const trend = data.value?.trend ?? []
  if (trend.length === 0) return null
  const width = 640
  const height = 180
  const padding = { top: 12, right: 16, bottom: 24, left: 32 }
  const max = Math.max(1, ...trend.map((d) => Math.max(d.newUsers, d.newRooms)))
  const innerW = width - padding.left - padding.right
  const innerH = height - padding.top - padding.bottom
  const x = (index: number) =>
    padding.left + (trend.length === 1 ? innerW / 2 : (innerW * index) / (trend.length - 1))
  const y = (value: number) => padding.top + innerH - (innerH * value) / max
  const line = (pick: (d: (typeof trend)[number]) => number) =>
    trend
      .map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(pick(d)).toFixed(1)}`)
      .join(' ')
  return {
    width,
    height,
    max,
    ticks: [0, Math.round(max / 2), max].map((v) => ({ value: v, y: y(v) })),
    users: line((d) => d.newUsers),
    rooms: line((d) => d.newRooms),
    points: trend.map((d, i) => ({ ...d, x: x(i), userY: y(d.newUsers), roomY: y(d.newRooms) })),
  }
})

const cacheTip = computed(() => {
  const value = data.value
  if (!value) return ''
  return `统计时间 ${formatDateTime(value.generatedAt)}（${formatAgo(value.generatedAt)}），服务端缓存 ${value.cacheSeconds} 秒`
})

function goto(to?: string) {
  if (to) void router.push(to)
}
</script>

<template>
  <PageContainer
    title="数据概览"
    description="牌局记账的整体盘子与近 7 日趋势"
    :loading="loading"
    note="口径：容器全 UTC，「今日」按北京时间 +08 换算；库里没有注册表，「用户」= 至少进过一次房间的人。"
  >
    <template #actions>
      <el-button :loading="loading" @click="load">刷新</el-button>
    </template>

    <el-alert v-if="error" type="error" :closable="false" show-icon>
      <template #title>{{ error }}</template>
      <template #default
        ><el-button size="small" type="primary" plain @click="load">重试</el-button></template
      >
    </el-alert>

    <template v-else-if="data">
      <div class="cards">
        <div
          v-for="card in cards"
          :key="card.key"
          class="card"
          :class="{ 'card--clickable': card.to }"
          @click="goto(card.to)"
        >
          <p class="card__label">{{ card.label }}</p>
          <p class="card__value" :class="`card__value--${card.tone}`">{{ card.value }}</p>
          <p class="card__hint">{{ card.hint }}</p>
        </div>
      </div>

      <div class="chart">
        <div class="chart__head">
          <h2>近 7 日趋势</h2>
          <span class="legend">
            <i class="legend__dot legend__dot--users" />新增用户
            <i class="legend__dot legend__dot--rooms" />新建房间
          </span>
        </div>
        <svg
          v-if="chart"
          :viewBox="`0 0 ${chart.width} ${chart.height}`"
          class="chart__svg"
          preserveAspectRatio="none"
        >
          <line
            v-for="tick in chart.ticks"
            :key="`grid-${tick.value}`"
            :x1="32"
            :x2="chart.width - 16"
            :y1="tick.y"
            :y2="tick.y"
            stroke="#ebeef5"
          />
          <text
            v-for="tick in chart.ticks"
            :key="`tick-${tick.value}`"
            :x="26"
            :y="tick.y + 4"
            text-anchor="end"
            font-size="11"
            fill="#909399"
          >
            {{ tick.value }}
          </text>
          <path :d="chart.users" fill="none" stroke="#409eff" stroke-width="2" />
          <path :d="chart.rooms" fill="none" stroke="#67c23a" stroke-width="2" />
          <circle
            v-for="point in chart.points"
            :key="`u-${point.date}`"
            :cx="point.x"
            :cy="point.userY"
            r="3"
            fill="#409eff"
          />
          <circle
            v-for="point in chart.points"
            :key="`r-${point.date}`"
            :cx="point.x"
            :cy="point.roomY"
            r="3"
            fill="#67c23a"
          />
          <text
            v-for="point in chart.points"
            :key="`d-${point.date}`"
            :x="point.x"
            :y="chart.height - 6"
            text-anchor="middle"
            font-size="11"
            fill="#909399"
          >
            {{ point.date.slice(5) }}
          </text>
        </svg>
      </div>

      <p class="tip">{{ cacheTip }}</p>
    </template>
  </PageContainer>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 12px;
}

.card {
  padding: 14px 16px;
  background: #fff;
  border: 1px solid var(--admin-border);
  border-radius: 8px;
}

.card--clickable {
  cursor: pointer;
}

.card--clickable:hover {
  border-color: var(--el-color-primary);
}

.card__label {
  margin: 0;
  color: var(--admin-muted);
  font-size: 13px;
}

.card__value {
  margin: 6px 0 4px;
  font-size: 26px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.card__value--primary {
  color: var(--el-color-primary);
}

.card__value--success {
  color: #67c23a;
}

.card__value--danger {
  color: #f56c6c;
}

.card__hint {
  margin: 0;
  color: var(--admin-muted);
  font-size: 12px;
}

.chart {
  margin-top: 20px;
  padding: 16px;
  background: #fff;
  border: 1px solid var(--admin-border);
  border-radius: 8px;
}

.chart__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.chart__head h2 {
  margin: 0;
  font-size: 15px;
}

.legend {
  color: var(--admin-muted);
  font-size: 12px;
}

.legend__dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin: 0 4px 0 12px;
  border-radius: 50%;
}

.legend__dot--users {
  background: #409eff;
}

.legend__dot--rooms {
  background: #67c23a;
}

.chart__svg {
  width: 100%;
  height: 180px;
}

.tip {
  margin: 12px 0 0;
  color: var(--admin-muted);
  font-size: 12px;
}
</style>
