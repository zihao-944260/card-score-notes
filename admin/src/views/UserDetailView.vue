<script setup lang="ts">
/**
 * 用户详情（技术方案 §6.4）
 * 上半：资料 + 统计；主体：功能二的房间记录表（复用 AdminTable，不再改组件）。
 */
import FeedbackList from '@/components/FeedbackList.vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import PageContainer from '@/components/PageContainer.vue'
import AdminTable from '@/components/AdminTable/index.vue'
import type { TableColumn } from '@/components/AdminTable/types'
import { adminApi } from '@/api/admin'
import { MEMBER_ROLE_TAG } from '@/utils/dict'
import { DASH, formatDateTime } from '@/utils/format'
import type { AdminUserDetail, AdminUserRoomRow } from '@/types/admin-api'

const route = useRoute()
const router = useRouter()
const openId = computed(() => String(route.params.openId ?? ''))

const detail = ref<AdminUserDetail | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const tab = ref<'rooms' | 'feedbacks'>('rooms')

async function load() {
  loading.value = true
  error.value = null
  try {
    detail.value = await adminApi.userDetail(openId.value, { silent: true })
  } catch (err) {
    error.value = err instanceof Error ? err.message : '用户加载失败'
  } finally {
    loading.value = false
  }
}

void load()

const columns = computed<TableColumn<AdminUserRoomRow>[]>(() => [
  { prop: 'code', label: '房号', width: 90, link: true },
  { prop: 'title', label: '标题', minWidth: 150 },
  { prop: 'role', label: '角色', width: 90, tagMap: MEMBER_ROLE_TAG },
  { prop: 'joinedAt', label: '进房时间', width: 160 },
  { prop: 'netCent', label: '本房净额', width: 110, align: 'right' },
  { prop: 'settledAt', label: '结算时间', width: 160 },
  { prop: 'leftAt', label: '离开时间', width: 160 },
  { prop: 'memberCount', label: '成员', width: 80, align: 'right' },
  { prop: 'claimCount', label: '流水', width: 80, align: 'right' },
])

const fetcher = (query: Record<string, unknown>, signal: AbortSignal) =>
  adminApi.userRooms(
    openId.value,
    {
      page: Number(query.page ?? 1),
      pageSize: Number(query.pageSize ?? 20),
      status: (query.status || 'all') as 'active' | 'archived' | 'all',
    },
    { signal, silent: true },
  )

const netTone = computed(() => {
  const value = detail.value?.stats.totalNetCent
  if (!value) return ''
  return value > 0 ? 'pos' : 'neg'
})

async function copyOpenId() {
  try {
    await navigator.clipboard.writeText(openId.value)
    ElMessage.success('openId 已复制')
  } catch {
    ElMessage.warning('浏览器未授权剪贴板')
  }
}

function openRoom(row: AdminUserRoomRow) {
  void router.push(`/rooms/${row.roomId}`)
}
</script>

<template>
  <PageContainer
    :title="detail?.nickName || '用户详情'"
    :description="`openId ${openId}`"
    :loading="loading"
    note="「本房净额」取该房间结算快照中本人那条 netCent；未结算的房间没有净额，显示「—」而不是 0。累计净额只统计最近 200 间房（JSON 列无索引，超出部分不计）。"
  >
    <template #actions>
      <GlassButton
        v-if="detail"
        @click="router.push({ path: '/items', query: { keyword: openId } })"
        >道具卡管理</GlassButton
      >
      <GlassButton @click="router.push('/users')">返回列表</GlassButton>
      <GlassButton type="primary" plain @click="copyOpenId">复制 openId</GlassButton>
    </template>

    <el-alert v-if="error" type="error" :closable="false" show-icon>
      <template #title>{{ error }}</template>
      <template #default
        ><GlassButton size="small" type="primary" plain @click="load">重试</GlassButton></template
      >
    </el-alert>

    <template v-else-if="detail">
      <div class="profile">
        <el-avatar :size="52" :src="detail.avatarUrl ?? undefined">
          {{ (detail.nickName || '?').slice(0, 1) }}
        </el-avatar>
        <div>
          <p class="profile__name">
            {{ detail.nickName || DASH }}
            <el-tag v-if="detail.suspicious" type="warning" size="small">疑似测试号</el-tag>
          </p>
          <p class="profile__meta mono">
            {{ detail.openId }} · 首次出现 {{ formatDateTime(detail.firstSeenAt) }} · 最近活跃
            {{ formatDateTime(detail.lastSeenAt) }}
          </p>
        </div>
      </div>

      <div class="stats">
        <div class="stat">
          <span>参与房间</span><b>{{ detail.stats.joinedRoomCount }}</b>
        </div>
        <div class="stat">
          <span>作为房主</span><b>{{ detail.stats.ownedRoomCount }}</b>
        </div>
        <div class="stat">
          <span>进行中</span><b>{{ detail.stats.activeRoomCount }}</b>
        </div>
        <div class="stat">
          <span>已结算</span><b>{{ detail.stats.settledRoomCount }}</b>
        </div>
        <div class="stat">
          <span>记出的流水</span><b>{{ detail.stats.claimCount }}</b>
        </div>
        <div class="stat">
          <span>累计净额{{ detail.stats.netCentTruncated ? '（近 200 间）' : '' }}</span>
          <b :class="netTone">{{ detail.stats.totalNetCent }}</b>
        </div>
        <div class="stat" title="仅统计完整观看并成功领取播报卡的次数">
          <span>激励广告完播次数</span><b>{{ detail.rewardedAdCount }}</b>
        </div>
      </div>

      <el-tabs v-model="tab" class="tabs">
        <el-tab-pane label="房间记录" name="rooms">
          <AdminTable
            :columns="columns"
            :fetcher="fetcher"
            row-key="roomId"
            empty-text="该用户没有房间记录"
            @row-click="openRoom"
          />
        </el-tab-pane>
        <el-tab-pane label="意见反馈" name="feedbacks">
          <FeedbackList v-if="tab === 'feedbacks'" :key="openId" :open-id="openId" />
        </el-tab-pane>
      </el-tabs>
    </template>
  </PageContainer>
</template>

<style scoped>
.profile {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--shell-border-soft);
}

.profile__name {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.profile__meta {
  margin: 4px 0 0;
  color: var(--shell-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 10px;
  margin: 14px 0 4px;
}

.stat {
  padding: 12px 14px;
  background: var(--shell-fill-soft);
  border-radius: 12px;
}

.stat span {
  display: block;
  color: var(--shell-muted);
  font-size: 12px;
}

.stat b {
  font-size: 18px;
  font-variant-numeric: tabular-nums;
}

.tabs {
  margin-top: 8px;
}
</style>
