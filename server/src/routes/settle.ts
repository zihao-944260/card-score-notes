/**
 * 结算路由（§6.2）
 * POST /rooms/:id/settle — 结算（仅房主，Σnet==0 校验 → 贪心 plan + matrix）
 */
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { computeBalances, minimizeTransfers, validateZeroSum } from '../ledger/cardLedger'
import { broadcastToRoom } from '../ws/roomChannel'
import { deleteRoomQrcode } from '../wechat/wxacode'
import { withRoomTransaction } from '../services/roomTransaction'

export const settleRouter = Router()

// GET /:id/settlements — 本房间历史结算列表（局明细只读）
settleRouter.get('/:id/settlements', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  const prisma = getPrisma()

  try {
    const member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId, openId } },
    })
    if (!member) {
      res
        .status(403)
        .json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() })
      return
    }

    const rows = await prisma.cardSettlement.findMany({
      where: { roomId },
      orderBy: { round: 'desc' },
    })

    const data = rows.map((s) => ({
      settlementId: s.id,
      round: s.round,
      balances: JSON.parse(s.balances as string) as Array<{ openId: string; netCent: number }>,
      plan: JSON.parse(s.plan as string) as Array<{ from: string; to: string; amountCent: number }>,
      matrix: JSON.parse(s.matrix as string) as Array<{
        from: string
        to: string
        netCent: number
      }>,
      claimCount: s.claimCount,
      createdAt: s.createdAt.toISOString(),
    }))

    res.json({ code: 0, data, serverTime: Date.now() })
  } catch (err) {
    res
      .status(500)
      .json({ code: 500, data: null, message: '获取结算列表失败', serverTime: Date.now() })
  }
})

// POST /rooms/:id/settle
settleRouter.post('/:id/settle', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params

  try {
    const result = await withRoomTransaction(roomId, async (prisma) => {
      const room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
      if (!room) {
        res
          .status(404)
          .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
        return
      }

      // 仅房主可结算（§12 权限矩阵）
      if (room.ownerOpenId !== openId) {
        res
          .status(403)
          .json({ code: 6004, data: null, message: '仅房主可结算', serverTime: Date.now() })
        return
      }

      if (room.status === 'archived') {
        res
          .status(400)
          .json({ code: 6008, data: null, message: '房间已归档', serverTime: Date.now() })
        return
      }

      const openPot = await prisma.cardPotHand.findFirst({
        where: { roomId, roomRound: room.round, status: 'open' },
      })
      // 在房间锁内校验弹窗确认的把次和金额，兼容尚未传入该字段的旧客户端。
      const expectedPot = req.body?.expectedPot
      if (
        expectedPot !== undefined &&
        (expectedPot?.handId !== openPot?.id || expectedPot?.totalCent !== openPot?.totalCent)
      ) {
        res.status(409).json({
          code: 6012,
          data: null,
          message: '底池已变化，请重新确认结算',
          serverTime: Date.now(),
        })
        return
      }
      const refunded = new Set<string>()
      if (openPot) {
        // 自动续把后始终存在当前底池；结束时仅退还这把尚未领取的投入。
        const where = { roomId, potHandId: openPot.id, type: 'pot_in', status: 'active' }
        const contributions = await prisma.cardClaim.findMany({
          where,
          select: { fromOpenId: true, amountCent: true },
        })
        if (contributions.reduce((sum, c) => sum + c.amountCent, 0) !== openPot.totalCent) {
          throw new Error('底池金额与投入流水不一致')
        }
        contributions.forEach((c) => refunded.add(c.fromOpenId))
        await prisma.cardClaim.updateMany({
          where,
          data: { status: 'reversed' },
        })
        await prisma.cardPotHand.update({
          where: { id: openPot.id },
          data: { status: 'cancelled' },
        })
      }

      // 拉当前轮次的所有 active 流水
      const claims = await prisma.cardClaim.findMany({
        where: { roomId, round: room.round, status: 'active' },
      })

      // 计算净额
      const claimsAsLedger: import('../ledger/cardLedger').Claim[] = claims.map((c) => ({
        fromOpenId: c.fromOpenId,
        toOpenId: c.toOpenId,
        amountCent: c.amountCent,
        status: c.status as 'active' | 'reversed',
      }))
      const allBalances = computeBalances(claimsAsLedger)

      // 零和校验（§2.4 第 3 条）
      if (!validateZeroSum(allBalances)) {
        res.status(500).json({
          code: 500,
          data: null,
          message: '账本净额不为零，拒绝结算',
          serverTime: Date.now(),
        })
        return
      }

      const balances = allBalances.filter((balance) => !balance.openId.startsWith('pot:'))

      // 只投过本把底注的成员在冲销后没有有效流水，仍需要显示其零分结算。
      for (const { openId } of balances) refunded.delete(openId)
      for (const openId of refunded) balances.push({ openId, netCent: 0 })

      if (!validateZeroSum(balances)) throw new Error('底池账本未结清')

      // 贪心最少转账
      const plan = minimizeTransfers(balances)

      // P1 #2：matrix 与 plan 同源，避免多债权人时被反复累加 |bi| 导致 over-count。
      // 每笔转账（from 付 to）净额即该笔实付额，与最少转账方案严格一致。
      const matrix: Array<{ from: string; to: string; netCent: number }> = plan.map((t) => ({
        from: t.from,
        to: t.to,
        netCent: t.amountCent,
      }))

      // 落 card_settlements
      const settlement = await prisma.cardSettlement.create({
        data: {
          roomId,
          round: room.round,
          creatorOpenId: openId,
          balances: JSON.stringify(balances),
          plan: JSON.stringify(plan),
          matrix: JSON.stringify(matrix),
          claimCount: claims.filter((claim) => claim.type !== 'pot_in').length,
          paidMarks: JSON.stringify([]),
        },
      })

      // 结算 = 终态（需求变更 2026-12-05）：结算即整场结束。
      // 不再 round+1 开下一局，而是把房间归档为 archived，此后不可再记分 / 进房 / 再次结算。
      await prisma.cardRoom.update({
        where: { id: roomId },
        data: {
          status: 'archived',
          archivedAt: new Date(),
          stateVersion: { increment: 1 },
        },
      })

      return { room, settlement, balances, plan, matrix }
    })
    if (!result) return
    const { room, settlement, balances, plan, matrix } = result

    // 结算后二维码立即失效并删除；房间已归档，之后需要重新生成也不会允许进房。
    try {
      deleteRoomQrcode(roomId)
    } catch (err) {
      console.error('[qrcode] 结算后删除失败:', err)
    }

    // WS 广播（终态：客户端据此把房间切到"已结束"态）
    broadcastToRoom(roomId, 'round.settled', {
      settlementId: settlement.id,
      round: room.round,
      balances,
      plan,
      matrix,
      status: 'archived',
      archived: true,
    })

    res.json({
      code: 0,
      data: {
        settlementId: settlement.id,
        round: room.round,
        balances,
        plan,
        matrix,
      },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '结算失败', serverTime: Date.now() })
  }
})
