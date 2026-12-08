<script setup lang="ts">
import { computed, ref } from 'vue'
import BaseNavbar from '@/components/base/BaseNavbar/index.vue'
import { post } from '@/api/request'
import { ensureAuth } from '@/composables/useAuth'
import { useSafeInset } from '@/composables/useSafeInset'
import { genClientToken } from '@/utils/clientToken'

const { topInset } = useSafeInset()
const content = ref('')
const sending = ref(false)
const submitted = ref(false)
const error = ref('')
const canSubmit = computed(() => !!content.value.trim() && !sending.value)
let lastContent = ''
let clientToken = ''

async function submit() {
  if (!canSubmit.value || submitted.value) return
  sending.value = true
  error.value = ''
  const message = content.value.trim()
  if (lastContent !== message) {
    clientToken = genClientToken()
    lastContent = message
  }
  try {
    if (!(await ensureAuth())) throw new Error('请先登录后重试')
    await post('/feedback', { content: message, clientToken }, { silent: true })
    submitted.value = true
  } catch (err) {
    error.value = err instanceof Error ? err.message : '提交失败，请稍后重试'
  } finally {
    sending.value = false
  }
}

function goBack() {
  uni.navigateBack()
}
</script>

<template>
  <view class="feedback-page" :style="{ paddingTop: 'calc(' + topInset + ' + 44px)' }">
    <BaseNavbar title="意见反馈" show-back />
    <view v-if="submitted" class="panel">
      <text class="heading">反馈已收到</text>
      <text class="thanks">感谢你帮助我们改进打牌记账。</text>
      <button class="action" @tap="goBack">返回</button>
    </view>
    <view v-else class="panel">
      <text class="heading">反馈内容</text>
      <textarea
        v-model="content"
        class="input"
        placeholder="说说你遇到的问题，或希望改进的地方…"
        :maxlength="1000"
        :disabled="sending"
      />
      <text class="count">{{ content.length }} / 1000</text>
      <text v-if="error" class="error">{{ error }}</text>
      <button class="action" :disabled="!canSubmit" :loading="sending" @tap="submit">
        {{ sending ? '提交中' : '提交反馈' }}
      </button>
    </view>
  </view>
</template>

<style scoped lang="scss">
.feedback-page {
  min-height: 100vh;
  box-sizing: border-box;
  background: $color-bg-page;
}
.panel {
  margin: 32rpx;
  padding: 32rpx;
  border-radius: 32rpx;
  background: #fff;
}
.heading {
  display: block;
  font-size: 34rpx;
  font-weight: 700;
}
.input {
  width: 100%;
  height: 260rpx;
  margin-top: 24rpx;
  box-sizing: border-box;
  padding: 20rpx;
  background: $color-bg-page;
  border-radius: 16rpx;
  font-size: 28rpx;
}
.count,
.thanks,
.error {
  display: block;
  margin-top: 16rpx;
  font-size: 26rpx;
}
.count {
  text-align: right;
  color: $color-text-3;
}
.error {
  color: #b33932;
}
.action {
  margin-top: 32rpx;
  background: #2b6de8;
  color: white;
  border-radius: 20rpx;
  font-size: 30rpx;
}
.action[disabled] {
  background: #ebedf2;
  color: #777d87;
}
</style>
