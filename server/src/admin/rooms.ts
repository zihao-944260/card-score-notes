/**
 * 后台房间接口（技术方案 §5.5 功能四 + 房间详情下钻）
 *
 * GET /api/admin/rooms              房间列表，status=active|archived|all
 * GET /api/admin/rooms/:id          房间详情：成员、结算、底池、换算比例
 * GET /api/admin/rooms/:id/claims   房间流水明细（含已撤回）
 *
 * 两条来自 §5.6/§5.8 的硬口径：
 * - status 只有 active/archived，且 archived 等价于"已结算归档"（唯一写入点是 settle.ts）；
 * - 查流水按 roomId 全取，不照搬业务接口的 roomId+round 条件（round 恒为 1，历史数据不保证）。
 */
import { Prisma } from '@prisma/client'
import { Router, type Request, type Response } from 'express'
import { getPrisma } from '../db/prisma'
import { countByRoomIds, nickNamesByOpenIds, toIso } from './agg'
import { parseBalances, parsePlan } from '../ledger/settlementJson'
import type {
  AdminClaimList,
  AdminRoomList,
  AdminClaimRow,
  AdminPotHandRow,
  AdminRoomDetail,
  AdminRoomMemberRow,
  AdminRoomRow,
  AdminSettlementSummary,
} from './contracts'
import { adminAuthMiddleware } from './middleware'
import { AdminErrorCode, adminFail, adminOk, readPage, readPageSize, readSort } from './respond'
import { beijingDateEndUtc, beijingDateStartUtc } from './time'

export const adminRoomsRouter = Router()
adminRoomsRouter.use(adminAuthMiddleware)

const ROOM_SORT = {
  createdAt: 'createdAt',
  updatedAt: 'updatedAt',
  archivedAt: 'archivedAt',
  title: 'title',
  code: 'code',
} as const
type RoomSortKey = keyof typeof ROOM_SORT

const CLAIM_SORT = { seq: 'seq', createdAt: 'createdAt', amountCent: 'amountCent' } as const
type ClaimSortKey = keyof typeof CLAIM_SORT

const ROOM_ID_RE = /^[A-Za-z0-9-]{1,64}$/

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function fail(res: Response, err: unknown, label: string): void {
  console.error(`[admin:${label}] failed:`, err)
  adminFail(res, 500, 500, '查询失败，请稍后重试')
}

/** status=active 时附带 staleOnly，用于看滞留未结算房间 */
function roomWhere(req: Request): Prisma.CardRoomWhereInput {
  const where: Prisma.CardRoomWhereInput = {}
  const status = text(req.query.status) || 'all'
  if (status === 'active' || status === 'archived') where.status = status
  if (status === 'active' && ['1', 'true'].includes(text(req.query.staleOnly).toLowerCase())) {
    const days = staleDays(req)
    where.updatedAt = { lt: new Date(Date.now() - days * 86_400_000) }
  }
  const keyword = text(req.query.keyword)
  if (keyword) {
    const clean = keyword.replace(/[%_]/g, '')
    where.OR = [
      { title: { contains: clean } },
      { code: clean },
      { id: clean },
      { ownerOpenId: { contains: clean } },
    ]
  }
  const ownerOpenId = text(req.query.ownerOpenId)
  if (ownerOpenId) where.ownerOpenId = ownerOpenId
  const from = beijingDateStartUtc(text(req.query.createdFrom))
  const to = beijingDateEndUtc(text(req.query.createdTo))
  if (from || to) {
    where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) }
  }
  return where
}

function staleDays(req: Request): number {
  const raw = Number.parseInt(text(req.query.staleDays) || '3', 10)
  return Number.isFinite(raw) && raw > 0 && raw <= 365 ? raw : 3
}

function mapRoom(
  room: {
    id: string
    code: string
    title: string
    ownerOpenId: string
    status: string
    potEnabled: boolean
    potStakeCent: number
    conversionRate: number
    conversionRateLocked: boolean
    createdAt: Date
    updatedAt: Date
    archivedAt: Date | null
  },
  memberCount: number,
  claimCount: number,
  ownerNickName: string,
): AdminRoomRow {
  return {
    id: room.id,
    code: room.code,
    title: room.title,
    ownerOpenId: room.ownerOpenId,
    ownerNickName,
    status: room.status === 'archived' ? 'archived' : 'active',
    memberCount,
    claimCount,
    potEnabled: room.potEnabled,
    potStakeCent: room.potStakeCent,
    conversionRate: room.conversionRate,
    conversionRateLocked: room.conversionRateLocked,
    createdAt: room.createdAt.toISOString(),
    updatedAt: room.updatedAt.toISOString(),
    archivedAt: toIso(room.archivedAt),
  }
}

