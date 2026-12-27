import { Prisma } from '@prisma/client'
import { getPrisma } from '../db/prisma'

/** 发放记录与余额同时提交。相同请求重试只读取余额，编号冲突返回 null。 */
export async function grantVoiceCards(grant: Prisma.VoiceCardGrantCreateInput) {
  const { requestId, openId, adminId, quantity } = grant
  const db = getPrisma()
  try {
    await db.$transaction(async (tx) => {
      await tx.voiceCardGrant.create({ data: grant })
      // 与首次扣卡共用数据库默认余额，避免并发时覆盖其他操作。
      await tx.$executeRaw`INSERT INTO VoiceWallet (openId) VALUES (${openId}) ON DUPLICATE KEY UPDATE openId=openId`
      await tx.voiceWallet.update({
        where: { openId },
        data: { remaining: { increment: quantity } },
      })
    })
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err
    const prior = await db.voiceCardGrant.findUniqueOrThrow({ where: { requestId } })
    if (prior.adminId !== adminId || prior.openId !== openId || prior.quantity !== quantity)
      return null
  }
  return db.voiceWallet.findUniqueOrThrow({ where: { openId }, select: { remaining: true } })
}
