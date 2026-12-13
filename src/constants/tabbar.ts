/**
 * 底部导航项 —— BaseTabBar 自绘胶囊的唯一数据源。
 * 必须与 src/pages.json 的 tabBar.list 一一对应。
 */
export const TABBAR_ITEMS = [
  {
    key: 'home',
    text: '首页',
    url: '/pages/home/index',
  },
  {
    key: 'stats',
    text: '战绩',
    url: '/pages/stats/index',
  },
  {
    key: 'mine',
    text: '我的',
    url: '/pages/mine/index',
  },
] as const

export type TabBarKey = (typeof TABBAR_ITEMS)[number]['key']

export const TABBAR_SLOT_WIDTH = 100 / TABBAR_ITEMS.length

export function tabIndexOf(key: TabBarKey): number {
  const i = TABBAR_ITEMS.findIndex((item) => item.key === key)
  return i < 0 ? 0 : i
}
