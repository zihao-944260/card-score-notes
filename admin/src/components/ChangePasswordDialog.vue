<script setup lang="ts">
/**
 * 改密弹窗（技术方案 §6.1 顶栏下拉）
 * 服务端改密会作废此前所有 token（§5.2 credentialsChangedAt），
 * 所以成功后必须清会话回登录页，不能让用户带着失效 token 继续在页面上撞 401。
 */
import { computed, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { adminApi } from '@/api/admin'
import { useAdminStore } from '@/stores/admin'
import GlassDialog from '@/components/GlassDialog.vue'

const visible = defineModel<boolean>({ required: true })

const router = useRouter()
const store = useAdminStore()
const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = reactive({ current: '', next: '', confirm: '' })

const rules = computed<FormRules>(() => ({
  current: [{ required: true, message: '请输入当前密码', trigger: 'blur' }],
  next: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { min: 10, max: 72, message: '长度 10–72 个字符（与服务端一致）', trigger: 'blur' },
  ],
  confirm: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule, value: string, callback: (err?: Error) => void) =>
        value === form.next ? callback() : callback(new Error('两次输入不一致')),
      trigger: 'blur',
    },
  ],
}))

watch(visible, (open) => {
  if (!open) {
    form.current = ''
    form.next = ''
    form.confirm = ''
    formRef.value?.clearValidate()
  }
})

async function submit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    await adminApi.changePassword(form.current, form.next, { silent: true })
    store.clear()
    ElMessage.success('密码已修改，请用新密码重新登录')
    visible.value = false
    void router.replace('/login')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '修改失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <GlassDialog v-model="visible" title="修改密码" width="600px">
    <el-form ref="formRef" :model="form" :rules="rules" label-width="96px" @submit.prevent="submit">
      <el-form-item label="当前密码" prop="current">
        <GlassInput
          v-model="form.current"
          type="password"
          show-password
          autocomplete="current-password"
        />
      </el-form-item>
      <el-form-item label="新密码" prop="next">
        <GlassInput v-model="form.next" type="password" show-password autocomplete="new-password" />
      </el-form-item>
      <el-form-item label="确认新密码" prop="confirm">
        <GlassInput
          v-model="form.confirm"
          type="password"
          show-password
          autocomplete="new-password"
        />
      </el-form-item>
    </el-form>
    <p class="tip">改密后当前账号的所有登录状态都会失效，需要重新登录。</p>
    <template #footer>
      <GlassButton @click="visible = false">取消</GlassButton>
      <GlassButton type="primary" :loading="submitting" @click="submit">确认修改</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.tip {
  margin: 0;
  color: var(--shell-muted);
  font-size: 12px;
  line-height: 1.6;
}
</style>
