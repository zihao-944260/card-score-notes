<script setup lang="ts">
import { computed, ref, getCurrentInstance } from 'vue'
import { onHide, onShow, onUnload } from '@dcloudio/uni-app'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import { useSafeInset } from '@/composables/useSafeInset'
import { useThemeVars } from '@/composables/useThemeVars'
import { useCardStore } from '@/stores/card'
import { ensureAuth } from '@/composables/useAuth'
import { getMonthlyRecords, type MonthlyRecord } from '@/api/card'
import { ensureRoomMode } from '@/utils/roomMode'
import { formatScore } from '@/utils/format'
import { listLanRooms } from '@/room/lan/storage'
import { localMemberId } from '@/room/lan/localData'
import { monthIndex, monthRange, localRecords, summarize, recordAtPoint, swipeStep } from './model'
import GameRecord from '@/components/card/GameRecord/index.vue'
import { localNote } from '@/room/lan/gameNote'
import MonthDial from './MonthDial.vue'

const { vars } = useThemeVars()
const { topInset, bottomInset } = useSafeInset()
const today = ref(monthIndex(new Date()))
const index = ref(today.value)
const month = computed(() => monthRange(index.value))
const rows = ref<MonthlyRecord[]>([])
const summary = computed(() => summarize(rows.value))
const state = ref<'loading' | 'ready' | 'error'>('loading')
const lan = ref(false)
let generation = 0
const dial = ref<InstanceType<typeof MonthDial>>()
const page = getCurrentInstance()
let gesture: { x: number; y: number; turning?: boolean } | undefined
let skipTap = false

// 热区拦截滑动，轻点则按当前可见位置命中下方卡片（包括滚动后和有随记的卡片）。
function tapZone(event: { detail: { x: number; y: number } }) {
  if (skipTap || !page?.proxy) return
  if (state.value === 'error') return load()
  if (!rows.value.length) return
  const ticket = generation
  const { x, y } = event.detail
  const query = uni.createSelectorQuery().in(page.proxy)
  query.select('.list').boundingClientRect()
  query.selectAll('.record-hit').boundingClientRect()
  query.exec(([list, cards]) => {
    if (ticket !== generation || !list || !cards) return
    const i = recordAtPoint(x, y, list, cards)
    if (rows.value[i]) open(rows.value[i])
  })
}

function begin(event: TouchEvent) {
  skipTap = false
  const point = event.touches[0]
  if (event.touches.length !== 1 || !point) return cancel()
  gesture = { x: point.clientX, y: point.clientY }
}
function move(event: TouchEvent) {
  if (event.touches.length > 1) {
    cancel()
    return 0
  }
  const point = event.touches[0] ?? event.changedTouches[0]
  if (!gesture || !point) return 0
  const dx = point.clientX - gesture.x
  const dy = point.clientY - gesture.y
  if (gesture.turning === undefined && Math.max(Math.abs(dx), Math.abs(dy)) >= 5) {
    gesture.turning = Math.abs(dy) >= Math.abs(dx)
  }
  if (!gesture.turning) return 0
  dial.value?.follow(dy)
  return swipeStep(dx, dy)
}
function cancel() {
  skipTap = true
  if (gesture?.turning) dial.value?.settle()
  gesture = undefined
}
function finish(event: TouchEvent) {
  const step = move(event)
  skipTap = gesture?.turning !== undefined
  if (gesture?.turning) dial.value?.settle(step)
  gesture = undefined
  if (step) change(step)
}
async function load() {
  const ticket = ++generation
  state.value = 'loading'
  const { start, end } = month.value
  try {
    const mode = await ensureRoomMode()
    if (ticket !== generation) return
    lan.value = mode === 'lan'
    if (!lan.value && !(await ensureAuth())) throw new Error('登录失败')
    if (ticket !== generation) return
    let data: MonthlyRecord[]
    if (lan.value) {
      const id = localMemberId()
      data = localRecords(listLanRooms(), id, start, end)
      for (const row of data) {
        if (row.settlementId) row.note = localNote(id, row.roomId, row.settlementId)
      }
    } else {
      data = await getMonthlyRecords(start, end)
    }
    if (ticket !== generation) return
    rows.value = data.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    state.value = 'ready'
  } catch {
    if (ticket === generation) state.value = 'error'
  }
}

function change(step: number) {
  if (!step || index.value + step < 1971 * 12 || index.value + step > 9999 * 12 + 10) return
  index.value += step
  uni.vibrateShort?.({ type: 'light', fail: () => {} })
  rows.value = []
  load()
}

// 从已结算的明细返回时保留整张列表，只同步当前用户修改的随记。
let detail: MonthlyRecord | undefined
function updateNote({ key, text }: { key: string; text: string }) {
  if (!detail) return
  const user = lan.value ? localMemberId() : useCardStore().authOpenId
  if (key === JSON.stringify([lan.value, user, detail.roomId, detail.settlementId])) {
    detail.note = text
  }
}

function releaseDetail() {
  if (!detail) return
  uni.$off('private-note-changed', updateNote)
  detail = undefined
}

