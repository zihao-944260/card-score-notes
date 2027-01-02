/**
 * 战绩路由（§6.2）
 * GET /stats/me — 我的战绩（总局数/胜率/累计积分/局列表）
 * GET /stats/me/rooms — 我的房间列表
 */
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { computeBalances, type Claim } from '../ledger/cardLedger'
import { firstNetForOpenId, parseBalances } from '../ledger/settlementJson'
import { broadcastToRoom } from '../ws/roomChannel'

export const statsRouter = Router()
const PAGE_SIZE = 10

function requestedPage(value: unknown): number {
  const page = Number.parseInt(String(value ?? '1'), 10)
  return Number.isFinite(page) && page > 0 ? page : 1
}

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' })

function tooLong(text: string) {
  let count = 0
  for (const _ of graphemes.segment(text)) if (++count > 200) return true
  return false
}

// 只信任登录身份。读取、写入和删除均须出现在对应结算的余额快照中。
statsRouter.post('/me/note', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { settlementId, action, content } = req.body ?? {}
  const text = typeof content === 'string' ? content.trim() : ''
  if (
    typeof settlementId !== 'string' ||
    !settlementId ||
    settlementId.length > 191 ||
    !['read', 'save', 'delete'].includes(action) ||
    (action === 'save' && (!text || Buffer.byteLength(text) > 65535 || tooLong(text)))
  ) {
    res
      .status(400)
      .json({ code: 400, data: null, message: '随记内容或参数无效', serverTime: Date.now() })
    return
  }
  const prisma = getPrisma()
  try {
    const result = await prisma.cardSettlement.findUnique({
      where: { id: settlementId },
      select: { balances: true, roomId: true },
    })
    if (
      !result ||
      !parseBalances(result.balances).some((b) => b.openId === openId) ||
      !(await prisma.cardMember.findUnique({
        where: { roomId_openId: { roomId: result.roomId, openId } },
        select: { openId: true },
      }))
    ) {
      res
        .status(403)
        .json({ code: 6003, data: null, message: '无法访问该局随记', serverTime: Date.now() })
      return
    }
    const key = { openId, settlementId }
    const where = { openId_settlementId: key }
    let note = ''
    if (action === 'delete') {
      await prisma.gameNote.deleteMany({ where: key })
    } else if (action === 'save') {
      await prisma.gameNote.upsert({
        where,
        create: { ...key, content: text },
        update: { content: text },
      })
      note = text
    } else {
      note = (await prisma.gameNote.findUnique({ where }))?.content ?? ''
    }
    res.json({ code: 0, data: { note }, serverTime: Date.now() })
  } catch {
    res
      .status(500)
      .json({ code: 500, data: null, message: '随记操作失败，请重试', serverTime: Date.now() })
  }
})

// POST /stats/me/profile
statsRouter.post('/me/profile', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const nickName = typeof req.body?.nickName === 'string' ? req.body.nickName.trim() : ''
  const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : ''
  if (!nickName || nickName.length > 4 || (avatarUrl && !/^https?:\/\//.test(avatarUrl))) {
    res
      .status(400)
      .json({ code: 6005, data: null, message: '昵称或头像无效', serverTime: Date.now() })
    return
  }

  try {
    const prisma = getPrisma()
    const memberships = await prisma.cardMember.findMany({
      where: { openId },
      select: { roomId: true },
    })
    await prisma.cardMember.updateMany({
      where: { openId },
      data: { nickName, avatarUrl },
    })
    for (const { roomId } of memberships) {
      broadcastToRoom(roomId, 'member.updated', { openId, nickName, avatarUrl })
    }
    res.json({ code: 0, data: { nickName, avatarUrl }, serverTime: Date.now() })
  } catch (err) {
    console.error('[POST /stats/me/profile] failed:', err)
    res
      .status(500)
      .json({ code: 500, data: null, message: '保存个人资料失败', serverTime: Date.now() })
  }
})

