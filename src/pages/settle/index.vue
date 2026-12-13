<script setup lang="ts">
/**
 * 结算页：本局结果、成员积分、最少转账方案和流水
 * 方案由服务端结算计算（§7 同源，前端不重算）；非房主只读展示
 */
import { ref, computed } from 'vue'
import { onLoad, onHide, onUnload } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { useRoomSocket } from '@/composables/useRoomSocket'
import { guardRoomEntry } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import {
  getRoomState,
  listSettlements,
  listClaims,
  type ClaimFilter,
  type SettleRes,
} from '@/api/card'
import { formatDateTime, formatScore } from '@/utils/format'
import { settlementOutcome, type SettlementOutcome } from '@/utils/settlementIntro'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import ClaimFilterSelect from '@/components/card/ClaimFilterSelect/index.vue'
import { loadLanRoom } from '@/room/lan/storage'
import { getLanIdentity } from '@/room/lan/identity'
import { localRoomClaims, localRoomState } from '@/room/lan/localData'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()

const roomId = ref('')
const roomMode = ref<'server' | 'lan'>('server')
const members = ref<import('@/api/card').RoomStateRes['members']>([])
const balances = ref<import('@/api/card').RoomStateRes['balances']>([])
const loading = ref(false)
const result = ref<SettleRes | null>(null)
const claimItems = ref<import('@/api/card').ListClaimsRes['items']>([])
const allClaimItems = ref<import('@/api/card').ListClaimsRes['items']>([])
const claimFilter = ref<ClaimFilter>({ scope: 'all' })
const settlementCreatedAt = ref('')
// Keep the very first frame opaque, before onLoad has parsed the live-settlement grant.
const introPhase = ref<'preparing' | 'playing' | 'revealing' | 'done'>('preparing')
const introOutcome = ref<SettlementOutcome>('win')
const introScore = ref('')
const detailsLoading = ref(true)
const loadError = ref('')
const contentVisible = computed(
  () => introPhase.value === 'done' || introPhase.value === 'revealing',
)
const animationVisible = computed(
  () => introPhase.value === 'playing' || introPhase.value === 'revealing',
)
let expectedSettlementId = ''
let canPlayIntro = false
let disposed = false
let requestGeneration = 0
let filterRequest = 0
let introWatchdog: ReturnType<typeof setTimeout> | null = null

const roomSocket = useRoomSocket(roomId, { autoConnect: false })

const showPlan = computed(() => result.value)

const planRows = computed(() => showPlan.value?.plan ?? [])
const conversionRate = computed(() =>
  card.currentRoom?.roomId === roomId.value &&
  card.currentRoom.conversionRate &&
  card.currentRoom.conversionRate > 0
    ? card.currentRoom.conversionRate
    : 1,
)
const displayBalances = computed(() =>
  [...(showPlan.value?.balances ?? balances.value)].sort((a, b) => b.netCent - a.netCent),
)
const ownBalance = computed(() =>
  showPlan.value?.balances.find((item) => item.openId === card.authOpenId),
)
const hasResult = computed(() => !!ownBalance.value && Number.isFinite(ownBalance.value.netCent))
const myNetCent = computed(() => ownBalance.value?.netCent ?? 0)
const resultWord = computed(() =>
  myNetCent.value > 0 ? '我赢了' : myNetCent.value < 0 ? '我输了' : '打平',
)
const relatedClaimCount = computed(
  () =>
    allClaimItems.value.filter(
      (item) => item.fromOpenId === card.authOpenId || item.toOpenId === card.authOpenId,
    ).length,
)
function nameOf(openId: string): string {
  return members.value.find((member) => member.openId === openId)?.nickName || openId.slice(0, 6)
}

function avatarFor(openId: string): string {
  const member = members.value.find((item) => item.openId === openId)
  return member?.avatarUrl || ''
}

function isFakeMember(openId: string): boolean {
  return members.value.find((member) => member.openId === openId)?.role === 'fake'
}

function finishIntro(): void {
  canPlayIntro = false
  if (introWatchdog) clearTimeout(introWatchdog)
  introWatchdog = null
  introPhase.value = 'done'
}

