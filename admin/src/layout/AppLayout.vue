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

const activeMenu = computed(() => {
  const path = route.path
  const hit = menuItems.find((item) => path === item.path || path.startsWith(`${item.path}/`))
  return hit?.path ?? path
})

const crumbs = computed(() =>
  route.matched
    .filter((item) => item.meta?.title)
    .map((item) => ({ title: String(item.meta.title), path: item.path })),
)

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
    <el-aside width="208px" class="layout__aside">
      <div class="layout__brand">
        <span class="layout__logo">🀄</span>
        <span>打牌记账后台</span>
      </div>
      <el-menu :default-active="activeMenu" router class="layout__menu">
        <el-menu-item v-for="item in menuItems" :key="item.path" :index="item.path">
          <el-icon><component :is="item.icon || 'Menu'" /></el-icon>
          <span>{{ item.title }}</span>
        </el-menu-item>
      </el-menu>
      <p class="layout__foot">数据只读 · 不改业务表</p>
    </el-aside>

    <el-container>
      <el-header class="layout__header" height="56px">
        <el-breadcrumb separator="/">
          <el-breadcrumb-item v-for="crumb in crumbs" :key="crumb.path" :to="crumb.path">
            {{ crumb.title }}
          </el-breadcrumb-item>
        </el-breadcrumb>

        <el-dropdown trigger="click">
          <span class="layout__account">
            {{ store.profile?.displayName ?? store.profile?.username ?? '管理员' }}
            <el-icon><ArrowDown /></el-icon>
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item disabled>{{ lastLogin }}</el-dropdown-item>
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
  background: #fff;
  border-right: 1px solid var(--admin-border);
}

.layout__brand {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 56px;
  padding: 0 16px;
  font-weight: 600;
  border-bottom: 1px solid var(--admin-border);
}

.layout__logo {
  font-size: 18px;
}

.layout__menu {
  flex: 1;
  border-right: none;
}

.layout__foot {
  margin: 0;
  padding: 12px 16px;
  color: var(--admin-muted);
  font-size: 12px;
  border-top: 1px solid var(--admin-border);
}

.layout__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: #fff;
  border-bottom: 1px solid var(--admin-border);
}

.layout__account {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  font-size: 13px;
}

.layout__main {
  padding: 0;
  overflow: auto;
}
</style>
