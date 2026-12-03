<script setup lang="ts">
/**
 * 我的（tab）：账号资料 / 房间历史 / 未读转送 / 房间设置入口
 */
import { onShow } from '@dcloudio/uni-app'
import { ref, computed } from 'vue'
import { useTabBarStore } from '@/stores/tabbar'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import { getMyRooms } from '@/api/card'
import RoomSettingsSheet from '@/components/card/RoomSettingsSheet/index.vue'
import BaseTabBar from '@/components/base/BaseTabBar/index.vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'

const { vars } = useThemeVars()
const { topInset, bottomInset } = useSafeInset()
/** 主题变量 + 顶部/底部安全区，合并为内联 style 字符串 */
const rootStyle = computed(
  () => `${vars.value}; padding-top: calc(${topInset.value} + 44px); padding-bottom: ${bottomInset.value};`
)
const tabbar = useTabBarStore()
const card = useCardStore()

const settingsVisible = ref(false)
const myRooms = ref<ReturnType<typeof getMyRooms> extends Promise<infer T> ? T : never>([])

const maskedOpenId = computed(() => {
  const id = card.authOpenId
  if (!id) return '未登录'
  return id.length > 8 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id
})

async function loadRooms(): Promise<void> {
  if (!(await ensureAuth())) return
  try {
    myRooms.value = await getMyRooms()
  } catch {
    // ignore
  }
}

function openRoom(roomId: string): void {
  uni.navigateTo({ url: `/pages/room/index?roomId=${roomId}` })
}

onShow(async () => {
  tabbar.go('mine')
  card.clearUnreadTransfers()
  loadRooms()
})
</script>

<template>
  <view class="mine-page" :style="rootStyle">
    <BaseNavbar title="我的" />

    <!-- 资料卡 -->
    <view class="mine-page__profile">
      <text class="mine-page__avatar">😎</text>
      <view class="mine-page__profile-text">
        <text class="mine-page__profile-name">{{ maskedOpenId }}</text>
        <text class="mine-page__profile-chip">玩家</text>
      </view>
      <text v-if="card.unreadTransferCount > 0" class="mine-page__badge">
        {{ card.unreadTransferCount }} 笔未读转送
      </text>
    </view>

    <!-- 房间历史 -->
    <view class="mine-page__history">
      <text class="mine-page__section-title">房间历史</text>
      <view v-if="myRooms.length === 0" class="mine-page__empty">
        <text class="mine-page__empty-text">暂无房间</text>
      </view>
      <view v-for="r in myRooms" :key="r.roomId" class="mine-room-cell" @tap="openRoom(r.roomId)">
        <view class="mine-room-cell__left">
          <text class="mine-room-cell__title">{{ r.title }}</text>
          <text class="mine-room-cell__sub">房号 {{ r.code }} · 第 {{ r.round }} 局</text>
        </view>
        <text :class="['mine-room-cell__status', r.status === 'active' ? 'on' : 'off']">
          {{ r.status === 'active' ? '进行中' : '已归档' }}
        </text>
      </view>
    </view>

    <!-- 房间设置入口 -->
    <view class="mine-page__settings" @tap="settingsVisible = true">
      <text class="mine-page__settings-text">房间设置</text>
      <text class="mine-page__settings-arrow">›</text>
    </view>

    <!-- 房间设置浮层 -->
    <RoomSettingsSheet :visible="settingsVisible" @close="settingsVisible = false" />

    <!-- 底部导航占位 + 自绘 tabBar -->
    <view class="mine-page__tabbar-space" />
    <BaseTabBar active="mine" />
  </view>
</template>

<style lang="scss" scoped>
.mine-page {
  min-height: 100vh;
  padding: $space-4;
  display: flex;
  flex-direction: column;
}

.mine-page__profile {
  @include grad-card($grad-purple, $radius-card);
  padding: $space-4;
  display: flex;
  align-items: center;
  gap: $space-3;
  margin-bottom: $card-gap;
  box-shadow: $shadow-soft;
}

.mine-page__avatar {
  font-size: 96rpx;
  line-height: 1;
  filter: drop-shadow(0 6rpx 12rpx rgba(0, 0, 0, 0.16));
}

.mine-page__profile-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.mine-page__profile-name {
  font-size: $font-xl;
  font-weight: 800;
  color: $color-text-inverse;
  @include ellipsis;
}

.mine-page__profile-chip {
  align-self: flex-start;
  @include chip(rgba(255, 255, 255, 0.28), #fff);
}

.mine-page__badge {
  @include chip($grad-gold, #fff);
  flex-shrink: 0;
}

.mine-page__history {
  @include panel;
  padding: $space-4;
  margin-bottom: $card-gap;
  flex: 1;
}

.mine-page__section-title {
  display: block;
  font-size: $font-lg;
  font-weight: 800;
  color: $color-text-1;
  margin-bottom: $space-3;
}

.mine-room-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: $space-3;
  background-color: $color-fill-light;
  border-radius: $radius-panel;
  margin-bottom: $space-2;
}

.mine-room-cell__left {
  display: flex;
  flex-direction: column;
  gap: $space-1;
}

.mine-room-cell__title {
  font-size: $font-base;
  font-weight: $font-weight-medium;
  color: $color-text-1;
}

.mine-room-cell__sub {
  font-size: $font-xs;
  color: $color-text-3;
}

.mine-room-cell__status {
  @include chip($color-fill, $color-text-2);
}

.mine-room-cell__status.on {
  @include chip($color-agree-light, $color-agree);
}

.mine-room-cell__status.off {
  @include chip($color-fill-deep, $color-text-3);
}

.mine-page__empty {
  padding: $space-4;
}

.mine-page__empty-text {
  font-size: $font-sm;
  color: $color-text-3;
}

.mine-page__settings {
  @include card;
  padding: $space-3;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.mine-page__settings-text {
  font-size: $font-base;
  color: $color-text-1;
}

.mine-page__settings-arrow {
  font-size: $font-lg;
  color: $color-text-3;
}

.mine-page__tabbar-space {
  height: calc(#{$tabbar-height} + #{$tabbar-bottom-gap});
}
</style>
