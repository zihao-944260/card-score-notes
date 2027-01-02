<script setup lang="ts">
/**
 * 对局明细页，供实时结算和历史战绩共用
 */
import { ref, computed } from 'vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'
import { settlementOutcome, type SettlementOutcome } from '@/utils/settlementIntro'
import { onLoad, onHide, onUnload } from '@dcloudio/uni-app'
import { useNavbarPageStyle } from '@/composables/useNavbarPageStyle'
import { useRoomMembers } from '@/composables/useRoomMembers'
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
import NotePreview from '@/components/card/GameNote/Preview.vue'
import GameNote from '@/components/card/GameNote/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import ClaimFilterSelect from '@/components/card/ClaimFilterSelect/index.vue'
import { guardRoomEntry } from '@/utils/roomMode'
import { loadLanRoom } from '@/room/lan/storage'
import {
  filterLocalClaims,
  localMemberId,
  localRoomClaims,
  localRoomMembers,
  localRoomSettlement,
} from '@/room/lan/localData'

const rootStyle = useNavbarPageStyle()
const card = useCardStore()

const noteEditor = ref<{ open: () => void } | null>(null)
const preview = ref({ note: '', label: '读取随记中…' })
function openNote() {
  noteEditor.value?.open()
}
const roomId = ref('')
let lanRoom = false
let expectedSettlementId = ''
let expectedRound = 0
const roomTitle = ref('')
const members = ref<import('@/api/card').RoomStateRes['members']>([])
const settlements = ref<RoomSettlement[]>([])
const conversionRate = ref<number | null>(null)
const claims = ref<ListClaimsRes['items']>([])
const claimFilter = ref<ClaimFilter>({ scope: 'all' })
const settlement = computed(() =>
  expectedSettlementId
    ? settlements.value.find((item) => item.settlementId === expectedSettlementId)
    : expectedRound
      ? settlements.value.find((item) => item.round === expectedRound)
      : settlements.value[0],
)
const ownBalance = computed(() =>
  settlement.value?.balances.find((balance) => balance.openId === card.authOpenId),
)
const hasResult = computed(() => Number.isFinite(ownBalance.value?.netCent))
const myNetCent = computed(() => ownBalance.value?.netCent ?? 0)
const resultWord = computed(() =>
  myNetCent.value > 0 ? '我赢了' : myNetCent.value < 0 ? '我输了' : '打平',
)
const orderedBalances = computed(() => {
  const balances = settlement.value?.balances ?? []
  return [
    ownBalance.value,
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

const { avatarFor, isFakeMember } = useRoomMembers(members)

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
let canPlayIntro = false
let disposed = false
let introWatchdog: ReturnType<typeof setTimeout> | null = null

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
  const outcome = settlementOutcome(myNetCent.value)
  if (!outcome) {
    finishIntro()
    return
  }
  introOutcome.value = outcome
  introScore.value = formatScore(myNetCent.value)
  introPhase.value = 'playing'
  introWatchdog = setTimeout(finishIntro, 8000)
}

async function load(): Promise<void> {
  if (disposed || !roomId.value) return
  detailsLoading.value = true
  loadError.value = ''
  try {
    if (lanRoom) {
      const local = loadLanRoom(roomId.value)
      if (local) {
        card.authOpenId = localMemberId()
        roomTitle.value = local.state.title
        members.value = localRoomMembers(local)
        conversionRate.value = local.state.conversionRate ?? 1
        const snapshot = localRoomSettlement(local)
        settlements.value = snapshot ? [snapshot] : []
        claims.value = filterLocalClaims(localRoomClaims(local), claimFilter.value, card.authOpenId)
        startIntroIfReady()
      }
    } else {
      if (!(await ensureAuth())) throw new Error('未登录')
      if (disposed) return
      const room = card.currentRoom
      if (room?.roomId === roomId.value && room.status === 'archived') {
        roomTitle.value = room.title
        members.value = room.members
        conversionRate.value = room.conversionRate
      }
      const snapshot = card.settlement
      if (
        snapshot?.roomId === roomId.value &&
        expectedSettlementId &&
        snapshot.settlementId === expectedSettlementId
      ) {
        settlements.value = [snapshot]
        startIntroIfReady()
      }
      const responses = await Promise.allSettled([
        getRoomState(roomId.value).then((state) => {
          if (disposed) return
          roomTitle.value = state.title
          members.value = state.members
          conversionRate.value = state.conversionRate
        }),
        listSettlements(roomId.value).then((history) => {
          if (disposed || !history.length) return
          settlements.value = history
          startIntroIfReady()
        }),
        listClaims(roomId.value, 1, 100, claimFilter.value).then((res) => {
          if (!disposed) claims.value = res.items
        }),
      ])
      if (responses.some((response) => response.status === 'rejected'))
        loadError.value = '部分对局明细未加载成功，点此重试'
    }
    if (!settlement.value) loadError.value = '未找到该局结算，点此重试'
    else if (!hasResult.value) loadError.value = '暂时无法读取你的结算结果，点此重试'
  } catch {
    loadError.value = '对局明细加载失败，点此重试'
  } finally {
    detailsLoading.value = false
    if (introPhase.value === 'preparing') finishIntro()
  }
}

let filterRequest = 0
async function onClaimFilterChange(filter: ClaimFilter): Promise<void> {
  const request = ++filterRequest
  claimFilter.value = filter
  if (lanRoom) {
    const local = loadLanRoom(roomId.value)
    const all = local ? localRoomClaims(local) : []
    claims.value = filterLocalClaims(all, filter, card.authOpenId)
    return
  }
  const claimRes = await listClaims(roomId.value, 1, 100, claimFilter.value).catch(() => ({
    items: [],
    total: 0,
  }))
  if (request === filterRequest) claims.value = claimRes.items
}

onLoad(async (query) => {
  expectedSettlementId = query?.settlementId ?? ''
  expectedRound = Number(query?.round ?? 0)
  const id = query?.roomId ?? query?.id ?? ''
  canPlayIntro = query?.intro === '1' && card.consumeSettlementIntro(id, expectedSettlementId)
  if (!canPlayIntro) finishIntro()
  if (!id) {
    detailsLoading.value = false
    loadError.value = '缺少房间信息'
    finishIntro()
    return
  }
  const mode = await guardRoomEntry(id, query?.mode)
  if (!mode || disposed) return
  roomId.value = id
  lanRoom = mode === 'lan'
  await load()
})

onHide(finishIntro)
onUnload(() => {
  disposed = true
  finishIntro()
})
</script>

<template>
  <view class="detail-page" :style="rootStyle">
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
    <BaseNavbar v-if="contentVisible" title="对局明细" show-back />
    <scroll-view v-if="contentVisible" class="detail-scroll" scroll-y :show-scrollbar="false">
      <view class="detail-content">
        <view v-if="detailsLoading" class="detail-empty">正在加载对局明细…</view>
        <view v-else-if="loadError" class="detail-empty card" @tap="roomId && load()">{{
          loadError
        }}</view>
        <template v-if="settlement && hasResult">
          <view :class="['result-card', myNetCent < 0 ? 'loss' : myNetCent === 0 ? 'draw' : '']"
            ><view class="result-top">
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
              <view class="winner-icon">♛</view></view
            ><NotePreview v-if="hasResult && preview.note" :note="preview.note" full />
          </view>

          <view class="detail-card card transfer-plan">
            <view class="detail-card-head">
              <text>最少转账方案</text>
              <text v-if="conversionRate" class="detail-card-meta"
                >{{ settlement.plan.length }} 笔 · ×{{ conversionRate }}</text
              >
            </view>
            <view class="detail-card-divider" />
            <view v-if="!conversionRate" class="detail-empty-inline">{{
              detailsLoading ? '正在读取结算比例…' : '暂时无法读取结算比例'
            }}</view>
            <template v-else>
              <view v-for="(t, i) in settlement.plan" :key="i" class="plan-row">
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
                    <view v-else class="plan-avatar">{{ nameOf(t.from).slice(0, 1) }}</view>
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
                    <view v-else class="plan-avatar">{{ nameOf(t.to).slice(0, 1) }}</view>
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
            </template>
          </view>

          <view class="detail-card card">
            <view class="detail-card-head"><text>各家累计净额</text></view>
            <view class="detail-card-divider" />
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

          <view v-if="!detailsLoading && !loadError" class="detail-card detail-card--claims card">
            <view class="detail-card-head"
              ><text>流水明细</text
              ><text class="detail-card-meta"
                >{{ claims.length }} / {{ settlement.claimCount }} 笔 · 含时间</text
              ></view
            >
            <view class="detail-card-divider" />
            <view class="detail-card-filter">
              <ClaimFilterSelect
                flush
                :filter="claimFilter"
                :members="members"
                :my-open-id="card.authOpenId"
                @change="onClaimFilterChange"
              />
            </view>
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
    <view
      v-if="introPhase === 'done' && hasResult && settlement?.settlementId"
      class="detail-action-bar"
    >
      <view class="detail-note" @tap="openNote">{{ preview.label }}</view>
    </view>
    <GameNote
      v-if="settlement && hasResult && settlement.settlementId"
      ref="noteEditor"
      :lan="lanRoom"
      :title="roomTitle"
      :date="settlement.createdAt"
      :settlement-id="settlement.settlementId"
      :room-id="roomId"
      :member-id="card.authOpenId"
      :score="myNetCent"
      @preview="preview = $event"
    />
  </view>
</template>

<style lang="scss" scoped>
@import '@/styles/detail-card.scss';

.settle-opening {
  position: fixed;
  inset: 0;
  z-index: 999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-bg-page;
  color: $color-text-3;
  font-size: $font-sm;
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
  border: 4rpx solid $color-bg-card;
}
.plan-arrow {
  margin: 0 6rpx;
  color: $color-primary;
  font-size: $font-caption;
}
.plan-who {
  flex: 1;
  min-width: 0;
  font-size: $font-sm;
}
.plan-who > text {
  display: block;
  font-size: $font-caption;
}
.plan-who .bold {
  font-weight: $font-weight-semibold;
}
.plan-amount {
  @include score-number;
  white-space: nowrap;
  flex: none;
  font-size: $font-action;
  font-weight: $font-weight-bold;
  font-variant-numeric: tabular-nums;
}
.settle-avatar-wrap {
  position: relative;
  display: block;
  flex: none;
}
.plan-avatar-wrap {
  width: 60rpx;
  height: 60rpx;
}
.settle-avatar-wrap--self image {
  box-sizing: border-box;
  border: 4rpx solid $color-primary;
}
.settle-avatar-wrap--fake image {
  box-sizing: border-box;
  border: 4rpx solid $color-danger;
}
.settle-avatar-me-tag {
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
  line-height: 1.25;
  white-space: nowrap;
}
.settle-avatar-me-tag--fake {
  padding-left: $space-2-half;
  padding-right: $space-2-half;
  background: $color-danger;
}
.plan-avatar-wrap .plan-avatar {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
}
.detail-page {
  height: 100vh;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 0 $page-gutter;
  overflow: hidden;
  background: $color-bg-page;
}
.detail-page .card {
  @include card;
}
.detail-scroll {
  position: relative;
  z-index: 0;
  flex: 1;
  height: 0;
  min-height: 0;
}
.detail-content {
  padding: $space-1-half 0 $space-2-half;
}
.detail-empty {
  padding: $card-padding;
  text-align: center;
  color: $color-text-3;
  font-size: $font-caption;
}
.result-top {
  display: flex;
  align-items: center;
  gap: $space-3;
}
.result-card {
  padding: $card-padding;
  border: 2rpx solid #cdeeda;
  border-radius: $radius-card;
  background: linear-gradient(120deg, $color-agree-light, #f3fbf7);
}
.result-card.loss {
  border-color: #f5d5d2;
  background: linear-gradient(120deg, #fff1ef, #fff8f7);
}
.result-card.draw {
  border-color: #e5e7eb;
  background: linear-gradient(120deg, $color-fill, #fafafa);
}
.result-score {
  @include score-display;
  font-size: 80rpx;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.result-score.pos {
  color: $color-agree;
}
.result-score.neg {
  color: $color-danger;
}
.result-score.zero {
  color: $color-text-3;
}
.result-copy {
  flex: 1;
  min-width: 0;
}
.result-title {
  @include card-title($color-agree);
  display: flex;
  align-items: center;
  gap: $space-1;
}
.result-card.loss .result-title {
  color: $color-danger;
}
.result-card.draw .result-title {
  color: $color-text-2;
}
.result-meta {
  display: block;
  margin-top: $space-1-half;
  font-size: $font-xs;
  color: $color-text-2;
}
.winner-icon {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background: $color-agree;
  color: $color-text-inverse;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
}
.result-card.loss .winner-icon {
  background: $color-danger;
}
.result-card.draw .winner-icon {
  background: $color-text-3;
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
  border: 4rpx solid $color-primary;
}
.balance-me-tag {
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
.balance-avatar.fallback,
.claim-avatar-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  background: $color-primary-light;
  color: $color-primary;
  font-size: $font-xs;
}
.balance-name {
  flex: 1;
  min-width: 0;
  font-size: $font-body;
}
.balance-net {
  @include score-number;
  font-size: $font-action;
  font-variant-numeric: tabular-nums;
}
.balance-net.pos {
  color: $color-agree;
}
.balance-net.neg {
  color: $color-danger;
}
.balance-net.zero {
  color: $color-text-3;
}
.balance-avatar-wrap--fake .balance-avatar {
  box-sizing: border-box;
  border: 4rpx solid $color-danger;
}
.balance-me-tag--fake {
  padding-left: $space-2-half;
  padding-right: $space-2-half;
  background: $color-danger;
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
  background: $color-agree-light;
  color: #20875b;
  font-size: $font-xs;
  font-weight: $font-weight-bold;
}
.detail-claim-avatar-wrap {
  position: relative;
  width: 60rpx;
  height: 60rpx;
  flex: none;
}
.detail-claim-avatar-wrap--self image {
  box-sizing: border-box;
  border: 4rpx solid $color-primary;
}
.detail-claim-avatar-wrap--fake image {
  box-sizing: border-box;
  border: 4rpx solid $color-danger;
}
.detail-claim-me-tag {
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
.detail-claim-me-tag--fake {
  padding-left: $space-2-half;
  padding-right: $space-2-half;
  background: $color-danger;
}
.claim-pair > text {
  margin: 0 6rpx;
  color: $color-primary;
  font-size: $font-xs;
}
.claim-copy {
  flex: 1;
  min-width: 0;
}
.claim-names {
  display: block;
  font-size: $font-xs;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.claim-names .bold {
  font-weight: $font-weight-semibold;
}
.claim-time {
  display: block;
  margin-top: $space-half;
  font-size: $font-tiny;
  color: $color-text-3;
}
.claim-score {
  @include score-number;
}
.claim-amount {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: $font-base;
  font-weight: $font-weight-bold;
  white-space: nowrap;
}
.claim-amount--withdrawn {
  text-decoration: line-through;
}
.withdrawn-label {
  display: block;
  margin-top: $space-half;
  font-size: $font-micro;
  font-weight: $font-weight-normal;
  color: $color-text-3;
}
.claim-amount .small-text {
  font-size: $font-tiny;
  font-weight: $font-weight-normal;
  color: $color-text-3;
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
  gap: $space-2;
  padding: $space-2 $page-gutter calc($space-2 + env(safe-area-inset-bottom));
  background: transparent;
}
.detail-note {
  flex: 1;
  height: 96rpx;
  border: 0;
  border-radius: $radius-round;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-body;
  font-weight: $font-weight-semibold;
  background: $color-primary;
  color: $color-text-inverse;
  box-shadow:
    0 8rpx 18rpx rgba(25, 75, 170, 0.2),
    0 16rpx 36rpx rgba(43, 109, 232, 0.32);
}
</style>
