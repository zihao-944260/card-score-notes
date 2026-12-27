import { Router, type Response } from 'express'
import type { Prisma } from '@prisma/client'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { broadcastToRoom } from '../ws/roomChannel'
import { withRoomTransaction } from '../services/roomTransaction'
import { createPotHand, PotError } from '../services/pot'

export const potRouter = Router()

function fail(res: Response, error: unknown): void {
  const known = error instanceof PotError
  res.status(known ? error.status : 500).json({
    code: known ? error.code : 500,
    data: null,
    message: known ? error.message : '底池操作失败，请刷新后重试',
    serverTime: Date.now(),
  })
}

async function activeRoom(tx: Prisma.TransactionClient, roomId: string, openId: string) {
  const room = await tx.cardRoom.findUnique({ where: { id: roomId } })
  const member = await tx.cardMember.findUnique({ where: { roomId_openId: { roomId, openId } } })
  if (!room || !member || member.leftAt) throw new PotError('非本房间在场成员', 403, 6003)
  if (room.status !== 'active') throw new PotError('房间已结束', 400, 6008)
  return room
}

potRouter.post('/:id/pot-settings', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  const { enabled, stakeCent } = req.body ?? {}
  try {
    if (
      typeof enabled !== 'boolean' ||
      !Number.isInteger(stakeCent) ||
      stakeCent < 1 ||
      stakeCent > 10000
    )
      throw new PotError('请输入 1 到 10000 的整数积分', 400, 6005)
    const result = await withRoomTransaction(roomId, async (tx) => {
      const room = await activeRoom(tx, roomId, openId)
      if (room.ownerOpenId !== openId) throw new PotError('仅房主可修改底池设置', 403, 6004)
      const openHand = await tx.cardPotHand.findFirst({
        where: { roomId, roomRound: room.round, status: 'open' },
      })
      if (openHand) {
        if (enabled === room.potEnabled && stakeCent === room.potStakeCent)
          return { enabled, stakeCent, stateVersion: room.stateVersion }
        throw new PotError('当前底池尚未领取，暂不能修改设置')
      }
      if (enabled) {
        await createPotHand(tx, { ...room, potStakeCent: stakeCent }, openId)
      }
      const updated = await tx.cardRoom.update({
        where: { id: roomId },
        data: { potEnabled: enabled, potStakeCent: stakeCent, stateVersion: { increment: 1 } },
      })
      return { enabled, stakeCent, stateVersion: updated.stateVersion }
    })
    broadcastToRoom(roomId, 'room.pot.updated', { stateVersion: result.stateVersion })
    res.json({ code: 0, data: result, serverTime: Date.now() })
  } catch (error) {
    fail(res, error)
  }
})

potRouter.post('/:id/pot/start', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  try {
    const result = await withRoomTransaction(roomId, async (tx) => {
      const room = await activeRoom(tx, roomId, openId)
      if (room.ownerOpenId !== openId) throw new PotError('仅房主可开始下一把', 403, 6004)
      if (!room.potEnabled) throw new PotError('底池未开启', 400, 6008)
      const hand = await createPotHand(tx, room, openId, 2)
      const updated = await tx.cardRoom.update({
        where: { id: roomId },
        data: { stateVersion: { increment: 1 } },
      })
      return { hand, stateVersion: updated.stateVersion }
    })
    broadcastToRoom(roomId, 'room.pot.updated', { stateVersion: result.stateVersion })
    res.json({ code: 0, data: result, serverTime: Date.now() })
  } catch (error) {
    fail(res, error)
  }
})

potRouter.post('/:id/pot/claim', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id: roomId } = req.params
  const handId = String(req.body?.handId || '')
  const winnerOpenId = openId
  try {
    const result = await withRoomTransaction(roomId, async (tx) => {
      const room = await activeRoom(tx, roomId, openId)
      const hand = await tx.cardPotHand.findUnique({ where: { id: handId } })
      if (!hand || hand.roomId !== roomId || hand.roomRound !== room.round)
        throw new PotError('底池不存在', 404, 6001)
      if (hand.status !== 'open') throw new PotError('底池已领取，操作不可撤销')
      if (req.body?.winnerOpenId !== undefined && req.body.winnerOpenId !== openId)
        throw new PotError('只能领取到本人名下', 400, 6005)
      const participants = hand.participants as Array<{ openId: string }>
      if (!participants.some((p) => p.openId === winnerOpenId))
        throw new PotError('你未参与本把底池，不能领取', 400, 6005)
      const changed = await tx.cardPotHand.updateMany({
        where: { id: hand.id, status: 'open' },
        data: { status: 'claimed', winnerOpenId, claimantOpenId: openId, claimedAt: new Date() },
      })
      if (changed.count !== 1) throw new PotError('底池已被其他人领取')
      const lastClaim = await tx.cardClaim.findFirst({
        where: { roomId, round: room.round },
        orderBy: { seq: 'desc' },
      })
      const payout = await tx.cardClaim.create({
        data: {
          roomId,
          round: room.round,
          seq: (lastClaim?.seq ?? 0) + 1,
          type: 'pot_out',
          fromOpenId: `pot:${hand.id}`,
          toOpenId: winnerOpenId,
          amountCent: hand.totalCent,
          creatorOpenId: openId,
          clientToken: `pot-out-${hand.id}`,
          potHandId: hand.id,
          note: `第${hand.handNo}把奖池`,
        },
      })
      const updated = await tx.cardRoom.update({
        where: { id: roomId },
        data: { stateVersion: { increment: 1 } },
      })
      const nextHand = await createPotHand(tx, room, room.ownerOpenId)
      return {
        payout,
        handId,
        winnerOpenId,
        claimantOpenId: openId,
        nextHand,
        stateVersion: updated.stateVersion,
      }
    })
    const { payout, ...response } = result
    broadcastToRoom(roomId, 'room.pot.updated', {
      stateVersion: result.stateVersion,
      payout: { id: payout.id, toOpenId: payout.toOpenId, amountCent: payout.amountCent },
    })
    res.json({ code: 0, data: response, serverTime: Date.now() })
  } catch (error) {
    fail(res, error)
  }
})
