<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { ref } from 'vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import { useSafeInset } from '@/composables/useSafeInset'
import { useThemeVars } from '@/composables/useThemeVars'
import { ensureRoomMode } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import { getVoiceCards } from '@/api/card'
const { vars } = useThemeVars()
const { statusBar, safeBottom } = useSafeInset()
const count = ref<number | null>(null)
const state = ref<'loading' | 'offline' | 'error' | 'ready'>('loading')
const wave = [12, 24, 40, 18, 34, 64, 88, 48, 26, 54, 76, 44, 30, 16, 36, 22, 10]
async function refresh() {
  state.value = 'loading'
  count.value = null
  try {
    if ((await ensureRoomMode()) === 'lan') {
      state.value = 'offline'
      return
    }
    if (!(await ensureAuth())) {
      state.value = 'error'
      return
    }
    count.value = (await getVoiceCards()).remaining
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
onShow(refresh)
</script>
<template>
  <view class="items" :style="vars + ';padding-top:' + (statusBar + 44) + 'px;'">
    <BaseNavbar title="道具卡" show-back />
    <scroll-view class="items-scroll" scroll-y :show-scrollbar="false">
      <view class="body" :style="{ paddingBottom: safeBottom + 32 + 'px' }">
        <view class="ticket" :class="{ empty: count === 0 }">
          <view class="main">
            <view class="tag">单房间使用</view>
            <text class="title">播报卡</text>
            <text class="desc">解锁房间语音播报</text>
            <view class="wave"
              ><view v-for="(h, i) in wave" :key="i" :style="{ height: h + 'rpx' }"
            /></view>
          </view>
          <view class="stub"
            ><text class="number">{{ count ?? '—' }}</text
            ><text>剩余张数</text></view
          >
        </view>
        <view v-if="state === 'offline'" class="notice"
          >局域网模式下无法查询或使用账号道具卡。</view
        >
        <view v-else-if="state === 'error'" class="notice" @tap="refresh"
          >余额加载失败，点击重试</view
        >
        <view v-else-if="count === 0" class="notice">播报卡已用完，已解锁的房间仍可继续播报。</view>
        <view class="rules card">
          <text class="heading">怎么使用</text>
          <view class="step"
            ><text class="badge">1</text
            ><view
              ><text class="strong">进入联网房间</text>每个账号初始有 3
              张播报卡。创建或加入房间不会扣卡。</view
            ></view
          >
          <view class="step"
            ><text class="badge">2</text
            ><view
              ><text class="strong">在房间设置中开启播报</text
              >开启个人语音播报，或由房主开启全房流水播报。确认后消耗 1 张，只扣开启人的卡。</view
            ></view
          >
          <view class="step"
            ><text class="badge">3</text
            ><view
              ><text class="strong">一张卡用到本房间结束</text
              >同一账号重新进房、开关或切换播报模式均不重复扣卡。换房间需另用一张。</view
            ></view
          >
        </view>
      </view>
    </scroll-view>
  </view>
</template>
<style scoped lang="scss">
.items {
  background: $color-bg-page;
  display: flex;
  flex-direction: column;
  height: 100vh;
  box-sizing: border-box;
  overflow: hidden;
}
.items-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.body {
  padding: 40rpx 32rpx 0;
}
.ticket {
  display: flex;
  position: relative;
  overflow: hidden;
  height: 286rpx;
  border-radius: 32rpx;
  background-color: #2556cd;
  background-image: linear-gradient(115deg, #1946b8, #326cee 62%, #2556cd);
  color: white;
  box-shadow: 0 14rpx 30rpx rgba(27, 80, 188, 0.16);
}
.empty {
  filter: grayscale(0.85);
}
.main {
  flex: 1;
  padding: 38rpx;
  position: relative;
}
.tag {
  display: inline-block;
  border: 1px solid #ffffff66;
  border-radius: 40rpx;
  padding: 5rpx 16rpx;
  font-size: 21rpx;
}
.title,
.desc,
.number,
.strong,
.heading {
  display: block;
}
.title {
  font-size: 52rpx;
  font-weight: 700;
  margin: 26rpx 0 8rpx;
}
.desc {
  font-size: 24rpx;
  color: #e3efff;
}
.wave {
  position: absolute;
  right: 20rpx;
  top: 78rpx;
  display: flex;
  align-items: center;
  transform: rotate(-14deg);
}
.wave view {
  background: #b8f6ff;
  width: 6rpx;
  border-radius: 8rpx;
  margin: 0 3rpx;
}
.stub {
  width: 182rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-left: 2rpx dashed #ffffff80;
  position: relative;
  font-size: 23rpx;
}
.stub::before,
.stub::after {
  content: '';
  position: absolute;
  width: 32rpx;
  height: 32rpx;
  background: $color-bg-page;
  border-radius: 50%;
  left: -17rpx;
  top: -16rpx;
}
.stub::after {
  top: auto;
  bottom: -16rpx;
}
.number {
  @include score-display;
  font-size: 82rpx;
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
}
.rules {
  background-color: #fff;
  border-radius: 28rpx;
  margin-top: 40rpx;
  padding: 36rpx;
}
.heading {
  font-weight: 600;
  font-size: 32rpx;
  color: $color-text-1;
}
.step > view {
  flex: 1;
  min-width: 0;
}
.step {
  display: flex;
  margin-top: 32rpx;
  font-size: 26rpx;
  color: $color-text-3;
  line-height: 1.65;
}
.strong {
  color: $color-text-1;
  font-weight: 600;
  font-size: 28rpx;
  margin-bottom: 6rpx;
}
.badge {
  flex: none;
  background: #eaf1ff;
  color: #265fd4;
  width: 42rpx;
  height: 42rpx;
  border-radius: 50%;
  margin-right: 18rpx;
  text-align: center;
}
.notice {
  color: $color-text-3;
  margin-top: 28rpx;
  font-size: 26rpx;
}
</style>
