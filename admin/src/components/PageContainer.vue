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
  padding: 20px 24px 32px;
}

.page-container__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.page-container__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.page-container__desc {
  margin: 4px 0 0;
  color: var(--admin-muted);
  font-size: 13px;
}

.page-container__note {
  margin-bottom: 12px;
}

.page-container__body {
  border-radius: 8px;
}

.page-container__card-body {
  padding: 16px;
}
</style>
