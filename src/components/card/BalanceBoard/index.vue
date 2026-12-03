<script setup lang="ts">
/**
 * BalanceBoard —— 实时净额榜（§8.2）
 * 按 |net| 降序，绿=净收（正），红=净付（负），随 claim.created 刷新
 */
import { computed } from 'vue'
import { formatNetCent } from '@/utils/format'

interface Member {
  openId: string
  nickName: string
}

interface Balance {
  openId: string
  netCent: number
}

const props = defineProps<{
  members: Member[]
  balances: Balance[]
}>()

const nameMap = computed(() => {
  const m = new Map<string, string>()
  for (const mem of props.members) m.set(mem.openId, mem.nickName || '未知')
  return m
})

/** 净额榜：|net| 降序，并列 openId 升序（确定性，与账本一致） */
const rows = computed(() => {
  return props.balances
    .map((b) => ({ ...b, name: nameMap.value.get(b.openId) || b.openId.slice(0, 6) }))
    .sort((a, b) => {
      const diff = Math.abs(b.netCent) - Math.abs(a.netCent)
      if (diff !== 0) return diff
      return a.openId < b.openId ? -1 : a.openId > b.openId ? 1 : 0
    })
})
function netClass(netCent: number): string {
  if (netCent > 0) return 'balance-board__net--up'
  if (netCent < 0) return 'balance-board__net--down'
  return 'balance-board__net--flat'
}
</script>

<template>
  <view class="balance-board">
    <view v-for="r in rows" :key="r.openId" class="balance-board__row">
      <text class="balance-board__name">{{ r.name }}</text>
      <text :class="['balance-board__net', netClass(r.netCent)]">
        {{ formatNetCent(r.netCent) }}
      </text>
    </view>
    <view v-if="rows.length === 0" class="balance-board__empty">
      <text class="balance-board__empty-text">暂无流水</text>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.balance-board {
  display: flex;
  flex-direction: column;
  gap: $space-2;
  padding: $space-3;
  background-color: $color-bg-card;
  border-radius: $radius-md;
}

.balance-board__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-2 0;
  border-bottom: 1rpx solid $color-border;
}

.balance-board__row:last-child {
  border-bottom: none;
}

.balance-board__name {
  font-size: $font-base;
  color: $color-text-2;
  @include ellipsis;
  max-width: 40%;
}

.balance-board__net {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
}

.balance-board__net--up {
  color: $color-agree;
}

.balance-board__net--down {
  color: $color-danger;
}

.balance-board__net--flat {
  color: $color-text-3;
}

.balance-board__empty {
  padding: $space-6 0;
  text-align: center;
}

.balance-board__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}
</style>
