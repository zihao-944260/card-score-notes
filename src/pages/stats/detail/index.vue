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
import {
  getRoomState,
  listSettlements,
  listClaims,
  type ClaimFilter,
  type RoomSettlement,
  type ListClaimsRes,
} from '@/api/card'
import { formatScore, formatDateTime } from '@/utils/format'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import ClaimFilterSelect from '@/components/card/ClaimFilterSelect/index.vue'
import { guardRoomEntry } from '@/utils/roomMode'
import { loadLanRoom } from '@/room/lan/storage'
import {
  localMemberId,
  localRoomClaims,
  localRoomMembers,
  localRoomSettlement,
} from '@/room/lan/localData'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()

const roomId = ref('')
let lanRoom = false
const members = ref<import('@/api/card').RoomStateRes['members']>([])
const settlements = ref<RoomSettlement[]>([])
const loading = ref(false)
const claims = ref<ListClaimsRes['items']>([])
const claimFilter = ref<ClaimFilter>({ scope: 'all' })
const settlement = computed(() => settlements.value[0] ?? null)
const myNetCent = computed(
  () =>
    settlement.value?.balances.find((balance) => balance.openId === card.authOpenId)?.netCent ?? 0,
)
const resultWord = computed(() =>
  myNetCent.value > 0 ? '我赢了' : myNetCent.value < 0 ? '我输了' : '打平',
)
const orderedBalances = computed(() => {
  const balances = settlement.value?.balances ?? []
  const mine = balances.find((balance) => balance.openId === card.authOpenId)
  return [
    mine,
    ...balances
      .filter((balance) => balance.openId !== card.authOpenId)
      .sort((a, b) => b.netCent - a.netCent),
  ].filter((balance): balance is NonNullable<typeof balance> => Boolean(balance))
})

const nameMap = computed(() => {
  const m = new Map<string, string>()
  for (const mem of members.value) m.set(mem.openId, mem.nickName || '未知')
  return m
})

function nameOf(id: string): string {
  return nameMap.value.get(id) || id.slice(0, 6)
}

function avatarFor(id: string): string {
  const member = members.value.find((item) => item.openId === id)
  return member?.avatarUrl || ''
}

function isFakeMember(id: string): boolean {
  return members.value.find((member) => member.openId === id)?.role === 'fake'
}

async function load(): Promise<void> {
  if (lanRoom) {
    const local = loadLanRoom(roomId.value)
    const localSettlement = local ? localRoomSettlement(local) : null
    if (local) {
      card.authOpenId = localMemberId()
      members.value = localRoomMembers(local)
      settlements.value = localSettlement ? [localSettlement] : []
      claims.value = localRoomClaims(local)
    }
    loading.value = false
    return
  }
  if (!(await ensureAuth())) return
  loading.value = true
  try {
    const [state, sets, claimRes] = await Promise.all([
      getRoomState(roomId.value).catch(() => null),
      listSettlements(roomId.value).catch(() => [] as RoomSettlement[]),
      listClaims(roomId.value, 1, 100, claimFilter.value).catch(() => ({ items: [], total: 0 })),
    ])
    members.value = state?.members ?? []
    settlements.value = sets
    claims.value = claimRes.items
  } finally {
    loading.value = false
  }
}

let filterRequest = 0
async function onClaimFilterChange(filter: ClaimFilter): Promise<void> {
  const request = ++filterRequest
  claimFilter.value = filter
  if (lanRoom) {
    const local = loadLanRoom(roomId.value)
    const all = local ? localRoomClaims(local) : []
    claims.value =
      filter.scope === 'all'
        ? all
        : filter.scope === 'related'
          ? all.filter(
              (claim) => claim.fromOpenId === card.authOpenId || claim.toOpenId === card.authOpenId,
            )
          : all.filter(
              (claim) =>
                claim.fromOpenId === filter.peerOpenId || claim.toOpenId === filter.peerOpenId,
            )
    return
  }
  const claimRes = await listClaims(roomId.value, 1, 100, claimFilter.value).catch(() => ({
    items: [],
    total: 0,
  }))
  if (request === filterRequest) claims.value = claimRes.items
}

function goBack(): void {
  uni.navigateBack()
}

function openSettlement(): void {
  uni.navigateTo({
    url: `/pages/settle/index?roomId=${roomId.value}&mode=${lanRoom ? 'lan' : 'server'}`,
  })
}

