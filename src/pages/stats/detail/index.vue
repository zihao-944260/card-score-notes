<script setup lang="ts">
/**
 * 局明细页：本房间历史各局（人数 / 每人净额 / 最少转账方案）
 */
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { getRoomState, listSettlements, type RoomSettlement } from '@/api/card'
import { formatSignedMoney, formatDateTime } from '@/utils/format'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: ${topInset.value};`)
const card = useCardStore()

const roomId = ref('')
const members = ref<import('@/api/card').RoomStateRes['members']>([])
const settlements = ref<RoomSettlement[]>([])
const loading = ref(false)

const nameMap = computed(() => {
  const m = new Map<string, string>()
  for (const mem of members.value) m.set(mem.openId, mem.nickName || '未知')
  return m
})

function nameOf(id: string): string {
  return nameMap.value.get(id) || id.slice(0, 6)
}

async function load(): Promise<void> {
  if (!(await ensureAuth())) return
  loading.value = true
  try {
    const [state, sets] = await Promise.all([
      getRoomState(roomId.value).catch(() => null),
      listSettlements(roomId.value).catch(() => [] as RoomSettlement[])
    ])
    members.value = state?.members ?? []
    card.currentRoom = state ? (state as unknown as import('@/stores/card').RoomState) : card.currentRoom
    settlements.value = sets
  } finally {
    loading.value = false
  }
}

onLoad(async (query) => {
  const id = query?.roomId ?? query?.id ?? ''
  if (id) {
    roomId.value = id
    uni.setNavigationBarTitle({ title: '局明细' })
    await load()
  }
})
</script>

<template>
  <view class="detail-page" :style="rootStyle">
    <view class="detail-page__header">
      <text class="detail-page__title">局明细</text>
      <text class="detail-page__sub">共 {{ settlements.length }} 局</text>
    </view>

    <view v-if="loading" class="detail-page__hint"><text class="detail-page__hint-text">加载中…</text></view>
    <view v-else-if="settlements.length === 0" class="detail-page__hint">
      <text class="detail-page__hint-text">该房间暂无结算记录</text>
    </view>

    <view v-for="s in settlements" :key="s.settlementId" class="round-card">
      <view class="round-card__head">
        <text class="round-card__round">第 {{ s.round }} 局</text>
        <text class="round-card__time">{{ formatDateTime(s.createdAt) }}</text>
      </view>

      <!-- 每人净额 -->
      <view class="round-card__section">
        <text class="round-card__label">每人净额</text>
        <view v-for="b in s.balances" :key="b.openId" class="round-card__row">
          <text class="round-card__name">{{ nameOf(b.openId) }}</text>
          <text :class="['round-card__net', b.netCent > 0 ? 'round-card__net--up' : b.netCent < 0 ? 'round-card__net--down' : '']">
            {{ formatSignedMoney(b.netCent) }}
          </text>
        </view>
      </view>

      <!-- 最少转账 -->
      <view class="round-card__section">
        <text class="round-card__label">最少转账（{{ s.plan.length }} 笔）</text>
        <view v-if="s.plan.length === 0" class="round-card__empty">
          <text class="round-card__empty-text">净平衡，无需转账</text>
        </view>
        <view v-for="(t, i) in s.plan" :key="i" class="round-card__row">
          <text class="round-card__name">{{ nameOf(t.from) }} 付 {{ nameOf(t.to) }}</text>
          <text class="round-card__net">{{ formatSignedMoney(t.amountCent) }}</text>
        </view>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.detail-page {
  min-height: 100vh;
  padding: $space-4;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
}

.detail-page__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: $card-gap;
}

.detail-page__title {
  font-size: $font-lg;
  font-weight: $font-weight-bold;
  color: $color-text-1;
}

.detail-page__sub {
  font-size: $font-sm;
  color: $color-text-3;
}

.round-card {
  @include card;
  padding: $space-4;
  margin-bottom: $card-gap;
}

.round-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: $space-3;
}

.round-card__round {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
}

.round-card__time {
  font-size: $font-xs;
  color: $color-text-3;
}

.round-card__section {
  margin-bottom: $space-3;
}

.round-card__label {
  display: block;
  font-size: $font-sm;
  font-weight: $font-weight-medium;
  color: $color-text-2;
  margin-bottom: $space-2;
}

.round-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-1 0;
}

.round-card__name {
  font-size: $font-base;
  color: $color-text-1;
}

.round-card__net {
  font-size: $font-base;
  font-weight: $font-weight-medium;
  color: $color-text-2;
}

.round-card__net--up {
  color: $color-agree;
}

.round-card__net--down {
  color: $color-danger;
}

.round-card__empty,
.detail-page__hint {
  padding: $space-3;
}

.round-card__empty-text,
.detail-page__hint-text {
  font-size: $font-sm;
  color: $color-text-3;
}
</style>
