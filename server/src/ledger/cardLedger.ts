/**
 * 打牌记账 · 账本纯函数（前后端同源，§7）
 *
 * 该文件是**唯一**的账本算法源。前端预览结算必须 import 同一份编译产物，禁止前端重写。
 * 金额全程整数分（cent），零浮点；方向由 from→to 表达；每条流水零和。
 */

// ─── 工具 ────────────────────────────────────────────────────────────

/**
 * 纯字典序比较（codepoint 比较，不用 localeCompare）。
 *
 * 为什么不用 localeCompare：Node ICU 与小程序运行时（V8/JavaScriptCore）对
 * localeCompare 实现可能不同，同一账本两端可能算出不同方案——"算错就赔钱"风险。
 * 纯 `<` / `>` 比较 codepoint，任何 JS 引擎结果一致。
 */
function cmpCodepoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

// ─── 类型定义 ─────────────────────────────────────────────────────────

/** 一条流水（账本原子） */
export interface Claim {
  /** 付款方 openId */
  fromOpenId: string
  /** 收款方 openId */
  toOpenId: string
  /** 金额（分，正整数） */
  amountCent: number
  /** 状态：active 有效 / reversed 已冲销 */
  status: 'active' | 'reversed'
}

/** 某人的净额（分） */
export interface Balance {
  openId: string
  /** 净额：正值 = 净收（别人欠 TA 钱），负值 = 净付（TA 欠别人钱） */
  netCent: number
}

/** 一笔转账指令 */
export interface Transfer {
  from: string
  to: string
  amountCent: number
}

// ─── computeBalances ──────────────────────────────────────────────────

/**
 * 从 active 流水计算每人的净额。
 *
 * net(o) = Σ incoming(o) − Σ outgoing(o)
 * 因每条流水零和，Σ_o net(o) ≡ 0。
 *
 * 只统计 status === 'active' 的流水（reversed 的已被冲销，不算）。
 * 返回数组按 openId 字典序升序（确定性）。
 */
export function computeBalances(claims: Claim[]): Balance[] {
  const map = new Map<string, number>()

  for (const c of claims) {
    if (c.status !== 'active') continue

    // 出款方：net 减少
    const out = map.get(c.fromOpenId) ?? 0
    map.set(c.fromOpenId, out - c.amountCent)

    // 收款方：net 增加
    const inn = map.get(c.toOpenId) ?? 0
    map.set(c.toOpenId, inn + c.amountCent)
  }

  // 按 openId 字典序升序，保证确定性
  const openIds = [...map.keys()].sort()
  return openIds.map((id) => ({ openId: id, netCent: map.get(id)! }))
}

// ─── validateZeroSum ─────────────────────────────────────────────────

/**
 * 校验净额是否恒为零（账本完整性）。
 *
 * 返回 true 表示 Σ net === 0（合法），false 表示账本被写坏。
 */
export function validateZeroSum(balances: Balance[]): boolean {
  let sum = 0
  for (const b of balances) sum += b.netCent
  return sum === 0
}

// ─── minimizeTransfers ────────────────────────────────────────────────

/**
 * 贪心最少转账（确定性，≤n−1 笔）。
 *
 * 算法：
 *  1. 债权人（net > 0）按 (net 降序, openId 升序) 排序
 *  2. 债务人（net < 0）按 (|net| 降序, openId 升序) 排序
 *  3. 双指针：取最大债权人 ↔ 最大债务人，amount = min(两方净的绝对值)
 *  4. 归零出队，重复至两边空
 *
 * tie-break 一律 openId 字典序 → 同账本在任何端任何时刻算出完全相同的方案。
 * 不保证全局最少笔数（子集和 NP-hard），v1 标注"贪心近似"。
 */
