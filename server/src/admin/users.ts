/**
 * 后台用户接口（技术方案 §5.5 功能一 / 功能二）
 *
 * GET /api/admin/users               用户列表（昵称或 openId 关键词、活跃区间、疑似测试号）
 * GET /api/admin/users/:openId       用户详情
 * GET /api/admin/users/:openId/rooms 该用户全部房间记录
 *
 * 全部只读，业务表零写入（§5.5）。库里没有 User 表，用户由 CardMember 聚合派生，
 * 所以"用户"= 至少进过一次房间的人，没有真实注册时间（§5.6 已知偏差，前端要展示说明）。
 */
import { Prisma } from '@prisma/client'
import { Router, type Request, type Response } from 'express'
import { getPrisma } from '../db/prisma'
import {
  countByRoomIds,
  looksLikeTestOpenId,
  netCentByRoomForOpenId,
  SUSPICIOUS_SQL_CONDITION,
  toCount,
  toIso,
} from './agg'
import { netForOpenId, parseBalances } from '../ledger/settlementJson'
import type {
  AdminUserList,
  AdminUserRoomList,
  AdminUserDetail,
  AdminUserRoomRow,
  AdminUserRow,
} from './contracts'
import { adminAuthMiddleware } from './middleware'
import { AdminErrorCode, adminFail, adminOk, readPage, readPageSize, readSort } from './respond'
import { beijingDateEndUtc, beijingDateStartUtc } from './time'

export const adminUsersRouter = Router()
adminUsersRouter.use(adminAuthMiddleware)

/** 详情页累计净额最多统计这么多间房，超出只算最近的部分（JSON 列无索引，见 §5.6） */
const NET_ROOM_CAP = 200
// 按发放记录计次，覆盖历次微信广告位，排除管理员手动发卡。
const REWARDED_AD_PREFIX = 'wx:adunit-'
/** 用户列表可排序字段 → 聚合子查询里的列，不透传前端字段名 */
const USER_SORT = {
  lastSeenAt: 'agg.lastSeenAt',
  firstSeenAt: 'agg.firstSeenAt',
  roomCount: 'agg.roomCount',
  rewardedAdCount: 'rewardedAdCount',
  nickName: 'nickName',
} as const
type UserSortKey = keyof typeof USER_SORT

const OPENID_RE = /^[A-Za-z0-9_-]{1,64}$/

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** 三态筛选：'1' 只要疑似、'0' 只要正常、其它不筛 */
function suspiciousFlag(value: unknown): 'yes' | 'no' | 'any' {
  const raw = text(value).toLowerCase()
  if (raw === '1' || raw === 'true') return 'yes'
  if (raw === '0' || raw === 'false') return 'no'
  return 'any'
}

/** 组装 CardMember 分组前的行级条件（关键词 / 疑似测试号） */
function memberWhere(req: Request): Prisma.Sql {
  const parts: Prisma.Sql[] = []
  const keyword = text(req.query.keyword)
  if (keyword) {
    parts.push(Prisma.sql`(LOCATE(${keyword}, nickName) > 0 OR LOCATE(${keyword}, openId) > 0)`)
  }
  const flag = suspiciousFlag(req.query.suspicious)
  if (flag === 'yes') parts.push(Prisma.sql`${SUSPICIOUS_SQL_CONDITION}`)
  if (flag === 'no') parts.push(Prisma.sql`openId REGEXP ${'^[A-Za-z0-9_]{28}$'}`)
  return parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.sql``
}

/** 分组后条件：活跃区间落在 MAX(lastSeenAt) 上，所以必须走 HAVING */
function memberHaving(req: Request): Prisma.Sql {
  const parts: Prisma.Sql[] = []
  const from = beijingDateStartUtc(text(req.query.activeFrom))
  const to = beijingDateEndUtc(text(req.query.activeTo))
  if (from) parts.push(Prisma.sql`MAX(lastSeenAt) >= ${from}`)
  if (to) parts.push(Prisma.sql`MAX(lastSeenAt) < ${to}`)
  return parts.length ? Prisma.sql`HAVING ${Prisma.join(parts, ' AND ')}` : Prisma.sql``
}

interface UserRowSql {
  openId: string
  nickName: string | null
  avatarUrl: string | null
  roomCount: unknown
  ownedRoomCount: unknown
  rewardedAdCount: unknown
  firstSeenAt: Date | string | null
  lastSeenAt: Date | string | null
}

function mapUserRow(row: UserRowSql): AdminUserRow {
  return {
    openId: row.openId,
    nickName: row.nickName ?? '',
    avatarUrl: row.avatarUrl ?? null,
    roomCount: toCount(row.roomCount),
    ownedRoomCount: toCount(row.ownedRoomCount),
    rewardedAdCount: toCount(row.rewardedAdCount),
    firstSeenAt: toIso(row.firstSeenAt) ?? '',
    lastSeenAt: toIso(row.lastSeenAt) ?? '',
    suspicious: looksLikeTestOpenId(row.openId),
  }
}

