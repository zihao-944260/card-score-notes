<script setup lang="ts">
/**
 * 首页（tab）：开房间 / 进房三入口（输房号·扫码·分享卡片）/ 我的房间列表 / 房间设置入口
 */
import { onShow, onLoad } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { createRoom, joinRoom, getMyRooms } from '@/api/card'
import RoomSettingsSheet from '@/components/card/RoomSettingsSheet/index.vue'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'

interface MyRoomItem {
  roomId: string
  code: string
  title: string
  status: string
  round: number
}

const { vars } = useThemeVars()
const { topInset, bottomInset } = useSafeInset()
/** 主题变量（字符串）+ 状态栏/Home 指示条留白，合并为内联 style 字符串 */
const rootStyle = computed(
  () => `${vars.value}; padding-top: calc(${topInset.value} + 44px); padding-bottom: ${bottomInset.value};`
)
const tabbar = useTabBarStore()
const card = useCardStore()

const codeInput = ref('')
const busy = ref(false)
const myRooms = ref<MyRoomItem[]>([])
const settingsVisible = ref(false)

async function goRoom(roomId: string): Promise<void> {
  uni.navigateTo({ url: `/pages/room/index?roomId=${roomId}` })
}

async function onCreateRoom(): Promise<void> {
  if (busy.value) return
  if (!(await ensureAuth())) return
  busy.value = true
  try {
    const res = await createRoom({ title: '打牌局' })
    // 创建者即房主，加入占座
    await joinRoom({ roomId: res.roomId })
    await goRoom(res.roomId)
  } catch {
    // toast 已处理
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
  if (!(await ensureAuth())) return
  busy.value = true
  try {
    const res = await joinRoom({ code })
    await goRoom(res.roomId)
  } catch {
    // 房号不存在等 → toast 已处理
  } finally {
    busy.value = false
  }
}

function onScan(): void {
  if (!(card.getToken())) {
    ensureAuth()
  }
  uni.scanCode({
    onlyFromCamera: false,
    scanType: ['qrCode', 'barCode'],
    success: async (res) => {
      try {
        const raw = res.result || ''
        // 约定：二维码内容为 roomId（或含 roomId=xxx）
        const m = raw.match(/roomId=([A-Za-z0-9]+)/)
        const rid = m ? m[1] : raw.trim()
        const r = await joinRoom({ roomId: rid })
        await goRoom(r.roomId)
      } catch {
        // toast 已处理
      }
    }
  })
}

function handleShareEntry(query?: Record<string, string | undefined>): void {
  // 分享卡片进入：invCode
  const inv = query?.invCode
  if (inv) {
    joinRoom({ invCode: inv }).then((r) => goRoom(r.roomId)).catch(() => {})
  }
}

async function loadMyRooms(): Promise<void> {
  if (!(await ensureAuth())) return
  try {
    myRooms.value = await getMyRooms()
  } catch {
    // ignore
  }
}

function openSettings(): void {
  settingsVisible.value = true
}

onLoad((query) => {
  handleShareEntry(query as Record<string, string | undefined>)
})

onShow(async () => {
  tabbar.go('home')
  loadMyRooms()
})
</script>

<template>
  <view class="home-page" :style="rootStyle">
    <BaseNavbar title="打牌记账" />

    <!-- 顶部 CTA 区 -->
    <view class="home-page__cta">
      <view class="home-page__cta-card home-page__cta-card--primary" @tap="onCreateRoom">
        <view class="home-page__cta-hero">
          <text class="home-page__cta-title">{{ busy ? '创建中…' : '开房间' }}</text>
          <text class="home-page__cta-desc">创建 4 位房号，邀请好友开打</text>
        </view>
        <text class="home-page__cta-emoji">🏆</text>
      </view>
    </view>

    <!-- 进房三入口 -->
    <view class="home-page__entry">
      <text class="home-page__entry-title">进房</text>
      <view class="home-page__entry-row">
        <input
          v-model="codeInput"
          class="home-page__code-input"
          maxlength="4"
          type="number"
          placeholder="4 位房号"
        />
        <view class="home-page__entry-btn" @tap="onJoinByCode">
          <text class="home-page__entry-btn-text">进房</text>
        </view>
      </view>
      <view class="home-page__entry-row home-page__entry-row--sub">
        <view class="home-page__entry-btn home-page__entry-btn--ghost" @tap="onScan">
          <text class="home-page__entry-btn-text">扫码进房</text>
        </view>
        <text class="home-page__entry-hint">或从好友分享卡片直接进</text>
      </view>
    </view>

    <!-- 我的房间列表 -->
    <view class="home-page__rooms">
      <text class="home-page__rooms-title">我的房间</text>
      <view v-if="myRooms.length === 0" class="home-page__empty">
        <text class="home-page__empty-text">暂无房间，开一局吧</text>
      </view>
      <view
        v-for="r in myRooms"
        :key="r.roomId"
        class="home-room-cell"
        @tap="goRoom(r.roomId)"
      >
        <view class="home-room-cell__left">
          <text class="home-room-cell__title">{{ r.title }}</text>
          <text class="home-room-cell__sub">房号 {{ r.code }} · 第 {{ r.round }} 局</text>
        </view>
        <text :class="['home-room-cell__status', r.status === 'active' ? 'on' : 'off']">
          {{ r.status === 'active' ? '进行中' : '已归档' }}
        </text>
      </view>
    </view>

    <!-- 底部房间设置入口 -->
    <view class="home-page__settings" @tap="openSettings">
      <text class="home-page__settings-text">房间设置</text>
      <text class="home-page__settings-arrow">›</text>
    </view>

    <!-- 房间设置浮层 -->
    <RoomSettingsSheet :visible="settingsVisible" @close="settingsVisible = false" />

    <!-- 底部导航占位 + 自绘 tabBar -->
    <view class="home-page__tabbar-space" />
    <BaseTabBar active="home" />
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
</style>