// ── 功能四：房间列表 ──────────────────────────────────────────
adminRoomsRouter.get('/rooms', async (req: Request, res: Response) => {
  try {
    const prisma = getPrisma()
    const page = readPage(req.query.page)
    const pageSize = readPageSize(req.query.pageSize)
    const sort = readSort<RoomSortKey>(req.query.sort, ROOM_SORT, 'createdAt')
    const where = roomWhere(req)

    const [rows, total] = await Promise.all([
      prisma.cardRoom.findMany({
        where,
        orderBy: { [sort.field]: sort.direction },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.cardRoom.count({ where }),
    ])

    const roomIds = rows.map((row) => row.id)
    const ownerIds = Array.from(new Set(rows.map((row) => row.ownerOpenId)))
    const [memberCounts, claimCounts, ownerNicks, roomOwnerMembers] = await Promise.all([
      countByRoomIds(prisma, 'CardMember', roomIds),
      countByRoomIds(prisma, 'CardClaim', roomIds),
      nickNamesByOpenIds(prisma, ownerIds),
      prisma.cardMember.findMany({
        where: { roomId: { in: roomIds }, openId: { in: ownerIds } },
        select: { roomId: true, openId: true, nickName: true },
      }),
    ])
    const roomOwnerNicks = new Map(
      roomOwnerMembers
        .filter((member) => member.nickName)
        .map((member) => [`${member.roomId}:${member.openId}`, member.nickName]),
    )

    adminOk<AdminRoomList>(res, {
      list: rows.map((row) =>
        mapRoom(
          row,
          memberCounts[row.id] ?? 0,
          claimCounts[row.id] ?? 0,
          roomOwnerNicks.get(`${row.id}:${row.ownerOpenId}`) || ownerNicks[row.ownerOpenId] || '',
        ),
      ),
      total,
      page,
      pageSize,
    })
  } catch (err) {
    fail(res, err, 'rooms')
  }
})

// ── 房间详情 ─────────────────────────────────────────────────
adminRoomsRouter.get('/rooms/:id', async (req: Request, res: Response) => {
  const id = text(req.params.id)
  if (!ROOM_ID_RE.test(id)) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, '房间 ID 格式不合法')
    return
  }
  try {
    const prisma = getPrisma()
    const room = await prisma.cardRoom.findUnique({ where: { id } })
    if (!room) {
      adminFail(res, 404, AdminErrorCode.ADMIN_BAD_REQUEST, '房间不存在')
      return
    }

    const [members, settlement, potHands, memberCount, claimCount] = await Promise.all([
      prisma.cardMember.findMany({ where: { roomId: id }, orderBy: { seatNo: 'asc' } }),
      prisma.cardSettlement.findFirst({ where: { roomId: id }, orderBy: { createdAt: 'desc' } }),
      prisma.cardPotHand.findMany({ where: { roomId: id }, orderBy: { handNo: 'asc' } }),
      prisma.cardMember.count({ where: { roomId: id } }),
      prisma.cardClaim.count({ where: { roomId: id } }),
    ])

    const balances = parseBalances(settlement?.balances)
    const planEntries = parsePlan(settlement?.plan)
    const netByOpenId: Record<string, number> = {}
    for (const entry of balances) {
      netByOpenId[entry.openId] = (netByOpenId[entry.openId] ?? 0) + entry.netCent
    }

    // 结算过的人可能已退房，昵称要连 balances/plan 里的人一起取
    const people = new Set<string>([
      room.ownerOpenId,
      ...members.map((member) => member.openId),
      ...balances.map((entry) => entry.openId),
      ...potHands.map((hand) => hand.claimantOpenId).filter((id): id is string => Boolean(id)),
      ...planEntries.map((entry) => entry.from),
      ...planEntries.map((entry) => entry.to),
    ])
    const nick = await nickNamesByOpenIds(prisma, Array.from(people))
    // 房间详情以这间房的成员资料为准；跨房间取到的最近昵称可能与本房记录不同。
    for (const member of members) {
      if (member.nickName) nick[member.openId] = member.nickName
    }

    const roomRow = mapRoom(room, memberCount, claimCount, nick[room.ownerOpenId] ?? '')
    const memberRows: AdminRoomMemberRow[] = members.map((member) => ({
      openId: member.openId,
      nickName: member.nickName || nick[member.openId] || '',
      avatarUrl: member.avatarUrl,
      role: member.openId === room.ownerOpenId || member.role === 'owner' ? 'owner' : 'member',
      seatNo: member.seatNo,
      joinedAt: toIso(member.joinedAt) ?? '',
      leftAt: toIso(member.leftAt),
      lastSeenAt: toIso(member.lastSeenAt) ?? '',
      netCent: settlement ? (netByOpenId[member.openId] ?? null) : null,
    }))

    const potHandRows: AdminPotHandRow[] = potHands.map((hand) => ({
      id: hand.id,
      handNo: hand.handNo,
      stakeCent: hand.stakeCent,
      totalCent: hand.totalCent,
      status: hand.status === 'claimed' || hand.status === 'cancelled' ? hand.status : 'open',
      participantCount: Array.isArray(hand.participants) ? hand.participants.length : 0,
      claimantOpenId: hand.claimantOpenId,
      claimantNickName: hand.claimantOpenId ? (nick[hand.claimantOpenId] ?? '') : '',
      createdAt: toIso(hand.createdAt) ?? '',
      claimedAt: toIso(hand.claimedAt),
    }))

    let settlementSummary: AdminSettlementSummary | null = null
    if (settlement) {
      settlementSummary = {
        id: settlement.id,
        round: settlement.round,
        createdAt: toIso(settlement.createdAt) ?? '',
        claimCount: settlement.claimCount,
        balances: balances.map((entry) => ({
          openId: entry.openId,
          nickName: nick[entry.openId] ?? '',
          netCent: entry.netCent,
        })),
        plan: planEntries.map((entry) => ({
          from: entry.from,
          to: entry.to,
          fromNickName: nick[entry.from] ?? '',
          toNickName: nick[entry.to] ?? '',
          amountCent: entry.amountCent,
        })),
      }
    }

    const detail: AdminRoomDetail = {
      room: roomRow,
      members: memberRows,
      settlement: settlementSummary,
      potHands: potHandRows,
    }
    adminOk(res, detail)
  } catch (err) {
    fail(res, err, 'room-detail')
  }
})

