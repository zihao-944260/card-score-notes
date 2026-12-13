<script setup lang="ts">
/**
 * 首页（tab）：开房间 / 加入房间 / 我的房间列表
 */
import { onShow, onLoad } from '@dcloudio/uni-app'
import { ref, computed, onBeforeUnmount } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { formatScore } from '@/utils/format'
import { createRoom, joinRoom, getMyActiveRooms } from '@/api/card'
import { createLanHost, inviteText } from '@/room/lan/host'
import { listLanRooms, type LanRoomRecord } from '@/room/lan/storage'
import { decodeInvite } from '@/room/lan/protocol'
import { discoverLanRoom, joinLanRoom } from '@/room/lan/client'
import { localMemberId } from '@/room/lan/localData'
import { DEFAULT_PROFILE, readLocalProfile } from '@/utils/profile'
import { ensureRoomMode } from '@/utils/roomMode'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseIcon from '@/components/base/BaseIcon/index.vue'

interface MyRoomItem {
  mode?: 'server' | 'lan'
  roomId: string
  code: string
  title: string
  status: string
  round: number
  myNetCent: number
  ownerOpenId: string
  members: Array<{
    openId: string
    avatarUrl?: string
    nickName: string
    role: string
    seatNo: number
  }>
}

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
/** 主题变量与顶部状态栏留白 */
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const tabbar = useTabBarStore()
const card = useCardStore()

const codeInput = ref('')
const busy = ref(false)
const roomsLoaded = ref(false)
const refreshing = ref(false)
let roomsLoadPromise: Promise<void> | null = null
const joinVisible = ref(false)
const joinInputFocused = ref(false)
const keyboardHeight = ref(0)
const joinOverlayStyle = computed(() => ({ bottom: `${Math.max(0, keyboardHeight.value - 8)}px` }))
const myRooms = ref<MyRoomItem[]>([])
const lanRooms = ref<LanRoomRecord[]>([])
const serverRoomsAvailable = ref<boolean | null>(null)
const activeRooms = computed(() => myRooms.value.filter((r) => r.status === 'active'))
const displayRooms = computed(() => [
  ...activeRooms.value,
  ...lanRooms.value
    .filter((room) => room.state.status === 'active')
    .map((room) => ({
      mode: 'lan' as const,
      roomId: room.state.roomId,
      code: room.state.displayCode,
      title: room.state.title,
      status: 'active',
      round: 1,
      myNetCent:
        room.state.balances.find((item) => item.memberId === localMemberId())?.netCent ?? 0,
      ownerOpenId: room.state.ownerMemberId,
      members: room.state.members.map((member) => ({
        openId: member.memberId,
        nickName: member.nickName,
        role: member.role,
        seatNo: member.seatNo,
      })),
    })),
])
const activeRoomCount = computed(
  () => displayRooms.value.filter((room) => room.status === 'active').length,
)
const debugTapCount = ref(0)
let debugTapTimer: ReturnType<typeof setTimeout> | undefined

function isDebugEnvironment(): boolean {
  try {
    const envVersion =
      typeof wx === 'undefined' ? undefined : wx.getAccountInfoSync().miniProgram.envVersion
    return (
      envVersion === 'develop' || envVersion === 'trial' || process.env.NODE_ENV === 'development'
    )
  } catch {
    return process.env.NODE_ENV === 'development'
  }
}

function onHeroTitleTap(): void {
  if (!isDebugEnvironment()) return

  debugTapCount.value += 1
  if (debugTapTimer) clearTimeout(debugTapTimer)
  debugTapTimer = setTimeout(() => {
    debugTapCount.value = 0
  }, 800)

  if (debugTapCount.value >= 5) {
    clearTimeout(debugTapTimer)
    debugTapTimer = undefined
    debugTapCount.value = 0
    uni.navigateTo({ url: '/pages/debugger/index' })
  }
}

function scoreLabel(netCent: number): string {
  return formatScore(netCent)
}

function closeJoinModal(): void {
  joinVisible.value = false
  joinInputFocused.value = false
  keyboardHeight.value = 0
  uni.hideKeyboard()
  codeInput.value = ''
}

function onKeyboardHeightChange(result: { height: number }): void {
  keyboardHeight.value = joinVisible.value ? result.height : 0
}

uni.onKeyboardHeightChange(onKeyboardHeightChange)
onBeforeUnmount(() => {
  uni.offKeyboardHeightChange(onKeyboardHeightChange)
  if (debugTapTimer) clearTimeout(debugTapTimer)
})

function openJoinModal(): void {
  codeInput.value = ''
  joinInputFocused.value = false
  joinVisible.value = true
  setTimeout(() => {
    if (joinVisible.value) joinInputFocused.value = true
  }, 80)
}