onLoad(async (query) => {
  const id = query?.roomId ?? query?.id ?? ''
  if (id) {
    const mode = await guardRoomEntry(id, query?.mode)
    if (!mode) return
    roomId.value = id
    lanRoom = mode === 'lan'
    uni.setNavigationBarTitle({ title: '对局明细' })
    await load()
  }
})
</script>

<template>
  <view class="detail-page" :style="rootStyle">
    <BaseNavbar title="对局明细" show-back />
    <scroll-view class="detail-scroll" scroll-y :show-scrollbar="false">
      <view class="detail-content">
        <view v-if="loading" class="detail-empty">正在加载局明细…</view>
        <view v-else-if="!settlement" class="detail-empty card">该房间暂无结算记录</view>
        <template v-else>
          <view :class="['result-card', myNetCent < 0 ? 'loss' : myNetCent === 0 ? 'draw' : '']">
            <text
              :class="['result-score', myNetCent > 0 ? 'pos' : myNetCent < 0 ? 'neg' : 'zero']"
              >{{ formatScore(myNetCent) }}</text
            >
            <view class="result-copy"
              ><text class="result-title">本局{{ resultWord }}</text
              ><text class="result-meta"
                >{{ formatDateTime(settlement.createdAt) }} · {{ members.length }} 人 ·
                {{ settlement.claimCount }} 笔流水</text
              ></view
            >
            <view class="winner-icon">♛</view>
          </view>

          <view class="detail-card card">
            <view class="detail-card-head"><text>各家累计净额</text></view>
            <view v-for="b in orderedBalances" :key="b.openId" class="balance-row">
              <view
                :class="[
                  'balance-avatar-wrap',
                  {
                    'balance-avatar-wrap--self': b.openId === card.authOpenId,
                    'balance-avatar-wrap--fake': isFakeMember(b.openId),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(b.openId) || b.openId === card.authOpenId"
                  :class="['balance-me-tag', { 'balance-me-tag--fake': isFakeMember(b.openId) }]"
                  >{{ isFakeMember(b.openId) ? '假' : '我' }}</text
                >
                <image
                  v-if="avatarFor(b.openId)"
                  class="balance-avatar"
                  :src="avatarFor(b.openId)"
                  mode="aspectFill"
                />
                <view v-else class="balance-avatar claim-avatar-fallback">{{
                  nameOf(b.openId).slice(0, 1)
                }}</view>
              </view>
              <text class="balance-name">{{ nameOf(b.openId) }}</text>
              <text
                :class="['balance-net', b.netCent > 0 ? 'pos' : b.netCent < 0 ? 'neg' : 'zero']"
                >{{ formatScore(b.netCent) }}</text
              >
            </view>
          </view>

          <view class="detail-card detail-card--claims card">
            <view class="detail-card-head"
              ><text>流水明细</text
              ><text>{{ claims.length }} / {{ settlement.claimCount }} 笔 · 含时间</text></view
            >
            <ClaimFilterSelect
              :filter="claimFilter"
              :members="members"
              :my-open-id="card.authOpenId"
              @change="onClaimFilterChange"
            />
            <view v-if="claims.length === 0" class="detail-empty-inline">暂无流水明细</view>
            <view
              v-for="c in claims"
              :key="c.id"
              :class="['history-claim', { 'history-claim--withdrawn': c.status === 'reversed' }]"
            >
              <view v-if="c.type === 'pot_out'" class="claim-pot-mark">底</view>
              <view v-else class="claim-pair">
                <view
                  :class="[
                    'detail-claim-avatar-wrap',
                    {
                      'detail-claim-avatar-wrap--self': c.fromOpenId === card.authOpenId,
                      'detail-claim-avatar-wrap--fake': isFakeMember(c.fromOpenId),
                    },
                  ]"
                >
                  <text
                    v-if="isFakeMember(c.fromOpenId) || c.fromOpenId === card.authOpenId"
                    :class="[
                      'detail-claim-me-tag',
                      { 'detail-claim-me-tag--fake': isFakeMember(c.fromOpenId) },
                    ]"
                    >{{ isFakeMember(c.fromOpenId) ? '假' : '我' }}</text
                  >
                  <image
                    v-if="avatarFor(c.fromOpenId)"
                    :src="avatarFor(c.fromOpenId)"
                    mode="aspectFill"
                  />
                  <view v-else class="claim-avatar-fallback">{{
                    nameOf(c.fromOpenId).slice(0, 1)
                  }}</view>
                </view>
                <text>→</text>
                <view
                  :class="[
                    'detail-claim-avatar-wrap',
                    {
                      'detail-claim-avatar-wrap--self': c.toOpenId === card.authOpenId,
                      'detail-claim-avatar-wrap--fake': isFakeMember(c.toOpenId),
                    },
                  ]"
                >
                  <text
                    v-if="isFakeMember(c.toOpenId) || c.toOpenId === card.authOpenId"
                    :class="[
                      'detail-claim-me-tag',
                      { 'detail-claim-me-tag--fake': isFakeMember(c.toOpenId) },
                    ]"
                    >{{ isFakeMember(c.toOpenId) ? '假' : '我' }}</text
                  >
                  <image
                    v-if="avatarFor(c.toOpenId)"
                    :src="avatarFor(c.toOpenId)"
                    mode="aspectFill"
                  />
                  <view v-else class="claim-avatar-fallback">{{
                    nameOf(c.toOpenId).slice(0, 1)
                  }}</view>
                </view>
              </view>
              <view class="claim-copy"
                ><text class="claim-names"
                  ><text class="bold">{{
                    nameOf(c.type === 'pot_out' ? c.toOpenId : c.fromOpenId)
                  }}</text
                  ><template v-if="c.type === 'pot_out'"> 领取</template
                  ><template v-else>
                    给 <text class="bold">{{ nameOf(c.toOpenId) }}</text></template
                  ><text v-if="c.note"> · {{ c.note }}</text></text
                ><text class="claim-time">{{ formatDateTime(c.createdAt) }}</text></view
              ><view class="claim-amount"
                ><text
                  class="claim-score"
                  :class="{ 'claim-amount--withdrawn': c.status === 'reversed' }"
                  >{{ formatScore(c.amountCent) }}</text
                ><text v-if="c.status === 'reversed'" class="withdrawn-label">已撤回</text></view
              >
            </view>
          </view>
          <view class="detail-bottom-space" />
        </template>
      </view>
    </scroll-view>
    <view v-if="settlement" class="detail-action-bar"
      ><view class="detail-back" @tap="goBack">返回战绩</view
      ><view class="detail-settle" @tap="openSettlement">✓　查看结算方案</view></view
    >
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

