/**
 * useSafeInset —— 安全区 / 状态栏留白（刘海屏适配）
 *
 * 全部页面 navigationStyle: custom，内容从物理顶部落下；Skyline 下 CSS env(safe-area-inset-*)
 * 支持不可靠，统一用 JS 取的 statusBarHeight / safeArea 计算像素值，写进页面根 :style。
 */
import { computed, ref } from 'vue'

export function useSafeInset() {
  const info = uni.getSystemInfoSync()

  /** 状态栏高度（刘海屏顶部安全区），px */
  const statusBar = ref(info.statusBarHeight || 0)

  /** 底部 Home 指示条安全区，px（无则 0） */
  const safeBottom = ref(
    info.safeArea && info.screenHeight ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0,
  )

  /** 页面根顶部留白（= 状态栏高度） */
  const topInset = computed(() => `${statusBar.value}px`)
  /** 页面根底部留白（= Home 指示条） */
  const bottomInset = computed(() => `${safeBottom.value}px`)

  return { statusBar, safeBottom, topInset, bottomInset }
}
