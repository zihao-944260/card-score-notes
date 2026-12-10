<script setup lang="ts">
/**
 * 登录页（技术方案 §6.4）
 * 失败原因直接展示服务端 message：7001 用户名或密码错误 / 7002 锁定 / 503 未配置密钥，
 * 这几种情况运营需要区分对待，不能统一糊成"登录失败"。
 */
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance } from 'element-plus'
import { ApiError } from '@/api/http'
import { useAdminStore } from '@/stores/admin'

const route = useRoute()
const router = useRouter()
const store = useAdminStore()

const formRef = ref<FormInstance>()
const submitting = ref(false)
const form = reactive({ username: '', password: '' })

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
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  background: linear-gradient(180deg, #f6f8fb, #eef1f6);
}

.login__panel {
  width: 380px;
  padding: 32px 28px 24px;
  background: #fff;
  border: 1px solid var(--admin-border);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.06);
}

.login__title {
  margin: 0;
  font-size: 20px;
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