function goRoom(roomId: string, mode: 'server' | 'lan' = 'server'): void {
  uni.navigateTo({ url: `/pages/room/index?roomId=${encodeURIComponent(roomId)}&mode=${mode}` })
}

function openRoomCard(room: MyRoomItem): void {
  const url =
    room.status === 'active'
      ? `/pages/room/index?roomId=${room.roomId}&mode=${room.mode || 'server'}`
      : `/pages/stats/detail/index?roomId=${room.roomId}&mode=${room.mode || 'server'}`
  uni.navigateTo({ url })
}

async function onCreateRoom(): Promise<void> {
  if (busy.value) return
  busy.value = true
  try {
    if (serverRoomsAvailable.value === null) await loadMyRooms()
    if (serverRoomsAvailable.value) {
      if (!(await ensureAuth())) return
      if (!roomsLoaded.value) await loadMyRooms()
      const ownedActiveRoom = activeRooms.value.find(
        (room) => room.mode !== 'lan' && room.ownerOpenId === card.authOpenId,
      )
      if (ownedActiveRoom) return goRoom(ownedActiveRoom.roomId)
      const res = await createRoom({ memberLimit: 8 })
      return goRoom(res.roomId)
    }
    lanRooms.value = listLanRooms()
    const ownedActiveLanRoom = lanRooms.value.find(
      (room) => room.state.status === 'active' && room.state.ownerMemberId === localMemberId(),
    )
    if (ownedActiveLanRoom) return goRoom(ownedActiveLanRoom.state.roomId, 'lan')
    const host = await createLanHost()
    lanRooms.value = listLanRooms()
    uni.setClipboardData({
      data: inviteText(host),
      success: () =>
        uni.showToast({
          title: `局域网房间 ${host.state.displayCode} 已创建，邀请串已复制`,
          icon: 'none',
          duration: 2500,
        }),
    })
    goRoom(host.state.roomId, 'lan')
  } catch (error) {
    uni.showToast({
      title: error instanceof Error ? error.message : '局域网初始化失败，请确认真机与 Wi-Fi',
      icon: 'none',
    })
  } finally {
    busy.value = false
  }
}

async function onJoinByCode(): Promise<void> {
  const code = codeInput.value.trim()
  if (code.length !== 4) {
    uni.showToast({ title: '请输入 4 位房号', icon: 'none' })
    return
  }
  if (busy.value) return
  if (serverRoomsAvailable.value === null) await loadMyRooms()
  if (!serverRoomsAvailable.value) {
    const local = lanRooms.value.find(
      (room) =>
        room.state.displayCode === code &&
        room.state.status === 'active' &&
        room.state.ownerMemberId === localMemberId(),
    )
    if (local) {
      closeJoinModal()
      return goRoom(local.state.roomId, 'lan')
    }
    busy.value = true
    try {
      const profile = readLocalProfile(uni.getStorageSync('card_openid') || '') || DEFAULT_PROFILE
      const invite = await discoverLanRoom(code)
      const joined = await joinLanRoom(invite, profile.nickName, profile.avatarUrl)
      lanRooms.value = listLanRooms()
      closeJoinModal()
      await goRoom(joined.state.roomId, 'lan')
    } catch (error) {
      uni.showToast({
        title: error instanceof Error ? error.message : '当前没有可连接的局域网房间',
        icon: 'none',
      })
    } finally {
      busy.value = false
    }
    return
  }
  if (!(await ensureAuth())) return
  busy.value = true
  try {
    const res = await joinRoom({ code })
    closeJoinModal()
    await goRoom(res.roomId)
  } catch {
    // 房号不存在等 → toast 已处理
  } finally {
    busy.value = false
  }
}

