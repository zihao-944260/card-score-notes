<script setup lang="ts">
/**
 * 结算页：最少转账 plan + 全两两 matrix + 逐笔已付勾选
 * 方案由服务端结算计算（§7 同源，前端不重算）；非房主只读展示
 */
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { useRoomSocket } from '@/composables/useRoomSocket'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { getRoomState, settle, type SettleRes } from '@/api/card'
import { formatNetCent } from '@/utils/format'
import SettlePlan from '@/components/card/SettlePlan/index.vue'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: ${topInset.value};`)
const card = useCardStore()

const roomId = ref('')
const members = ref<import('@/api/card').RoomStateRes['members']>([])
const balances = ref<import('@/api/card').RoomStateRes['balances']>([])
const isOwner = ref(false)
const loading = ref(false)
const settling = ref(false)
const result = ref<SettleRes | null>(null)

const roomSocket = useRoomSocket(roomId, { autoConnect: false })

const showPlan = computed(() => result.value ?? (card.settlement && card.settlement.roomId === roomId.value ? card.settlement : null))

async function loadState(): Promise<void> {
  if (!roomId.value) return
  loading.value = true
  try {
    const s = await getRoomState(roomId.value)
    members.value = s.members
    balances.value = s.balances
    card.currentRoom = s as unknown as import('@/stores/card').RoomState
    card.lastKnownVersion = s.stateVersion
    isOwner.value = s.ownerOpenId === card.authOpenId
  } catch {
    // toast 已处理
  } finally {
    loading.value = false
  }
}

async function doSettle(paidMarks?: SettleRes['plan']): Promise<void> {
  if (!roomId.value || settling.value) return
  settling.value = true
  try {
    const res = await settle(roomId.value, { paidMarks })
    result.value = res
    card.settlement = {
      settlementId: res.settlementId,
      roomId: roomId.value,
      round: res.round,
      balances: res.balances,
      plan: res.plan,
      matrix: res.matrix,
      claimCount: 0,
      createdAt: new Date().toISOString()
    }
    await loadState()
  } catch {
    // toast 已处理
  } finally {
    settling.value = false
  }
}

function onPaidChange(marks: SettleRes['plan']): void {
  doSettle(marks)
}

onLoad(async (query) => {
  const id = query?.roomId ?? query?.id ?? ''
  if (!id) return
  roomId.value = id
  await ensureAuth()
  await loadState()
  roomSocket.connect()
})
</script>

<template>
  <view class="settle-page" :style="rootStyle">
    <view class="settle-page__header">
      <text class="settle-page__title">结算方案</text>
      <text class="settle-page__sub">最少转账（贪心近似）· 全程整数分</text>
    </view>

    <!-- 当前净额 -->
    <view class="settle-page__balances">
      <text class="settle-page__section-title">本局净额</text>
      <view v-if="balances.length === 0 && loading" class="settle-page__hint">加载中…</view>
      <view v-for="b in balances" :key="b.openId" class="settle-balance">
        <text class="settle-balance__name">{{ members.find((m) => m.openId === b.openId)?.nickName || '未知' }}</text>
        <text :class="['settle-balance__net', b.netCent > 0 ? 'settle-balance__net--up' : b.netCent < 0 ? 'settle-balance__net--down' : '']">
          {{ formatNetCent(b.netCent) }}
        </text>
      </view>
    </view>

    <!-- 结算方案 -->
    <view v-if="showPlan" class="settle-page__plan">
      <SettlePlan
        :plan="(showPlan as SettleRes).plan"
        :matrix="(showPlan as SettleRes).matrix"
        :members="members"
        @paid-change="onPaidChange"
      />
      <view class="settle-page__settled">
        <text class="settle-page__settled-text">第 {{ (showPlan as SettleRes).round }} 局已结算</text>
      </view>
    </view>

    <!-- 未结算 & 房主：发起结算 -->
    <view v-if="!showPlan" class="settle-page__actions">
      <view v-if="isOwner" class="settle-page__btn" @tap="doSettle()">
        <text class="settle-page__btn-text">{{ settling ? '结算中…' : '确认结算本局' }}</text>
      </view>
      <view v-else class="settle-page__hint">
        <text class="settle-page__hint-text">等待房主结算</text>
      </view>
    </view>
  </view>
</template>

<style lang="scss" scoped>
.settle-page {
  min-height: 100vh;
  padding: $space-4;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
}

.settle-page__header {
  margin-bottom: $card-gap;
}

.settle-page__title {
  font-size: $font-lg;
  font-weight: $font-weight-bold;
  color: $color-text-1;
}

.settle-page__sub {
  font-size: $font-sm;
  color: $color-text-3;
  margin-top: $space-1;
}

.settle-page__balances,
.settle-page__plan {
  margin-bottom: $card-gap;
}

.settle-page__section-title {
  display: block;
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.settle-balance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3;
  background-color: $color-bg-card;
  border-radius: $radius-md;
  margin-bottom: $space-2;
}

.settle-balance__name {
  font-size: $font-base;
  color: $color-text-1;
}

.settle-balance__net {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-2;
}

.settle-balance__net--up {
  color: $color-agree;
}

.settle-balance__net--down {
  color: $color-danger;
}

.settle-page__settled {
  text-align: center;
  padding: $space-3;
}

.settle-page__settled-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.settle-page__actions {
  margin-top: auto;
  padding-top: $space-4;
}

.settle-page__btn {
  @include card;
  @include capsule;
  background-color: $color-primary;
  padding: $space-3 $space-6;
  display: flex;
  align-items: center;
  justify-content: center;
}

.settle-page__btn-text {
  font-size: $font-md;
  font-weight: $font-weight-semibold;
  color: $color-text-inverse;
}

.settle-page__hint {
  padding: $space-4;
  text-align: center;
}

.settle-page__hint-text {
  font-size: $font-sm;
  color: $color-text-3;
}
</style>