// ── 房间流水 ─────────────────────────────────────────────────
adminRoomsRouter.get('/rooms/:id/claims', async (req: Request, res: Response) => {
  const id = text(req.params.id)
  if (!ROOM_ID_RE.test(id)) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, '房间 ID 格式不合法')
    return
  }
  try {
    const prisma = getPrisma()
    const page = readPage(req.query.page)
    const pageSize = readPageSize(req.query.pageSize)
    const sort = readSort<ClaimSortKey>(req.query.sort, CLAIM_SORT, 'seq')

    const where: Prisma.CardClaimWhereInput = { roomId: id }
    const type = text(req.query.type)
    if (type && type !== 'all') where.type = type
    const status = text(req.query.status)
    if (status === 'active' || status === 'reversed') where.status = status
    const party = text(req.query.openId)
    if (party) where.OR = [{ fromOpenId: party }, { toOpenId: party }]

    const [rows, total] = await Promise.all([
      prisma.cardClaim.findMany({
        where,
        // §7.5：显式 select 白名单取数，不 include 整表
        select: {
          id: true,
          seq: true,
          round: true,
          type: true,
          fromOpenId: true,
          toOpenId: true,
          amountCent: true,
          status: true,
          note: true,
          reversalOf: true,
          potHandId: true,
          clientToken: true,
          createdAt: true,
        },
        orderBy: { [sort.field]: sort.direction },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.cardClaim.count({ where }),
    ])

    const people = Array.from(new Set(rows.flatMap((row) => [row.fromOpenId, row.toOpenId])))
    const nickRows = await prisma.cardMember.findMany({
      where: { openId: { in: people } },
      select: { openId: true, nickName: true },
      orderBy: { lastSeenAt: 'desc' },
    })
    const nick: Record<string, string> = {}
    for (const row of nickRows) if (!(row.openId in nick)) nick[row.openId] = row.nickName
    const roomNickRows = await prisma.cardMember.findMany({
      where: { roomId: id, openId: { in: people } },
      select: { openId: true, nickName: true },
    })
    for (const row of roomNickRows) if (row.nickName) nick[row.openId] = row.nickName

    const list: AdminClaimRow[] = rows.map((row) => ({
      id: row.id,
      seq: row.seq,
      round: row.round,
      type: row.type,
      fromOpenId: row.fromOpenId,
      fromNickName: nick[row.fromOpenId] ?? '',
      toOpenId: row.toOpenId,
      toNickName: nick[row.toOpenId] ?? '',
      amountCent: row.amountCent,
      status: row.status === 'reversed' ? 'reversed' : 'active',
      note: row.note,
      reversalOf: row.reversalOf,
      potHandId: row.potHandId,
      clientToken: row.clientToken,
      createdAt: toIso(row.createdAt) ?? '',
    }))
    adminOk<AdminClaimList>(res, { list, total, page, pageSize })
  } catch (err) {
    fail(res, err, 'room-claims')
  }
})