.detail-page {
  background: $color-bg-page;
}
.round-card {
  border-radius: 32rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  margin-bottom: 20rpx;
}
.round-card__section {
  padding: 16rpx;
  background: #f7f8fa;
  border-radius: 20rpx;
}
.detail-page {
  height: 100vh;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 0 32rpx;
  overflow: hidden;
  background: #f5f6f8;
}
.detail-page .card {
  background: #fff;
  border-radius: 40rpx;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.detail-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.detail-content {
  padding: 12rpx 0 20rpx;
}
.detail-empty {
  padding: 38rpx;
  text-align: center;
  color: #8a8f99;
  font-size: 24rpx;
}
.result-card {
  display: flex;
  align-items: center;
  gap: 24rpx;
  padding: 28rpx 30rpx;
  border: 2rpx solid #cdeeda;
  border-radius: 36rpx;
  background: linear-gradient(120deg, #e9f7f0, #f3fbf7);
}
.result-card.loss {
  border-color: #f5d5d2;
  background: linear-gradient(120deg, #fff1ef, #fff8f7);
}
.result-card.draw {
  border-color: #e5e7eb;
  background: linear-gradient(120deg, #f2f3f5, #fafafa);
}
.result-score {
  @include score-display;
  font-size: 80rpx;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.result-score.pos {
  color: #2bb673;
}
.result-score.neg {
  color: #e8544b;
}
.result-score.zero {
  color: #8a8f99;
}
.result-copy {
  flex: 1;
  min-width: 0;
}
.result-title {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: 32rpx;
  font-weight: 700;
  color: #2bb673;
}
.result-card.loss .result-title {
  color: #e8544b;
}
.result-card.draw .result-title {
  color: #52586a;
}
.result-meta {
  display: block;
  margin-top: 12rpx;
  font-size: 22rpx;
  color: #52586a;
}
.winner-icon {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background: #2bb673;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
}
.result-card.loss .winner-icon {
  background: #e8544b;
}
.result-card.draw .winner-icon {
  background: #8a8f99;
}
.detail-card {
  margin-top: 24rpx;
  padding: 12rpx 0;
  border-radius: 32rpx;
  overflow: hidden;
}
.detail-card--claims {
  position: relative;
  z-index: 100000;
  overflow: visible;
}
.detail-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 18rpx 32rpx 8rpx;
  font-size: 30rpx;
  font-weight: 700;
}
.detail-card-head text:last-child {
  font-size: 22rpx;
  font-weight: 400;
  color: #8a8f99;
}
.balance-row {
  display: flex;
  align-items: center;
  gap: 18rpx;
  padding: 18rpx 32rpx;
}
.balance-avatar-wrap {
  position: relative;
  width: 60rpx;
  height: 60rpx;
  flex: none;
}
.balance-avatar,
.claim-pair image,
.claim-avatar-fallback {
  width: 60rpx;
  height: 60rpx;
  flex: none;
  border-radius: 50%;
  object-fit: cover;
}
.balance-avatar-wrap--self .balance-avatar {
  box-sizing: border-box;
  border: 4rpx solid #2b6de8;
}
.balance-me-tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx 12rpx;
  border-radius: 12rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 18rpx;
  font-weight: 600;
  white-space: nowrap;
}
.balance-avatar.fallback,
.claim-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 22rpx;
}
.balance-name {
  flex: 1;
  min-width: 0;
  font-size: 28rpx;
}
.balance-net {
  @include score-number;
  font-size: 32rpx;
  font-variant-numeric: tabular-nums;
}
.balance-net.pos {
  color: #2bb673;
}
.balance-net.neg {
  color: #e8544b;
}
.balance-net.zero {
  color: #8a8f99;
}
.balance-avatar-wrap--fake .balance-avatar {
  box-sizing: border-box;
  border: 4rpx solid #e8544b;
}
.balance-me-tag--fake {
  padding-left: 20rpx;
  padding-right: 20rpx;
  background: #e8544b;
}
.history-claim {
  display: flex;
  position: relative;
  z-index: 0;
  align-items: center;
  gap: 18rpx;
  padding: 20rpx 28rpx;
  border-top: 1rpx solid #ebedf2;
}
.history-claim--withdrawn {
  opacity: 0.5;
}
.claim-pair {
  display: flex;
  align-items: center;
}
.claim-pot-mark {
  width: 52rpx;
  height: 52rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #e9f7f0;
  color: #20875b;
  font-size: 22rpx;
  font-weight: 700;
}
.detail-claim-avatar-wrap {
  position: relative;
  width: 60rpx;
  height: 60rpx;
  flex: none;
}
.detail-claim-avatar-wrap--self image {
  box-sizing: border-box;
  border: 4rpx solid #2b6de8;
}
.detail-claim-avatar-wrap--fake image {
  box-sizing: border-box;
  border: 4rpx solid #e8544b;
}
.detail-claim-me-tag {
  position: absolute;
  left: 50%;
  top: -14rpx;
  z-index: 2;
  transform: translateX(-50%);
  padding: 2rpx 12rpx;
  border-radius: 12rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 18rpx;
  font-weight: 600;
  white-space: nowrap;
}
.detail-claim-me-tag--fake {
  padding-left: 20rpx;
  padding-right: 20rpx;
  background: #e8544b;
}
.claim-pair > text {
  margin: 0 6rpx;
  color: #2b6de8;
  font-size: 22rpx;
}
.claim-copy {
  flex: 1;
  min-width: 0;
}
.claim-names {
  display: block;
  font-size: 22rpx;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.claim-names .bold {
  font-weight: 600;
}
.claim-time {
  display: block;
  margin-top: 4rpx;
  font-size: 20rpx;
  color: #8a8f99;
}
.claim-score {
  @include score-number;
}
.claim-amount {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: 30rpx;
  font-weight: 700;
  white-space: nowrap;
}
.claim-amount--withdrawn {
  text-decoration: line-through;
}
.withdrawn-label {
  display: block;
  margin-top: 4rpx;
  font-size: 18rpx;
  font-weight: 400;
  color: #8a8f99;
}
.claim-amount .small-text {
  font-size: 20rpx;
  font-weight: 400;
  color: #8a8f99;
}
.detail-empty-inline {
  padding: 30rpx;
  text-align: center;
  color: #8a8f99;
  font-size: 24rpx;
}
.detail-bottom-space {
  height: calc(152rpx + env(safe-area-inset-bottom));
}
.detail-action-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  display: flex;
  gap: 16rpx;
  padding: 16rpx 32rpx calc(16rpx + env(safe-area-inset-bottom));
  background: transparent;
}
.detail-back,
.detail-settle {
  flex: 1;
  height: 96rpx;
  border: 0;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 27rpx;
  font-weight: 600;
  background: #2b6de8;
  color: #fff;
  box-shadow:
    0 8rpx 18rpx rgba(25, 75, 170, 0.2),
    0 16rpx 36rpx rgba(43, 109, 232, 0.32);
}
</style>
