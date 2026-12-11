<script setup lang="ts">
/**
 * 登录页（技术方案 §6.4）
 * 失败原因直接展示服务端 message：7001 用户名或密码错误 / 7002 锁定 / 503 未配置密钥，
 * 这几种情况运营需要区分对待，不能统一糊成"登录失败"。
 *
 * 背景用参考实现 AsciiSharks（字符鲨鱼与鱼群海洋，纯 Canvas、内嵌字体、无远程资源），
 * 原样引用 ./components/AsciiSharks/AsciiSharks.vue，仅关掉输入组作为纯背景。
 */
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance } from 'element-plus'
import { ApiError } from '@/api/http'
import { useAdminStore } from '@/stores/admin'
import AsciiSharks from '@/components/AsciiSharks/AsciiSharks.vue'

const route = useRoute()
const router = useRouter()
const store = useAdminStore()

const formRef = ref<FormInstance>()
const submitting = ref(false)
const form = reactive({ username: '', password: '' })

// 海洋背景铺满整个登录页视口
const oceanHeight = ref(typeof window !== 'undefined' ? window.innerHeight : 880)
function syncOceanHeight() {
  oceanHeight.value = window.innerHeight
}
onMounted(() => window.addEventListener('resize', syncOceanHeight))
onBeforeUnmount(() => window.removeEventListener('resize', syncOceanHeight))

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    await store.login(form.username, form.password)
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/overview'
    void router.replace(redirect)
    ElMessage.success('登录成功')
  } catch (error) {
    ElMessage.error(error instanceof ApiError ? error.message : '登录失败，请检查服务是否可用')
    form.password = ''
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login">
    <div class="login__ocean">
      <AsciiSharks :options="{ theme: 'light', showComposer: false, height: oceanHeight }" />
    </div>

    <div class="login__panel">
      <h1 class="login__title">打牌记账 · 后台管理</h1>
      <p class="login__sub">查看用户、房间与流水数据（只读）</p>
      <el-form ref="formRef" :model="form" @submit.prevent="submit">
        <el-form-item
          prop="username"
          :rules="[{ required: true, message: '请输入用户名', trigger: 'blur' }]"
        >
          <el-input
            v-model="form.username"
            size="large"
            placeholder="用户名"
            autocomplete="username"
          />
        </el-form-item>
        <el-form-item
          prop="password"
          :rules="[{ required: true, message: '请输入密码', trigger: 'blur' }]"
        >
          <el-input
            v-model="form.password"
            size="large"
            type="password"
            placeholder="密码"
            show-password
            autocomplete="current-password"
          />
        </el-form-item>
        <el-button
          type="primary"
          size="large"
          class="login__submit"
          :loading="submitting"
          native-type="submit"
        >
          登录
        </el-button>
      </el-form>
      <p class="login__hint">
        站点在 nginx 层还有 Basic Auth；提示"后台未配置"说明服务端缺少 ADMIN_JWT_SECRET。
      </p>
    </div>
  </div>
</template>

<style scoped>
.login {
  position: relative;
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: #fff;
}

/* 海洋背景铺满整页，登录卡浮在其上 */
.login__ocean {
  position: absolute;
  inset: 0;
  z-index: 0;
}

.login__panel {
  position: relative;
  z-index: 1;
  width: 400px;
  max-width: calc(100% - 48px);
  padding: 32px 28px 24px;
  background: rgba(237, 238, 232, 0.72);
  border: 1px solid var(--admin-border);
  border-radius: 14px;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: 0 14px 44px rgba(19, 22, 18, 0.12);
}

.login__title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.5px;
}

.login__sub {
  margin: 6px 0 20px;
  color: var(--admin-muted);
  font-size: 13px;
}

.login__submit {
  width: 100%;
}

.login__hint {
  margin: 16px 0 0;
  color: var(--admin-muted);
  font-size: 12px;
  line-height: 1.6;
}
</style>
