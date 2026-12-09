import type { Prisma } from '@prisma/client'
import { getPrisma } from '../db/prisma'

/** 底池设置、开把、领取和结算共用房间行锁，校验和写入使用同一事务快照。 */
export function withRoomTransaction<T>(
  roomId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return getPrisma().$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM CardRoom WHERE id = ${roomId} FOR UPDATE`
    return work(tx)
  })
}
