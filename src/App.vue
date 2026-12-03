<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'
import { ensureAuth } from '@/composables/useAuth'

onLaunch(() => {
  ensureAuth().catch(() => {
    // 登录失败不阻断页面，各页面按需重试
  })
})
</script>

<style lang="scss">
@import '@/styles/global.scss';
</style>
