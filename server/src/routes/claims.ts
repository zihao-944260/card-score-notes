/**
 * 流水路由（§6.2）
 * POST /rooms/:id/claims — 记一笔（幂等 clientToken，creator==from 强校验）
 * GET  /rooms/:id/claims — 流水明细（分页）
 */
import type { CardRoom, Prisma } from '@prisma/client'
import { withRoomTransaction } from '../services/roomTransaction'
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { broadcastToRoom } from '../ws/roomChannel'
import { computeBalances } from '../ledger/cardLedger'

export const claimRouter = Router()

// 单笔上限：1 万元 = 1,000,000 分
const MAX_AMOUNT_CENT = 1_000_000
const WITHDRAW_WINDOW_MS = 15_000

/** 构建广播给所有在线用户的完整房间快照。流水保留 active/reversed，净额只计算 active。 */
async function buildClaimSnapshot(prisma: Prisma.TransactionClient, room: CardRoom) {
  const { id: roomId, round } = room
  const [members, allClaims] = await Promise.all([
    prisma.cardMember.findMany({ where: { roomId } }),
    prisma.cardClaim.findMany({
      where: { roomId, round, status: { in: ['active', 'reversed'] } },
      orderBy: { seq: 'desc' },
    }),
  ])

  const activeClaims = allClaims.filter((item) => item.status === 'active')
  const balances = computeBalances(
    activeClaims.map((item) => ({
      fromOpenId: item.fromOpenId,
      toOpenId: item.toOpenId,
      amountCent: item.amountCent,
      status: 'active' as const,
    })),
  )

  return {
    roomState: {
      changed: true,
      roomId: room.id,
      code: room.code,
      title: room.title,
      round: room.round,
      stateVersion: room.stateVersion,
      status: room.status,
      ownerOpenId: room.ownerOpenId,
      conversionRate: room.conversionRate,
      conversionRateLocked: room.conversionRateLocked,
      potEnabled: room.potEnabled,
      potStakeCent: room.potStakeCent,
      currentPot: await prisma.cardPotHand.findFirst({
        where: { roomId, roomRound: room.round, status: 'open' },
        orderBy: { handNo: 'desc' },
      }),
      lastPot: await prisma.cardPotHand.findFirst({
        where: { roomId, roomRound: room.round, status: 'claimed' },
        orderBy: { handNo: 'desc' },
      }),
      members: members.map((item) => ({
        openId: item.openId,
        nickName: item.nickName,
        avatarUrl: item.avatarUrl,
        role: item.role,
        seatNo: item.seatNo,
      })),
      balances,
      lastClaimSeq: allClaims.length > 0 ? allClaims[0].seq : 0,
    },
    claims: { items: allClaims, total: allClaims.length },
    members,
  }
}

// 广播在提交后执行。推送失败不能把已入账的请求报告为失败。
function publishClaim(
  roomId: string,
  event: 'claim.created' | 'claim.withdrawn',
  payload: Record<string, unknown>,
): void {
  try {
    broadcastToRoom(roomId, event, payload)
  } catch (error) {
    console.error('[claims] 房间广播失败', roomId, event, error)
  }
}