function revealContent(): void {
  if (introPhase.value === 'playing') introPhase.value = 'revealing'
}

function startIntroIfReady(): void {
  if (disposed || introPhase.value !== 'preparing') return
  if (!canPlayIntro) {
    finishIntro()
    return
  }
  if (!hasResult.value) return // Missing data is not a draw; await the settlement response.
  const outcome = settlementOutcome(ownBalance.value?.netCent)
  if (!outcome) {
    finishIntro()
    return
  }
  introOutcome.value = outcome
  introScore.value = formatScore(myNetCent.value)
  introPhase.value = 'playing'
  introWatchdog = setTimeout(finishIntro, 8000)
}

async function loadDetails(): Promise<void> {
  if (!roomId.value || roomMode.value === 'lan') return
  const generation = ++requestGeneration
  const active = (): boolean => !disposed && generation === requestGeneration
  detailsLoading.value = true
  loading.value = true
  loadError.value = ''
  // Fetch independently: a slow claims request must not delay a recovered intro/result.
  const initialFilter = filterRequest
  const apply = card.beginRoomRead(roomId.value)
  const tasks = [
    getRoomState(roomId.value).then((state) => {
      if (!active()) return
      apply(state)
      const room = card.currentRoom
      if (room?.roomId !== roomId.value) return
      members.value = room.members
      balances.value = room.balances
    }),
    listSettlements(roomId.value).then((history) => {
      if (!active()) return
      const snapshot = expectedSettlementId
        ? history.find((item) => item.settlementId === expectedSettlementId)
        : history[0]
      if (snapshot) {
        result.value = snapshot
        settlementCreatedAt.value = snapshot.createdAt
        startIntroIfReady()
      }
    }),
    listClaims(roomId.value, 1, 100, { scope: 'all' }).then((claims) => {
      if (active()) {
        allClaimItems.value = claims.items
        if (initialFilter === filterRequest && claimFilter.value.scope === 'all')
          claimItems.value = claims.items
      }
    }),
  ]
  const responses = await Promise.allSettled(tasks)
  if (!active()) return
  detailsLoading.value = false
  loading.value = false
  if (!hasResult.value) loadError.value = '暂时无法读取你的结算结果，请重试'
  else if (responses.some((item) => item.status === 'rejected'))
    loadError.value = '部分结算详情未加载成功，请重试'
  if (introPhase.value === 'preparing') finishIntro()
}

