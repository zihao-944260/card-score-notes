/**
 * 后台聚合查询的公共件（技术方案 §5.6、§5.7）
 *
 * 原则：本页内的"每房间成员数 / 流水笔数 / 房主昵称"一律一次 GROUP BY 或一次
 * IN 查询取回本页数据，不做逐行 count（N+1）。
 */
import { Prisma } from '@prisma/client'
import type { PrismaClient } from '@prisma/client'
import { netForOpenId, parseBalances } from '../ledger/settlementJson'

/**
 * 疑似测试号：/api/debugger 注入的假用户 openId 来自 randomUUID()（36 位带 -），
 * 真实微信 openId 是 28 位 [A-Za-z0-9_]。仅是启发式标签，不能作为删除依据。
 */
const REAL_OPENID_RE = /^[A-Za-z0-9_]{28}$/
export function looksLikeTestOpenId(openId: string): boolean {
  return !REAL_OPENID_RE.test(openId)
}
/** SQL 侧同款判断，保证列表筛选和返回的 suspicious 字段口径一致 */
export const SUSPICIOUS_SQL_CONDITION = Prisma.raw(`NOT (openId REGEXP '${'^[A-Za-z0-9_]{28}$'}')`)

export function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

/** BIGINT 在 Prisma 原始查询里是 BigInt，JSON 序列化会抛错，统一收敛成 number */
export function toCount(value: unknown): number {
  if (typeof value === 'bigint') return Number(value)
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? '0'), 10)
  return Number.isFinite(n) ? n : 0
}

type CountTable = 'CardMember' | 'CardClaim' | 'CardPotHand'

export async function countByRoomIds(
  prisma: PrismaClient,
  table: CountTable,
  roomIds: string[],
): Promise<Record<string, number>> {
  const result: Record<string, number> = {}
  if (roomIds.length === 0) return result
  const rows = await prisma.$queryRaw<Array<{ roomId: string; n: unknown }>>(
    Prisma.sql`SELECT roomId, COUNT(*) AS n FROM ${Prisma.raw(table)} WHERE roomId IN (${Prisma.join(
      roomIds,
    )}) GROUP BY roomId`,
  )
  for (const row of rows) {
    result[row.roomId] = toCount(row.n)
  }
  return result
}

/** openId → 昵称（取该人最近出现的那条成员记录，与 §5.6 口径一致） */
export async function nickNamesByOpenIds(
  prisma: PrismaClient,
  openIds: string[],
): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  const unique = Array.from(new Set(openIds.filter(Boolean)))
  if (unique.length === 0) return result
  // MySQL 8 窗口函数取"每人最近一条"：JOIN + GROUP BY 在 only_full_group_by 下会报 1055
  const rows = await prisma.$queryRaw<Array<{ openId: string; nickName: string }>>(
    Prisma.sql`SELECT openId, nickName FROM (
        SELECT m.openId AS openId, m.nickName AS nickName,
               ROW_NUMBER() OVER (PARTITION BY m.openId ORDER BY m.lastSeenAt DESC) AS rn
        FROM CardMember m
        WHERE m.openId IN (${Prisma.join(unique)})
      ) latest WHERE latest.rn = 1`,
  )
  for (const row of rows) {
    result[row.openId] = row.nickName || ''
  }
  return result
}

/**
 * 一批房间里某个人的结算净额（未结算 → null）。
 * 结算行按 roomId 一次取回，再在内存里解析 JSON，避免对 JSON 列做全表扫描。
 */
export async function netCentByRoomForOpenId(
  prisma: PrismaClient,
  roomIds: string[],
  openId: string,
): Promise<Record<string, number | null>> {
  const result: Record<string, number | null> = {}
  for (const roomId of roomIds) result[roomId] = null
  if (roomIds.length === 0) return result
  const settlements = await prisma.cardSettlement.findMany({
    where: { roomId: { in: roomIds } },
    select: { roomId: true, balances: true },
  })
  for (const settlement of settlements) {
    result[settlement.roomId] = netForOpenId(parseBalances(settlement.balances), openId)
  }
  return result
}