export function minimizeTransfers(balances: Balance[]): Transfer[] {
  // 分离债权人 / 债务人（浅拷贝，不改原始数据）
  const creditors: { openId: string; remaining: number }[] = []
  const debtors: { openId: string; remaining: number }[] = []

  for (const b of balances) {
    if (b.netCent > 0) creditors.push({ openId: b.openId, remaining: b.netCent })
    else if (b.netCent < 0) debtors.push({ openId: b.openId, remaining: -b.netCent })
  }

  // 确定性排序（纯 codepoint 比较，跨引擎一致）
  creditors.sort((a, b) => {
    if (b.remaining !== a.remaining) return b.remaining - a.remaining
    return cmpCodepoint(a.openId, b.openId)
  })

  debtors.sort((a, b) => {
    if (b.remaining !== a.remaining) return b.remaining - a.remaining
    return cmpCodepoint(a.openId, b.openId)
  })

  const transfers: Transfer[] = []
  let ci = 0
  let di = 0

  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci]
    const d = debtors[di]
    const amount = Math.min(c.remaining, d.remaining)

    transfers.push({
      from: d.openId,
      to: c.openId,
      amountCent: amount
    })

    c.remaining -= amount
    d.remaining -= amount

    if (c.remaining === 0) ci++
    if (d.remaining === 0) di++
  }

  return transfers
}

// ─── splitScores ──────────────────────────────────────────────────────

/**
 * 分数模式下：把各家分数（score）乘以 unitCent 转成分（cent），然后计算转账方案。
 *
 * 1. 先调 roundScoresToCents 把分数转成整数分
 * 2. 构建虚拟流水（正分数的人付给负分数的人，或更准确地说：
 *    按净额计算转账）
 * 3. 返回 minimizeTransfers 的结果
 *
 * 注意：分数模式下，score 是带符号整数（正 = 赢，负 = 输，0 = 平），
 * 零和不变量：Σ score × unitCent === 0（前提 Σ score === 0）。
 */
export function splitScores(
  scores: Record<string, number>,
  unitCent: number
): Transfer[] {
  // 分数 → 整数分（四舍五入 + 余数补平）
  const centMap = roundScoresToCents(scores, unitCent)

  // 构建虚拟流水：每个正 net 的人"被欠"，每个负 net 的人"欠人"
  // 直接算 balances，跳过 claim 列表
  const balances: Balance[] = Object.entries(centMap)
    .filter(([, v]) => v !== 0)
    .map(([openId, netCent]) => ({ openId, netCent }))

  return minimizeTransfers(balances)
}

// ─── roundScoresToCents ──────────────────────────────────────────────

/**
 * 分数 → 整数分（cent），四舍五入 + 余数补平。
 *
 * 规则（§2.4 第 2 条）：
 *  1. 每家 amountCent = round(score × unitCent)
 *  2. 余数 = 0 − Σ amountCent（因为 Σ score × unitCent 应为 0 但 round 后可能有偏差）
 *  3. 余数按 |score| 最大优先、并列 openId 字典序小优先，逐个 ±1 补平
 *
 * 前提：unitCent 为整数（分），score 为整数（分数）。
 * 若 unitCent = 0，直接返回 { [openId]: score }（分数模式退化为直接金额）。
 */
export function roundScoresToCents(
  scores: Record<string, number>,
  unitCent: number
): Record<string, number> {
  const keys = Object.keys(scores)
  if (keys.length === 0) return {}

  // unitCent = 0：直接记金额，score 本身就是"元"（前端传入的 amountCent）
  if (unitCent === 0) {
    const result: Record<string, number> = {}
    for (const k of keys) result[k] = scores[k]
    return result
  }

  // 第一步：round(score × unitCent)
  const rawMap: Record<string, number> = {}
  let sum = 0
  for (const k of keys) {
    const s = Math.round(scores[k] * unitCent)
    rawMap[k] = s
    sum += s
  }

  // 零和修正：余数 = -sum（应该为 0）
  const remainder = -sum

  if (remainder === 0) return rawMap

  // 补平：按 |score| 最大优先，并列 openId 字典序小优先
  // remainder > 0：需要多加 remainder 分到某些家
  // remainder < 0：需要少减 |remainder| 分到某些家
  const sorted = [...keys].sort((a, b) => {
    const absDiff = Math.abs(scores[b]) - Math.abs(scores[a])
    if (absDiff !== 0) return absDiff
    return cmpCodepoint(a, b)
  })

  const result: Record<string, number> = { ...rawMap }
  let left = Math.abs(remainder)
  const delta = remainder > 0 ? 1 : -1

  let i = 0
  while (left > 0) {
    const key = sorted[i % sorted.length]
    result[key] += delta
    left--
    i++
  }

  return result
}
