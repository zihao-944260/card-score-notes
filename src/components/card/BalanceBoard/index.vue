<script setup lang="ts">
/**
 * BalanceBoard —— 实时净额榜（§8.2）
 * 按 |net| 降序，绿=净收（正），红=净付（负），随 claim.created 刷新
 */
import { computed } from 'vue'
import { formatScore } from '@/utils/format'

interface Member {
  openId: string
  nickName: string
  avatarUrl?: string
  role?: string
}

interface Balance {
  openId: string
  netCent: number
}

const props = defineProps<{
  members: Member[]
  balances: Balance[]
  myOpenId?: string
}>()

const nameMap = computed(() => {
  const m = new Map<string, string>()
  for (const mem of props.members) m.set(mem.openId, mem.nickName || '未知')
  return m
})

/** 净额榜：净额降序，并列 openId 升序。 */
const rows = computed(() => {
  const balances = props.balances.map((b) => ({
    ...b,
    name: nameMap.value.get(b.openId) || b.openId.slice(0, 6),
  }))
  const mine = balances.find((row) => row.openId === props.myOpenId)
  const others = balances
    .filter((row) => row.openId !== props.myOpenId)
    .sort((a, b) => {
      const diff = b.netCent - a.netCent
      if (diff !== 0) return diff
      return a.openId < b.openId ? -1 : a.openId > b.openId ? 1 : 0
    })
  return [mine, ...others]
    .filter((row): row is NonNullable<typeof row> => Boolean(row))
    .map((row, index) => {
      const member = props.members.find((m) => m.openId === row.openId)
      return { ...row, rank: index + 1, member, avatarUrl: member?.avatarUrl }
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
      <text class="balance-board__rank" :class="{ 'balance-board__rank--top': r.rank === 1 }">{{
        r.rank
      }}</text>
      <view
        :class="[
          'balance-board__avatar-wrap',
          {
            'balance-board__avatar-wrap--self': r.openId === props.myOpenId,
            'balance-board__avatar-wrap--fake': r.member?.role === 'fake',
          },
        ]"
      >
        <text
          v-if="r.member?.role === 'fake' || r.openId === props.myOpenId"
          :class="[
            'balance-board__me-tag',
            { 'balance-board__me-tag--fake': r.member?.role === 'fake' },
          ]"
          >{{ r.member?.role === 'fake' ? '假' : '我' }}</text
        >
        <image
          v-if="r.avatarUrl"
          class="balance-board__avatar"
          :src="r.avatarUrl"
          mode="aspectFill"
        />
        <text v-else class="balance-board__avatar balance-board__avatar--fallback">{{
          (r.name || '?').slice(0, 1)
        }}</text>
      </view>
      <view class="balance-board__person">
        <text class="balance-board__name">{{ r.name }}</text>
      </view>
      <text :class="['balance-board__net', netClass(r.netCent)]">
        {{ formatScore(r.netCent) }}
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
  padding: 0;
  background-color: transparent;
  border-radius: 0;
}

.balance-board__row {
  display: flex;
  align-items: center;
  gap: 0;
  padding: $card-row-padding;
  border-bottom: 1rpx solid $color-border;
}

.balance-board__rank {
  width: 36rpx;
  flex: none;
  margin-right: $space-2-half;
  text-align: center;
  font-size: $font-caption;
  font-weight: $font-weight-bold;
  color: $color-text-3;
}
.balance-board__rank--top {
  color: $color-primary;
}
.balance-board__avatar-wrap {
  position: relative;
  width: 60rpx;
  height: 60rpx;
  flex: none;
  margin-right: $space-2-half;
}
.balance-board__avatar {
  width: 60rpx;
  height: 60rpx;
  border-radius: 50%;
  object-fit: cover;
}
.balance-board__avatar-wrap--self .balance-board__avatar {
  box-sizing: border-box;
  border: 4rpx solid $color-primary;
}
.balance-board__avatar-wrap--fake .balance-board__avatar {
  box-sizing: border-box;
  border: 4rpx solid $color-danger;
}
.balance-board__me-tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx $space-1-half;
  border-radius: $radius-badge;
  background: $color-primary;
  color: $color-text-inverse;
  font-size: $font-micro;
  font-weight: $font-weight-semibold;
  white-space: nowrap;
}
.balance-board__me-tag--fake {
  padding-left: $space-2-half;
  padding-right: $space-2-half;
  background: $color-danger;
}
.balance-board__avatar--fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-caption;
  font-weight: $font-weight-semibold;
}
.balance-board__person {
  display: flex;
  align-items: center;
  gap: 0;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 55%;
}

.balance-board__row:last-child {
  border-bottom: none;
}

.balance-board__name {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 220rpx;
  font-size: $font-body;
  color: $color-text-2;
  @include ellipsis;
}

.balance-board__net {
  @include score-number;
  flex: none;
  margin-left: auto;
  font-size: $font-action;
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
