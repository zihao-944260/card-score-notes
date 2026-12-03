<script setup lang="ts">
/**
 * SettlePlan —— 结算方案展示（§8.2）
 * plan（最少转账）+ matrix（全两两净额）+ 逐笔已付勾选
 * 数据来自服务端结算结果（前端不算，§7 同源约束）
 */
import { computed, ref } from 'vue'
import { formatMoney } from '@/utils/format'

interface Member {
  openId: string
  nickName: string
}
interface Transfer {
  from: string
  to: string
  amountCent: number
}
interface MatrixCell {
  from: string
  to: string
  netCent: number
}

const props = defineProps<{
  plan: Transfer[]
  matrix: MatrixCell[]
  members: Member[]
}>()

const emit = defineEmits<{
  'paid-change': [paidMarks: Transfer[]]
}>()

/** 已付勾选（本组件本地态，结算时可回传） */
const paidSet = ref<Set<string>>(new Set())

const nameMap = computed(() => {
  const m = new Map<string, string>()
  for (const mem of props.members) m.set(mem.openId, mem.nickName || '未知')
  return m
})

function keyOf(t: { from: string; to: string; amountCent: number }): string {
  return `${t.from}→${t.to}:${t.amountCent}`
}

function nameOf(id: string): string {
  return nameMap.value.get(id) || id.slice(0, 6)
}

/** 只展示非零 matrix（两两净额） */
const matrixRows = computed(() => props.matrix.filter((c) => c.netCent !== 0))

function togglePaid(t: Transfer): void {
  const k = keyOf(t)
  if (paidSet.value.has(k)) paidSet.value.delete(k)
  else paidSet.value.add(k)
}

function markAll(): void {
  for (const t of props.plan) paidSet.value.add(keyOf(t))
}

function emitPaid(): void {
  const marks = props.plan.filter((t) => paidSet.value.has(keyOf(t)))
  emit('paid-change', marks)
}

function allPaid(): boolean {
  return props.plan.every((t) => paidSet.value.has(keyOf(t)))
}

function isPaid(t: Transfer): boolean {
  return paidSet.value.has(keyOf(t))
}

function cellLabel(c: MatrixCell): string {
  return nameOf(c.from) + ' 付给 ' + nameOf(c.to)
}
</script>

<template>
  <view class="settle-plan">
    <!-- 最少转账 -->
    <view class="settle-plan__block">
      <text class="settle-plan__title">最少转账（{{ plan.length }} 笔）</text>
      <view v-if="plan.length === 0" class="settle-plan__empty">
        <text class="settle-plan__empty-text">无人需转账（净平衡）</text>
      </view>
      <view v-for="(t, i) in plan" :key="i" class="settle-plan__line">
        <view class="settle-plan__names">
          <text class="settle-plan__who">{{ nameOf(t.from) }}</text>
          <text class="settle-plan__arrow">付给</text>
          <text class="settle-plan__who settle-plan__who--to">{{ nameOf(t.to) }}</text>
        </view>
        <view class="settle-plan__right">
          <text class="settle-plan__amount">{{ formatMoney(t.amountCent) }}</text>
          <view
            :class="['settle-plan__check', { 'settle-plan__check--on': isPaid(t) }]"
            @tap="togglePaid(t)"
          >
            <text class="settle-plan__check-text">已付</text>
          </view>
        </view>
      </view>
      <view v-if="plan.length > 0" class="settle-plan__actions">
        <text class="settle-plan__markall" @tap="markAll">全部标记已付</text>
        <text class="settle-plan__done" @tap="emitPaid">{{ allPaid() ? '已确认全部' : '确认' }}</text>
      </view>
    </view>

    <!-- 转账明细（与方案同源） -->
    <view class="settle-plan__block">
      <text class="settle-plan__title">转账明细（与方案一致）</text>
      <view v-if="matrixRows.length === 0" class="settle-plan__empty">
        <text class="settle-plan__empty-text">无需转账</text>
      </view>
      <view v-for="(c, i) in matrixRows" :key="i" class="settle-plan__cell">
        <text class="settle-plan__cell-names">{{ cellLabel(c) }}</text>
        <text class="settle-plan__cell-net">
          {{ formatMoney(c.netCent) }}
        </text>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.settle-plan {
  display: flex;
  flex-direction: column;
  gap: $card-gap;
}

.settle-plan__block {
  @include card;
  padding: $space-4;
}

.settle-plan__title {
  display: block;
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.settle-plan__line,
.settle-plan__cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3 0;
  border-bottom: 1rpx solid $color-border;
}

.settle-plan__line:last-child,
.settle-plan__cell:last-child {
  border-bottom: none;
}

.settle-plan__names {
  display: flex;
  align-items: center;
  gap: $space-2;
}

.settle-plan__who {
  font-size: $font-base;
  color: $color-text-1;
}

.settle-plan__who--to {
  color: $color-primary-text;
}

.settle-plan__arrow {
  font-size: $font-xs;
  color: $color-text-3;
}

.settle-plan__right {
  display: flex;
  align-items: center;
  gap: $space-3;
}

.settle-plan__amount {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}

.settle-plan__check {
  padding: 4rpx $space-2;
  border: 2rpx solid $color-border;
  border-radius: $radius-sm;
}

.settle-plan__check--on {
  border-color: $color-agree;
  background-color: $color-agree-light;
}

.settle-plan__check-text {
  font-size: $font-xs;
  color: $color-text-3;
}

.settle-plan__check--on .settle-plan__check-text {
  color: $color-agree;
}

.settle-plan__actions {
  display: flex;
  justify-content: space-between;
  padding-top: $space-3;
}

.settle-plan__markall {
  font-size: $font-sm;
  color: $color-text-3;
}

.settle-plan__done {
  font-size: $font-sm;
  color: $color-primary;
  font-weight: $font-weight-semibold;
}

.settle-plan__cell-names {
  font-size: $font-sm;
  color: $color-text-2;
}

.settle-plan__cell-net {
  font-size: $font-sm;
  font-weight: $font-weight-medium;
}

.settle-plan__cell-net--up {
  color: $color-agree;
}

.settle-plan__cell-net--down {
  color: $color-danger;
}

.settle-plan__empty {
  padding: $space-3;
}

.settle-plan__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}
</style>
