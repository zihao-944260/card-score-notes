/**
 * 全局唯一色值真源（浅色 v1，深色 token 已就绪随开）。
 * 色值来自 Decide §2.6 色板。
 */

export type ThemeName = 'light' | 'dark'
export type ThemeTokens = Record<string, string>

export const LIGHT: ThemeTokens = {
  primary: '#2b6de8',
  'primary-light': '#eaf1fe',
  'primary-text': '#2b6de8',
  danger: '#e8544b',
  'danger-light': '#fdeceb',
  agree: '#2bb673',
  'agree-light': '#e9f7f0',
  'text-1': '#1a1d24',
  'text-2': '#52586a',
  'text-3': '#8a8f99',
  'text-inverse': '#ffffff',
  border: '#ebedf2',
  'bg-page': '#f5f6f8',
  'bg-card': '#ffffff',
  'bg-sheet': '#ffffff',
  'bg-raised': '#ffffff',
  navbar: '#ffffff',
  tabbar: '#ffffff',
  fill: '#f2f3f5',
  'fill-light': '#f7f8fa',
  'fill-deep': '#e6e8ec',
  mask: 'rgba(0, 0, 0, 0.45)',
  'shadow-card': '0 4rpx 16rpx rgba(0, 0, 0, 0.04)',
  'shadow-popup': '0 -4rpx 24rpx rgba(0, 0, 0, 0.06)',
  'shadow-tabbar': '0 2rpx 6rpx rgba(26, 29, 36, 0.06), 0 12rpx 32rpx rgba(26, 29, 36, 0.2)',
  // ── playful 风格扩展（照 mockup）：accent + 渐变 + 柔阴影 ──
  'accent-blue': '#4d95ff',
  'accent-pink': '#ff7ea8',
  'accent-purple': '#9b7bff',
  'accent-green': '#2fd087',
  'accent-gold': '#ffb43e',
  'grad-hero': 'linear-gradient(135deg,#5b9dff 0%,#8fb8ff 55%,#c3ddff 100%)',
  'grad-blue': 'linear-gradient(135deg,#4d95ff,#9ec1ff)',
  'grad-pink': 'linear-gradient(135deg,#ff8fb1,#ffcade)',
  'grad-purple': 'linear-gradient(135deg,#a68bff,#d8ccff)',
  'grad-green': 'linear-gradient(135deg,#34d187,#8fe7b6)',
  'grad-gold': 'linear-gradient(135deg,#ffbf4d,#ffe3a6)',
  'page-grad': 'linear-gradient(180deg,#e9f1ff 0%,#f4f0ff 55%,#ffffff 100%)',
  'shadow-soft': '0 10rpx 30rpx rgba(43,109,232,0.14)',
}

export const DARK: ThemeTokens = {
  primary: '#5b93ff',
  'primary-light': '#1b2740',
  'primary-text': '#84b0ff',
  danger: '#ff6b62',
  'danger-light': '#3a2024',
  agree: '#3fcf8e',
  'agree-light': '#183328',
  'text-1': '#eceef2',
  'text-2': '#b9c0cd',
  'text-3': '#a9b3c2',
  'text-inverse': '#0f1216',
  border: '#333a45',
  'bg-page': '#16181d',
  'bg-card': '#202429',
  'bg-sheet': '#2a2f37',
  'bg-raised': '#343a44',
  navbar: '#1b1f25',
  tabbar: '#1e222a',
  fill: '#343a44',
  'fill-light': '#23272e',
  'fill-deep': '#3a414c',
  mask: 'rgba(0, 0, 0, 0.62)',
  'shadow-card': '0 4rpx 16rpx rgba(0, 0, 0, 0.35)',
  'shadow-popup': '0 -4rpx 24rpx rgba(0, 0, 0, 0.5)',
  'shadow-tabbar': '0 2rpx 6rpx rgba(0, 0, 0, 0.4), 0 12rpx 32rpx rgba(0, 0, 0, 0.55)',
  'accent-blue': '#5b93ff',
  'accent-pink': '#ff9dbf',
  'accent-purple': '#b39bff',
  'accent-green': '#3fcf8e',
  'accent-gold': '#ffbf5c',
  'grad-hero': 'linear-gradient(135deg,#27407a,#3a5ea8)',
  'grad-blue': 'linear-gradient(135deg,#2c4f9e,#4a72c8)',
  'grad-pink': 'linear-gradient(135deg,#8a3a55,#b05c7d)',
  'grad-purple': 'linear-gradient(135deg,#4a3a8a,#6d5ac8)',
  'grad-green': 'linear-gradient(135deg,#1c5a3f,#2f8a63)',
  'grad-gold': 'linear-gradient(135deg,#7a5a1c,#a87e2c)',
  'page-grad': 'linear-gradient(180deg,#16181d 0%,#1b1824 55%,#0f1014 100%)',
  'shadow-soft': '0 10rpx 30rpx rgba(0,0,0,0.4)',
}

export const PALETTE: Record<ThemeName, ThemeTokens> = { light: LIGHT, dark: DARK }

/** CSS 变量名：--d-<token> */
export function varName(token: string): string {
  return `--d-${token}`
}

/** 页面根节点 :style 用的变量声明串 */
export function varsStyle(name: ThemeName): string {
  const table = PALETTE[name]
  let out = ''
  for (const key of Object.keys(table)) out += `${varName(key)}:${table[key]};`
  return out
}
