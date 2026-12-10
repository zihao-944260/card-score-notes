<script setup lang="ts">
import { computed, ref } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import type { SettlementOutcome } from '@/utils/settlementIntro'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { injectFakeUser } from '@/api/card'
import { useCardStore } from '@/stores/card'
import {
  getActualVersion,
  getEffectiveVersion,
  setDebugVersion,
  usesLocalApi,
  type MiniProgramVersion,
} from '@/utils/runtimeEnvironment'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import BaseButton from '@/components/base/BaseButton/index.vue'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
const rootStyle = computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
const card = useCardStore()
const selectedVersion = ref<MiniProgramVersion>(getEffectiveVersion())
const actualVersion = getActualVersion()
const versionOptions: Array<{ value: MiniProgramVersion; label: string; target: string }> = [
  { value: 'develop', label: '开发', target: '本地接口' },
  { value: 'trial', label: '体验', target: '线上接口' },
  { value: 'release', label: '线上', target: '线上接口' },
]
const versionName = (version: MiniProgramVersion): string =>
  versionOptions.find((option) => option.value === version)?.label ?? version

function onSelectVersion(version: MiniProgramVersion): void {
  if (version === selectedVersion.value) return
  const previousTarget = usesLocalApi()
  if (!setDebugVersion(version)) {
    uni.showToast({ title: '正式版不可切换', icon: 'none' })
    return
  }
  selectedVersion.value = version
  if (previousTarget !== usesLocalApi()) {
    card.setToken('')
  }
  uni.reLaunch({ url: '/pages/home/index' })
}

const roomCode = ref('')
const nickname = ref('')
const submitting = ref(false)
const lastResult = ref('')
const previewOutcome = ref<SettlementOutcome | null>(null)
function closePreview(): void {
  previewOutcome.value = null
}
onHide(closePreview)

