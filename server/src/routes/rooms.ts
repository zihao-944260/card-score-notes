/**
 * 房间路由（§6.2）
 * POST /rooms — 建房间
 * POST /rooms/join — 进房
 * POST /rooms/:id/conversion-rate — 房主一次性设置换算比例
 * GET  /rooms/:id/state — 房间全量态
 */
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { broadcastToRoom } from '../ws/roomChannel'
import { generateRoomTitle } from '../utils/roomTitle'
import { withRoomTransaction } from '../services/roomTransaction'
import { contributeToCurrentPot } from '../services/pot'

export const roomRouter = Router()

// 生成 4 位房号（§5 code VARCHAR(4) unique）
function generateRoomCode(): string {
  const chars = '0123456789'
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * 10)]
  }
  return code
}

// POST /rooms — 建房间
roomRouter.post('/', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const body = req.body || {}
  const prisma = getPrisma()

  // 房号唯一索引冲突重试（§15 碰撞概率低）
  let code = generateRoomCode()
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await prisma.cardRoom.findUnique({ where: { code } })
    if (!existing) break
    code = generateRoomCode()
  }

  try {
    const room = await prisma.cardRoom.create({
      data: {
        code,
        ownerOpenId: openId,
        title: generateRoomTitle(),
        unitCent: body.unitCent ?? 0,
        memberLimit: Math.min(Number(body.memberLimit ?? 8), 8),
      },
    })

    // 房主自动成为成员
    await prisma.cardMember.create({
      data: {
        roomId: room.id,
        openId,
        role: 'owner',
        seatNo: 1,
        nickName: typeof body.nickName === 'string' ? body.nickName.trim() : '',
        avatarUrl: body.avatarUrl || null,
      },
    })

    res.json({
      code: 0,
      data: {
        roomId: room.id,
        code: room.code,
        title: room.title,
        ownerOpenId: openId,
      },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '创建房间失败', serverTime: Date.now() })
  }
})

// POST /rooms/join — 进房（§8.1 三入口）
roomRouter.post('/join', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { code, roomId, invCode } = req.body || {}
  const prisma = getPrisma()

  try {
    let room = null
    if (code) {
      room = await prisma.cardRoom.findUnique({ where: { code } })
    } else if (roomId) {
      room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
    } else if (invCode) {
      // invCode 为分享卡片带的房号
      room = await prisma.cardRoom.findUnique({ where: { code: invCode } })
    }

    if (!room) {
      res
        .status(404)
        .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }

    const result = await withRoomTransaction(room.id, async (tx) => {
      const current = await tx.cardRoom.findUniqueOrThrow({ where: { id: room!.id } })
      if (current.status !== 'active') {
        res
          .status(400)
          .json({ code: 6008, data: null, message: '房间已归档', serverTime: Date.now() })
        return
      }
      let member = await tx.cardMember.findUnique({
        where: { roomId_openId: { roomId: current.id, openId } },
      })
      const joining = !member || !!member.leftAt
      if (joining) {
        const count = await tx.cardMember.count({ where: { roomId: current.id, leftAt: null } })
        if (count >= current.memberLimit) {
          res
            .status(400)
            .json({ code: 6002, data: null, message: '房间已满员', serverTime: Date.now() })
          return
        }
        if (member) {
          member = await tx.cardMember.update({
            where: { roomId_openId: { roomId: current.id, openId } },
            data: { leftAt: null },
          })
        } else {
          const lastSeat = await tx.cardMember.aggregate({
            where: { roomId: current.id },
            _max: { seatNo: true },
          })
          member = await tx.cardMember.create({
            data: {
              roomId: current.id,
              openId,
              role: 'member',
              seatNo: (lastSeat._max.seatNo ?? 0) + 1,
              nickName: typeof req.body?.nickName === 'string' ? req.body.nickName : '',
              avatarUrl: typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : null,
            },
          })
        }
      }
      if (!member) throw new Error('成员不存在')
      const contributed = await contributeToCurrentPot(tx, current, member)
      const updated =
        joining || contributed
          ? await tx.cardRoom.update({
              where: { id: current.id },
              data: { stateVersion: { increment: 1 } },
            })
          : current
      return {
        member,
        changed: joining || contributed,
        contributed,
        stateVersion: updated.stateVersion,
      }
    })
    if (!result) return
    const { member } = result
    if (result.changed) {
      broadcastToRoom(room.id, 'member.joined', {
        openId,
        seatNo: member.seatNo,
        stateVersion: result.stateVersion,
      })
      if (result.contributed)
        broadcastToRoom(room.id, 'room.pot.updated', { stateVersion: result.stateVersion })
    }

    res.json({
      code: 0,
      data: { roomId: room.id, seatNo: member.seatNo },
      serverTime: Date.now(),
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '进房失败', serverTime: Date.now() })
  }
})

