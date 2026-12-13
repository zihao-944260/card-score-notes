<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAdminStore } from '@/stores/admin'

const route = useRoute()
const router = useRouter()
const store = useAdminStore()
const retrying = ref(false)
const redirect = route.query.redirect
const target =
  typeof redirect === 'string' &&
  /^\/(?!\/)/.test(redirect) &&
  !router.resolve(redirect).meta.public
    ? redirect
    : '/overview'

async function retry() {
  if (retrying.value) return
  retrying.value = true
  try {
    await router.replace(target)
  } finally {
    retrying.value = false
  }
}

function login() {
  store.clear()
  void router.replace({ path: '/login', query: { redirect: target } })
}
</script>

<template>
  <main>
    <el-result
      icon="warning"
      title="暂时无法验证登录状态"
      sub-title="请检查网络或后台服务，恢复后点击重试。"
    >
      <template #extra>
        <el-button :disabled="retrying" @click="login">重新登录</el-button>
        <el-button type="primary" :loading="retrying" @click="retry">重试</el-button>
      </template>
    </el-result>
  </main>
</template>

<style scoped>
main {
  min-height: 100vh;
  display: grid;
  place-items: center;
}
</style>
