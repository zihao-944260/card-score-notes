import { computed } from 'vue'
import { useThemeVars } from '@/composables/useThemeVars'
import { useSafeInset } from '@/composables/useSafeInset'

/** 自定义导航栏占 44px，状态栏高度和主题随页面实例读取。 */
export function useNavbarPageStyle() {
  const { vars } = useThemeVars()
  const { topInset } = useSafeInset()
  return computed(() => `${vars.value}; padding-top: calc(${topInset.value} + 44px);`)
}
