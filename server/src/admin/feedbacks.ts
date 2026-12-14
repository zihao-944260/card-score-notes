import { Router, type Request, type Response } from 'express'
import type { Prisma } from '@prisma/client'
import { getPrisma } from '../db/prisma'
import { adminAuthMiddleware, getAdminId } from './middleware'
import type {
  FeedbackDetail,
  FeedbackRow,
  FeedbackStatus,
  FeedbackSaved,
  ListResult,
} from './contracts'
import { type BeforeJson, adminFail, adminOk, readPage, readPageSize } from './respond'
import { beijingDateEndUtc, beijingDateStartUtc } from './time'

export const adminFeedbacksRouter = Router()
const statuses: readonly string[] = [
  'new',
  'reading',
  'resolved',
  'ignored',
] satisfies FeedbackStatus[]
const categories = ['展示问题', '逻辑问题', '建议', '其他', '未分类']
const fields = {
  id: true,
  openId: true,
  title: true,
  category: true,
  content: true,
  createdAt: true,
  status: true,
  notifiedAt: true,
  attempts: true,
} as const

function handle(action: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    void action(req, res).catch((error: unknown) => {
      console.error('[admin/feedbacks]', error)
      adminFail(res, 500, 500, '反馈操作失败，请稍后重试')
    })
  }
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

const list = handle(async (req, res) => {
  const q = req.query
  const page = readPage(q.page)
  const pageSize = readPageSize(q.pageSize)
  const status = text(q.status)
  const category = text(q.category)
  const keyword = text(q.keyword)
  const openId = text(req.params.openId ?? q.openId)
  const from = beijingDateStartUtc(text(q.createdFrom))
  const to = beijingDateEndUtc(text(q.createdTo))
  if (
    (status && !statuses.includes(status)) ||
    (category && !categories.includes(category)) ||
    (q.createdFrom && !from) ||
    (q.createdTo && !to) ||
    (from && to && from >= to) ||
    (req.params.openId && !openId)
  ) {
    return adminFail(res, 400, 400, '请检查分类、状态和提交时间')
  }
  const where: Prisma.FeedbackWhereInput = {
    openId: openId || undefined,
    status: status || undefined,
    category: category === '未分类' ? null : category || undefined,
    createdAt: { gte: from ?? undefined, lt: to ?? undefined },
    OR: keyword
      ? [{ title: { contains: keyword } }, { content: { contains: keyword } }]
      : undefined,
  }
  const db = getPrisma()
  const [total, rows] = await Promise.all([
    db.feedback.count({ where }),
    db.feedback.findMany({
      where,
      select: { ...fields, _count: { select: { images: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ])
  const members = rows.length
    ? await db.cardMember.findMany({
        where: { openId: { in: rows.map((row) => row.openId) } },
        select: { openId: true, nickName: true },
        orderBy: { lastSeenAt: 'desc' },
        distinct: ['openId'],
      })
    : []
  const names = new Map(members.map((m) => [m.openId, m.nickName]))
  adminOk<ListResult<BeforeJson<FeedbackRow, 'createdAt' | 'notifiedAt'>>>(res, {
    total,
    page,
    pageSize,
    list: rows.map(({ _count, content, ...row }) => ({
      ...row,
      status: row.status as FeedbackStatus,
      nickName: names.get(row.openId) ?? '',
      imageCount: _count.images,
      summary: Array.from(content).slice(0, 100).join(''),
    })),
  })
})

adminFeedbacksRouter.get(['/feedbacks', '/users/:openId/feedbacks'], adminAuthMiddleware, list)
adminFeedbacksRouter.get(
  '/feedbacks/:id',
  adminAuthMiddleware,
  handle(async (req, res) => {
    const row = await getPrisma().feedback.findUnique({
      where: { id: String(req.params.id) },
      select: {
        ...fields,
        adminNote: true,
        handledBy: true,
        handledAt: true,
        images: {
          select: { position: true, url: true, password: true },
          orderBy: { position: 'asc' },
        },
      },
    })
    if (!row) return adminFail(res, 404, 404, '反馈不存在')
    res.set('Cache-Control', 'private, no-store')
    const { images, ...detail } = row
    adminOk<BeforeJson<FeedbackDetail, 'createdAt' | 'notifiedAt' | 'handledAt'>>(res, {
      ...detail,
      status: detail.status as FeedbackStatus,
      imageCount: images.length,
      hostedImages: images.filter((img): img is typeof img & { url: string } => Boolean(img.url)),
      imageUrls: images
        .filter((img) => !img.url)
        .map((img) => `/admin/feedbacks/${row.id}/images/${img.position}`),
    })
  }),
)

adminFeedbacksRouter.get(
  '/feedbacks/:id/images/:position',
  adminAuthMiddleware,
  handle(async (req, res) => {
    if (!/^[0-2]$/.test(String(req.params.position)))
      return adminFail(res, 400, 400, '图片序号无效')
    const image = await getPrisma().feedbackImage.findUnique({
      where: {
        feedbackId_position: {
          feedbackId: String(req.params.id),
          position: Number(req.params.position),
        },
      },
    })
    if (!image?.data || !['jpeg', 'png', 'gif', 'webp'].includes(image.format))
      return adminFail(res, 404, 404, '图片不存在')
    res
      .set({ 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' })
      .vary('Authorization')
      .type('image/' + image.format)
      .send(image.data)
  }),
)

adminFeedbacksRouter.post(
  '/feedbacks/:id/status',
  adminAuthMiddleware,
  handle(async (req, res) => {
    const { status, adminNote, handledAt } = req.body ?? {}
    if (
      !statuses.includes(status) ||
      typeof adminNote !== 'string' ||
      adminNote.length > 2000 ||
      (handledAt !== null &&
        (typeof handledAt !== 'string' || !Number.isFinite(Date.parse(handledAt))))
    ) {
      return adminFail(res, 400, 400, '请检查处理状态和备注（最多 2000 字）')
    }
    // 以打开抽屉时的处理时间作版本，防止覆盖另一位管理员刚保存的备注。
    const result = await getPrisma().feedback.updateMany({
      where: {
        id: String(req.params.id),
        handledAt: handledAt === null ? null : new Date(handledAt),
      },
      data: {
        status,
        adminNote: adminNote.trim() || null,
        handledAt: new Date(),
        handledBy: getAdminId(req),
      },
    })
    if (!result.count) return adminFail(res, 409, 409, '反馈已变更或不存在，请重新打开后再处理')
    adminOk<FeedbackSaved>(res, { saved: true })
  }),
)
