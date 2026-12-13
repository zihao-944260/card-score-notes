<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { adminApi } from '@/api/admin'
import GlassDialog from '@/components/GlassDialog.vue'
import PageContainer from '@/components/PageContainer.vue'
import type { MiniProgramConfig } from '@/types/admin-api'
import { formatDateTime } from '@/utils/format'

const config = ref<MiniProgramConfig>()
const loading = ref(false)
const saving = ref(false)
const confirming = ref(false)
const targetEnabled = ref(false)
const action = computed(() => (targetEnabled.value ? '开启' : '关闭'))

function confirmChange(enabled: boolean | string | number) {
  if (typeof enabled !== 'boolean' || saving.value) return
  targetEnabled.value = enabled
  confirming.value = true
}

async function load() {
  loading.value = true
  try {
    config.value = await adminApi.miniProgramConfig()
  } catch {
    config.value = undefined
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!config.value || saving.value) return
  saving.value = true
  try {
    config.value = await adminApi.saveMiniProgramConfig(targetEnabled.value)
    ElMessage.success('配置已保存')
  } catch {
    // 请求层已提示。响应丢失时重新确认服务端的实际配置。
    await load()
  } finally {
    saving.value = false
    confirming.value = false
  }
}

onMounted(load)
</script>

<template>
  <PageContainer
    title="小程序配置"
    description="管理所有用户启动小程序时的默认房间模式。已有房间继续沿用原模式。"
    :loading="loading"
  >
    <template #actions>
      <el-button :disabled="saving || loading" @click="load">
        <el-icon><Refresh /></el-icon>&nbsp;刷新
      </el-button>
    </template>
    <section v-if="config" aria-labelledby="mode-title">
      <div class="mode-row">
        <div class="mode-icon">
          <el-icon :size="24"><Connection /></el-icon>
        </div>
        <div class="mode-info">
          <h2 id="mode-title">局域网模式</h2>
          <p>开启后，玩家需连接同一 Wi-Fi，由房主设备同步记账。关闭后，优先使用服务端。</p>
        </div>
        <el-switch
          :model-value="config.lanModeEnabled"
          :loading="saving"
          :disabled="loading || saving"
          aria-label="局域网模式"
          size="large"
          inline-prompt
          active-text="开启"
          inactive-text="关闭"
          :width="78"
          @change="confirmChange"
        />
      </div>
      <div class="mode-status">
        <strong>当前默认模式</strong>
        <el-tag :type="config.lanModeEnabled ? 'success' : 'info'" round>
          {{ config.lanModeEnabled ? '局域网' : '服务端' }}
        </el-tag>
        <span v-if="config.updatedAt"
          >{{ config.updatedBy }} 于 {{ formatDateTime(config.updatedAt) }} 更新</span
        >
        <span v-else>沿用服务器初始配置</span>
      </div>
      <p class="hint">
        已打开的小程序需重新启动才能读取新配置。服务不可用时，小程序仍会自动使用局域网。
      </p>
    </section>
    <el-empty v-else-if="!loading" description="未能读取配置，请点击刷新重试" />
    <div v-else class="placeholder" />
  </PageContainer>
  <GlassDialog v-model="confirming" :title="action + '局域网模式？'">
    用户下次启动小程序时，将默认使用{{
      targetEnabled ? '局域网' : '服务端'
    }}模式。正在进行的房间不受影响。
    <template #footer>
      <GlassButton :disabled="saving" @click="confirming = false">取消</GlassButton>
      <GlassButton type="primary" :loading="saving" @click="save">确认{{ action }}</GlassButton>
    </template>
  </GlassDialog>
</template>

<style scoped>
.mode-row,
.mode-status,
.mode-icon {
  display: flex;
  align-items: center;
}
.mode-row {
  gap: 16px;
  flex-wrap: wrap;
  padding: 4px 4px 22px;
}
.mode-icon {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  background: var(--shell-accent-soft);
  color: var(--shell-ink);
  justify-content: center;
}
.mode-info {
  flex: 1 1 260px;
}
h2 {
  font-size: 17px;
  margin: 0 0 6px;
  color: var(--shell-ink);
}
p,
.mode-status {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--shell-nav-text);
}
.mode-status {
  flex-wrap: wrap;
  gap: 12px;
  background: var(--shell-fill-soft);
  padding: 14px 16px;
  border-radius: 12px;
}
.mode-status strong {
  color: var(--shell-ink);
}
.mode-status > span:last-child {
  margin-left: auto;
}
.hint {
  margin: 16px 4px 0;
}
.placeholder {
  min-height: 160px;
}
.el-switch {
  --el-switch-on-color: var(--shell-success);
  --el-switch-off-color: var(--shell-nav-text);
}
</style>
