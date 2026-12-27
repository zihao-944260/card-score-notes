<script setup lang="ts">
import { onShow, onUnload } from '@dcloudio/uni-app'
import { ref } from 'vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import { useSafeInset } from '@/composables/useSafeInset'
import { useThemeVars } from '@/composables/useThemeVars'
import { ensureRoomMode } from '@/utils/roomMode'
import { ensureAuth } from '@/composables/useAuth'
import BaseButton from '@/components/base/BaseButton/index.vue'
import { useCardStore } from '@/stores/card'
import { ApiError } from '@/api/request'
import { getVoiceCards, startVoiceCardVideo, claimVoiceCard } from '@/api/card'
const { vars } = useThemeVars()
const { statusBar, safeBottom } = useSafeInset()
const count = ref<number | null>(null)
const state = ref<'loading' | 'offline' | 'error' | 'ready'>('loading')
const wave = [12, 24, 40, 18, 34, 64, 88, 48, 26, 54, 76, 44, 30, 16, 36, 22, 10]
const card = useCardStore()
const phase = ref<'idle' | 'loading' | 'playing' | 'claiming'>('idle')
const pending = ref('')
let ad: WechatMiniprogram.RewardedVideoAd | undefined
let playingTicket = ''
let storageKey = ''

function toast(title: string) {
  uni.showToast({ title, icon: 'none' })
}

function savePending(ticket: string) {
  pending.value = ticket
  try {
    if (ticket) uni.setStorageSync(storageKey, ticket)
    else uni.removeStorageSync(storageKey)
  } catch (error) {
    console.warn('播报卡领取凭证缓存失败', error)
  }
}

async function claim() {
  phase.value = 'claiming'
  try {
    count.value = (await claimVoiceCard(pending.value)).remaining
    savePending('')
    toast('已领取 1 张播报卡')
  } catch (error) {
    if (error instanceof ApiError && error.code === 6010) {
      savePending('')
      toast('领取凭证已失效')
    } else toast('领取未确认，请重试')
  } finally {
    phase.value = 'idle'
  }
}

function onClose(result: WechatMiniprogram.RewardedVideoAdOnCloseListenerResult) {
  if (phase.value !== 'playing' || !playingTicket) return
  const ticket = playingTicket
  playingTicket = ''
  if (result?.isEnded !== true) {
    phase.value = 'idle'
    toast('完整观看视频才能获得播报卡')
    return
  }
  savePending(ticket)
  void claim()
}

function onAdError(error: unknown) {
  console.warn('激励视频加载失败', error)
  // 首次 show 失败由下方的 load + show 重试处理。
  if (phase.value === 'playing') {
    playingTicket = ''
    phase.value = 'idle'
    toast('视频播放失败，请重试')
  }
}

// 仅在用户主动观看时创建，普通浏览和返回不触发广告组件的装卸。
function prepareAd() {
  if (ad) return
  if (typeof wx === 'undefined' || !wx.createRewardedVideoAd) return
  try {
    ad = wx.createRewardedVideoAd({ adUnitId: 'adunit-61e795f62e2384d6' })
    ad.onClose(onClose)
    ad.onError(onAdError)
  } catch (error) {
    ad = undefined
    onAdError(error)
  }
}
onUnload(() => {
  ad?.offClose(onClose)
  ad?.offError(onAdError)
  // 默认广告实例由微信管理，页面退出只解绑本页回调，避免重复销毁。
  playingTicket = ''
  ad = undefined
})

async function earn() {
  if (state.value !== 'ready' || phase.value !== 'idle') return
  if (pending.value) return claim()
  prepareAd()
  if (!ad) return toast('当前微信版本不支持激励视频')
  phase.value = 'loading'
  try {
    const { ticket } = await startVoiceCardVideo()
    if (!ad) return
    try {
      await ad.show()
    } catch {
      if (!ad) return
      await ad.load()
      if (!ad) return
      await ad.show()
    }
    playingTicket = ticket
    phase.value = 'playing'
  } catch {
    phase.value = 'idle'
    toast('视频暂不可用，请稍后重试')
  }
}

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
    const key = 'voice_reward_' + card.authOpenId
    if (key !== storageKey) {
      pending.value = uni.getStorageSync(key) || ''
      storageKey = key
    }
    count.value = (await getVoiceCards()).remaining
    state.value = 'ready'
  } catch {
    state.value = 'error'
  }
}
onShow(() => {
  if (phase.value === 'idle') void refresh()
})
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
        <view v-if="state === 'ready'" class="reward">
          <BaseButton :disabled="phase !== 'idle'" @tap="earn">
            <text v-if="phase === 'claiming'">领取中…</text>
            <text v-else-if="pending">重新领取 1 张播报卡</text>
            <text v-else-if="phase !== 'idle'">视频加载中…</text>
            <text v-else>看完视频广告，领 1 张播报卡</text>
          </BaseButton>
        </view>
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
  padding: $space-5 $page-gutter 0;
}
.ticket {
  display: flex;
  position: relative;
  overflow: hidden;
  height: 286rpx;
  border-radius: $radius-card;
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
  border-radius: $radius-round;
  padding: 5rpx $space-2;
  font-size: $font-xs;
}
.title,
.desc,
.number,
.strong,
.heading {
  display: block;
}
.title {
  font-size: $font-hero;
  font-weight: $font-weight-bold;
  margin: 26rpx 0 $space-1;
}
.desc {
  font-size: $font-caption;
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
  border-radius: $radius-sm;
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
  font-size: $font-caption;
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
.reward {
  margin-top: $card-gap;
}
.rules {
  @include card;
  margin-top: $card-gap;
  padding: $card-padding;
}
.heading {
  @include card-title;
}
.step > view {
  flex: 1;
  min-width: 0;
}
.step {
  display: flex;
  margin-top: $space-4;
  font-size: $font-sm;
  color: $color-text-3;
  line-height: 1.65;
}
.strong {
  color: $color-text-1;
  font-weight: $font-weight-semibold;
  font-size: $font-body;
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
  margin-top: $space-3-half;
  font-size: $font-sm;
}
</style>
