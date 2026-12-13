/**
 * 概览看板（技术方案 §5.5、§5.7、§5.8）
 *
 * GET /api/admin/overview?staleDays=3
 *
 * 三条口径直接来自读代码的结论：
 * - 日界一律换算成北京时间（容器全 UTC），不用 CURDATE()/setHours；
 * - 没有删房和房间清理任务，active 会单调虚高，所以核心信号是"滞留未结算房间数"，
 *   而不是"结算率"（archived ⟺ settled，等价条件没有信息量）；
 * - 单次结果进程内缓存 60 秒，刷新页面不打穿数据库。
 */
import { Prisma } from '@prisma/client'
import { Router, type Request, type Response } from 'express'
import { getPrisma } from '../db/prisma'
import { toCount } from './agg'
import type { AdminOverview } from './contracts'
import { adminAuthMiddleware } from './middleware'
import { adminFail, adminOk } from './respond'
import { beijingDateLabel, beijingDayStartUtc } from './time'

export const adminOverviewRouter = Router()
adminOverviewRouter.use(adminAuthMiddleware)

const CACHE_TTL_MS = 60_000
const TREND_DAYS = 7
const DEFAULT_STALE_DAYS = 3

let cache: { key: string; value: AdminOverview; expiresAt: number } | null = null

interface DayCount {
  d: unknown
  n: unknown
}

/** DATE() 在不同驱动下可能是字符串或 UTC 零点的 Date，统一成北京日历日 */
function dayLabel(value: unknown): string {
  if (value instanceof Date) return beijingDateLabel(value)
  return String(value ?? '').slice(0, 10)
}

function staleDaysOf(value: unknown): number {
  const raw = Number.parseInt(typeof value === 'string' ? value.trim() : '', 10)
  return Number.isFinite(raw) && raw > 0 && raw <= 365 ? raw : DEFAULT_STALE_DAYS
}

async function compute(staleDays: number): Promise<AdminOverview> {
  const prisma = getPrisma()
  const todayStart = beijingDayStartUtc(0)
  const trendStart = beijingDayStartUtc(TREND_DAYS - 1)
  const staleBefore = new Date(Date.now() - staleDays * 86_400_000)

  const firstSeenSql = Prisma.sql`SELECT openId, MIN(joinedAt) AS firstSeen FROM CardMember GROUP BY openId`
  const [
    totalUsers,
    totalRooms,
    activeRooms,
    settledRooms,
    staleRooms,
    totalClaims,
    todayRows,
    weekRows,
    userTrend,
    roomTrend,
  ] = await Promise.all([
    // Prisma 的 count 不支持 distinct，用户数必须按 openId 去重
    prisma.$queryRaw<Array<{ n: unknown }>>`SELECT COUNT(DISTINCT openId) AS n FROM CardMember`,
    prisma.cardRoom.count(),
    prisma.cardRoom.count({ where: { status: 'active' } }),
    prisma.cardRoom.count({ where: { status: 'archived' } }),
    prisma.cardRoom.count({ where: { status: 'active', updatedAt: { lt: staleBefore } } }),
    prisma.cardClaim.count(),
    prisma.$queryRaw<Array<{ n: unknown }>>(
      Prisma.sql`SELECT COUNT(*) AS n FROM (${firstSeenSql}) t WHERE t.firstSeen >= ${todayStart}`,
    ),
    prisma.$queryRaw<Array<{ n: unknown }>>(
      Prisma.sql`SELECT COUNT(*) AS n FROM (${firstSeenSql}) t WHERE t.firstSeen >= ${trendStart}`,
    ),
    prisma.$queryRaw<DayCount[]>(
      Prisma.sql`SELECT DATE(DATE_ADD(t.firstSeen, INTERVAL 8 HOUR)) AS d, COUNT(*) AS n
        FROM (${firstSeenSql}) t WHERE t.firstSeen >= ${trendStart} GROUP BY d ORDER BY d`,
    ),
    prisma.$queryRaw<DayCount[]>(
      Prisma.sql`SELECT DATE(DATE_ADD(createdAt, INTERVAL 8 HOUR)) AS d, COUNT(*) AS n
        FROM CardRoom WHERE createdAt >= ${trendStart} GROUP BY d ORDER BY d`,
    ),
  ])

  const newUsersByDay = new Map(userTrend.map((row) => [dayLabel(row.d), toCount(row.n)]))
  const newRoomsByDay = new Map(roomTrend.map((row) => [dayLabel(row.d), toCount(row.n)]))
  const trend: AdminOverview['trend'] = []
  for (let offset = TREND_DAYS - 1; offset >= 0; offset -= 1) {
    const label = beijingDateLabel(beijingDayStartUtc(offset))
    trend.push({
      date: label,
      newUsers: newUsersByDay.get(label) ?? 0,
      newRooms: newRoomsByDay.get(label) ?? 0,
    })
  }

  return {
    todayNewUsers: toCount(todayRows[0]?.n),
    newUsers7d: toCount(weekRows[0]?.n),
    activeRooms,
    totalUsers: toCount(totalUsers[0]?.n),
    totalRooms,
    settledRooms,
    staleRooms,
    staleDays,
    totalClaims,
    trend,
    generatedAt: new Date().toISOString(),
    cacheSeconds: Math.round(CACHE_TTL_MS / 1000),
  }
}

adminOverviewRouter.get('/overview', async (req: Request, res: Response) => {
  const staleDays = staleDaysOf(req.query.staleDays)
  const key = `stale:${staleDays}`
  const now = Date.now()
  if (cache && cache.key === key && cache.expiresAt > now) {
    adminOk(res, cache.value)
    return
  }
  try {
    const value = await compute(staleDays)
    cache = { key, value, expiresAt: now + CACHE_TTL_MS }
    adminOk(res, value)
  } catch (err) {
    console.error('[admin:overview] failed:', err)
    adminFail(res, 500, 500, '概览统计失败，请稍后重试')
  }
})

/** 测试与热重载用：清掉进程内缓存 */
export function resetOverviewCache(): void {
  cache = null
}
