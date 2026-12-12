/**
 * 展示格式化（技术方案 §6.3：金额与时间格式集中一处，页面不各写各的）
 *
 * 口径与服务端一致：整数「分」是存储单位，小程序侧按积分展示，
 * 所以积分列直接显示 amountCent，不再除 100；需要金额时才用 formatMoney。
 */

export const DASH = '—'

/** 积分：整数分直接展示，正数带 + 号，与小程序侧 formatScore 同形 */
export function formatPoints(cent: number | null | undefined): string {
  if (cent === null || cent === undefined) return DASH
  if (cent === 0) return '0'
  return `${cent > 0 ? '+' : ''}${cent}`
}

/** 无符号积分（金额列，如底注） */
export function formatPlainPoints(cent: number | null | undefined): string {
  if (cent === null || cent === undefined) return DASH
  return String(cent)
}

/** 分 → ¥ 元（两位小数，末尾 0 省略） */
export function formatMoney(cent: number | null | undefined): string {
  if (cent === null || cent === undefined) return DASH
  const sign = cent < 0 ? '-' : ''
  const abs = Math.abs(cent)
  const yuan = Math.trunc(abs / 100)
  const rest = abs % 100
  return `${sign}¥${rest === 0 ? String(yuan) : `${yuan}.${String(rest).padStart(2, '0')}`}`
}

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO（UTC）→ 本地时区 YYYY-MM-DD HH:mm（§6.3） */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return DASH
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`
}

/** 只要日期部分 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return DASH
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return DASH
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 相对时间，用于"最近活跃"这类要看新旧的列 */
export function formatAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return DASH
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return DASH
  const diff = Math.max(0, now - time)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days} 天前`
  return formatDate(iso)
}

/** 长 ID 截断展示：a1b2c3d4…9f0e */
export function shortenId(value: string, head = 8): string {
  if (value.length <= head + 6) return value
  return `${value.slice(0, head)}…${value.slice(-4)}`
}
