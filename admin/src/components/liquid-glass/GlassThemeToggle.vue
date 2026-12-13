<script setup lang="ts">
/**
 * 昼夜光带切换（LeiBox · liquid-glass-theme-toggle，原版 Liquid Glass UI band engine，MIT）
 *
 * 从 LeiBox 的 React 包 glass-theme-toggle.tsx 移植成 Vue3 SFC：
 * - 动效本体不在这个文件里，全部由 ./liquid-glass 的引擎负责（点按钮 → 页面向按钮收拢 →
 *   彩色光带扫过 → 主题落定），这里只保留按钮、图标与宿主语义。
 * - 原版用 @hugeicons 的 Sun01/MoonStar，这里换成项目已全局注册的 Element Plus Sunny/Moon，
 *   避免为一个图标再引两个 npm 包。
 * - 原版 Tailwind 类改成 scoped CSS，取 base.css 的 --shell-* 令牌，跟着主题一起换。
 * - change 回调在引擎的 view transition 内提交主题；theme store 用 sync watch 同步改 <html>，
 *   对应 React 版里的 flushSync，否则光带扫完才换色。
 */
import { computed } from 'vue'
import { Moon, Sunny } from '@element-plus/icons-vue'
import { turnGlassTheme, warmThemeSweep } from './theme-turn'
import type { GlassTheme } from './theme-turn'

const props = withDefaults(defineProps<{ theme: GlassTheme; size?: number }>(), { size: 36 })

const emit = defineEmits<{ 'update:theme': [theme: GlassTheme] }>()

const dark = computed(() => props.theme === 'dark')

/** 点击：以按钮为原点起光带，扫完后回抛新模式（模板里没有 $currentTarget，从事件取） */
function activate(event: MouseEvent) {
  const next: GlassTheme = dark.value ? 'light' : 'dark'
  turnGlassTheme(next, event.currentTarget as HTMLElement, () => emit('update:theme', next))
}
</script>

<template>
  <button
    type="button"
    class="glass-theme-toggle"
    :style="{ '--gtt-size': `${props.size}px` }"
    data-theme-toggle
    :aria-pressed="dark"
    :aria-label="dark ? '切换到白天' : '切换到夜晚'"
    :title="dark ? '切换到白天' : '切换到夜晚'"
    @pointerenter="warmThemeSweep"
    @focus="warmThemeSweep"
    @click="activate"
  >
    <el-icon :size="Math.round(props.size * 0.5)">
      <Moon v-if="dark" />
      <Sunny v-else />
    </el-icon>
  </button>
</template>

<style scoped>
.glass-theme-toggle {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--gtt-size);
  height: var(--gtt-size);
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--shell-muted);
  cursor: pointer;
  transition:
    color 0.15s ease-out,
    background-color 0.15s ease-out,
    transform 0.15s ease-out;
}

.glass-theme-toggle:hover {
  background: var(--shell-hover);
  color: var(--shell-ink);
}

.glass-theme-toggle:active {
  transform: scale(0.96);
}

.glass-theme-toggle:focus-visible {
  outline: 2px solid var(--shell-ink);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .glass-theme-toggle {
    transition: none;
  }
}
</style>