// GET /stats/me
statsRouter.post('/me', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const prisma = getPrisma()
  const page = requestedPage(req.body?.page)
  const offset = (page - 1) * PAGE_SIZE

  try {
    // 查我参与过的所有结算
    const myMemberships = await prisma.cardMember.findMany({ where: { openId } })
    const roomIds = myMemberships.map((m) => m.roomId)

    if (roomIds.length === 0) {
      res.json({
        code: 0,
        data: {
          totalRounds: 0,
          winRate: 0,
          totalNetCent: 0,
          rooms: [],
          page,
          pageSize: PAGE_SIZE,
          total: 0,
          hasMore: false,
        },
        serverTime: Date.now(),
      })
      return
    }

    const settlements = await prisma.cardSettlement.findMany({
      where: { roomId: { in: roomIds } },
      orderBy: { createdAt: 'desc' },
    })

    const ids = settlements.slice(offset, offset + PAGE_SIZE).map((s) => s.id)
    const notes = await prisma.gameNote.findMany({
      where: { openId, settlementId: { in: ids } },
      select: { settlementId: true, content: true },
    })
    const noteById = new Map(notes.map((n) => [n.settlementId, n.content]))

    // 按 openid 聚合
    let winCount = 0
    let loseCount = 0
    let totalNetCent = 0
    const rooms: Array<{
      settlementId: string
      note: string
      roomId: string
      title: string
      round: number
      myNetCent: number
      memberCount: number
      settledAt: string
    }> = []

    for (const [index, s] of settlements.entries()) {
      const myNet = firstNetForOpenId(s.balances, openId)

      if (myNet > 0) winCount++
      else if (myNet < 0) loseCount++

      totalNetCent += myNet

      // The complete settlement set is needed for summary metrics; only hydrate
      // room metadata for the requested page.
      if (index >= offset && index < offset + PAGE_SIZE) {
        const room = await prisma.cardRoom.findUnique({ where: { id: s.roomId } })
        const memberCount = await prisma.cardMember.count({ where: { roomId: s.roomId } })
        rooms.push({
          settlementId: s.id,
          note: noteById.get(s.id) ?? '',
          roomId: s.roomId,
          title: room?.title || '',
          round: s.round,
          myNetCent: myNet,
          memberCount,
          settledAt: s.createdAt.toISOString(),
        })
      }
    }

    const decisive = winCount + loseCount
    const winRate = decisive > 0 ? Math.round((winCount / decisive) * 100) / 100 : 0

    res.json({
      code: 0,
      data: {
        totalRounds: settlements.length,
        winRate,
        totalNetCent,
        rooms,
        page,
        pageSize: PAGE_SIZE,
        total: settlements.length,
        hasMore: offset + PAGE_SIZE < settlements.length,
      },
      serverTime: Date.now(),
    })
  } catch (err) {
    console.error('[GET /stats/me] failed:', err)
    res.status(500).json({ code: 500, data: null, message: '获取战绩失败', serverTime: Date.now() })
  }
})

