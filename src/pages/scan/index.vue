<script setup lang="ts">
/**
 * 微信小程序码中转页：读取 scene 房号，加入房间后进入房间页。
 */
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'
import { ensureAuth } from '@/composables/useAuth'
import { joinRoom } from '@/api/card'
import { ensureRoomMode } from '@/utils/roomMode'

const { vars } = useThemeVars()
const { topInset } = useSafeInset()
const message = ref('正在读取房间二维码…')
/** 主题变量 + 顶部状态栏留白，合并为内联 style 字符串 */
const rootStyle = computed(() => `${vars.value}; padding-top: ${topInset.value};`)

function decodeScene(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

onLoad(async (query) => {
  const scene = decodeScene(String(query?.scene || query?.code || query?.invCode || '')).trim()
  const code = scene.match(/(?:^|&)code=(\d{4})(?:&|$)/)?.[1] || scene
  if (!/^\d{4}$/.test(code)) {
    message.value = '二维码无效，请让房主重新生成，或手动输入 4 位房号'
    return
  }

  message.value = '正在加入房间…'
  if ((await ensureRoomMode()) === 'lan') {
    message.value = '当前为局域网模式，请从首页扫描局域网邀请'
    return
  }
  try {
    if (!(await ensureAuth())) throw new Error('登录失败')
    const result = await joinRoom({ code })
    message.value = '已加入，正在进入房间…'
    uni.redirectTo({ url: `/pages/room/index?roomId=${result.roomId}&mode=server` })
  } catch {
    message.value = '加入失败，请返回后手动输入房号'
  }
})
</script>

<template>
  <view class="scan-page" :style="rootStyle">
    <text class="scan-page__hint">{{ message }}</text>
  </view>
</template>

<style lang="scss" scoped>
.scan-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: $color-bg-page;
}

.scan-page__hint {
  font-size: $font-base;
  color: $color-text-2;
}
</style>
