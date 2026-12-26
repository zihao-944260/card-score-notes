import { Prisma } from '@prisma/client'
import { Router } from 'express'
import { getPrisma } from '../db/prisma'
import { toCount, toIso } from './agg'
import type { GrantRow, ItemRow, ListResult, UsageRow } from './contracts'
import { adminAuthMiddleware, getAdminId } from './middleware'
import { adminFail, adminOk, readPage, readPageSize } from './respond'

export const itemsRouter = Router()
itemsRouter.use(adminAuthMiddleware)

itemsRouter.get('/', async (req, res) => {
  const page = readPage(req.query.page)
  const pageSize = readPageSize(req.query.pageSize)
  const keyword = String(req.query.keyword ?? '').trim()
  const where = keyword
    ? Prisma.sql`WHERE LOCATE(${keyword}, nickName) > 0 OR LOCATE(${keyword}, openId) > 0`
    : Prisma.empty
  const db = getPrisma()
  try {
    const [rows, counts] = await Promise.all([
      db.$queryRaw<
        Array<Omit<ItemRow, 'lastSeenAt' | 'granted'> & { lastSeenAt: Date; granted: bigint }>
      >`
        SELECT u.openId, u.lastSeenAt, m.nickName, m.avatarUrl, COALESCE(w.remaining, 3) AS remaining,
          (SELECT SUM(g.quantity) FROM VoiceCardGrant g WHERE g.openId = u.openId) AS granted
        FROM (
          SELECT openId, MAX(lastSeenAt) AS lastSeenAt FROM CardMember ${where}
          GROUP BY openId ORDER BY lastSeenAt DESC, openId LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
        ) u
        JOIN CardMember m ON m.openId = u.openId AND m.roomId = (
          SELECT c.roomId FROM CardMember c WHERE c.openId = u.openId
          ORDER BY c.lastSeenAt DESC, c.roomId LIMIT 1
        )
        LEFT JOIN VoiceWallet w ON w.openId = u.openId
        ORDER BY u.lastSeenAt DESC, u.openId`,
      db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT openId) AS n FROM CardMember ${where}`,
    ])
    adminOk<ListResult<ItemRow>>(res, {
      list: rows.map((row) => ({
        ...row,
        remaining: Number(row.remaining),
        granted: Number(row.granted ?? 0),
        lastSeenAt: toIso(row.lastSeenAt) ?? '',
      })),
      total: toCount(counts[0].n),
      page,
      pageSize,
    })
  } catch (err) {
    console.error('[admin:items]', err)
    adminFail(res, 500, 500, '道具卡查询失败')
  }
})

itemsRouter.get('/:openId/usage', async (req, res) => {
  const page = readPage(req.query.page)
  const pageSize = readPageSize(req.query.pageSize)
  const where = { openId: req.params.openId }
  const db = getPrisma()
  try {
    const [rows, total] = await db.$transaction([
      db.voiceCardUsage.findMany({
        where,
        orderBy: [{ usedAt: 'desc' }, { roomId: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { roomId: true, code: true, title: true, scope: true, usedAt: true },
      }),
      db.voiceCardUsage.count({ where }),
    ])
    adminOk<ListResult<UsageRow>>(res, {
      list: rows.map((row) => ({ ...row, usedAt: toIso(row.usedAt) })),
      total,
      page,
      pageSize,
    })
  } catch (err) {
    console.error('[admin:usage]', err)
    adminFail(res, 500, 500, '使用记录查询失败')
  }
})

itemsRouter.get('/:openId/grants', async (req, res) => {
  const page = readPage(req.query.page)
  const pageSize = readPageSize(req.query.pageSize)
  const where = { openId: req.params.openId }
  const grants = getPrisma().voiceCardGrant
  try {
    const [rows, total] = await Promise.all([
      grants.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { requestId: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { requestId: true, operator: true, quantity: true, createdAt: true },
      }),
      grants.count({ where }),
    ])
    adminOk<ListResult<GrantRow>>(res, {
      list: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      total,
      page,
      pageSize,
    })
  } catch (err) {
    console.error('[admin:grants]', err)
    adminFail(res, 500, 500, '发放记录查询失败')
  }
})

itemsRouter.post('/:openId/grants', async (req, res) => {
  const { openId } = req.params
  const { quantity, requestId } = req.body ?? {}
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 100 ||
    typeof requestId !== 'string' ||
    !/^[a-f0-9]{32}$/.test(requestId)
  ) {
    return adminFail(res, 400, 400, '请填写 1 至 100 的整数张数并提供有效请求编号')
  }
  const db = getPrisma()
  const adminId = getAdminId(req)
  try {
    const member = await db.cardMember.findFirst({ where: { openId }, select: { openId: true } })
    if (member?.openId !== openId) return adminFail(res, 404, 404, '用户不存在')
    const admin = await db.adminUser.findUniqueOrThrow({ where: { id: adminId } })
    try {
      await db.$transaction(async (tx) => {
        await tx.voiceCardGrant.create({
          data: { requestId, openId, adminId, operator: admin.username, quantity },
        })
        // 与小程序首次开卡使用相同的数据库默认值，和扣卡并发时直接累加。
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
        return adminFail(res, 409, 409, '请求编号已用于其他发放，请核对记录')
    }
    const { remaining } = await db.voiceWallet.findUniqueOrThrow({ where: { openId } })
    adminOk(res, { remaining })
  } catch (err) {
    console.error('[admin:grant]', err)
    adminFail(res, 500, 500, '发放结果未确认，请核对记录或重试')
  }
})