async function onScan(): Promise<void> {
  uni.scanCode({
    onlyFromCamera: false,
    scanType: ['qrCode', 'barCode'],
    success: async (res) => {
      try {
        const raw = (res.result || '').trim()
        const lanInvite = decodeInvite(raw)
        if (lanInvite) {
          const local = lanRooms.value.find(
            (room) =>
              room.state.roomId === lanInvite.roomId &&
              room.secret === lanInvite.secret &&
              room.state.status === 'active' &&
              room.state.ownerMemberId === localMemberId(),
          )
          if (local) return goRoom(local.state.roomId, 'lan')
          const profile =
            readLocalProfile(uni.getStorageSync('card_openid') || '') || DEFAULT_PROFILE
          try {
            const joined = await joinLanRoom(lanInvite, profile.nickName, profile.avatarUrl)
            lanRooms.value = listLanRooms()
            goRoom(joined.state.roomId, 'lan')
          } catch (error) {
            uni.showToast({
              title: error instanceof Error ? error.message : '局域网入房失败，请确认同一 Wi-Fi',
              icon: 'none',
            })
          }
          return
        }
        // 兼容小程序码 scene 房号，以及旧版 roomId 二维码。
        const sceneMatch = raw.match(/[?&]scene=([^&]+)/)
        let scene = sceneMatch?.[1] || raw.trim()
        try {
          scene = decodeURIComponent(scene)
        } catch {
          /* 保留原始 scene */
        }
        const code = scene.match(/(?:^|&)code=(\d{4})(?:&|$)/)?.[1] || scene.match(/^\d{4}$/)?.[0]
        const roomIdMatch = raw.match(/roomId=([A-Za-z0-9]+)/)
        if (!code && !roomIdMatch) {
          uni.showToast({ title: '未识别到有效房号', icon: 'none' })
          return
        }
        if (serverRoomsAvailable.value === null) await loadMyRooms()
        if (!serverRoomsAvailable.value) {
          if (!code) {
            uni.showToast({ title: '局域网二维码缺少 4 位房号', icon: 'none' })
            return
          }
          try {
            const profile =
              readLocalProfile(uni.getStorageSync('card_openid') || '') || DEFAULT_PROFILE
            const invite = await discoverLanRoom(code)
            const joined = await joinLanRoom(invite, profile.nickName, profile.avatarUrl)
            lanRooms.value = listLanRooms()
            await goRoom(joined.state.roomId, 'lan')
          } catch (error) {
            uni.showToast({
              title: error instanceof Error ? error.message : '当前没有可连接的局域网房间',
              icon: 'none',
            })
          }
          return
        }
        if (!(await ensureAuth())) return
        const r = await joinRoom(code ? { code } : { roomId: roomIdMatch![1] })
        await goRoom(r.roomId)
      } catch {
        // toast 已处理
      }
    },
  })
}

async function handleShareEntry(query?: Record<string, string | undefined>): Promise<void> {
  // 分享卡片进入：invCode
  const inv = query?.invCode
  if (inv) {
    await loadMyRooms()
    if (!serverRoomsAvailable.value) {
      uni.showToast({ title: '当前服务端不可用，请使用局域网邀请', icon: 'none' })
      return
    }
    try {
      const room = await joinRoom({ invCode: inv })
      goRoom(room.roomId)
    } catch {
      // toast 已处理
    }
  }
}

async function loadMyRooms(): Promise<void> {
  if (roomsLoadPromise) return roomsLoadPromise
  const task = fetchMyRooms()
  roomsLoadPromise = task
  try {
    await task
  } finally {
    if (roomsLoadPromise === task) roomsLoadPromise = null
  }
}

async function fetchMyRooms(): Promise<void> {
  lanRooms.value = listLanRooms()
  const mode = await ensureRoomMode()
  serverRoomsAvailable.value = mode === 'server'
  if (mode === 'lan') {
    serverRoomsAvailable.value = false
    myRooms.value = []
    roomsLoaded.value = true
    return
  }
  if (!(await ensureAuth())) return
  try {
    myRooms.value = (await getMyActiveRooms()).items
    roomsLoaded.value = true
  } catch {
    // ignore
  }
}

async function refreshRooms(): Promise<void> {
  if (refreshing.value) return
  refreshing.value = true
  try {
    if (roomsLoadPromise) await roomsLoadPromise
    await loadMyRooms()
  } finally {
    refreshing.value = false
  }
}

onLoad((query) => {
  void handleShareEntry(query as Record<string, string | undefined>)
})

onShow(async () => {
  tabbar.go('home')
  lanRooms.value = listLanRooms()
  loadMyRooms()
})
</script>

