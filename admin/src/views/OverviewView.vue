<script setup lang="ts">
/**
 * 数据概览（技术方案 §6.4）
 * - 指标卡 + 近 7 日趋势；趋势用 ECharts 折线（echarts/core 模块化引入控制包体），自带生长动画
 * - 「滞留未结算房间数」是核心信号：没有删房和清理任务，active 只增不减（§5.8）
 * - 结算率不做：archived ⟺ settled，等价条件没有信息量
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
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

/**
 * 趋势图：ECharts 折线（echarts/core 模块化引入控制包体）。
 * 每次数据（重）加载都重建实例，让「线条延展」生长动画完整重播；
 * ResizeObserver 同步容器宽度，窗口变化不拉伸不变形。
 */
echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

const chartEl = ref<HTMLElement | null>(null)
let chart: ReturnType<typeof echarts.init> | null = null
let chartRO: ResizeObserver | null = null

function disposeChart() {
  chart?.dispose()
  chart = null
  chartRO?.disconnect()
  chartRO = null
}

function renderChart() {
  const el = chartEl.value
  const trend = data.value?.trend ?? []
  if (!el || trend.length === 0) return
  // 每次数据变化都重建实例：只 setOption 时同值数据几乎无可见变化，重建才能重播生长动画
  disposeChart()
  chart = echarts.init(el)
  // ResizeObserver 的首次回调（observe 立即触发、尺寸与 init 相同）会调 resize()，
  // 把入场生长动画直接打到终帧；吞掉首次，只保留「真实窗口变化」时的响应式 resize
  let roArmed = false
  chartRO = new ResizeObserver(() => {
    if (!roArmed) {
      roArmed = true
      return
    }
    chart?.resize()
  })
  chartRO.observe(el)
  chart.setOption({
    animation: true,
    animationDuration: 1200,
    animationEasing: 'cubicOut',
    color: ['#16181d', '#9fd421'],
    grid: { left: 32, right: 16, top: 32, bottom: 24 },
    tooltip: { trigger: 'axis' },
    legend: {
      top: 0,
      right: 0,
      icon: 'circle',
      itemWidth: 8,
      itemHeight: 8,
      itemGap: 16,
      textStyle: { color: '#8f959b', fontSize: 12 },
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: trend.map((d) => d.date.slice(5)),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#e7e9e4' } },
      axisLabel: { color: '#8f959b', fontSize: 11 },
    },
    yAxis: {
      type: 'value',
      min: 0,
      axisLabel: { color: '#8f959b', fontSize: 11 },
      splitLine: { lineStyle: { color: '#f0f1ed' } },
    },
    series: [
      {
        name: '新增用户',
        type: 'line',
        data: trend.map((d) => d.newUsers),
        symbolSize: 6,
        lineStyle: { width: 2.5 },
      },
      {
        name: '新建房间',
        type: 'line',
        data: trend.map((d) => d.newRooms),
        symbolSize: 6,
        lineStyle: { width: 2.5 },
      },
    ],
  })
}

// flush post：等容器 DOM 更新完再渲染；首帧即生长动画
watch(data, () => renderChart(), { flush: 'post' })

onBeforeUnmount(disposeChart)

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
      icon: 'User',
    },
    {
      key: 'activeRooms',
      label: '进行中的房间',
      value: value.activeRooms,
      hint: `累计 ${value.totalRooms} 间 · 已结束 ${value.settledRooms} 间`,
      tone: 'success' as const,
      icon: 'House',
      to: '/rooms?status=active',
    },
    {
      key: 'staleRooms',
      label: `滞留未结算（>${value.staleDays} 天）`,
      value: value.staleRooms,
      hint: '建了没结算的房间，需人工确认或提醒房主',
      tone: value.staleRooms > 0 ? ('danger' as const) : ('info' as const),
      icon: 'WarningFilled',
      to: '/rooms?status=active&staleOnly=1',
    },
    {
      key: 'totalUsers',
      label: '总用户',
      value: value.totalUsers,
      hint: '至少进过一次房间的人（库里无注册表）',
      tone: 'info' as const,
      icon: 'UserFilled',
      to: '/users',
    },
    {
      key: 'totalClaims',
      label: '累计流水笔数',
      value: value.totalClaims,
      hint: '含已撤回流水',
      tone: 'info' as const,
      icon: 'Tickets',
    },
  ]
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
          <p class="card__label">
            <span class="card__icon" :class="`card__icon--${card.tone}`">
              <el-icon><component :is="card.icon" /></el-icon>
            </span>
            {{ card.label }}
          </p>
          <p class="card__value" :class="`card__value--${card.tone}`">{{ card.value }}</p>
          <p class="card__hint">{{ card.hint }}</p>
        </div>
      </div>

      <div class="chart">
        <div class="chart__head">
          <h2>近 7 日趋势</h2>
        </div>
        <div
          ref="chartEl"
          class="chart__canvas"
          role="img"
          aria-label="近七日新增用户和新建房间趋势"
        />
      </div>

      <p class="tip">{{ cacheTip }}</p>
    </template>
  </PageContainer>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 14px;
}

.card {
  padding: 18px;
  background: var(--shell-card);
  border-radius: var(--shell-radius);
  box-shadow: var(--shell-shadow);
  transition: transform 0.15s ease;
}

.card--clickable {
  cursor: pointer;
}

.card--clickable:hover {
  transform: translateY(-2px);
}

.card__label {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  color: var(--shell-muted);
  font-size: 13px;
}

.card__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  background: #f2f3f0;
  color: var(--shell-ink);
  font-size: 15px;
}

.card__icon--success {
  background: var(--shell-accent-soft);
  color: var(--shell-success);
}

.card__icon--danger {
  background: #fdecec;
  color: var(--shell-danger);
}

.card__value {
  margin: 12px 0 6px;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.5px;
  font-variant-numeric: tabular-nums;
  color: var(--shell-ink);
}

.card__value--success {
  color: var(--shell-success);
}

.card__value--danger {
  color: var(--shell-danger);
}

.card__hint {
  margin: 0;
  color: var(--shell-muted);
  font-size: 12px;
}

.chart {
  margin-top: 16px;
  padding: 20px;
  background: var(--shell-card);
  border-radius: var(--shell-radius);
  box-shadow: var(--shell-shadow);
}

.chart__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.chart__head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--shell-ink);
}

.chart__canvas {
  width: 100%;
  height: 230px;
}

.tip {
  margin: 12px 0 0;
  color: var(--shell-muted);
  font-size: 12px;
}
</style>
