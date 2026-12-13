/**
 * 路由与守卫（技术方案 §6.1）
 *
 * 意见反馈的路由与菜单本期就注册好，页面是占位实现（§6.4），
 * 后续接附录 A 时只换视图内部，不动路由、菜单、守卫、面包屑。
 */
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useAdminStore } from '@/stores/admin'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { public: true, title: '登录' },
  },
  {
    path: '/',
    component: () => import('@/layout/AppLayout.vue'),
    redirect: '/overview',
    children: [
      {
        path: 'overview',
        name: 'overview',
        component: () => import('@/views/OverviewView.vue'),
        meta: { title: '数据概览', menu: true, icon: 'Odometer', hint: '查看近 7 日趋势' },
      },
      {
        path: 'users',
        name: 'users',
        component: () => import('@/views/UsersView.vue'),
        meta: { title: '用户', menu: true, icon: 'User', hint: '查询用户' },
      },
      {
        path: 'users/:openId',
        name: 'user-detail',
        component: () => import('@/views/UserDetailView.vue'),
        meta: { title: '用户详情' },
      },
      {
        path: 'rooms',
        name: 'rooms',
        component: () => import('@/views/RoomsView.vue'),
        meta: { title: '房间', menu: true, icon: 'Tickets', hint: '查看房间与流水' },
      },
      {
        path: 'rooms/:id',
        name: 'room-detail',
        component: () => import('@/views/RoomDetailView.vue'),
        meta: { title: '房间详情' },
      },
      {
        path: 'feedbacks',
        name: 'feedbacks',
        component: () => import('@/views/FeedbacksView.vue'),
        meta: { title: '意见反馈', menu: true, icon: 'ChatDotRound', hint: '意见反馈（暂未开放）' },
      },
      {
        path: 'mini-program-config',
        name: 'mini-program-config',
        component: () => import('@/views/MiniProgramConfigView.vue'),
        meta: { title: '小程序配置', menu: true, icon: 'Setting', hint: '设置默认房间模式' },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/overview' },
]

export const router = createRouter({ history: createWebHistory(), routes })

router.beforeEach(async (to) => {
  const store = useAdminStore()
  document.title = to.meta?.title ? `${String(to.meta.title)} · 后台管理` : '打牌记账 · 后台管理'

  if (to.meta?.public) {
    return store.isAuthed && to.name === 'login' ? { path: '/overview' } : true
  }
  if (!store.isAuthed) {
    return { path: '/login', query: to.fullPath === '/' ? {} : { redirect: to.fullPath } }
  }
  if (!store.profile) {
    try {
      await store.ensureProfile()
    } catch {
      return { path: '/login', query: { redirect: to.fullPath } }
    }
  }
  return true
})

/** 侧边菜单项：从路由表派生，避免菜单与路由两处维护 */
export const menuItems = routes
  .flatMap((route) => route.children ?? [])
  .filter((child) => child.meta?.menu)
  .map((child) => ({
    path: `/${String(child.path)}`,
    title: String(child.meta?.title ?? ''),
    hint: String(child.meta?.hint ?? child.meta?.title ?? ''),
    icon: String(child.meta?.icon ?? ''),
  }))
