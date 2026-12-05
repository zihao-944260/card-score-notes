/**
 * 金额格式化：cent → 展示字符串
 * 全程整数分，展示才 /100
 */

/** 分 → 元（带两位小数） */
export function formatCent(cent: number): string {
  const yuan = Math.trunc(cent / 100)
  const remainder = cent % 100
  if (remainder === 0) return String(yuan)
  return `${yuan}.${String(remainder).padStart(2, '0')}`
}

/** 分 → 带符号展示（正 +、负 -、零 0） */
export function formatNetCent(cent: number): string {
  if (cent === 0) return '0'
  const sign = cent > 0 ? '+' : '-'
  return `${sign}${formatCent(Math.abs(cent))}`
}

/** Raw score in cents/points, matching the design prototype's 「单位 分」 labels. */
export function formatScore(cent: number): string {
  if (cent === 0) return '0'
  return `${cent > 0 ? '+' : ''}${cent}`
}

/** 分 → 带 ¥ 前缀 */
export function formatMoney(cent: number): string {
  return `¥${formatCent(cent)}`
}

/** 分 → 带符号 + ¥ */
export function formatSignedMoney(cent: number): string {
  if (cent === 0) return '¥0'
  const sign = cent > 0 ? '+' : '-'
  return `${sign}¥${formatCent(Math.abs(cent))}`
}

/** 时间戳 → MM-DD HH:mm */
export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}
