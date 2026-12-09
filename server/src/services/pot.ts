import type { CardRoom, CardMember, Prisma } from '@prisma/client'

export class PotError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = 6011,
  ) {
    super(message)
  }
}

/** 调用方必须持有房间行锁。 */
export async function createPotHand(
  tx: Prisma.TransactionClient,
  room: CardRoom,
  openId: string,
  minimumPlayers = 1,
) {
  const roomId = room.id
  const participants = await tx.cardMember.findMany({
    where: { roomId, leftAt: null },
    orderBy: { seatNo: 'asc' },
  })
  if (participants.length < minimumPlayers)
    throw new PotError('至少需要两位玩家才能开始一把', 400, 6005)
  const latest = await tx.cardPotHand.findFirst({
    where: { roomId, roomRound: room.round },
    orderBy: { handNo: 'desc' },
  })
  if (latest?.status === 'open') throw new PotError('当前这把底池还未领取')
  const handNo = (latest?.handNo ?? 0) + 1
  const hand = await tx.cardPotHand.create({
    data: {
      roomId,
      roomRound: room.round,
      handNo,
      stakeCent: room.potStakeCent,
      totalCent: room.potStakeCent * participants.length,
      participants: participants.map(({ openId, nickName, avatarUrl }) => ({
        openId,
        nickName,
        avatarUrl,
      })),
    },
  })
  const lastClaim = await tx.cardClaim.findFirst({
    where: { roomId, round: room.round },
    orderBy: { seq: 'desc' },
  })
  for (const [index, participant] of participants.entries()) {
    await tx.cardClaim.create({
      data: {
        roomId,
        round: room.round,
        seq: (lastClaim?.seq ?? 0) + index + 1,
        type: 'pot_in',
        fromOpenId: participant.openId,
        toOpenId: `pot:${hand.id}`,
        amountCent: hand.stakeCent,
        creatorOpenId: openId,
        clientToken: `pot-in-${hand.id}-${participant.openId}`,
        potHandId: hand.id,
        note: `第${handNo}把底注`,
      },
    })
  }
  return hand
}

/** 新玩家只投入未领取的当前把；重复进房不会重复扣分。调用方持有房间行锁。 */
export async function contributeToCurrentPot(
  tx: Prisma.TransactionClient,
  room: CardRoom,
  member: CardMember,
) {
  if (!room.potEnabled || room.status !== 'active') return false
  const hand = await tx.cardPotHand.findFirst({
    where: { roomId: room.id, roomRound: room.round, status: 'open' },
  })
  if (!hand) {
    // 兼容旧版本只开启开关、未创建第一把的房间。此时统一扣所有在场成员，
    // 不能仅给新成员扣注，否则老成员会缺席本把账本。
    await createPotHand(tx, room, room.ownerOpenId)
    return true
  }
  const participants = hand.participants as Array<{
    openId: string
    nickName: string
    avatarUrl: string | null
  }>
  if (participants.some((p) => p.openId === member.openId)) return false
  const lastClaim = await tx.cardClaim.findFirst({
    where: { roomId: room.id, round: room.round },
    orderBy: { seq: 'desc' },
  })
  await tx.cardClaim.create({
    data: {
      roomId: room.id,
      round: room.round,
      seq: (lastClaim?.seq ?? 0) + 1,
      type: 'pot_in',
      fromOpenId: member.openId,
      toOpenId: `pot:${hand.id}`,
      amountCent: hand.stakeCent,
      creatorOpenId: room.ownerOpenId,
      clientToken: `pot-in-${hand.id}-${member.openId}`,
      potHandId: hand.id,
      note: `第${hand.handNo}把底注`,
    },
  })
  await tx.cardPotHand.update({
    where: { id: hand.id },
    data: {
      totalCent: { increment: hand.stakeCent },
      participants: [
        ...participants,
        { openId: member.openId, nickName: member.nickName, avatarUrl: member.avatarUrl },
      ],
    },
  })
  return true
}