async function onInject(): Promise<void> {
  const code = roomCode.value.trim()
  const name = nickname.value.trim()
  if (!/^\d{4}$/.test(code)) {
    uni.showToast({ title: '请输入 4 位房间号', icon: 'none' })
    return
  }
  if (!name) {
    uni.showToast({ title: '请填写昵称', icon: 'none' })
    return
  }
  if (submitting.value) return
  submitting.value = true
  try {
    const result = await injectFakeUser(code, { nickname: name })
    lastResult.value = `已注入「${result.nickName}」 · 座位 ${result.seatNo}`
    nickname.value = ''
  } catch {
    // request layer 已展示错误提示
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <view class="debugger-page" :style="rootStyle">
    <BaseNavbar title="开发快乐区" show-back />
    <scroll-view class="debugger-scroll" scroll-y :show-scrollbar="false">
      <view class="debugger-content">
        <view class="intro">
          <text class="eyebrow">DEVELOPER TOOLS</text>
          <text class="title">房间调试工具</text>
          <text class="desc"
            >向指定房间注入一个不会真实登录的假用户，用来测试多人房间、记账和结算流程。</text
          >
        </view>

        <view v-if="usesLocalApi()" class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">注入假用户</text>
            <text class="tool-card__tag">仅本地接口</text>
          </view>
          <text class="hint">系统会自动生成 UUID 作为用户标识，并从 8 个头像中随机分配一个。</text>

          <view class="field">
            <text class="label">房间号</text>
            <input
              v-model="roomCode"
              class="input"
              type="number"
              maxlength="4"
              placeholder="请输入 4 位房间号"
            />
          </view>
          <view class="field">
            <text class="label">昵称</text>
            <input v-model="nickname" class="input" maxlength="30" placeholder="例如 测试玩家 1" />
          </view>

          <BaseButton :disabled="submitting" @tap="onInject">{{
            submitting ? '注入中…' : '注入假用户'
          }}</BaseButton>
          <text v-if="lastResult" class="result">{{ lastResult }}</text>
        </view>
        <view v-else class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">注入假用户</text>
            <text class="tool-card__tag">仅本地接口</text>
          </view>
          <text class="desc">切换到开发接口后可使用此工具。</text>
        </view>

        <view class="intro section-intro">
          <text class="title">接口版本切换</text>
          <text class="desc"
            >开发连接本地接口，体验和线上连接线上接口。仅切换本次运行的接口目标，不改变已安装的小程序版本。</text
          >
        </view>

        <view class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">选择调试版本</text>
            <text class="tool-card__tag">当前微信{{ versionName(actualVersion) }}版</text>
          </view>
          <text class="hint">选择后返回首页；下次启动恢复为微信实际版本。</text>
          <view class="version-options">
            <view
              v-for="option in versionOptions"
              :key="option.value"
              class="version-option"
              :class="{ 'version-option--selected': selectedVersion === option.value }"
              @tap="onSelectVersion(option.value)"
            >
              <text class="version-option__label">{{ option.label }}</text>
              <text class="version-option__target">{{ option.target }}</text>
            </view>
          </view>
        </view>

        <view class="intro section-intro">
          <text class="title">动画结算预览</text>
          <text class="desc">预览结算成功或失败时的动画效果，不会创建结算或修改房间积分。</text>
        </view>

        <view class="tool-card">
          <view class="tool-card__header">
            <text class="tool-card__title">播放动画</text>
            <text class="tool-card__tag">仅调试</text>
          </view>
          <text class="hint">选择一种结算结果，查看对应的动画表现。</text>
          <BaseButton @tap="previewOutcome = 'win'">播放胜利动画（+128）</BaseButton>
          <view style="height: 20rpx" />
          <BaseButton @tap="previewOutcome = 'lose'">播放失败动画（−64）</BaseButton>
        </view>
      </view>
    </scroll-view>
    <settlement-animation
      v-if="previewOutcome"
      :outcome="previewOutcome"
      :score="previewOutcome === 'win' ? '+128' : '-64'"
      @finish="closePreview"
    />
  </view>
</template>

<style lang="scss" scoped>
.debugger-page {
  height: 100vh;
  min-height: 100vh;
  background: $page-grad;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  overflow: hidden;
}
.debugger-scroll {
  flex: 1;
  height: 0;
  min-height: 0;
}
.debugger-content {
  padding: 40rpx 32rpx 80rpx;
}
.version-options {
  display: flex;
  gap: 12rpx;
}
.version-option {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  padding: 18rpx 8rpx;
  border: 2rpx solid $color-border;
  border-radius: $radius-md;
  background: $color-fill-light;
}
.version-option--selected {
  border-color: $color-primary;
  background: $color-primary-light;
}
.version-option__label {
  color: $color-text-1;
  font-size: 28rpx;
  font-weight: 700;
}
.version-option__target {
  color: $color-text-3;
  font-size: 21rpx;
}
.intro {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  margin-bottom: 32rpx;
}
.section-intro {
  margin-top: 48rpx;
}
.eyebrow {
  color: $color-primary;
  font-size: 20rpx;
  font-weight: 700;
  letter-spacing: 2rpx;
}
.title {
  color: $color-text-1;
  font-size: 44rpx;
  font-weight: 700;
}
.desc,
.hint {
  color: $color-text-3;
  font-size: 25rpx;
  line-height: 1.6;
}
.tool-card {
  padding: 32rpx;
  background: $color-bg-card;
  border-radius: $radius-card;
  box-shadow: $shadow-card;
}
.tool-card + .tool-card {
  margin-top: 32rpx;
}
.tool-card__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}
.tool-card__title {
  color: $color-text-1;
  font-size: 32rpx;
  font-weight: 700;
}
.tool-card__tag {
  padding: 8rpx 14rpx;
  border-radius: $radius-round;
  background: $color-primary-light;
  color: $color-primary;
  font-size: 20rpx;
}
.hint {
  display: block;
  margin-bottom: 28rpx;
}
.field {
  margin-bottom: 24rpx;
}
.label {
  display: block;
  margin-bottom: 12rpx;
  color: $color-text-2;
  font-size: 26rpx;
  font-weight: 600;
}
.input {
  width: 100%;
  height: 84rpx;
  padding: 0 24rpx;
  box-sizing: border-box;
  border-radius: $radius-md;
  background: $color-fill-light;
  color: $color-text-1;
  font-size: 28rpx;
}
.result {
  display: block;
  margin-top: 24rpx;
  padding: 20rpx;
  border-radius: $radius-md;
  background: $color-agree-light;
  color: $color-agree;
  font-size: 24rpx;
  line-height: 1.5;
}
</style>
