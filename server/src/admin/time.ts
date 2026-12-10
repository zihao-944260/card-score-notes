/**
 * 北京时间日界换算（技术方案 §5.8）
 *
 * 容器（MySQL / Node）全部跑 UTC，任何"今日 / 近 7 日"都必须先把北京时间的日界
 * 换算成 UTC 时刻再进 where，不能让 CURDATE() 或 setHours(0,0,0,0) 决定日界。
 */

export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** daysAgo=0 → 北京时间今日 00:00 对应的 UTC 时刻；daysAgo=6 → 近 7 日的起点 */
export function beijingDayStartUtc(daysAgo = 0, now = Date.now()): Date {
  const shifted = new Date(now + BEIJING_OFFSET_MS)
  const midnightUtcAsIfBeijing = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
  )
  return new Date(midnightUtcAsIfBeijing - BEIJING_OFFSET_MS - daysAgo * DAY_MS)
}

/** 某个 UTC 时刻落在北京时间的哪一天（YYYY-MM-DD），用于趋势分桶 */
export function beijingDateLabel(date: Date): string {
  const shifted = new Date(date.getTime() + BEIJING_OFFSET_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}

const DATE_LABEL_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** 'YYYY-MM-DD'（北京日历日）→ 该日 00:00 的 UTC 时刻；非法返回 null */
export function beijingDateStartUtc(label: string): Date | null {
  const matched = DATE_LABEL_RE.exec(label.trim())
  if (!matched) return null
  const [, y, m, d] = matched
  const utc = Date.UTC(Number(y), Number(m) - 1, Number(d)) - BEIJING_OFFSET_MS
  const date = new Date(utc)
  // 拦掉 2026-02-31 这类溢出日期
  if (beijingDateLabel(date) !== label.trim()) return null
  return date
}

/** 'YYYY-MM-DD'（北京日历日）→ 次日 00:00 的 UTC 时刻，作为右开界 */
export function beijingDateEndUtc(label: string): Date | null {
  const start = beijingDateStartUtc(label)
  return start ? new Date(start.getTime() + DAY_MS) : null
}
