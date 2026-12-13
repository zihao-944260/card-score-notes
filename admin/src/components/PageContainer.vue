<script setup lang="ts">
/**
 * 页面外壳（技术方案 §6.1）：统一标题、口径说明、操作区与留白
 * note 用来放"数据口径"提示，§5.6 的已知偏差必须在页面上讲清楚，否则运营会误读。
 */
withDefaults(
  defineProps<{
    title: string
    description?: string
    note?: string
    loading?: boolean
  }>(),
  { description: '', note: '', loading: false },
)
</script>

<template>
  <div class="page-container">
    <header class="page-container__head">
      <div>
        <h1 class="page-container__title">{{ title }}</h1>
        <p v-if="description" class="page-container__desc">{{ description }}</p>
      </div>
      <div class="page-container__actions">
        <slot name="actions" />
      </div>
    </header>

    <el-alert v-if="note" type="info" :closable="false" show-icon class="page-container__note">
      <template #title>{{ note }}</template>
    </el-alert>

    <el-card class="page-container__body" shadow="never" body-class="page-container__card-body">
      <div v-loading="loading">
        <slot />
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.page-container {
  padding: 24px 28px 36px;
}

.page-container__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}

.page-container__head > div:first-child {
  min-width: 0;
}
.page-container__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  flex-wrap: wrap;
}
.page-container__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.page-container__actions :deep(.el-button) {
  white-space: nowrap;
}

.page-container__title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.3px;
  color: var(--shell-ink);
}

.page-container__desc {
  margin: 6px 0 0;
  color: var(--shell-muted);
  font-size: 13px;
}

.page-container__note {
  margin-bottom: 14px;
  border: none;
  border-radius: 12px;
  background: var(--shell-note-bg);
  color: var(--shell-ink-2);
}

.page-container__note :deep(.el-alert__title) {
  color: var(--shell-ink-2);
}

.page-container__body {
  border-radius: var(--shell-radius);
}

.page-container__card-body {
  padding: 20px;
}
</style>
