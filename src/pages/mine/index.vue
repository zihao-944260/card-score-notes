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
import { getMyRooms, getMyStats } from '@/api/card'
import { formatScore } from '@/utils/format'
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
const editVisible = ref(false)
const displayName = ref('阿滚')
const myRooms = ref<ReturnType<typeof getMyRooms> extends Promise<infer T> ? T : never>([])
const stats = ref({ totalRounds: 0, winRate: 0, totalNetCent: 0 })
const displayRooms = computed(() => [...myRooms.value].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active')))

async function loadRooms(): Promise<void> {
  if (!(await ensureAuth())) return
  try {
    const [rooms, summary] = await Promise.all([getMyRooms(), getMyStats()])
    myRooms.value = rooms
    stats.value = summary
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
    <scroll-view class="mine-scroll" scroll-y :show-scrollbar="false">
      <view class="mine-content">
    <view class="profile-card">
          <image class="profile-avatar" src="/static/design/avatar-a.png" mode="aspectFill" />
          <view class="profile-info"><text class="profile-name">{{ displayName }}</text><text class="profile-sub">微信用户 · 已加入 {{ myRooms.length }} 个房间</text></view>
          <view class="profile-edit" @tap="editVisible = true">✎　编辑</view>
    </view>

    <view class="stat-strip card">
          <view class="stat-item"><text class="stat-value">{{ stats.totalRounds }}</text><text class="stat-label">总局数</text></view>
          <view class="stat-item"><text class="stat-value">{{ Math.round(stats.winRate * 100) }}%</text><text class="stat-label">胜率</text></view>
          <view class="stat-item"><text :class="['stat-value', stats.totalNetCent > 0 ? 'pos' : stats.totalNetCent < 0 ? 'neg' : '']">{{ formatScore(stats.totalNetCent) }}</text><text class="stat-label">累计积分</text></view>
    </view>

    <view class="settings-list card">
      <view class="settings-row" @tap="settingsVisible = true"><view class="settings-icon blue">☷</view><text class="settings-label">房间设置</text><text class="settings-value">提醒 · 语音 · 常亮</text><text class="chevron">›</text></view>
      <view class="settings-row"><view class="settings-icon gray">ⓘ</view><text class="settings-label">关于打牌记账</text><text class="settings-value">v1.0</text><text class="chevron">›</text></view>
      <view class="settings-row"><view class="settings-icon green">▤</view><text class="settings-label">意见反馈</text><text class="settings-value"></text><text class="chevron">›</text></view>
    </view>

    <view class="history-section">
      <view class="section-head"><text>房间历史</text><text class="history-hint">进行中在上</text></view>
      <view class="history-list">
          <view v-if="myRooms.length === 0" class="history-empty card">暂无房间记录</view>
          <view v-for="(r, i) in displayRooms" :key="r.roomId" class="history-room card" @tap="openRoom(r.roomId)">
            <view class="playing-card" :class="i % 2 ? 'red' : ''"><text>{{ i % 2 ? 'Q' : 'A' }}</text><text>{{ i % 2 ? '♦' : '♠' }}</text><text class="bold">{{ i % 2 ? '♦' : '♠' }}</text></view>
            <view class="history-room-main"><view class="room-title-line"><text class="history-room-title">{{ r.title }}</text><text :class="['badge', r.status === 'active' ? 'live' : 'done']">{{ r.status === 'active' ? '进行中' : '已结算' }}</text></view><text class="history-room-meta">{{ r.code }} · {{ r.status === 'active' ? `第 ${r.round} 局` : `共 ${r.round} 局` }}</text></view>
            <view class="history-room-side"><text :class="['history-net', r.myNetCent > 0 ? 'pos' : r.myNetCent < 0 ? 'neg' : 'zero']">{{ formatScore(r.myNetCent) }}</text><text class="history-net-label">{{ r.status === 'active' ? '我的净额' : '已结清' }}</text></view><text class="chevron">›</text>
          </view>
      </view>
    </view>
    <view class="mine-tabbar-space" />
      </view>
    </scroll-view>

    <view v-if="editVisible" class="edit-overlay" @tap.self="editVisible = false">
      <view class="edit-sheet"><view class="sheet-grab"/><text class="edit-title">编辑资料</text><image class="edit-avatar" src="/static/design/avatar-a.png" mode="aspectFill"/><text class="edit-hint">点击更换头像</text><text class="edit-label">昵称</text><input v-model="displayName" class="edit-input" maxlength="12"/><view class="edit-save" @tap="editVisible = false">保存</view></view>
    </view>

    <!-- 房间设置浮层 -->
    <RoomSettingsSheet :visible="settingsVisible" @close="settingsVisible = false" />

    <!-- 悬浮底部导航，沿用现有组件 -->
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

.mine-page { background:$color-bg-page; }
.mine-page .card {background:#fff;border-radius:40rpx;box-shadow:0 4rpx 16rpx rgba(0,0,0,.04);}
.mine-page__profile { background:linear-gradient(120deg,#2b6de8,#4a86f0); border-radius:32rpx; box-shadow:0 12rpx 32rpx rgba(43,109,232,.2); }
.mine-page__history { border-radius:32rpx; box-shadow:0 4rpx 16rpx rgba(26,29,36,.04); }
.mine-room-cell { background:#fff; border:1rpx solid #ebedf2; border-radius:24rpx; }
.mine-page__settings { border-radius:28rpx; box-shadow:0 4rpx 16rpx rgba(26,29,36,.04); }
.mine-scroll { flex:1;height:0;min-height:calc(100vh - 176rpx); }
.mine-content { padding-bottom:24rpx; }
.profile-card {display:flex;align-items:center;gap:32rpx;padding:40rpx 36rpx;margin:16rpx 0 24rpx;border-radius:40rpx;background:linear-gradient(120deg,#2b6de8,#4a86f0);color:#fff;box-shadow:0 16rpx 44rpx rgba(43,109,232,.22);}
.profile-avatar {flex:none;width:132rpx;height:132rpx;border:6rpx solid rgba(255,255,255,.5);border-radius:50%;background:#fff;}
.profile-info {flex:1;min-width:0;}.profile-name {display:block;font-size:40rpx;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.profile-sub {display:block;margin-top:8rpx;font-size:22rpx;opacity:.88;}
.profile-edit {flex:none;padding:12rpx 18rpx;border-radius:16rpx;background:rgba(255,255,255,.2);font-size:22rpx;}
.stat-strip {display:flex;padding:24rpx 12rpx;margin-bottom:24rpx;border:1rpx solid #f4f2f2;border-radius:32rpx;}
.stat-item {flex:1;display:flex;flex-direction:column;align-items:center;gap:10rpx;}.stat-item + .stat-item {border-left:1rpx solid #ebedf2;}.stat-value {font-size:48rpx;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums;color:#1a1d24;}.stat-value.pos,.history-net.pos {color:#2bb673;}.stat-value.neg,.history-net.neg {color:#e8544b;}.stat-label {font-size:22rpx;color:#8a8f99;}
.history-section {margin-bottom:36rpx;}.history-section .section-head {padding-bottom:16rpx;font-size:32rpx;}.history-hint {font-size:22rpx;color:#8a8f99;font-weight:400;}.history-room {display:flex;align-items:center;gap:20rpx;padding:24rpx;margin-bottom:18rpx;}.playing-card {position:relative;flex:none;width:80rpx;height:80rpx;border:2rpx solid #1a1d24;border-radius:12rpx;color:#1a1d24;background:#fff;padding:6rpx 8rpx;font-family:Georgia,serif;}.playing-card.red {color:#e8544b;border-color:#e8544b;}.playing-card text:first-child {display:block;font-size:18rpx;font-weight:700;line-height:1;}.playing-card text:nth-child(2) {display:block;font-size:14rpx;line-height:1;}.playing-card .bold {position:absolute;right:6rpx;bottom:3rpx;font-size:24rpx;}.history-room-main {flex:1;min-width:0;}.room-title-line {display:flex;align-items:center;gap:12rpx;}.history-room-title {font-size:30rpx;font-weight:600;max-width:220rpx;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}.badge {padding:4rpx 14rpx;border-radius:12rpx;font-size:20rpx;white-space:nowrap;}.badge.live {background:#e9f7f0;color:#2bb673;}.badge.live:before {content:'';display:inline-block;width:10rpx;height:10rpx;margin-right:8rpx;border-radius:50%;background:#2bb673;}.badge.done {background:#f2f3f5;color:#52586a;}.history-room-meta {display:block;margin-top:10rpx;font-size:22rpx;color:#8a8f99;}.history-room-side {flex:none;text-align:right;}.history-net {font-size:34rpx;font-weight:800;font-variant-numeric:tabular-nums;}.history-net.zero {color:#8a8f99;}.history-net-label {display:block;margin-top:6rpx;font-size:20rpx;color:#8a8f99;}.history-empty {padding:30rpx;text-align:center;font-size:24rpx;color:#8a8f99;}
.settings-list {padding:0 28rpx;}.settings-row {display:flex;align-items:center;gap:20rpx;min-height:104rpx;border-bottom:1rpx solid #ebedf2;}.settings-row:last-child {border-bottom:0;}.settings-icon {width:64rpx;height:64rpx;flex:none;border-radius:18rpx;display:flex;align-items:center;justify-content:center;font-size:30rpx;}.settings-icon.blue {background:#eaf1fe;color:#2b6de8;}.settings-icon.gray {background:#f2f3f5;color:#52586a;}.settings-icon.green {background:#e9f7f0;color:#2bb673;}.settings-label {flex:1;font-size:28rpx;color:#1a1d24;}.settings-value {font-size:22rpx;color:#8a8f99;white-space:nowrap;}.mine-tabbar-space {height:160rpx;}
.edit-overlay {position:fixed;left:0;right:0;top:0;bottom:0;z-index:200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;}.edit-sheet {width:100%;padding:24rpx 40rpx calc(40rpx + env(safe-area-inset-bottom));background:#fff;border-radius:32rpx 32rpx 0 0;display:flex;flex-direction:column;}.sheet-grab {align-self:center;width:72rpx;height:8rpx;border-radius:8rpx;background:#d9dce2;margin-bottom:26rpx;}.edit-title {font-size:34rpx;font-weight:700;text-align:center;}.edit-avatar {align-self:center;margin-top:24rpx;width:152rpx;height:152rpx;border-radius:50%;border:6rpx solid #eaf1fe;}.edit-hint {margin:14rpx 0 28rpx;text-align:center;color:#2b6de8;font-size:24rpx;}.edit-label {font-size:24rpx;color:#8a8f99;margin-bottom:10rpx;}.edit-input {height:92rpx;padding:0 28rpx;border:2rpx solid #ebedf2;border-radius:24rpx;font-size:30rpx;}.edit-save {height:100rpx;margin-top:32rpx;border-radius:999rpx;background:#2b6de8;color:#fff;font-size:32rpx;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 16rpx 40rpx rgba(43,109,232,.26);}
.mine-page {height:100vh;min-height:100vh;padding-left:32rpx;padding-right:32rpx;padding-bottom:0;box-sizing:border-box;overflow:hidden;}
.mine-scroll {flex:1;min-height:0;height:0;}
.mine-content {min-height:100%;display:flex;flex-direction:column;}
.profile-card,.stat-strip,.settings-list {flex:none;}
.settings-list {margin-bottom:24rpx;}
.history-section {flex:none;min-height:0;display:flex;flex-direction:column;margin-bottom:24rpx;}
.history-section>.section-head {flex:none;}
.history-list {padding-bottom:0;}
.mine-tabbar-space {height:180rpx;flex:none;}
.history-room .playing-card {width:56rpx;height:82rpx;border-radius:10rpx;padding:5rpx 6rpx;}
.history-room .playing-card text:first-child {font-size:18rpx;}
.history-room .playing-card text:nth-child(2) {font-size:14rpx;}
.history-room .playing-card .bold {right:5rpx;bottom:3rpx;font-size:22rpx;}
</style>