async function onClaimFilterChange(filter: ClaimFilter): Promise<void> {
  const request = ++filterRequest
  claimFilter.value = filter
  if (roomMode.value === 'lan') {
    const local = loadLanRoom(roomId.value)
    const all = local ? localRoomClaims(local) : []
    claimItems.value =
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
  const claims = await listClaims(roomId.value, 1, 100, filter).catch(() => ({
    items: [],
    total: 0,
  }))
  if (!disposed && request === filterRequest) claimItems.value = claims.items
}

onLoad(async (query) => {
  roomId.value = query?.roomId ?? query?.id ?? ''
  expectedSettlementId = query?.settlementId ?? ''
  if (!roomId.value) {
    detailsLoading.value = false
    loadError.value = '缺少房间信息'
    finishIntro()
    return
  }
  // Consume synchronously; onHide during auth/network waits cannot re-enable playback.
  canPlayIntro =
    query?.intro === '1' && card.consumeSettlementIntro(roomId.value, expectedSettlementId)
  const mode = await guardRoomEntry(roomId.value, query?.mode)
  if (!mode || disposed) return
  roomMode.value = mode
  if (roomMode.value === 'lan') {
    card.selectRoom(roomId.value)
    const local = loadLanRoom(roomId.value)
    const settlement = local?.state.settlement
    if (!local || !settlement) {
      detailsLoading.value = false
      loadError.value = '本机没有已保存的局域网结算结果'
      finishIntro()
      return
    }
    card.beginRoomRead(roomId.value)(localRoomState(local))
    card.authOpenId = getLanIdentity().memberId
    members.value = local.state.members.map((member) => ({
      openId: member.memberId,
      nickName: member.nickName,
      avatarUrl: member.avatarUrl,
      role: member.role,
      seatNo: member.seatNo,
    }))
    balances.value = settlement.balances.map((item) => ({
      openId: item.memberId,
      netCent: item.netCent,
    }))
    const localClaims = localRoomClaims(local)
    allClaimItems.value = localClaims
    claimItems.value = localClaims
    result.value = {
      settlementId: settlement.settlementId,
      round: settlement.round,
      balances: balances.value,
      plan: settlement.plan.map((item) => ({
        from: item.from,
        to: item.to,
        amountCent: item.amountCent,
      })),
      matrix: [],
    }
    settlementCreatedAt.value = settlement.createdAt
    detailsLoading.value = false
    loading.value = false
    startIntroIfReady()
    return
  }
  try {
    if (!(await ensureAuth())) throw new Error('未登录')
    if (disposed) return
    card.selectRoom(roomId.value)
    if (card.currentRoom) members.value = card.currentRoom.members
    const snapshot = card.settlement
    if (
      snapshot?.roomId === roomId.value &&
      (!expectedSettlementId || snapshot.settlementId === expectedSettlementId)
    ) {
      // Freeze this page's result; later socket messages cannot switch the animation.
      result.value = { ...snapshot, balances: snapshot.balances.map((item) => ({ ...item })) }
      settlementCreatedAt.value = snapshot.createdAt
    }
    startIntroIfReady()
    roomSocket.connect()
    await loadDetails()
  } catch {
    if (disposed) return
    detailsLoading.value = false
    loadError.value = '结算结果加载失败，请重新进入'
    finishIntro()
  }
})

onHide(finishIntro)
onUnload(() => {
  disposed = true
  requestGeneration++
  finishIntro()
  roomSocket.dispose()
})
</script>

<template>
  <view class="settle-page" :style="rootStyle">
    <BaseNavbar v-if="contentVisible" title="结算" show-back />
    <view v-if="introPhase === 'preparing'" class="settle-opening"
      ><text>正在准备结算结果…</text></view
    >
    <settlement-animation
      v-if="animationVisible"
      :outcome="introOutcome"
      :score="introScore"
      @reveal="revealContent"
      @finish="finishIntro"
    />
    <view v-if="contentVisible && (detailsLoading || loadError)" class="settle-load-state">
      <text>{{ detailsLoading ? '正在加载结算详情…' : loadError }}</text>
      <button v-if="loadError && !detailsLoading" class="settle-retry" @tap="loadDetails">
        重新加载
      </button>
    </view>
    <scroll-view
      v-if="contentVisible && hasResult"
      class="settle-scroll"
      scroll-y
      :show-scrollbar="false"
    >
      <view class="settle-content">
        <view :class="['result-card', myNetCent < 0 ? 'loss' : myNetCent === 0 ? 'draw' : '']">
          <text :class="['result-score', myNetCent > 0 ? 'pos' : myNetCent < 0 ? 'neg' : 'zero']">{{
            formatScore(myNetCent)
          }}</text>
          <view class="result-copy"
            ><text class="result-title">本局{{ resultWord }}　☆</text
            ><text class="result-meta"
              >{{ settlementCreatedAt ? formatDateTime(settlementCreatedAt) : '本局结果' }} ·
              {{ members.length }} 人 · {{ relatedClaimCount }} 笔与你有关</text
            ></view
          >
          <view class="winner-icon">♛</view>
        </view>

        <view v-if="!detailsLoading" class="plan-card card">
          <view class="detail-card-head"
            ><text>最少转账方案</text
            ><text>{{
              showPlan ? `${planRows.length} 笔 · ×${conversionRate}` : '结算后生成'
            }}</text></view
          >
          <view v-if="!showPlan" class="plan-pending">{{
            loading ? '正在读取本局积分…' : '暂无结算方案'
          }}</view>
          <view v-for="(t, i) in planRows" :key="i" class="plan-row">
            <view class="plan-pair">
              <view
                :class="[
                  'settle-avatar-wrap',
                  'plan-avatar-wrap',
                  {
                    'settle-avatar-wrap--self': t.from === card.authOpenId,
                    'settle-avatar-wrap--fake': isFakeMember(t.from),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(t.from) || t.from === card.authOpenId"
                  :class="[
                    'settle-avatar-me-tag',
                    { 'settle-avatar-me-tag--fake': isFakeMember(t.from) },
                  ]"
                  >{{ isFakeMember(t.from) ? '假' : '我' }}</text
                >
                <image
                  v-if="avatarFor(t.from)"
                  class="plan-avatar"
                  :src="avatarFor(t.from)"
                  mode="aspectFill"
                />
                <view v-else class="plan-avatar claim-avatar-fallback">{{
                  nameOf(t.from).slice(0, 1)
                }}</view>
              </view>
              <BaseIcon class="plan-arrow" name="arrow-right" />
              <view
                :class="[
                  'settle-avatar-wrap',
                  'plan-avatar-wrap',
                  {
                    'settle-avatar-wrap--self': t.to === card.authOpenId,
                    'settle-avatar-wrap--fake': isFakeMember(t.to),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(t.to) || t.to === card.authOpenId"
                  :class="[
                    'settle-avatar-me-tag',
                    { 'settle-avatar-me-tag--fake': isFakeMember(t.to) },
                  ]"
                  >{{ isFakeMember(t.to) ? '假' : '我' }}</text
                >
                <image
                  v-if="avatarFor(t.to)"
                  class="plan-avatar"
                  :src="avatarFor(t.to)"
                  mode="aspectFill"
                />
                <view v-else class="plan-avatar claim-avatar-fallback">{{
                  nameOf(t.to).slice(0, 1)
                }}</view>
              </view>
            </view>
            <view class="plan-who"
              ><text
                ><text class="bold">{{ nameOf(t.from) }}</text> 转给
                <text class="bold">{{ nameOf(t.to) }}</text></text
              ></view
            >
            <text class="plan-amount">{{
              formatScore(Math.round(t.amountCent * conversionRate))
            }}</text>
          </view>
        </view>

        <view v-if="!detailsLoading" class="detail-card card">
          <view class="detail-card-head"
            ><text>各家累计积分</text><text>{{ members.length }} 位成员</text></view
          >
          <view v-for="b in displayBalances" :key="b.openId" class="balance-row">
            <view
              :class="[
                'settle-avatar-wrap',
                'balance-avatar-wrap',
                {
                  'settle-avatar-wrap--self': b.openId === card.authOpenId,
                  'settle-avatar-wrap--fake': isFakeMember(b.openId),
                },
              ]"
            >
              <text
                v-if="isFakeMember(b.openId) || b.openId === card.authOpenId"
                :class="[
                  'settle-avatar-me-tag',
                  { 'settle-avatar-me-tag--fake': isFakeMember(b.openId) },
                ]"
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
            <view class="balance-name-wrap"
              ><text class="balance-name">{{ nameOf(b.openId) }}</text
              ><text v-if="b.openId === card.authOpenId" class="balance-me">我</text></view
            >
            <text
              :class="['balance-net', b.netCent > 0 ? 'pos' : b.netCent < 0 ? 'neg' : 'zero']"
              >{{ formatScore(b.netCent) }}</text
            >
          </view>
        </view>

        <view v-if="!detailsLoading && !loadError" class="detail-card card claims-card">
          <view class="detail-card-head"
            ><text>本局流水</text
            ><text>{{ claimItems.length }} / {{ allClaimItems.length }} 笔 · 含时间</text></view
          >
          <ClaimFilterSelect
            :filter="claimFilter"
            :members="members"
            :my-open-id="card.authOpenId"
            @change="onClaimFilterChange"
          />
          <view v-if="claimItems.length === 0" class="claims-empty">暂无流水信息</view>
          <view
            v-for="c in claimItems"
            :key="c.id"
            :class="['history-claim', { 'history-claim--withdrawn': c.status === 'reversed' }]"
          >
            <view v-if="c.type === 'pot_out'" class="claim-pot-mark">底</view>
            <view v-else class="claim-pair">
              <view
                :class="[
                  'settle-avatar-wrap',
                  'claim-avatar-wrap',
                  {
                    'settle-avatar-wrap--self': c.fromOpenId === card.authOpenId,
                    'settle-avatar-wrap--fake': isFakeMember(c.fromOpenId),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(c.fromOpenId) || c.fromOpenId === card.authOpenId"
                  :class="[
                    'settle-avatar-me-tag',
                    { 'settle-avatar-me-tag--fake': isFakeMember(c.fromOpenId) },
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
                  'settle-avatar-wrap',
                  'claim-avatar-wrap',
                  {
                    'settle-avatar-wrap--self': c.toOpenId === card.authOpenId,
                    'settle-avatar-wrap--fake': isFakeMember(c.toOpenId),
                  },
                ]"
              >
                <text
                  v-if="isFakeMember(c.toOpenId) || c.toOpenId === card.authOpenId"
                  :class="[
                    'settle-avatar-me-tag',
                    { 'settle-avatar-me-tag--fake': isFakeMember(c.toOpenId) },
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
            >
            <view class="claim-amount"
              ><text
                class="claim-score"
                :class="{ 'claim-amount--withdrawn': c.status === 'reversed' }"
                >{{ formatScore(c.amountCent) }}</text
              ><text v-if="c.status === 'reversed'" class="withdrawn-label">已撤回</text></view
            >
          </view>
        </view>
        <view class="settle-bottom-space" />
      </view>
    </scroll-view>
  </view>