<template>
  <view class="home-page" :style="rootStyle">
    <BaseNavbar title="打牌记账" />

    <scroll-view
      class="home-scroll"
      scroll-y
      :show-scrollbar="false"
      refresher-enabled
      :refresher-triggered="refreshing"
      @refresherrefresh="refreshRooms"
    >
      <view class="home-content">
        <view class="home-fixed">
          <view class="hero">
            <view class="hero-copy">
              <text class="hero-title" @tap="onHeroTitleTap">开一桌，</text>
              <text class="hero-title"><text class="hero-mark">每一分都算清</text>。</text>
              <text class="hero-sub">进房间，点头像记分</text>
              <text class="hero-sub">散场一键算清谁给谁</text>
            </view>
            <view class="hero-art">
              <image
                class="hero-illustration"
                src="https://img.cdn1.vip/i/6b14cb07d28f5_1796524807.webp"
                mode="aspectFit"
              />
              <!-- <view class="hero-net"><text>我的净额</text><text class="hero-net-value">{{ scoreLabel(activeRooms[0]?.myNetCent ?? 0) }}</text></view> -->
              <view class="hero-live"><text>进入房间后与牌友实时记分</text></view>
            </view>
          </view>

          <view class="create-room" @tap="onCreateRoom">
            <view class="create-plus"><BaseIcon name="plus" tone="primary" /></view>
            <view class="create-copy"
              ><text class="create-title">{{ busy ? '创建中…' : '开房间' }}</text
              ><text class="create-sub">生成 4 位房号，发给朋友</text></view
            >
            <view class="create-arrow"><BaseIcon name="arrow-right" tone="white" /></view>
          </view>

          <view class="join-room card">
            <view class="join-icon"><BaseIcon name="room" tone="primary" /></view>
            <view class="join-label"
              ><text class="join-title">加入房间</text
              ><text class="join-sub-input">输入 4 位房号</text></view
            >
            <view class="scan-button" @tap="onScan"><BaseIcon name="scan" /></view>
            <view class="join-button" @tap="openJoinModal"
              ><text>进房</text><BaseIcon name="arrow-right" tone="white"
            /></view>
          </view>
        </view>

        <view class="home-rooms">
          <view class="section-head"
            ><text>进行中的房间</text
            ><text class="room-count"
              >共 <text class="bold">{{ activeRoomCount }}</text> 个</text
            ></view
          >
          <view class="home-room-list">
            <view v-if="displayRooms.length === 0" class="room-empty card"
              ><text>还没有房间，开一局吧</text></view
            >
            <open-container
              v-for="(r, i) in displayRooms"
              :key="r.roomId"
              class="room-open-container"
              closed-color="#ffffff"
              :closed-elevation="2"
              :closed-border-radius="24"
              open-color="#f5f6f8"
              :open-elevation="0"
              :open-border-radius="0"
              transition-type="fade"
              :transition-duration="300"
              @tap="openRoomCard(r)"
            >
              <view class="room-card card">
                <view class="playing-card" :class="i % 2 ? 'red' : ''"
                  ><text>{{ i % 2 ? 'Q' : 'A' }}</text
                  ><text>{{ i % 2 ? '♦' : '♠' }}</text
                  ><text class="bold">{{ i % 2 ? '♦' : '♠' }}</text></view
                >
                <view class="room-main"
                  ><view class="room-title-line"
                    ><text class="room-title">{{ r.title }}</text
                    ><text v-if="r.mode === 'lan'" class="badge live">局域网</text
                    ><text :class="['badge', r.status === 'active' ? 'live' : 'done']">{{
                      r.status === 'active' ? '进行中' : '已结算'
                    }}</text></view
                  ><view class="room-meta"
                    ><text
                      >{{ r.code }}{{ r.status === 'active' ? '' : ` · 共 ${r.round} 局` }}</text
                    ><view class="room-members-stack"
                      ><view
                        v-for="member in r.members || []"
                        :key="member.openId"
                        class="room-member-fallback"
                        >{{ (member.nickName || '?').slice(0, 1) }}</view
                      ></view
                    ></view
                  ></view
                >
                <view class="room-score"
                  ><text
                    :class="[
                      'room-net',
                      r.myNetCent > 0 ? 'pos' : r.myNetCent < 0 ? 'neg' : 'zero',
                    ]"
                    >{{ scoreLabel(r.myNetCent) }}</text
                  ><text class="room-score-cap">{{
                    r.status === 'active' ? '我的净额' : '已结清'
                  }}</text></view
                ><BaseIcon class="chevron" name="chevron-right" tone="muted" />
              </view>
            </open-container>
          </view>
        </view>
        <view class="home-foot">ⓘ　仅作记账 · 不涉及真实资金</view>
        <view class="home-tabbar-space" />
      </view>
    </scroll-view>

    <!-- 悬浮底部导航，沿用现有组件 -->
    <BaseTabBar active="home" />
    <view
      v-if="joinVisible"
      class="join-overlay"
      :style="joinOverlayStyle"
      @tap.self="closeJoinModal"
    >
      <view class="join-sheet" @tap.stop
        ><view class="join-grabber" /><view class="join-sheet-close" @tap.stop="closeJoinModal"
          >×</view
        ><text class="join-sheet-title">加入房间</text
        ><text class="join-sheet-desc">输入朋友分享的 4 位房间号</text
        ><view class="join-digits"
          ><view
            v-for="i in 4"
            :key="i"
            :class="['join-digit', { active: codeInput.length === i - 1 && joinInputFocused }]"
            ><text>{{ codeInput[i - 1] || '' }}</text></view
          ><input
            v-model="codeInput"
            class="join-hidden-input"
            type="number"
            maxlength="4"
            :adjust-position="false"
            :focus="joinInputFocused"
            @focus="joinInputFocused = true"
            @input="joinInputFocused = true" /></view
        ><text class="join-sheet-hint">房间号由 4 位数字组成</text
        ><view
          :class="['join-submit', { enabled: codeInput.length === 4 }]"
          @tap.stop="onJoinByCode"
          >加入房间　→</view
        ></view
      >
    </view>
  </view>