// GET /stats/me/rooms
statsRouter.post('/me/rooms', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const prisma = getPrisma()
  const activeOnly = req.body?.status === 'active'
  const page = requestedPage(req.body?.page)
  const offset = (page - 1) * PAGE_SIZE

  try {
    const myMemberships = await prisma.cardMember.findMany({ where: { openId } })
    const roomIds = myMemberships.map((m) => m.roomId)

    const whereRooms = { id: { in: roomIds }, ...(activeOnly ? { status: 'active' } : {}) }
    const [rooms, total] = await Promise.all([
      prisma.cardRoom.findMany({
        where: whereRooms,
        include: {
          members: {
            select: {
              openId: true,
              nickName: true,
              avatarUrl: true,
              role: true,
              seatNo: true,
            },
            orderBy: { seatNo: 'asc' },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: offset,
        take: PAGE_SIZE,
      }),
      prisma.cardRoom.count({ where: whereRooms }),
    ])
    const pageRoomIds = rooms.map((room) => room.id)

    const [claims, settlements] = await Promise.all([
      prisma.cardClaim.findMany({
        where: { roomId: { in: pageRoomIds }, status: 'active' },
      }),
      prisma.cardSettlement.findMany({
        where: { roomId: { in: activeOnly ? pageRoomIds : roomIds } },
        orderBy: { round: 'desc' },
      }),
    ])
    const latestSettlementByRoom = new Map<string, (typeof settlements)[number]>()
    for (const settlement of settlements) {
      if (!latestSettlementByRoom.has(settlement.roomId))
        latestSettlementByRoom.set(settlement.roomId, settlement)
    }
    let wins = 0
    let losses = 0
    let totalNetCent = 0
    if (!activeOnly) {
      for (const settlement of settlements) {
        const netCent = firstNetForOpenId(settlement.balances, openId)
        totalNetCent += netCent
        if (netCent > 0) wins++
        else if (netCent < 0) losses++
      }
    }
    const decisive = wins + losses

    res.json({
      code: 0,
      data: {
        items: rooms.map((r) => {
          let myNetCent: number
          if (r.status === 'active') {
            const roomClaims: Claim[] = claims
              .filter((claim) => claim.roomId === r.id && claim.round === r.round)
              .map((claim) => ({
                fromOpenId: claim.fromOpenId,
                toOpenId: claim.toOpenId,
                amountCent: claim.amountCent,
                status: claim.status as 'active' | 'reversed',
              }))
            myNetCent =
              computeBalances(roomClaims).find((balance) => balance.openId === openId)?.netCent ?? 0
          } else {
            myNetCent = firstNetForOpenId(latestSettlementByRoom.get(r.id)?.balances, openId)
          }
          return {
            roomId: r.id,
            code: r.code,
            title: r.title,
            status: r.status,
            round: r.round,
            myNetCent,
            ownerOpenId: r.ownerOpenId,
            members: r.members,
          }
        }),
        page,
        pageSize: PAGE_SIZE,
        total,
        hasMore: offset + rooms.length < total,
        ...(!activeOnly
          ? {
              summary: {
                totalRounds: settlements.length,
                winRate: decisive > 0 ? Math.round((wins / decisive) * 100) / 100 : 0,
                totalNetCent,
              },
            }
          : {}),
      },
      serverTime: Date.now(),
    })
  } catch (err) {
    console.error('[GET /stats/me/rooms] failed:', err)
    res
      .status(500)
      .json({ code: 500, data: null, message: '获取房间列表失败', serverTime: Date.now() })
  }
})

// 客户端按本地时区计算月初和下月初，允许夏令时切换。
statsRouter.post('/me/monthly', authMiddleware, async (req, res) => {
  const { start, end } = req.body ?? {}
  const openId = getOpenId(req)
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > 253402300800000 ||
    end <= start ||
    end - start > 32 * 86400000
  ) {
    res.status(400).json({ code: 400, message: '月份范围无效' })
    return
  }
  const range = { gte: new Date(start), lt: new Date(end) }
  try {
    const rooms = await getPrisma().cardRoom.findMany({
      where: {
        members: { some: { openId } },
        OR: [
          { status: 'active', updatedAt: range },
          { settlements: { some: { createdAt: range } } },
        ],
      },
      select: {
        id: true,
        title: true,
        round: true,
        status: true,
        updatedAt: true,
        _count: { select: { members: true } },
        settlements: {
          where: { createdAt: range },
          select: {
            id: true,
            createdAt: true,
            balances: true,
            round: true,
            notes: { where: { openId }, select: { content: true } },
          },
        },
      },
    })
    const data = []
    for (const room of rooms) {
      const base = { roomId: room.id, title: room.title, memberCount: room._count.members }
      if (room.status === 'active' && room.updatedAt >= range.gte && room.updatedAt < range.lt) {
        data.push({ ...base, round: room.round, at: room.updatedAt, settlementId: null, net: null })
      }
      for (const s of room.settlements) {
        const me = parseBalances(s.balances).find((b) => b.openId === openId)
        if (me)
          data.push({
            ...base,
            round: s.round,
            at: s.createdAt,
            settlementId: s.id,
            net: me.netCent,
            note: s.notes[0]?.content ?? '',
          })
      }
    }
    res.json({ code: 0, data, serverTime: Date.now() })
  } catch (err) {
    console.error('[POST /stats/me/monthly] failed:', err)
    res.status(500).json({ code: 500, message: '月度记录加载失败' })
  }
})
