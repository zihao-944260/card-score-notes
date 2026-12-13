/**
 * 明暗主题状态（顶栏昼夜光带开关驱动，LeiBox · liquid-glass-theme-toggle）
 *
 * 约定：
 * - 视觉只认 CSS 变量——这里唯一动作是给 <html> 打/去 `dark` 类并同步 color-scheme，
 *   具体配色全部收敛在 styles/base.css 的 :root 与 html.dark 两个块里。
 * - `dark` 类是 Element Plus 官方的暗色开关（element-plus/theme-chalk/dark/css-vars.css），
 *   不自造第二套命名。
 * - 首选项：localStorage 记忆值 > 系统 prefers-color-scheme > 浅色；
 *   登录页不参与新规范，由 styles/base.css 的 .login 作用域锁回浅色。
 */
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

export type ThemeMode = 'light' | 'dark'

const THEME_KEY = 'admin_theme'

function readStoredMode(): ThemeMode | null {
  const saved = localStorage.getItem(THEME_KEY)
  return saved === 'light' || saved === 'dark' ? saved : null
}

function preferredMode(): ThemeMode {
  return (
    readStoredMode() ??
    (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  )
}

function applyMode(mode: ThemeMode): void {
  const root = document.documentElement
  root.classList.toggle('dark', mode === 'dark')
  // 原生控件（滚动条、日期选择器、表单）跟着一起换底，避免暗色页面里露出浅色滚动条
  root.style.colorScheme = mode
  root.dataset.theme = mode
}

export const useThemeStore = defineStore('theme', () => {
  const mode = ref<ThemeMode>(preferredMode())
  const isDark = computed(() => mode.value === 'dark')

  applyMode(mode.value)

  // sync：光带引擎在 view transition 回调里提交主题，DOM 必须同帧改掉，
  // 否则扫完才有颜色（对应 React 原版的 flushSync）
  watch(
    mode,
    (next) => {
      applyMode(next)
      localStorage.setItem(THEME_KEY, next)
    },
    { flush: 'sync' },
  )

  /** 顶栏开关直接给模式 */
  function setMode(next: ThemeMode): void {
    mode.value = next
  }

  /** 布尔入口：checked/isDark 这类开关回调 */
  function setDark(dark: boolean): void {
    mode.value = dark ? 'dark' : 'light'
  }

  function toggle(): void {
    setDark(!isDark.value)
  }

  return { mode, isDark, setMode, setDark, toggle }
})
