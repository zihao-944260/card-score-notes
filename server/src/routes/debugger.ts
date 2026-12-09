/**
 * 开发调试接口。
 * 仅在非 production 环境开放，并且只允许房主向自己的房间注入假成员。
 */
import { Router } from 'express'
import { randomUUID } from 'crypto'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { broadcastToRoom } from '../ws/roomChannel'
import { withRoomTransaction } from '../services/roomTransaction'
import { contributeToCurrentPot, PotError } from '../services/pot'

export const debuggerRouter = Router()

const FAKE_AVATARS = [
  'https://img.cdn1.vip/i/6b14cafb51b2b_1796524795.webp',
  'https://img.cdn1.vip/i/6b14cafb73526_1796524795.webp',
  'https://img.cdn1.vip/i/6b14cafc6d77c_1796524796.webp',
  'https://img.cdn1.vip/i/6b14cafcd4717_1796524796.webp',
  'https://img.cdn1.vip/i/6b14cafd2e66f_1796524797.webp',
  'https://img.cdn1.vip/i/6b14cafe47c04_1796524798.webp',
  'https://img.cdn1.vip/i/6b14cafe0dd5b_1796524798.webp',
  'https://img.cdn1.vip/i/6b14cafed2303_1796524798.webp',
]

debuggerRouter.post('/rooms/:code/fake-users', authMiddleware, async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(404).json({ code: 404, data: null, message: 'Not Found', serverTime: Date.now() })
    return
  }

  const operatorOpenId = getOpenId(req)
  const code = String(req.params.code || '').trim()
  const nickName = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : ''
  const openId = randomUUID()
  const avatarUrl = FAKE_AVATARS[Math.floor(Math.random() * FAKE_AVATARS.length)]
  const prisma = getPrisma()

  if (!/^\d{4}$/.test(code)) {
    res
      .status(400)
      .json({ code: 400, data: null, message: '房间号必须是 4 位数字', serverTime: Date.now() })
    return
  }
  if (!nickName || nickName.length > 30) {
    res.status(400).json({
      code: 400,
      data: null,
      message: '昵称不能为空且最多 30 个字符',
      serverTime: Date.now(),
    })
    return
  }

  try {
    const room = await prisma.cardRoom.findUnique({ where: { code } })
    if (!room) {
      res
        .status(404)
        .json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }
    const member = await withRoomTransaction(room.id, async (tx) => {
      const current = await tx.cardRoom.findUniqueOrThrow({ where: { id: room.id } })
      if (current.ownerOpenId !== operatorOpenId)
        throw new PotError('仅房主可注入假用户', 403, 6004)
      if (current.status !== 'active') throw new PotError('房间已归档', 400, 6008)
      const memberCount = await tx.cardMember.count({ where: { roomId: room.id, leftAt: null } })
      if (memberCount >= current.memberLimit) throw new PotError('房间已满员', 400, 6002)
      const lastSeat = await tx.cardMember.aggregate({
        where: { roomId: room.id },
        _max: { seatNo: true },
      })
      const created = await tx.cardMember.create({
        data: {
          roomId: room.id,
          openId,
          nickName,
          avatarUrl,
          role: 'fake',
          seatNo: (lastSeat._max.seatNo ?? 0) + 1,
        },
      })
      const contributed = await contributeToCurrentPot(tx, current, created)
      const updatedRoom = await tx.cardRoom.update({
        where: { id: room.id },
        data: { stateVersion: { increment: 1 } },
      })
      return { created, contributed, stateVersion: updatedRoom.stateVersion }
    })

    broadcastToRoom(room.id, 'member.joined', {
      openId,
      nickName,
      avatarUrl,
      seatNo: member.created.seatNo,
      stateVersion: member.stateVersion,
    })
    if (member.contributed)
      broadcastToRoom(room.id, 'room.pot.updated', { stateVersion: member.stateVersion })
    res.json({
      code: 0,
      data: {
        roomId: room.id,
        code: room.code,
        openId,
        nickName,
        avatarUrl,
        seatNo: member.created.seatNo,
        stateVersion: member.stateVersion,
      },
      serverTime: Date.now(),
    })
  } catch (error) {
    if (error instanceof PotError) {
      res
        .status(error.status)
        .json({ code: error.code, data: null, message: error.message, serverTime: Date.now() })
      return
    }
    res
      .status(500)
      .json({ code: 500, data: null, message: '注入假用户失败', serverTime: Date.now() })
  }
})