// POST /rooms/:id/conversion-rate — 仅房主可设置一次
roomRouter.post('/:id/conversion-rate', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id } = req.params
  const rate = Number(req.body?.conversionRate)
  const prisma = getPrisma()

  if (!Number.isInteger(rate) || rate <= 0) {
    res.status(400).json({
      code: 400,
      data: null,
      message: '换算比例必须是大于 0 的整数',
      serverTime: Date.now(),
    })
    return
  }

  try {
    const updated = await prisma.cardRoom.updateMany({
      where: { id, ownerOpenId: openId, status: 'active', conversionRateLocked: false },
      data: { conversionRate: rate, conversionRateLocked: true, stateVersion: { increment: 1 } },
    })
    if (updated.count !== 1) {
      const room = await prisma.cardRoom.findUnique({ where: { id } })
      if (!room) {
        res
          .status(404)
          .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      } else if (room.ownerOpenId !== openId) {
        res
          .status(403)
          .json({ code: 6004, data: null, message: '仅房主可设置换算比例', serverTime: Date.now() })
      } else {
        res.status(400).json({
          code: 6011,
          data: null,
          message: '换算比例已确认，不可再次修改',
          serverTime: Date.now(),
        })
      }
      return
    }
    const room = await prisma.cardRoom.findUnique({ where: { id } })
    broadcastToRoom(id, 'room.conversion-rate.updated', {
      conversionRate: rate,
      conversionRateLocked: true,
      stateVersion: room?.stateVersion,
    })
    res.json({
      code: 0,
      data: { conversionRate: rate, conversionRateLocked: true, stateVersion: room?.stateVersion },
      serverTime: Date.now(),
    })
  } catch {
    res
      .status(500)
      .json({ code: 500, data: null, message: '保存换算比例失败', serverTime: Date.now() })
  }
})

// GET /rooms/:id/state — 房间全量态
roomRouter.get('/:id/state', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id } = req.params
  const sinceVersion = req.query.sinceVersion ? parseInt(req.query.sinceVersion as string, 10) : 0
  const prisma = getPrisma()

  try {
    const room = await prisma.cardRoom.findUnique({ where: { id } })
    if (!room) {
      res
        .status(404)
        .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }

    // 成员校验
    const member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId: room.id, openId } },
    })
    if (!member) {
      res
        .status(403)
        .json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() })
      return
    }

    // sinceVersion 短路
    if (sinceVersion > 0 && sinceVersion === room.stateVersion) {
      res.json({
        code: 0,
        data: { changed: false, stateVersion: room.stateVersion },
        serverTime: Date.now(),
      })
      return
    }

    const members = await prisma.cardMember.findMany({ where: { roomId: room.id } })
    const potHands = await prisma.cardPotHand.findMany({
      where: { roomId: room.id, roomRound: room.round },
      orderBy: { handNo: 'desc' },
      take: 2,
    })
    const claims = await prisma.cardClaim.findMany({
      where: { roomId: room.id, round: room.round, status: 'active' },
    })

    // 计算净额
    const { computeBalances } = await import('../ledger/cardLedger')
    const claimsAsLedger: import('../ledger/cardLedger').Claim[] = claims.map((c) => ({
      fromOpenId: c.fromOpenId,
      toOpenId: c.toOpenId,
      amountCent: c.amountCent,
      status: c.status as 'active' | 'reversed',
    }))
    const balances = computeBalances(claimsAsLedger)

    res.json({
      code: 0,
      data: {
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
        currentPot: potHands.find((hand) => hand.status === 'open') ?? null,
        lastPot: potHands.find((hand) => hand.status === 'claimed') ?? null,
        members: members.map((m) => ({
          openId: m.openId,
          nickName: m.nickName,
          avatarUrl: m.avatarUrl,
          role: m.role,
          seatNo: m.seatNo,
        })),
        balances,
        lastClaimSeq: claims.length > 0 ? claims[claims.length - 1].seq : 0,
      },
      serverTime: Date.now(),
    })
  } catch (err) {
    res
      .status(500)
      .json({ code: 500, data: null, message: '获取房间状态失败', serverTime: Date.now() })
  }
})
