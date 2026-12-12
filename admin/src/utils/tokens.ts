/**
 * 主题令牌读取
 *
 * CSS 里的颜色一律走 base.css 的 --shell-*，但 Canvas 类渲染器（ECharts）拿不到级联变量，
 * 只能在 JS 里把当前生效值取出来。取一次即可：主题切换时调用方会重建或 setOption。
 */

/** 读 <html> 上生效的 --shell-* / --el-* 变量，取不到时回退 */
export function readToken(name: string, fallback = 'transparent'): string {
  if (typeof window === 'undefined') return fallback
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value.length > 0 ? value : fallback
}

/** 一次取齐图表要用的调色板 */
export function readChartTokens() {
  return {
    line: readToken('--shell-chart-line', '#16181d'),
    accent: readToken('--shell-accent-strong', '#9fd421'),
    muted: readToken('--shell-muted', '#8f959b'),
    axis: readToken('--shell-border', '#e7e9e4'),
    split: readToken('--shell-border-soft', '#f0f1ed'),
    surface: readToken('--shell-card', '#ffffff'),
    ink: readToken('--shell-ink-2', '#3f4449'),
  }
}