/** 每个 openId 取 lastSeenAt 最大那条成员记录的昵称/头像（Prisma groupBy 表达不了，用 SQL） */
function bindProjection(request: Request): Prisma.Sql {
  const where = memberWhere(request)
  const having = memberHaving(request)
  return Prisma.sql`SELECT
      agg.openId AS openId,
      agg.roomCount AS roomCount,
      agg.firstSeenAt AS firstSeenAt,
      agg.lastSeenAt AS lastSeenAt,
      (SELECT m.nickName FROM CardMember m WHERE m.openId = agg.openId
        ORDER BY m.lastSeenAt DESC LIMIT 1) AS nickName,
      (SELECT m.avatarUrl FROM CardMember m WHERE m.openId = agg.openId
        ORDER BY m.lastSeenAt DESC LIMIT 1) AS avatarUrl,
      (SELECT COUNT(*) FROM VoiceCardGrant g WHERE g.openId = agg.openId
        AND g.adminId LIKE ${REWARDED_AD_PREFIX + '%'}) AS rewardedAdCount,
      (SELECT COUNT(*) FROM CardRoom r WHERE r.ownerOpenId = agg.openId) AS ownedRoomCount
    FROM (
      SELECT openId, COUNT(DISTINCT roomId) AS roomCount,
             MIN(joinedAt) AS firstSeenAt, MAX(lastSeenAt) AS lastSeenAt
      FROM CardMember
      ${where}
      GROUP BY openId
      ${having}
    ) agg`
}

function fail(res: Response, err: unknown, label: string): void {
  console.error(`[admin:${label}] failed:`, err)
  adminFail(res, 500, 500, '查询失败，请稍后重试')
}