// POST /rooms/:id/claims — 记一笔流水
claimRouter.post('/:id/claims', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  const { toOpenId, amountCent, note, clientToken } = req.body || {}

  // 输入校验
  if (!toOpenId || !Number.isInteger(amountCent) || amountCent <= 0) {
    res
      .status(400)
      .json({ code: 6005, data: null, message: '金额必须为正整数分', serverTime: Date.now() })
    return
  }

  if (amountCent > MAX_AMOUNT_CENT) {
    res
      .status(400)
      .json({ code: 6009, data: null, message: '单笔超过上限（1 万元）', serverTime: Date.now() })
    return
  }

  try {
    const result = await withRoomTransaction(roomId, async (prisma) => {
      // 校验成员身份
      const room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
      if (!room) {
        return { status: 404, body: { code: 6001, data: null, message: '房间不存在' } }
      }

      // 结算 = 终态：房间归档后不可再记分（需求变更 2026-12-05）
      if (room.status === 'archived') {
        return { status: 400, body: { code: 6008, data: null, message: '房间已结束，不可再记分' } }
      }

      const member = await prisma.cardMember.findUnique({
        where: { roomId_openId: { roomId, openId } },
      })
      if (!member) {
        return { status: 403, body: { code: 6003, data: null, message: '非本房间成员' } }
      }

      // creator == from 强校验（§2.3）：仅本人支出
      // 这里 from = req.openId（JWT 里的 openid），creator 也是 req.openId
      // toOpenId 必须是房间内另一成员
      const toMember = await prisma.cardMember.findUnique({
        where: { roomId_openId: { roomId, openId: toOpenId } },
      })
      if (!toMember) {
        return { status: 400, body: { code: 6006, data: null, message: '收款方不是本房间成员' } }
      }

      if (toOpenId === openId) {
        return { status: 400, body: { code: 6006, data: null, message: '不能向自己转积分' } }
      }

      // 幂等检查：(roomId, creatorOpenId, clientToken) 唯一
      if (clientToken) {
        const existing = await prisma.cardClaim.findUnique({
          where: {
            roomId_creatorOpenId_clientToken: {
              roomId,
              creatorOpenId: openId,
              clientToken,
            },
          },
        })
        if (existing) {
          return {
            status: 200,
            body: {
              code: 6007,
              data: { claimId: existing.id, seq: existing.seq, stateVersion: room.stateVersion },
              message: '幂等命中，返回原结果',
            },
          }
        }
      }

      // 流水 seq 自增
      const last = await prisma.cardClaim.findFirst({
        orderBy: { seq: 'desc' },
        select: { seq: true },
        where: { roomId, round: room.round },
      })
      const seq = (last?.seq ?? 0) + 1

      const claim = await prisma.cardClaim.create({
        data: {
          roomId,
          round: room.round,
          seq,
          type: 'pay',
          fromOpenId: openId,
          toOpenId,
          amountCent,
          creatorOpenId: openId,
          clientToken: clientToken || `auto-${Date.now()}`,
          note: note || null,
        },
      })

      // stateVersion+1
      const updated = await prisma.cardRoom.update({
        where: { id: roomId },
        data: { stateVersion: { increment: 1 } },
      })

      return { claim, snapshot: await buildClaimSnapshot(prisma, updated) }
    })
    if (result.body) {
      res.status(result.status).json({ ...result.body, serverTime: Date.now() })
      return
    }
    const { claim, snapshot } = result
    publishClaim(roomId, 'claim.created', {
      claimId: claim.id,
      from: openId,
      fromName: snapshot.members.find((item) => item.openId === openId)?.nickName || '用户',
      to: toOpenId,
      amountCent,
      note: note || '',
      stateVersion: snapshot.roomState.stateVersion,
      roomState: snapshot.roomState,
      claims: snapshot.claims,
    })

    res.json({
      code: 0,
      data: { claimId: claim.id, seq: claim.seq, stateVersion: snapshot.roomState.stateVersion },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '记分失败', serverTime: Date.now() })
  }
})

// POST /rooms/:id/claims/:claimId/withdraw — 赠予后 15 秒内撤回原流水
claimRouter.post('/:id/claims/:claimId/withdraw', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId, claimId } = req.params

  try {
    const result = await withRoomTransaction(roomId, async (prisma) => {
      const [room, claim] = await Promise.all([
        prisma.cardRoom.findUnique({ where: { id: roomId } }),
        prisma.cardClaim.findUnique({ where: { id: claimId } }),
      ])
      if (!room || !claim || claim.roomId !== roomId) {
        return { status: 404, body: { code: 6001, data: null, message: '流水不存在' } }
      }
      if (claim.type.startsWith('pot_')) {
        return { status: 400, body: { code: 6011, data: null, message: '底池领取不可撤销' } }
      }
      if (room.status === 'archived') {
        return { status: 400, body: { code: 6008, data: null, message: '房间已结束，不可撤回' } }
      }
      if (claim.creatorOpenId !== openId || claim.fromOpenId !== openId) {
        return { status: 403, body: { code: 6003, data: null, message: '只能撤回自己赠予的积分' } }
      }
      if (claim.round !== room.round || claim.status !== 'active') {
        return { status: 400, body: { code: 6010, data: null, message: '该流水已不可撤回' } }
      }
      if (Date.now() - claim.createdAt.getTime() > WITHDRAW_WINDOW_MS) {
        return { status: 400, body: { code: 6010, data: null, message: '撤回时间已超过 15 秒' } }
      }

      const changed = await prisma.cardClaim.updateMany({
        where: { id: claim.id, status: 'active' },
        data: { status: 'reversed' },
      })
      if (changed.count !== 1) throw new Error('流水已被处理')
      const updated = await prisma.cardRoom.update({
        where: { id: roomId },
        data: { stateVersion: { increment: 1 } },
      })
      return { claim, snapshot: await buildClaimSnapshot(prisma, updated) }
    })
    if (result.body) {
      res.status(result.status).json({ ...result.body, serverTime: Date.now() })
      return
    }
    const { claim, snapshot } = result
    publishClaim(roomId, 'claim.withdrawn', {
      claimId: claim.id,
      from: claim.fromOpenId,
      to: claim.toOpenId,
      amountCent: claim.amountCent,
      fromName:
        snapshot.members.find((item) => item.openId === claim.fromOpenId)?.nickName || '用户',
      stateVersion: snapshot.roomState.stateVersion,
      roomState: snapshot.roomState,
      claims: snapshot.claims,
    })
    res.json({
      code: 0,
      data: { claimId: claim.id, stateVersion: snapshot.roomState.stateVersion },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(400).json({
      code: 6010,
      data: null,
      message: err instanceof Error ? err.message : '撤回失败',
      serverTime: Date.now(),
    })
  }
})