</template>

<style lang="scss" scoped>
.home-page {
  min-height: 100vh;
  padding: $space-4;
  background-color: $color-bg-page;
  display: flex;
  flex-direction: column;
}

.home-page__cta {
  margin-bottom: $card-gap;
}

.home-page__cta-card {
  @include panel;
  padding: $space-4;
}

.home-page__cta-card--primary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: $grad-hero;
  box-shadow: $shadow-soft;
  border-radius: $radius-card;
}

.home-page__cta-hero {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.home-page__cta-title {
  font-size: $font-hero;
  font-weight: 800;
  color: $color-text-inverse;
  letter-spacing: 1rpx;
}

.home-page__cta-desc {
  font-size: $font-sm;
  color: rgba(255, 255, 255, 0.9);
}

.home-page__cta-emoji {
  font-size: 108rpx;
  line-height: 1;
  filter: drop-shadow(0 8rpx 14rpx rgba(0, 0, 0, 0.18));
}

.home-page__entry,
.home-page__rooms,
.home-page__settings {
  @include panel;
  padding: $space-4;
  margin-bottom: $card-gap;
}

.home-page__entry-title,
.home-page__rooms-title {
  display: block;
  font-size: $font-lg;
  font-weight: 800;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.home-page__entry-row {
  display: flex;
  align-items: center;
  gap: $space-3;
}

.home-page__entry-row--sub {
  margin-top: $space-3;
  justify-content: space-between;
}

.home-page__code-input {
  flex: 1;
  padding: $space-3;
  background-color: $color-fill-light;
  border-radius: $radius-panel;
  font-size: $font-md;
  letter-spacing: 8rpx;
  text-align: center;
}

.home-page__entry-btn {
  @include capsule;
  background: $grad-blue;
  box-shadow: $shadow-soft;
  padding: $space-2 $space-4;
  display: flex;
  align-items: center;
  justify-content: center;
}

.home-page__entry-btn--ghost {
  background-color: transparent;
  border: 2rpx solid $color-primary;
}

.home-page__entry-btn-text {
  font-size: $font-sm;
  font-weight: $font-weight-medium;
  color: $color-text-inverse;
}

.home-page__entry-btn--ghost .home-page__entry-btn-text {
  color: $color-primary;
}

.home-page__entry-hint {
  font-size: $font-xs;
  color: $color-text-3;
}

.home-room-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3;
  margin-bottom: $space-2;
  background-color: $color-fill-light;
  border-radius: $radius-panel;
}

.home-room-cell:last-child {
  margin-bottom: 0;
}

.home-room-cell__left {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.home-room-cell__title {
  font-size: $font-base;
  font-weight: $font-weight-medium;
  color: $color-text-1;
}

.home-room-cell__sub {
  font-size: $font-xs;
  color: $color-text-3;
}

.home-room-cell__status {
  @include chip($color-fill, $color-text-2);
}

.home-room-cell__status.on {
  @include chip($color-agree-light, $color-agree);
}

.home-room-cell__status.off {
  @include chip($color-fill-deep, $color-text-3);
}

.home-page__empty {
  padding: $space-4 0;
}

.home-page__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.home-page__settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.home-page__settings-text {
  font-size: $font-base;
  color: $color-text-1;
}

.home-page__settings-arrow {
  font-size: $font-lg;
  color: $color-text-3;
}

.home-page__tabbar-space {
  height: calc(#{$tabbar-height} + #{$tabbar-bottom-gap});
}

.home-page {
  background: $color-bg-page;
}
.home-page__hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8rpx 4rpx 24rpx;
}
.home-page__hero-copy {
  flex: 1;
  min-width: 0;
  padding-right: 8rpx;
}
.home-page__hero-title {
  display: block;
  font-size: 42rpx;
  line-height: 1.35;
  font-weight: 800;
  color: $color-text-1;
}
.home-page__hero-mark {
  color: $color-primary;
}
.home-page__hero-sub {
  display: block;
  margin-top: 14rpx;
  font-size: $font-xs;
  line-height: 1.6;
  color: $color-text-2;
}
.home-page__hero-art {
  flex: none;
  width: 240rpx;
  height: 240rpx;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 12rpx 36rpx rgba(43, 109, 232, 0.14);
}
.home-page__cta {
  margin-bottom: 20rpx;
}
.home-page__cta-card--primary {
  min-height: 176rpx;
  padding: 0 32rpx;
  background: linear-gradient(120deg, #2b6de8, #4a86f0);
  border-radius: 40rpx;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.24);
}
.home-page__cta-title {
  font-size: 40rpx;
}
.home-page__cta-emoji {
  font-size: 82rpx;
}
.home-page__entry,
.home-page__rooms,
.home-page__settings {
  border-radius: 32rpx;
  box-shadow: 0 4rpx 16rpx rgba(26, 29, 36, 0.04);
  margin-bottom: 20rpx;
  padding: 28rpx;
}
.home-page__entry-title,
.home-page__rooms-title {
  font-size: 32rpx;
  font-weight: 700;
  margin-bottom: 20rpx;
}
.home-page__entry-btn {
  background: #2b6de8;
  box-shadow: none;
  min-height: 72rpx;
}
.home-page__entry-btn--ghost {
  background: #fff;
  border: 2rpx solid #ebedf2;
}
.home-page__entry-btn--ghost .home-page__entry-btn-text {
  color: #52586a;
}
.home-room-cell {
  background: #fff;
  border: 1rpx solid #ebedf2;
  border-radius: 24rpx;
}

.home-scroll {
  flex: 1;
  height: 0;
  min-height: calc(100vh - 176rpx);
}
.home-content {
  padding: 0 32rpx 24rpx;
}
.hero {
  position: relative;
  min-height: 300rpx;
  display: block;
  padding: 16rpx 8rpx 24rpx;
}
.hero-copy {
  position: relative;
  z-index: 2;
  width: 100%;
  box-sizing: border-box;
  padding-right: 0;
}
.hero-title {
  display: block;
  font-size: 50rpx;
  line-height: 1.34;
  font-weight: 800;
  letter-spacing: 1rpx;
  color: #1a1d24;
}
.hero-mark {
  background: linear-gradient(to top, rgba(43, 109, 232, 0.3) 0 38%, transparent 38%);
}
.hero-sub {
  display: block;
  margin-top: 14rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: #52586a;
}
.hero-sub + .hero-sub {
  margin-top: 4rpx;
}
.hero-art {
  position: absolute;
  z-index: 1;
  right: -80rpx;
  top: 0;
  width: 440rpx;
  height: 280rpx;
  pointer-events: none;
}
.hero-illustration {
  position: absolute;
  left: -20rpx;
  top: -42rpx;
  width: 450rpx;
  height: 380rpx;
}
.hero-net {
  position: absolute;
  right: 70rpx;
  top: -8rpx;
  padding: 12rpx 20rpx;
  background: #1a1d24;
  color: #fff;
  border-radius: 24rpx;
  font-size: 26rpx;
  font-weight: 700;
  box-shadow: 0 12rpx 32rpx rgba(26, 29, 36, 0.18);
}
.hero-net text {
  display: block;
}
.hero-net text:first-child {
  font-size: 18rpx;
  font-weight: 400;
  opacity: 0.75;
}
.hero-net-value {
  color: #7af0b6;
}
.hero-live {
  position: absolute;
  left: -60rpx;
  bottom: 5rpx;
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 10rpx 20rpx 10rpx 12rpx;
  background: #fff;
  border-radius: 999rpx;
  box-shadow: 0 8rpx 28rpx rgba(26, 29, 36, 0.1);
  font-size: 22rpx;
  color: #52586a;
  white-space: nowrap;
  transform: translateX(50%);
}
.hero-live .bold {
  color: #1a1d24;
}
.avatar-stack {
  display: flex;
  align-items: center;
}
.avatar-stack image {
  width: 36rpx;
  height: 36rpx;
  border: 3rpx solid white;
  border-radius: 50%;
  margin-left: -12rpx;
}
.avatar-stack image:first-child {
  margin-left: 0;
}
.create-room {
  display: flex;
  align-items: center;
  gap: 28rpx;
  height: 176rpx;
  padding: 0 36rpx;
  border-radius: 40rpx;
  background: linear-gradient(120deg, #2b6de8, #4a86f0);
  color: #fff;
  box-shadow: 0 16rpx 44rpx rgba(43, 109, 232, 0.28);
}
.create-plus {
  width: 92rpx;
  height: 92rpx;
  border-radius: 50%;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #2b6de8;
  font-size: 60rpx;
  font-weight: 300;
}
.create-copy {
  flex: 1;
  display: flex;
  flex-direction: column;
}
.create-title {
  font-size: 40rpx;
  font-weight: 700;
  letter-spacing: 1rpx;
}
.create-sub {
  margin-top: 6rpx;
  font-size: 24rpx;
  opacity: 0.84;
}
.create-arrow {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.18);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
}
.card {
  background: #fff;
  border-radius: 40rpx;
  box-shadow: 0 4rpx 16rpx rgba(0, 0, 0, 0.04);
}
.join-room {
  position: relative;
  display: flex;
  align-items: center;
  gap: 20rpx;
  height: 120rpx;
  margin-top: 20rpx;
  padding: 0 20rpx 0 28rpx;
  overflow: hidden;
}
.join-icon {
  width: 68rpx;
  height: 68rpx;
  flex: none;
  border-radius: 20rpx;
  background: #eaf1fe;
  color: #2b6de8;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 40rpx;
}
.join-label {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2rpx;
}
.join-title {
  font-size: 30rpx;
  font-weight: 600;
  color: #1a1d24;
}
.join-sub-input {
  width: 100%;
  height: 34rpx;
  font-size: 22rpx;
  color: #52586a;
  line-height: 34rpx;
}
.scan-button,
.join-button {
  flex: none;
  height: 80rpx;
  border-radius: 999rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.scan-button {
  width: 80rpx;
  background: #f2f3f5;
  color: #1a1d24;
  font-size: 36rpx;
}
.join-button {
  width: 120rpx;
  gap: 8rpx;
  background: #2b6de8;
  color: #fff;
  font-size: 26rpx;
  font-weight: 600;
}
.join-button-arrow {
  font-size: 28rpx;
  line-height: 1;
}
.section {
  margin-top: 36rpx;
}
.section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 12rpx 8rpx 24rpx;
  font-size: 36rpx;
  font-weight: 700;
  color: #1a1d24;
}
.room-count {
  font-size: 22rpx;
  font-weight: 400;
  color: #8a8f99;
}
.room-count .bold {
  color: #52586a;
  font-weight: 600;
}
.room-open-container {
  display: block;
  margin-bottom: 20rpx;
}
.room-card {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 24rpx;
  margin-bottom: 0;
}
.playing-card {
  position: relative;
  flex: none;
  width: 88rpx;
  height: 88rpx;
  border: 2rpx solid #1a1d24;
  border-radius: 14rpx;
  color: #1a1d24;
  background: #fff;
  font-family: Georgia, serif;
  padding: 6rpx 8rpx;
  box-shadow: 0 4rpx 10rpx rgba(26, 29, 36, 0.1);
}
.playing-card.red {
  color: #e8544b;
  border-color: #e8544b;
}
.playing-card text:first-child {
  display: block;
  font-size: 20rpx;
  font-weight: 700;
  line-height: 1;
}
.playing-card text:nth-child(2) {
  display: block;
  font-size: 16rpx;
  line-height: 1.1;
}
.playing-card .bold {
  position: absolute;
  right: 8rpx;
  bottom: 4rpx;
  font-size: 28rpx;
}
.room-main {
  flex: 1;
  min-width: 0;
}
.room-title-line {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.room-title {
  font-size: 30rpx;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge {
  display: inline-flex;
  align-items: center;
  gap: 6rpx;
  padding: 4rpx 16rpx;
  border-radius: 12rpx;
  font-size: 22rpx;
  white-space: nowrap;
}
.badge.live {
  background: #e9f7f0;
  color: #2bb673;
}
.badge.live:before {
  content: '';
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #2bb673;
}
.badge.done {
  background: #f2f3f5;
  color: #52586a;
}
.room-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8rpx;
  margin-top: 14rpx;
  font-size: 22rpx;
  color: #8a8f99;
}
.room-members-stack {
  display: flex;
  align-items: center;
  flex: none;
}
.room-members-stack image {
  width: 40rpx;
  height: 40rpx;
  border: 3rpx solid #fff;
  border-radius: 50%;
  margin-left: -14rpx;
}
.room-members-stack image:first-child {
  margin-left: 0;
}
.room-score {
  flex: none;
  text-align: right;
}
.room-net {
  font-size: 36rpx;
  font-weight: 700;
  line-height: 1.1;
}
.room-score-cap {
  display: block;
  margin-top: 6rpx;
  font-size: 20rpx;
  color: #8a8f99;
}
.pos {
  color: #2bb673;
}
.neg {
  color: #e8544b;
}
.zero {
  color: #8a8f99;
}
.chevron {
  flex: none;
  color: #c3c7cf;
  font-size: 36rpx;
}
.room-empty {
  padding: 36rpx;
  text-align: center;
  color: #8a8f99;
  font-size: 24rpx;
}
.home-foot {
  display: flex;
  justify-content: center;
  align-items: center;
  margin-top: 28rpx;
  color: #8a8f99;
  font-size: 20rpx;
}
.home-tabbar-space {
  height: 160rpx;
  flex: none;
}
.home-page {
  height: 100vh;
  min-height: 100vh;
  padding-left: 0;
  padding-right: 0;
  padding-bottom: 0;
  box-sizing: border-box;
  overflow: hidden;
}
.home-scroll {
  flex: 1;
  min-height: 0;
  height: 0;
}
.home-content {
  min-height: 100%;
  display: flex;
  flex-direction: column;
}
.home-fixed {
  flex: none;
}
.home-rooms {
  flex: none;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin-top: 24rpx;
}
.home-rooms > .section-head {
  flex: none;
  padding: 12rpx 8rpx 24rpx;
}
.home-room-list {
  padding-bottom: 0;
}
.home-foot {
  flex: none;
  height: 34rpx;
  margin-top: 20rpx;
  margin-bottom: 0;
}
.home-tabbar-space {
  height: 320rpx;
  flex: none;
}
.join-icon text {
  font-size: 42rpx;
  font-weight: 600;
  line-height: 1;
}
.scan-glyph {
  position: relative;
  width: 34rpx;
  height: 34rpx;
}
.scan-glyph view {
  position: absolute;
  width: 9rpx;
  height: 9rpx;
  border-color: #52586a;
  border-style: solid;
  box-sizing: border-box;
}
.scan-glyph view:nth-child(1) {
  left: 0;
  top: 0;
  border-width: 3rpx 0 0 3rpx;
}
.scan-glyph view:nth-child(2) {
  right: 0;
  top: 0;
  border-width: 3rpx 3rpx 0 0;
}
.scan-glyph view:nth-child(3) {
  left: 0;
  bottom: 0;
  border-width: 0 0 3rpx 3rpx;
}
.scan-glyph view:nth-child(4) {
  right: 0;
  bottom: 0;
  border-width: 0 3rpx 3rpx 0;
}
.scan-glyph:after {
  content: '';
  position: absolute;
  left: 4rpx;
  right: 4rpx;
  top: 16rpx;
  height: 3rpx;
  background: #52586a;
  border-radius: 3rpx;
}
.home-room-list .playing-card {
  width: 56rpx;
  height: 82rpx;
  border-radius: 10rpx;
  padding: 5rpx 6rpx;
}
.home-room-list .playing-card text:first-child {
  font-size: 18rpx;
}
.home-room-list .playing-card text:nth-child(2) {
  font-size: 14rpx;
}
.home-room-list .playing-card .bold {
  right: 5rpx;
  bottom: 3rpx;
  font-size: 22rpx;
}
.join-sheet {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  padding: 32rpx 40rpx calc(40rpx + env(safe-area-inset-bottom));
  border-radius: 36rpx 36rpx 0 0;
  background: #fff;
  display: flex;
  flex-direction: column;
}
.join-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  width: 100%;
  box-sizing: border-box;
  z-index: 100;
  background: rgba(15, 20, 32, 0.42);
  display: flex;
  align-items: flex-end;
}
.join-grabber {
  align-self: center;
  width: 72rpx;
  height: 8rpx;
  border-radius: 99rpx;
  background: #d9dce2;
  margin-bottom: 36rpx;
}
.join-sheet-close {
  position: absolute;
  z-index: 5;
  right: 40rpx;
  top: 64rpx;
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: #f2f3f5;
  color: #1a1d24;
  font-size: 48rpx;
  line-height: 58rpx;
  text-align: center;
}
.join-sheet-title {
  font-size: 40rpx;
  line-height: 1.3;
  font-weight: 800;
  color: #1a1d24;
  margin-top: 12rpx;
}
.join-sheet-desc,
.join-sheet-hint {
  font-size: 26rpx;
  color: #8a8f99;
  margin-top: 16rpx;
}
.join-digits {
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: 20rpx;
  margin-top: 52rpx;
}
.join-digit {
  flex: 1;
  height: 132rpx;
  border: 2rpx solid #dfe2e8;
  border-radius: 24rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 48rpx;
  color: #1a1d24;
}
.join-digit.active {
  border-color: #2b6de8;
}
.join-sheet-hint {
  margin-top: 28rpx;
}
.join-hidden-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  z-index: 2;
  opacity: 0;
}
.join-submit {
  height: 104rpx;
  margin-top: 52rpx;
  border-radius: 28rpx;
  background: #e8e9ec;
  color: #9b9da3;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32rpx;
  font-weight: 700;
}
.join-submit.enabled {
  background: #2b6de8;
  color: #fff;
  box-shadow: 0 12rpx 24rpx rgba(43, 109, 232, 0.22);
}
</style>
