<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { ensureRoomMode } from '@/utils/roomMode'

onLaunch(() => {
  // 启动只探测模式；登录由服务端模式的具体页面按需触发。
  void ensureRoomMode()
})
</script>

<style lang="scss">
@import '@/styles/global.scss';
</style>