// GET /rooms/:id/claims — 流水明细（分页）
claimRouter.get('/:id/claims', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  const page = parseInt(req.query.page as string, 10) || 1
  const pageSize = parseInt(req.query.pageSize as string, 10) || 20
  const scope = (req.query.scope as string) || 'all'
  const peerOpenId = (req.query.peerOpenId as string) || ''
  const prisma = getPrisma()

  try {
    // 成员校验
    const member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId, openId } },
    })
    if (!member) {
      res
        .status(403)
        .json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() })
      return
    }

    if (!['all', 'related', 'peer'].includes(scope)) {
      res
        .status(400)
        .json({ code: 6005, data: null, message: '无效的流水筛选条件', serverTime: Date.now() })
      return
    }

    if (scope === 'peer') {
      if (!peerOpenId || peerOpenId === openId) {
        res
          .status(400)
          .json({ code: 6005, data: null, message: '请选择其他房间成员', serverTime: Date.now() })
        return
      }
      const peer = await prisma.cardMember.findUnique({
        where: { roomId_openId: { roomId, openId: peerOpenId } },
      })
      if (!peer) {
        res.status(400).json({
          code: 6006,
          data: null,
          message: '筛选用户不是本房间成员',
          serverTime: Date.now(),
        })
        return
      }
    }

    const room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
    const round = room?.round ?? 1
    const participantWhere =
      scope === 'related'
        ? { OR: [{ fromOpenId: openId }, { toOpenId: openId }] }
        : scope === 'peer'
          ? {
              OR: [
                { fromOpenId: openId, toOpenId: peerOpenId },
                { fromOpenId: peerOpenId, toOpenId: openId },
              ],
            }
          : {}
    const where = {
      roomId,
      round,
      status: { in: ['active', 'reversed'] },
      ...participantWhere,
    }
    const [ordinaryTotal, ordinaryItems, potItems] = await Promise.all([
      prisma.cardClaim.count({ where: { ...where, type: { notIn: ['pot_in', 'pot_out'] } } }),
      prisma.cardClaim.findMany({
        where: { ...where, type: { notIn: ['pot_in', 'pot_out'] } },
        orderBy: { seq: 'desc' },
      }),
      prisma.cardClaim.findMany({
        where: { roomId, round, status: 'active', type: 'pot_out' },
        orderBy: { seq: 'desc' },
      }),
    ])
    const potHands = await prisma.cardPotHand.findMany({
      where: {
        id: { in: potItems.map((item) => item.potHandId).filter((id): id is string => !!id) },
      },
    })
    const potHandById = new Map(potHands.map((hand) => [hand.id, hand]))
    const visiblePotItems = potItems.filter((item) => {
      const hand = item.potHandId ? potHandById.get(item.potHandId) : undefined
      const participants = (hand?.participants ?? []) as Array<{ openId: string }>
      if (scope === 'related')
        return participants.some((participant) => participant.openId === openId)
      if (scope === 'peer') {
        return (
          participants.some((participant) => participant.openId === openId) &&
          participants.some((participant) => participant.openId === peerOpenId)
        )
      }
      return true
    })
    const items = [
      ...ordinaryItems,
      ...visiblePotItems.map((item) => ({ ...item, fromOpenId: item.toOpenId })),
    ]
      .sort((a, b) => b.seq - a.seq)
      .slice((page - 1) * pageSize, page * pageSize)
    const total = ordinaryTotal + visiblePotItems.length

    res.json({
      code: 0,
      data: { items, total, page, pageSize },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '获取流水失败', serverTime: Date.now() })
  }
})
