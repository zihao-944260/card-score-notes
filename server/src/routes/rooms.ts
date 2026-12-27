/**
 * 房间路由（§6.2）
 * POST /rooms — 建房间
 * POST /rooms/join — 进房
 * POST /rooms/:id/conversion-rate — 房主一次性设置换算比例
 * GET  /rooms/:id/state — 房间全量态
 */
import { createHmac, randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { grantVoiceCards } from '../services/voiceGrant'
import { Prisma } from '@prisma/client'
import { buildRoomSnapshot, readRoomSnapshot } from '../services/roomSnapshot'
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

  // 以唯一索引裁决并发抢号，关联写入失败时整个建房操作回滚。
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const room = await prisma.cardRoom.create({
        data: {
          code: generateRoomCode(),
          ownerOpenId: openId,
          title: generateRoomTitle(),
          unitCent: body.unitCent ?? 0,
          memberLimit: Math.min(Number(body.memberLimit ?? 8), 8),
          members: {
            create: {
              openId,
              role: 'owner',
              seatNo: 1,
              nickName: typeof body.nickName === 'string' ? body.nickName.trim() : '',
              avatarUrl: body.avatarUrl || null,
            },
          },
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
      return
    } catch (err) {
      if (!(
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        String(err.meta?.target).includes('code')
      ))
        break
    }
  }
  res.status(500).json({ code: 500, data: null, message: '创建房间失败', serverTime: Date.now() })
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

  try {
    const result = await readRoomSnapshot(id, openId, sinceVersion)
    if (result.kind === 'missing') {
      res
        .status(404)
        .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }
    if (result.kind === 'forbidden') {
      res
        .status(403)
        .json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() })
      return
    }
    const data =
      result.kind === 'unchanged'
        ? { changed: false, stateVersion: result.stateVersion }
        : { changed: true, ...result.roomState }
    res.json({ code: 0, data, serverTime: Date.now() })
  } catch (err) {
    res
      .status(500)
      .json({ code: 500, data: null, message: '获取房间状态失败', serverTime: Date.now() })
  }
})

roomRouter.get('/voice-cards', authMiddleware, async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    const wallet = await getPrisma().voiceWallet.findUnique({ where: { openId: getOpenId(req) } })
    res.json({ code: 0, data: { remaining: wallet?.remaining ?? 3 }, serverTime: Date.now() })
  } catch {
    res
      .status(500)
      .json({ code: 500, message: '无法读取播报卡', data: null, serverTime: Date.now() })
  }
})

// 领取凭证与登录令牌分开签名。凭证限制账号、时效和领取次数，完播由微信客户端判断。
const rewardKey = createHmac('sha256', process.env.JWT_SECRET || 'dev-secret-change-in-production')
  .update('voice-card-reward')
  .digest()
const rewardSource = 'wx:adunit-61e795f62e2384d6'

roomRouter.post('/voice-cards/video', authMiddleware, (req, res) => {
  const ticket = jwt.sign({}, rewardKey, {
    subject: getOpenId(req),
    audience: rewardSource,
    jwtid: randomUUID().replace(/-/g, ''),
    expiresIn: '1h',
  })
  res.json({ code: 0, data: { ticket }, serverTime: Date.now() })
})

roomRouter.post('/voice-cards/reward', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  let requestId: string
  try {
    const payload = jwt.verify(req.body?.ticket, rewardKey, {
      subject: openId,
      audience: rewardSource,
    })
    if (typeof payload === 'string' || !payload.jti) throw new Error('Missing reward ID')
    requestId = payload.jti
  } catch {
    res
      .status(400)
      .json({ code: 6010, message: '领取凭证无效或已过期', data: null, serverTime: Date.now() })
    return
  }
  try {
    const wallet = await grantVoiceCards({
      openId,
      requestId,
      adminId: rewardSource,
      operator: '微信激励视频',
      quantity: 1,
    })
    if (!wallet) throw new Error('Reward ID conflict')
    res.json({ code: 0, data: wallet, serverTime: Date.now() })
  } catch {
    res
      .status(500)
      .json({ code: 500, message: '领取失败，请重试', data: null, serverTime: Date.now() })
  }
})

roomRouter.post('/:id/room-voice', authMiddleware, async (req, res) => {
  const { id } = req.params
  const openId = getOpenId(req)
  const { enabled, scope, consume } = req.body ?? {}
  if (typeof enabled !== 'boolean' || (scope !== 'room' && scope !== 'personal')) {
    res
      .status(400)
      .json({ code: 6005, message: '播报设置无效', data: null, serverTime: Date.now() })
    return
  }
  const all = scope === 'room'
  try {
    const result = await withRoomTransaction(id, async (tx) => {
      const room = await tx.cardRoom.findUnique({ where: { id } })
      const where = { roomId_openId: { roomId: id, openId } }
      const member = await tx.cardMember.findUnique({ where })
      if (
        !room ||
        room.status !== 'active' ||
        !member ||
        member.leftAt ||
        (all && room.ownerOpenId !== openId)
      )
        return { message: '无权设置此房间播报' } as const
      if (!all && enabled && room.roomVoice) return { message: '房主已开启全房播报' } as const
      const locked = member.personalVoice === null
      if (enabled && locked) {
        if (consume !== true) return { message: '请先确认使用播报卡' } as const
        // 房间行锁保证同房重试只扣一次，余额条件更新防止不同房间并发超扣。
        await tx.$executeRaw`INSERT INTO VoiceWallet (openId) VALUES (${openId}) ON DUPLICATE KEY UPDATE openId=openId`
        const debit = await tx.voiceWallet.updateMany({
          where: { openId, remaining: { gt: 0 } },
          data: { remaining: { decrement: 1 } },
        })
        if (!debit.count) return { message: '播报卡已用完' } as const
        await tx.voiceCardUsage.create({
          data: {
            openId,
            roomId: id,
            code: room.code,
            title: room.title,
            scope,
            usedAt: new Date(),
          },
        })
      }
      if ((enabled && locked) || (!all && !locked)) {
        await tx.cardMember.update({ where, data: { personalVoice: !all && enabled } })
      }
      const updated = await tx.cardRoom.update({
        where: { id },
        data: { ...(all ? { roomVoice: enabled } : {}), stateVersion: { increment: 1 } },
      })
      return { state: (await buildRoomSnapshot(tx, updated)).roomState }
    })
    if ('message' in result) {
      res
        .status(403)
        .json({ code: 6003, message: result.message, data: null, serverTime: Date.now() })
      return
    }
    broadcastToRoom(id, 'room.voice.updated', result.state)
    res.json({ code: 0, data: result.state, serverTime: Date.now() })
  } catch {
    res
      .status(500)
      .json({ code: 500, message: '播报设置失败，请刷新房间', data: null, serverTime: Date.now() })
  }
})
