/**
 * 页面根节点注入主题 CSS 变量（§2.6）
 * 每个页面根 view 绑定 :style="vars"
 */
import { computed } from 'vue'
import { varsStyle, type ThemeName } from '@/styles/theme'

export function useThemeVars(name: ThemeName = 'light') {
  const vars = computed(() => varsStyle(name))
  return { vars }
}
