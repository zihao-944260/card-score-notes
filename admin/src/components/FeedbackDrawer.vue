<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { adminApi } from '@/api/admin'
import { getImageBlob } from '@/api/http'
import type { FeedbackDetail, FeedbackRow, FeedbackStatus } from '@/types/admin-api'
import { FEEDBACK_STATUS_TAG, mailStatus } from '@/utils/dict'
import { formatDateTime } from '@/utils/format'

const props = defineProps<{ row: FeedbackRow }>()
const emit = defineEmits<{ closed: []; saved: [] }>()
const visible = ref(true)
const detail = ref<FeedbackDetail>()
const error = ref('')
const status = ref<FeedbackStatus>('new')
const note = ref('')
const saving = ref(false)
const images = ref<string[]>([])
const preview = computed(() => images.value.filter(Boolean))
const controller = new AbortController()
const { signal } = controller

async function loadImage(path: string, index: number) {
  try {
    const blob = await getImageBlob(path, signal)
    if (!signal.aborted) images.value[index] = URL.createObjectURL(blob)
  } catch {
    if (!signal.aborted) images.value[index] = ''
  }
}
async function load() {
  error.value = ''
  try {
    const data = await adminApi.feedback(props.row.id, { signal, silent: true })
    if (signal.aborted) return
    detail.value = data
    status.value = data.status
    note.value = data.adminNote || ''
    data.imageUrls.forEach((path, index) => void loadImage(path, index))
  } catch (err) {
    if (!signal.aborted) error.value = err instanceof Error ? err.message : '加载失败'
  }
}
void load()
onBeforeUnmount(() => {
  controller.abort()
  preview.value.forEach((url) => URL.revokeObjectURL(url))
})

async function save() {
  if (!detail.value || saving.value) return
  saving.value = true
  try {
    await adminApi.saveFeedback(detail.value.id, status.value, note.value, detail.value.handledAt)
    ElMessage.success('已保存处理记录')
    emit('saved')
    visible.value = false
  } catch {
    // 请求层已提示，保留当前草稿。
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-drawer
    v-model="visible"
    title="反馈详情"
    size="min(560px, 100vw)"
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    @closed="emit('closed')"
  >
    <el-result v-if="error" icon="warning" :title="error">
      <template #extra><el-button @click="load">重新加载</el-button></template>
    </el-result>
    <el-skeleton v-else-if="!detail" animated />
    <article v-else>
      <div class="meta">
        <el-tag size="small">{{ detail.category || '未分类' }}</el-tag>
        <span>{{ formatDateTime(detail.createdAt) }}</span>
        <span
          >邮件{{ mailStatus(detail) }}
          {{ detail.notifiedAt ? formatDateTime(detail.notifiedAt) : '' }}</span
        >
      </div>
      <h3>{{ detail.title || '无标题' }}</h3>
      <div class="meta">
        {{ row.nickName || '（无昵称）' }} <span class="mono">{{ detail.openId }}</span>
      </div>
      <p>{{ detail.content }}</p>
      <p v-for="img in detail.hostedImages" :key="img.position">
        <a :href="img.url" target="_blank" rel="noopener noreferrer"
          >查看图片 {{ img.position + 1 }}</a
        >
        <span v-if="img.password">
          · 访问密码 <code style="user-select: all">{{ img.password }}</code></span
        >
      </p>
      <div v-if="detail.imageUrls.length" class="pictures">
        <template v-for="(path, index) in detail.imageUrls" :key="path">
          <el-image
            v-if="images[index]"
            :src="images[index]"
            fit="cover"
            :preview-src-list="preview"
            :initial-index="preview.indexOf(images[index])"
            preview-teleported
          />
          <button v-else-if="images[index] === ''" type="button" @click="loadImage(path, index)">
            重新加载图片
          </button>
          <el-skeleton-item v-else variant="image" />
        </template>
      </div>
      <el-divider />
      <el-form label-position="top" :disabled="saving">
        <el-form-item label="处理状态">
          <el-radio-group v-model="status">
            <el-radio-button v-for="(item, key) in FEEDBACK_STATUS_TAG" :key="key" :value="key">{{
              item.text
            }}</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="内部备注">
          <el-input
            v-model="note"
            type="textarea"
            :rows="5"
            maxlength="2000"
            show-word-limit
            placeholder="记录处理过程或结果，仅后台可见"
          />
        </el-form-item>
      </el-form>
      <div v-if="detail.handledAt" class="meta">
        上次处理 {{ formatDateTime(detail.handledAt) }} · 管理员 {{ detail.handledBy }}
      </div>
    </article>
    <template #footer>
      <el-button :disabled="saving" @click="visible = false">关闭</el-button>
      <el-button type="primary" :loading="saving" :disabled="!detail" @click="save"
        >保存处理记录</el-button
      >
    </template>
  </el-drawer>
</template>

<style scoped>
article {
  overflow-wrap: anywhere;
}
h3 {
  margin: 16px 0 8px;
}
.meta,
.pictures {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.meta {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
p {
  white-space: pre-wrap;
  line-height: 1.75;
}
.pictures > * {
  width: min(28vw, 128px);
  height: min(28vw, 128px);
  border-radius: 10px;
}
.pictures button {
  cursor: pointer;
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
  border: 0;
}
</style>
