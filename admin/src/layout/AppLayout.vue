<script setup lang="ts">
/**
 * 后台骨架布局（技术方案 §6.1）：左侧固定菜单 + 顶栏面包屑与管理员下拉
 * 菜单项由路由表派生（router/index.ts 的 menuItems），不在这里二次维护。
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { menuItems } from '@/router'
import { useAdminStore } from '@/stores/admin'
import ChangePasswordDialog from '@/components/ChangePasswordDialog.vue'
import { formatDateTime } from '@/utils/format'

const route = useRoute()
const router = useRouter()
const store = useAdminStore()

const passwordDialog = ref(false)
const collapsed = ref(false)

const activeMenu = computed(() => {
  const path = route.path
  const hit = menuItems.find((item) => path === item.path || path.startsWith(`${item.path}/`))
  return hit?.path ?? path
})

const crumbs = computed(() => {
  const current = route.matched.filter((item) => item.meta?.title)
  const parent = menuItems.find((item) => item.path === activeMenu.value)
  return [
    ...(parent && current[0]?.path !== parent.path
      ? [{ title: parent.title, path: parent.path }]
      : []),
    ...current.map((item) => ({ title: String(item.meta.title), path: item.path })),
  ]
})

const lastLogin = computed(() =>
  store.profile?.lastLoginAt ? `上次登录 ${formatDateTime(store.profile.lastLoginAt)}` : '首次登录',
)

async function logout() {
  const confirmed = await ElMessageBox.confirm('确认退出登录？', '退出', {
    type: 'warning',
  }).catch(() => null)
  if (!confirmed) return
  await store.logout()
  void router.replace('/login')
}
</script>

<template>
  <el-container class="layout">
    <el-aside
      :width="collapsed ? '72px' : '224px'"
      class="layout__aside"
      :class="{ 'layout__aside--collapsed': collapsed }"
    >
      <div class="layout__brand">
        <span class="layout__logo">🀄</span>
        <span v-if="!collapsed" class="layout__brand-name">打牌记账后台</span>
      </div>
      <el-menu
        :default-active="activeMenu"
        :collapse="collapsed"
        :collapse-transition="false"
        router
        class="layout__menu"
      >
        <el-menu-item v-for="item in menuItems" :key="item.path" :index="item.path">
          <el-icon><component :is="item.icon || 'Menu'" /></el-icon>
          <span>{{ item.title }}</span>
        </el-menu-item>
      </el-menu>
      <div v-if="!collapsed" class="layout__foot">
        <span class="layout__dot" />
        <div class="layout__foot-text">
          <p>数据只读 · 不改业务表</p>
          <span>{{ lastLogin }}</span>
        </div>
      </div>
    </el-aside>

    <el-container>
      <el-header class="layout__header" height="56px">
        <div class="layout__navigation">
          <el-button
            class="layout__collapse"
            text
            :aria-label="collapsed ? '展开侧边栏' : '收起侧边栏'"
            :title="collapsed ? '展开侧边栏' : '收起侧边栏'"
            @click="collapsed = !collapsed"
          >
            <el-icon><Expand v-if="collapsed" /><Fold v-else /></el-icon>
          </el-button>
          <el-breadcrumb separator="/">
            <el-breadcrumb-item
              v-for="(crumb, index) in crumbs"
              :key="crumb.path"
              :to="index < crumbs.length - 1 ? crumb.path : undefined"
            >
              {{ crumb.title }}
            </el-breadcrumb-item>
          </el-breadcrumb>
        </div>

        <el-dropdown trigger="click">
          <span class="layout__account">
            <span class="layout__avatar">
              {{ (store.profile?.displayName ?? store.profile?.username ?? '管').slice(0, 1) }}
            </span>
            <span class="layout__account-name">
              {{ store.profile?.displayName ?? store.profile?.username ?? '管理员' }}
            </span>
            <el-icon><ArrowDown /></el-icon>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item divided @click="passwordDialog = true"> 修改密码 </el-dropdown-item>
              <el-dropdown-item @click="logout">退出登录</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </el-header>

      <el-main class="layout__main">
        <router-view v-slot="{ Component }">
          <component :is="Component" :key="route.fullPath" />
        </router-view>
      </el-main>
    </el-container>

    <ChangePasswordDialog v-model="passwordDialog" />
  </el-container>
</template>

<style scoped>
.layout {
  height: 100%;
}

.layout__aside {
  display: flex;
  flex-direction: column;
  padding: 20px 12px 16px;
  background: transparent;
  border-right: none;
  transition: width 0.2s ease;
}

.layout__aside--collapsed .layout__brand {
  justify-content: center;
  padding-inline: 0;
}
.layout__aside--collapsed {
  padding-right: 4px;
  padding-left: 4px;
}
.layout__aside--collapsed .layout__menu :deep(.el-menu-item) {
  justify-content: center;
}

.layout__brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px 22px;
}

.layout__logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: var(--shell-ink);
  font-size: 16px;
}

.layout__brand-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--shell-ink);
  letter-spacing: -0.2px;
}

.layout__menu {
  flex: 1;
  border-right: none;
  background: transparent;
}

.layout__menu :deep(.el-menu-item) {
  height: 42px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: #5c6167;
  font-weight: 500;
}

.layout__menu :deep(.el-menu-item:hover) {
  background: rgba(22, 24, 29, 0.05);
  color: var(--shell-ink);
}

.layout__menu :deep(.el-menu-item.is-active) {
  background: var(--shell-ink);
  color: #fff;
  font-weight: 600;
}

.layout__foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 4px 0;
  padding: 12px 14px;
  background: #ecede9;
  border-radius: 14px;
}

.layout__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #34c759;
  box-shadow: 0 0 0 3px rgba(52, 199, 89, 0.18);
}

.layout__foot-text p {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--shell-ink-2);
}

.layout__foot-text span {
  font-size: 11px;
  color: var(--shell-muted);
}

.layout__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 28px;
  background: transparent;
  border-bottom: none;
}

.layout__navigation {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.layout__collapse {
  flex: none;
  font-size: 18px;
}
.layout__account-name {
  white-space: nowrap;
}

.layout__header :deep(.el-breadcrumb__inner),
.layout__header :deep(.el-breadcrumb__separator) {
  color: var(--shell-muted);
  font-weight: 400;
}

.layout__header :deep(.el-breadcrumb__item:last-child .el-breadcrumb__inner) {
  color: var(--shell-ink);
  font-weight: 600;
}

.layout__account {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 13px;
  color: var(--shell-ink-2);
  outline: none;
}

.layout__avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: #e3e5e0;
  color: var(--shell-ink-2);
  font-size: 13px;
  font-weight: 600;
}

.layout__main {
  padding: 0;
  overflow: auto;
}
</style>
