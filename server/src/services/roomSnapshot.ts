import type { CardRoom, Prisma } from '@prisma/client'
import { getPrisma } from '../db/prisma'
import { computeBalances } from '../ledger/cardLedger'

export function readRoomSnapshot(roomId: string, openId: string, sinceVersion = 0) {
  return getPrisma().$transaction(
    async (tx) => {
      const room = await tx.cardRoom.findUnique({ where: { id: roomId } })
      if (!room) return { kind: 'missing' } as const
      const member = await tx.cardMember.findUnique({
        where: { roomId_openId: { roomId, openId } },
      })
      if (!member) return { kind: 'forbidden' } as const
      if (sinceVersion > 0 && sinceVersion === room.stateVersion)
        return { kind: 'unchanged', stateVersion: room.stateVersion } as const
      return { kind: 'full', ...(await buildRoomSnapshot(tx, room)) } as const
    },
    { isolationLevel: 'RepeatableRead' },
  )
}

/** 构建广播给所有在线用户的完整房间快照。流水保留 active/reversed，净额只计算 active。 */
export async function buildRoomSnapshot(prisma: Prisma.TransactionClient, room: CardRoom) {
  const { id: roomId, round } = room
  const [members, allClaims] = await Promise.all([
    prisma.cardMember.findMany({ where: { roomId }, orderBy: { seatNo: 'asc' } }),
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
      roomId: room.id,
      code: room.code,
      title: room.title,
      round: room.round,
      stateVersion: room.stateVersion,
      status: room.status,
      ownerOpenId: room.ownerOpenId,
      conversionRate: room.conversionRate,
      conversionRateLocked: room.conversionRateLocked,
      roomVoice: room.roomVoice,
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
        personalVoice: item.personalVoice,
        nickName: item.nickName,
        avatarUrl: item.avatarUrl,
        role: item.role,
        seatNo: item.seatNo,
      })),
      balances,
      // 序号包含已撤回记录，只有净额排除它们。
      lastClaimSeq: allClaims.length > 0 ? allClaims[0].seq : 0,
    },
    claims: { items: allClaims, total: allClaims.length },
  }
}