// ── 功能一：用户列表 ──────────────────────────────────────────
adminUsersRouter.get('/users', async (req: Request, res: Response) => {
  try {
    const prisma = getPrisma()
    const page = readPage(req.query.page)
    const pageSize = readPageSize(req.query.pageSize)
    const sort = readSort<UserSortKey>(req.query.sort, USER_SORT, 'lastSeenAt')
    const projection = bindProjection(req)

    const [rows, totalRows] = await Promise.all([
      prisma.$queryRaw<UserRowSql[]>(
        Prisma.sql`${projection} ORDER BY ${Prisma.raw(sort.field)} ${Prisma.raw(
          sort.direction === 'asc' ? 'ASC' : 'DESC',
        )} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      ),
      prisma.$queryRaw<Array<{ n: unknown }>>(
        Prisma.sql`SELECT COUNT(*) AS n FROM (${bindProjection(req)}) AS counted`,
      ),
    ])

    adminOk<AdminUserList>(res, {
      list: rows.map(mapUserRow),
      total: toCount(totalRows[0]?.n),
      page,
      pageSize,
    })
  } catch (err) {
    fail(res, err, 'users')
  }
})

// ── 功能二：某用户的房间记录 ──────────────────────────────────
async function loadUserRooms(
  openId: string,
  limit: number,
  offset: number,
  statusFilter: string,
): Promise<AdminUserRoomRow[]> {
  const prisma = getPrisma()
  const statusWhere =
    statusFilter === 'active' || statusFilter === 'archived'
      ? Prisma.sql`AND r.status = ${statusFilter}`
      : Prisma.sql``

  const rows = await prisma.$queryRaw<
    Array<{
      roomId: string
      code: string
      title: string
      role: string
      status: string
      ownerOpenId: string
      joinedAt: Date | string
      leftAt: Date | string | null
      archivedAt: Date | string | null
    }>
  >(
    Prisma.sql`SELECT m.roomId AS roomId, r.code AS code, r.title AS title, m.role AS role,
        r.status AS status, r.ownerOpenId AS ownerOpenId, m.joinedAt AS joinedAt,
        m.leftAt AS leftAt, r.archivedAt AS archivedAt
      FROM CardMember m
      INNER JOIN CardRoom r ON r.id = m.roomId
      WHERE m.openId = ${openId} ${statusWhere}
      ORDER BY m.joinedAt DESC
      LIMIT ${limit} OFFSET ${offset}`,
  )

  const roomIds = rows.map((row) => row.roomId)
  const [memberCounts, claimCounts, netByRoom] = await Promise.all([
    countByRoomIds(prisma, 'CardMember', roomIds),
    countByRoomIds(prisma, 'CardClaim', roomIds),
    netCentByRoomForOpenId(prisma, roomIds, openId),
  ])

  return rows.map((row): AdminUserRoomRow => ({
    roomId: row.roomId,
    code: row.code,
    title: row.title,
    role: row.role === 'owner' || row.ownerOpenId === openId ? 'owner' : 'member',
    status: row.status === 'archived' ? 'archived' : 'active',
    joinedAt: toIso(row.joinedAt) ?? '',
    leftAt: toIso(row.leftAt),
    settledAt: toIso(row.archivedAt),
    netCent: netByRoom[row.roomId] ?? null,
    memberCount: memberCounts[row.roomId] ?? 0,
    claimCount: claimCounts[row.roomId] ?? 0,
  }))
}

adminUsersRouter.get('/users/:openId/rooms', async (req: Request, res: Response) => {
  const openId = text(req.params.openId)
  if (!OPENID_RE.test(openId)) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, 'openId 格式不合法')
    return
  }
  try {
    const page = readPage(req.query.page)
    const pageSize = readPageSize(req.query.pageSize)
    const statusFilter = text(req.query.status) || 'all'
    const prisma = getPrisma()
    const hasStatus = statusFilter === 'active' || statusFilter === 'archived'
    let totalRows: number
    if (hasStatus) {
      const counted = await prisma.$queryRaw<Array<{ n: unknown }>>(
        Prisma.sql`SELECT COUNT(*) AS n FROM CardMember m
          INNER JOIN CardRoom r ON r.id = m.roomId
          WHERE m.openId = ${openId} AND r.status = ${statusFilter}`,
      )
      totalRows = toCount(counted[0]?.n)
    } else {
      totalRows = await prisma.cardMember.count({ where: { openId } })
    }

    const list = await loadUserRooms(openId, pageSize, (page - 1) * pageSize, statusFilter)
    adminOk<AdminUserRoomList>(res, { list, total: totalRows, page, pageSize })
  } catch (err) {
    fail(res, err, 'user-rooms')
  }
})

adminUsersRouter.get('/users/:openId', async (req: Request, res: Response) => {
  const openId = text(req.params.openId)
  if (!OPENID_RE.test(openId)) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, 'openId 格式不合法')
    return
  }
  try {
    const prisma = getPrisma()
    const memberships = await prisma.cardMember.findMany({
      where: { openId },
      select: {
        roomId: true,
        joinedAt: true,
        lastSeenAt: true,
        nickName: true,
        avatarUrl: true,
      },
      orderBy: { lastSeenAt: 'desc' },
    })
    if (memberships.length === 0) {
      adminFail(res, 404, AdminErrorCode.ADMIN_BAD_REQUEST, '该 openId 没有任何进房记录')
      return
    }

    const roomIds = memberships.map((row) => row.roomId)
    const [rooms, settlementCount, claimCount, recentRooms, rewardedAdCount] = await Promise.all([
      prisma.cardRoom.findMany({
        where: { id: { in: roomIds } },
        select: { id: true, status: true, ownerOpenId: true },
      }),
      prisma.cardSettlement.count({ where: { roomId: { in: roomIds } } }),
      prisma.cardClaim.count({ where: { fromOpenId: openId, status: 'active' } }),
      loadUserRooms(openId, 5, 0, 'all'),
      prisma.voiceCardGrant.count({
        where: { openId, adminId: { startsWith: REWARDED_AD_PREFIX } },
      }),
    ])

    // 累计净额：只算最近 NET_ROOM_CAP 间房，JSON 列不可索引，不做全库扫描
    const orderedRoomIds = recentJoinedRoomIds(memberships)
    const cappedRoomIds = orderedRoomIds.slice(0, NET_ROOM_CAP)
    const settlements = await prisma.cardSettlement.findMany({
      where: { roomId: { in: cappedRoomIds } },
      select: { balances: true },
    })
    const totalNetCent = settlements.reduce(
      (sum, settlement) => sum + netForOpenId(parseBalances(settlement.balances), openId),
      0,
    )

    const ownedRoomCount = await prisma.cardRoom.count({ where: { ownerOpenId: openId } })
    const latest = memberships[0]
    const detail: AdminUserDetail = {
      openId,
      nickName: latest.nickName ?? '',
      avatarUrl: latest.avatarUrl ?? null,
      roomCount: new Set(roomIds).size,
      ownedRoomCount,
      rewardedAdCount,
      firstSeenAt: toIso(earliest(memberships).joinedAt) ?? '',
      lastSeenAt: toIso(latest.lastSeenAt) ?? '',
      suspicious: looksLikeTestOpenId(openId),
      stats: {
        joinedRoomCount: new Set(roomIds).size,
        ownedRoomCount,
        activeRoomCount: rooms.filter((room) => room.status === 'active').length,
        settledRoomCount: settlementCount,
        claimCount,
        totalNetCent,
        netCentTruncated: orderedRoomIds.length > cappedRoomIds.length,
      },
      recentRooms,
    }
    adminOk(res, detail)
  } catch (err) {
    fail(res, err, 'user-detail')
  }
})

function earliest(memberships: Array<{ joinedAt: Date }>): { joinedAt: Date } {
  return memberships.reduce((min, row) => (row.joinedAt < min.joinedAt ? row : min), memberships[0])
}

/** 房间维度去重后按首次进房时间倒序，作为"最近 N 间房"的取数范围 */
function recentJoinedRoomIds(memberships: Array<{ roomId: string; joinedAt: Date }>): string[] {
  const latestByRoom = new Map<string, Date>()
  for (const row of memberships) {
    const seen = latestByRoom.get(row.roomId)
    if (!seen || row.joinedAt > seen) latestByRoom.set(row.roomId, row.joinedAt)
  }
  return Array.from(latestByRoom.entries())
    .sort((a, b) => b[1].getTime() - a[1].getTime())
    .map(([roomId]) => roomId)
}
