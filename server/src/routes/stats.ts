/**
 * 战绩路由（§6.2）
 * GET /stats/me — 我的战绩（总局数/胜率/累计积分/局列表）
 * GET /stats/me/rooms — 我的房间列表
 */
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { computeBalances, type Claim } from '../ledger/cardLedger'

export const statsRouter = Router()

// GET /stats/me
statsRouter.get('/me', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const prisma = getPrisma()

  try {
    // 查我参与过的所有结算
    const myMemberships = await prisma.cardMember.findMany({ where: { openId } })
    const roomIds = myMemberships.map((m) => m.roomId)

    if (roomIds.length === 0) {
      res.json({
        code: 0,
        data: { totalRounds: 0, winRate: 0, totalNetCent: 0, rooms: [] },
        serverTime: Date.now()
      })
      return
    }

    const settlements = await prisma.cardSettlement.findMany({
      where: { roomId: { in: roomIds } },
      orderBy: { createdAt: 'desc' }
    })

    // 按 openid 聚合
    let winCount = 0
    let loseCount = 0
    let drawCount = 0
    let totalNetCent = 0
    const rooms: Array<{
      roomId: string
      title: string
      round: number
      myNetCent: number
      memberCount: number
      settledAt: string
    }> = []

    for (const s of settlements) {
      const balArray = JSON.parse(s.balances as string) as Array<{ openId: string; netCent: number }>
      const myBalance = balArray.find((b) => b.openId === openId)
      const myNet = myBalance?.netCent ?? 0

      if (myNet > 0) winCount++
      else if (myNet < 0) loseCount++
      else drawCount++

      totalNetCent += myNet

      const room = await prisma.cardRoom.findUnique({ where: { id: s.roomId } })
      const memberCount = await prisma.cardMember.count({ where: { roomId: s.roomId } })

      rooms.push({
        roomId: s.roomId,
        title: room?.title || '',
        round: s.round,
        myNetCent: myNet,
        memberCount,
        settledAt: s.createdAt.toISOString()
      })
    }

    const decisive = winCount + loseCount
    const winRate = decisive > 0 ? Math.round((winCount / decisive) * 100) / 100 : 0

    res.json({
      code: 0,
      data: {
        totalRounds: settlements.length,
        winRate,
        totalNetCent,
        rooms
      },
      serverTime: Date.now()
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '获取战绩失败', serverTime: Date.now() })
  }
})

// GET /stats/me/rooms
statsRouter.get('/me/rooms', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const prisma = getPrisma()

  try {
    const myMemberships = await prisma.cardMember.findMany({ where: { openId } })
    const roomIds = myMemberships.map((m) => m.roomId)

    const rooms = await prisma.cardRoom.findMany({
      where: { id: { in: roomIds } },
      orderBy: { updatedAt: 'desc' }
    })

    const [claims, settlements] = await Promise.all([
      prisma.cardClaim.findMany({
        where: { roomId: { in: roomIds }, status: 'active' }
      }),
      prisma.cardSettlement.findMany({
        where: { roomId: { in: roomIds } },
        orderBy: { round: 'desc' }
      })
    ])
    const latestSettlementByRoom = new Map<string, typeof settlements[number]>()
    for (const settlement of settlements) {
      if (!latestSettlementByRoom.has(settlement.roomId)) latestSettlementByRoom.set(settlement.roomId, settlement)
    }

    res.json({
      code: 0,
      data: rooms.map((r) => {
        let myNetCent = 0
        if (r.status === 'active') {
          const roomClaims: Claim[] = claims
            .filter((claim) => claim.roomId === r.id && claim.round === r.round)
            .map((claim) => ({
              fromOpenId: claim.fromOpenId,
              toOpenId: claim.toOpenId,
              amountCent: claim.amountCent,
              status: claim.status as 'active' | 'reversed'
            }))
          myNetCent = computeBalances(roomClaims).find((balance) => balance.openId === openId)?.netCent ?? 0
        } else {
          const rawBalances = latestSettlementByRoom.get(r.id)?.balances
          const balances = typeof rawBalances === 'string'
            ? JSON.parse(rawBalances) as Array<{ openId: string; netCent: number }>
            : Array.isArray(rawBalances)
              ? rawBalances as Array<{ openId: string; netCent: number }>
              : []
          myNetCent = balances?.find((balance) => balance.openId === openId)?.netCent ?? 0
        }
        return {
          roomId: r.id,
          code: r.code,
          title: r.title,
          status: r.status,
          round: r.round,
          myNetCent
        }
      }),
      serverTime: Date.now()
    })
  } catch (err) {
    console.error('[GET /stats/me/rooms] failed:', err)
    res.status(500).json({ code: 500, data: null, message: '获取房间列表失败', serverTime: Date.now() })
  }
})