function open(row: MonthlyRecord) {
  if (detail) return
  if (row.settlementId) {
    detail = row
    uni.$on('private-note-changed', updateNote)
  }
  const page = row.settlementId ? 'stats/detail' : 'room'
  const target = row.settlementId ? '&settlementId=' + encodeURIComponent(row.settlementId) : ''
  uni.navigateTo({
    fail: releaseDetail,
    url: `/pages/${page}/index?roomId=${encodeURIComponent(row.roomId)}&mode=${lan.value ? 'lan' : 'server'}${target}`,
  })
}

function tone(value: number) {
  return value > 0 ? 'pos' : value < 0 ? 'neg' : ''
}

onShow(() => {
  today.value = monthIndex(new Date())
  if (detail) {
    releaseDetail()
    return
  }
  load()
})
function stopLoading() {
  ++generation
  cancel()
}
onHide(stopLoading)
onUnload(() => {
  stopLoading()
  releaseDetail()
})
</script>
<template>
  <view
    class="page"
    :style="vars + 'padding-top:calc(' + topInset + ' + 44px);padding-bottom:' + bottomInset"
  >
    <BaseNavbar title="月度房间记录" show-back />
    <view class="summary">
      <view class="line">
        <text class="date">{{ month.year }}年{{ month.month }}月</text>
        <text v-if="index !== today" class="reset" @tap="change(today - index)">回到本月</text>
        <text v-else class="current">本月</text>
      </view>
      <view class="line score-line">
        <view>
          <view class="caption">已结算净积分</view>
          <text :class="['score', tone(summary.total)]">{{
            state === 'ready' ? formatScore(summary.total) : '—'
          }}</text>
        </view>
        <view v-if="state === 'ready'" class="result">
          <text>胜率 {{ summary.rate }}</text>
          <view class="caption"
            >{{ summary.wins }} 胜 · {{ summary.losses }} 负 ·
            {{ summary.rounds - summary.wins - summary.losses }} 平</view
          >
        </view>
      </view>
    </view>
    <view class="heading">
      <text>房间记录</text>
      <text v-if="state === 'ready'" class="caption"
        >{{ summary.rooms }} 个房间 · 已结算 {{ summary.rounds }} 局</text
      >
    </view>
    <scroll-view scroll-y class="list" :show-scrollbar="false" :bounces="false" enhanced>
      <view class="records">
        <view v-if="lan" class="hint">局域网仅保留最近 3 个房间</view>
        <view v-if="state === 'loading'" class="empty">正在加载…</view>
        <view v-else-if="state === 'error'" class="empty" @tap="load">加载失败，点击重试</view>
        <view v-else-if="!rows.length" class="empty">
          <view>{{ month.month }} 月暂无房间记录</view>
          <view class="caption">上下滑动右下角转盘切换月份</view>
        </view>
        <view v-for="(row, i) in rows" :key="row.settlementId || row.roomId" class="record-hit">
          <GameRecord
            :index="i"
            :room-id="row.roomId"
            :title="row.title"
            :at="row.at"
            :member-count="row.memberCount"
            :net="row.net"
            :note="row.note"
            @open="open(row)"
          />
        </view>
      </view>
    </scroll-view>
    <MonthDial ref="dial" :index="index" :today="today" />
    <view
      class="dial-zone"
      @touchstart="begin"
      @touchmove.stop.prevent="move"
      @touchend="finish"
      @touchcancel="cancel"
      @tap.stop="tapZone"
    />
  </view>
</template>
<style scoped lang="scss">
.dial-zone {
  position: fixed;
  right: 0;
  bottom: 0;
  width: 42vw;
  height: 58vh;
  z-index: 5;
}
.page {
  box-sizing: border-box;
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 0 $page-gutter;
  background: linear-gradient(180deg, #e6efff, #f5f6f8 48%);
  color: #1a1d24;
}
.summary {
  background: white;
  box-shadow: 0 6rpx 22rpx rgba(40, 67, 102, 0.05);
}
.summary {
  padding: 28rpx 34rpx 32rpx;
  border-radius: 36rpx;
  margin-top: 20rpx;
}
.line,
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.date {
  font-size: 38rpx;
  font-weight: 800;
}
.reset,
.current {
  font-size: 24rpx;
  color: #2b6de8;
  background: #edf4ff;
  border-radius: 30rpx;
  padding: 8rpx 18rpx;
}
.current {
  color: #188654;
  background: #e9f9ef;
}
.caption,
.hint {
  color: #777f90;
  font-size: 23rpx;
  line-height: 36rpx;
  font-weight: 400;
}
.score-line {
  margin-top: 24rpx;
  align-items: flex-end;
}
.score {
  @include score-display;
  font-variant-numeric: tabular-nums;
  font-size: 54rpx;
  line-height: 1.2;
  word-break: break-all;
}
.result {
  text-align: right;
  font-size: 29rpx;
  font-weight: 600;
  flex-shrink: 0;
}
.result .caption,
.empty .caption {
  margin-top: 10rpx;
}
.heading {
  margin: 36rpx 0 22rpx;
  font-size: 32rpx;
  font-weight: 700;
}
.list {
  width: 100%;
  height: 0;
  flex: 1;
}
.hint {
  margin-bottom: 16rpx;
}
.pos {
  color: #1ca363;
}
.neg {
  color: #e8544b;
}
.empty {
  padding: 120rpx 0;
  text-align: center;
  font-size: 28rpx;
  color: #52586a;
}
</style>
