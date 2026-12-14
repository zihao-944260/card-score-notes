/**
 * 结算 JSON 的防御式解析（技术方案 §5.6）
 *
 * `CardSettlement.balances` / `plan` 是 Json 列，历史数据里既可能是已解析数组，
 * 也可能是 JSON 字符串。战绩和后台共用解析，分别保留首条与累加口径。
 */

export interface BalanceEntry {
  openId: string
  netCent: number
}

export interface PlanEntry {
  from: string
  to: string
  amountCent: number
}

function asArray(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function numOf(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(n) ? n : 0
}

export function parseBalances(raw: unknown): BalanceEntry[] {
  return asArray(raw)
    .map((item) => {
      const row = (item ?? {}) as Record<string, unknown>
      const openId = typeof row.openId === 'string' ? row.openId : ''
      return openId ? { openId, netCent: numOf(row.netCent) } : null
    })
    .filter((entry): entry is BalanceEntry => entry !== null)
}

export function parsePlan(raw: unknown): PlanEntry[] {
  return asArray(raw)
    .map((item) => {
      const row = (item ?? {}) as Record<string, unknown>
      const from = typeof row.from === 'string' ? row.from : ''
      const to = typeof row.to === 'string' ? row.to : ''
      return from && to ? { from, to, amountCent: numOf(row.amountCent) } : null
    })
    .filter((entry): entry is PlanEntry => entry !== null)
}

/** 同一 openId 在一笔结算里只会有一条，重复时累加（历史脏数据兜底） */
export function netForOpenId(entries: BalanceEntry[], openId: string): number {
  return entries.reduce((sum, entry) => (entry.openId === openId ? sum + entry.netCent : sum), 0)
}

/** 小程序战绩沿用首条匹配记录，平局或缺少本人时记 0。 */
export function firstNetForOpenId(raw: unknown, openId: string): number {
  return parseBalances(raw).find((entry) => entry.openId === openId)?.netCent ?? 0
}