</template>

<style lang="scss" scoped>
.settle-opening {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-bg-page;
  color: $color-text-3;
  font-size: 26rpx;
}
.settle-load-state {
  padding: 24rpx;
  text-align: center;
  color: $color-text-3;
  font-size: 26rpx;
}
.settle-retry {
  margin-top: 16rpx;
  padding: 12rpx 24rpx;
  border-radius: 20rpx;
  background: $color-bg-card;
  color: $color-primary;
  font-size: 26rpx;
  line-height: 1.5;
}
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

.settle-page {
  background: $color-bg-page;
}
.settle-page__balances {
  background: #fff;
  border-radius: 32rpx;
  padding: 28rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
}
.settle-balance {
  border-radius: 20rpx;
  margin-bottom: 10rpx;
}
.settle-page__btn {
  min-height: 92rpx;
  box-shadow: 0 8rpx 20rpx rgba(43, 109, 232, 0.22);
}
.settle-page {
  height: 100vh;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 0 32rpx;
  overflow: hidden;
  background: #f5f6f8;
}
.settle-page .card {
  background: #fff;
  border-radius: 40rpx;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.settle-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.settle-content {
  padding: 12rpx 0 20rpx;
}
.settle-summary {
  padding: 36rpx 36rpx 32rpx;
  background: linear-gradient(120deg, #2b6de8, #4a86f0);
  color: #fff;
  border-radius: 40rpx;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.28);
}
.settle-summary-top {
  display: flex;
  align-items: center;
  gap: 16rpx;
  font-size: 34rpx;
  font-weight: 700;
}
.summary-check {
  width: 52rpx;
  height: 52rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
}
.settle-summary-meta {
  display: flex;
  gap: 28rpx;
  margin-top: 16rpx;
  font-size: 22rpx;
  opacity: 0.86;
}
.balance-chips {
  display: flex;
  gap: 14rpx;
  margin-top: 28rpx;
}
.balance-chip {
  flex: 1;
  min-width: 0;
  padding: 16rpx 8rpx;
  text-align: center;
  border-radius: 24rpx;
  background: rgba(255, 255, 255, 0.14);
}
.balance-chip > text:first-child {
  display: block;
  font-size: 20rpx;
  opacity: 0.86;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.balance-value {
  display: block;
  margin-top: 6rpx;
  font-size: 32rpx;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}
.balance-value.up {
  color: #9df3c6;
}
.balance-value.down {
  color: #ffc4bf;
}
.plan-card {
  margin-top: 28rpx;
  padding: 12rpx 0;
  border-radius: 36rpx;
  overflow: hidden;
}
.plan-card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 16rpx 32rpx 8rpx;
}
.plan-heading {
  font-size: 30rpx;
  font-weight: 700;
}
.plan-hint {
  font-size: 22rpx;
  color: #8a8f99;
}
.plan-pending {
  padding: 40rpx 32rpx;
  text-align: center;
  font-size: 24rpx;
  color: #8a8f99;
}
.plan-row {
  display: flex;
  align-items: center;
  gap: 18rpx;
  padding: 22rpx 30rpx;
  border-top: 1rpx solid #ebedf2;
}
.plan-pair {
  display: flex;
  align-items: center;
}
.plan-avatar {
  width: 68rpx;
  height: 68rpx;
  border-radius: 50%;
  object-fit: cover;
  border: 4rpx solid #fff;
}
.plan-arrow {
  margin: 0 6rpx;
  color: #2b6de8;
  font-size: 24rpx;
}
.plan-who {
  flex: 1;
  min-width: 0;
}
.plan-who > text {
  display: block;
  font-size: 24rpx;
}
.plan-who .small-text {
  display: block;
  margin-top: 4rpx;
  font-size: 20rpx;
  color: #8a8f99;
}
.plan-amount {
  @include score-number;
  font-size: 38rpx;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.plan-amount .small-text {
  font-size: 22rpx;
  font-weight: 400;
  color: #8a8f99;
}
.plan-check {
  width: 52rpx;
  height: 52rpx;
  border: 4rpx solid #d5d8df;
  border-radius: 50%;
  color: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
}
.plan-progress {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 20rpx 32rpx 24rpx;
  font-size: 22rpx;
  color: #52586a;
  font-weight: 600;
}
.progress-track {
  flex: 1;
  height: 12rpx;
  border-radius: 6rpx;
  background: #f2f3f5;
  overflow: hidden;
}
.progress-fill {
  width: 0;
  height: 100%;
  background: #2bb673;
}
.matrix-card {
  margin-top: 24rpx;
  border-radius: 32rpx;
  overflow: hidden;
}
.matrix-head {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 28rpx 32rpx;
}
.matrix-head .bold {
  flex: 1;
  font-size: 30rpx;
}
.matrix-head > text:nth-child(2) {
  font-size: 22rpx;
  color: #8a8f99;
}
.matrix-chevron {
  font-size: 36rpx;
  color: #8a8f99;
  transition: transform 0.2s;
}
.matrix-card.open .matrix-chevron {
  transform: rotate(90deg);
}
.matrix-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  padding: 18rpx 32rpx;
  border-top: 1rpx solid #ebedf2;
  font-size: 24rpx;
}
.matrix-arrow {
  color: #2b6de8;
}
.matrix-grow {
  flex: 1;
}
.matrix-value {
  font-weight: 700;
}
.settle-note {
  display: flex;
  gap: 14rpx;
  margin: 28rpx 8rpx 0;
  padding: 24rpx 28rpx;
  border-radius: 24rpx;
  background: #eaf1fe;
  font-size: 22rpx;
  line-height: 1.6;
  color: #52586a;
}
.settle-bottom-space {
  height: 20rpx;
}
.settle-action-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 10;
  display: flex;
  gap: 18rpx;
  padding: 16rpx 32rpx calc(16rpx + env(safe-area-inset-bottom));
  background: rgba(245, 246, 248, 0.96);
}
.settle-action-secondary,
.settle-action-primary {
  height: 96rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 28rpx;
  font-weight: 600;
}
.settle-action-secondary {
  width: 36%;
  background: #fff;
  border: 2rpx solid #ebedf2;
  color: #52586a;
}
.settle-action-primary {
  flex: 1;
  background: #2b6de8;
  color: #fff;
  box-shadow: 0 12rpx 32rpx rgba(43, 109, 232, 0.28);
}
.waiting-owner,
.settle-finished {
  flex: 1;
  height: 92rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f2f3f5;
  color: #52586a;
  font-size: 26rpx;
}
.settle-content {
  padding: 12rpx 0 24rpx;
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
  flex: none;
  font-size: 72rpx;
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
  display: block;
  font-size: 30rpx;
  font-weight: 700;
  color: #2bb673;
  white-space: nowrap;
}
.result-card.loss .result-title {
  color: #e8544b;
}
.result-card.draw .result-title {
  color: #52586a;
}
.result-meta {
  display: block;
  margin-top: 10rpx;
  font-size: 20rpx;
  color: #52586a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.winner-icon {
  width: 76rpx;
  height: 76rpx;
  flex: none;
  border-radius: 50%;
  background: #2bb673;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 38rpx;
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
  border-top: 1rpx solid #ebedf2;
}
.balance-avatar {
  width: 60rpx;
  height: 60rpx;
  flex: none;
  border-radius: 50%;
  object-fit: cover;
}
.balance-name-wrap {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.balance-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 28rpx;
  color: #1a1d24;
}
.balance-me {
  margin-left: 12rpx;
  padding: 2rpx 8rpx;
  border-radius: 10rpx;
  background: #eaf1fe;
  color: #2b6de8;
  font-size: 20rpx;
}
.balance-net {
  @include score-number;
  flex: none;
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
.plan-card {
  margin-top: 24rpx;
  padding: 12rpx 0;
  border-radius: 32rpx;
  overflow: hidden;
}
.plan-pending,
.claims-empty {
  padding: 32rpx;
  text-align: center;
  font-size: 24rpx;
  color: #8a8f99;
}
.plan-row {
  display: flex;
  align-items: center;
  gap: 18rpx;
  padding: 20rpx 28rpx;
  border-top: 1rpx solid #ebedf2;
}
.plan-pair {
  display: flex;
  align-items: center;
  flex: none;
}
.plan-avatar {
  width: 60rpx;
  height: 60rpx;
  border-radius: 50%;
  object-fit: cover;
  border: 4rpx solid #fff;
}
.plan-arrow {
  margin: 0 6rpx;
  color: #2b6de8;
  font-size: 24rpx;
}
.plan-who {
  flex: 1;
  min-width: 0;
  font-size: 26rpx;
}
.plan-who .bold {
  font-weight: 600;
}
.plan-amount {
  flex: none;
  font-size: 32rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.claims-card {
  margin-top: 24rpx;
  position: relative;
  z-index: 100000;
  overflow: visible;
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
  flex: none;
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
.claim-pair image {
  width: 56rpx;
  height: 56rpx;
  flex: none;
  border: 4rpx solid #fff;
  border-radius: 50%;
  object-fit: cover;
}
.claim-pair image + image {
  margin-left: -16rpx;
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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 24rpx;
  line-height: 1.5;
  color: #1a1d24;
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
  flex: none;
  font-size: 30rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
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
.settle-bottom-space {
  height: 20rpx;
}
.settle-avatar-wrap {
  position: relative;
  display: block;
  flex: none;
}
.balance-avatar-wrap,
.plan-avatar-wrap {
  width: 60rpx;
  height: 60rpx;
}
.claim-avatar-wrap {
  width: 56rpx;
  height: 56rpx;
}
.settle-avatar-wrap--self image {
  box-sizing: border-box;
  border: 4rpx solid #2b6de8;
}
.settle-avatar-wrap--fake image {
  box-sizing: border-box;
  border: 4rpx solid #e8544b;
}
.settle-avatar-me-tag {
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
  line-height: 1.25;
  white-space: nowrap;
}
.settle-avatar-me-tag--fake {
  padding-left: 20rpx;
  padding-right: 20rpx;
  background: #e8544b;
}
.plan-avatar-wrap .plan-avatar,
.claim-avatar-wrap image {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}
.claim-pair .claim-avatar-wrap image {
  border: 4rpx solid #fff;
}
.settle-avatar-wrap--self.claim-avatar-wrap image {
  border: 4rpx solid #2b6de8;
}
.settle-avatar-wrap--fake.claim-avatar-wrap image {
  border: 4rpx solid #e8544b;
}
.balance-avatar-wrap--self .balance-avatar {
  border: 4rpx solid #2b6de8;
}
</style>
