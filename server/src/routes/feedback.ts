import { json, Router, type Response } from 'express'
import { Prisma } from '@prisma/client'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { parseImages } from '../feedback/images'
import { hostPhotos, issueReceipt, consumeReceipt, UploadError } from '../feedback/hosting'

function fail(res: Response, err: unknown) {
  if (!(err instanceof UploadError)) console.error('[feedback] 保存反馈失败')
  const { status, message } =
    err instanceof UploadError ? err : new UploadError(500, '反馈保存失败，请稍后重试')
  res.status(status).json({ code: status, message, data: null, serverTime: Date.now() })
}

async function checkQuota(openId: string) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (await getPrisma().feedback.count({ where: { openId, createdAt: { gte: start } } }))
    throw new UploadError(429, '每天只能提交一篇意见反馈，请明天再试')
}

function validatePhotos(input: unknown) {
  try {
    return parseImages(input)
  } catch (err) {
    throw new UploadError(400, (err as Error).message)
  }
}

export const feedbackRouter = Router()

feedbackRouter.post('/images', authMiddleware, json({ limit: '9mb' }), async (req, res) => {
  try {
    const openId = getOpenId(req)
    const photos = validatePhotos(req.body?.images)
    if (!photos.length) throw new UploadError(400, '请选择图片')
    await checkQuota(openId)
    const images = await hostPhotos(openId, photos)
    res.set('Cache-Control', 'no-store').json({
      code: 0,
      data: { imageToken: await issueReceipt(openId, images) },
      serverTime: Date.now(),
    })
  } catch (err) {
    fail(res, err)
  }
})

feedbackRouter.post('/', authMiddleware, json({ limit: '9mb' }), async (req, res) => {
  const { content, clientToken, title, category, imageToken, images = [] } = req.body ?? {}
  if (
    typeof content !== 'string' ||
    !content.trim() ||
    content.length > 1000 ||
    typeof clientToken !== 'string' ||
    !/^[\w-]{1,64}$/.test(clientToken)
  ) {
    res.status(400).json({
      code: 400,
      message: '请填写 1 至 1000 字的反馈内容',
      data: null,
      serverTime: Date.now(),
    })
    return
  }

  // Older clients submit only content and clientToken.
  const legacy =
    title === undefined &&
    category === undefined &&
    req.body.images === undefined &&
    imageToken === undefined
  if (
    !legacy &&
    (typeof title !== 'string' || !title.trim() || title.length > 80 || /[\r\n]/.test(title))
  ) {
    res.status(400).json({
      code: 400,
      message: '请用 1 至 80 字写一句话标题',
      data: null,
      serverTime: Date.now(),
    })
    return
  }
  if (category != null && !['展示问题', '逻辑问题', '建议', '其他'].includes(category)) {
    res
      .status(400)
      .json({ code: 400, message: '请选择有效的反馈类型', data: null, serverTime: Date.now() })
    return
  }
  const openId = getOpenId(req)
  const feedback = getPrisma().feedback
  try {
    if (imageToken !== undefined && req.body.images !== undefined)
      throw new UploadError(400, '请只提交一种图片来源')
    await checkQuota(openId)
    let attachments =
      imageToken === undefined ? await hostPhotos(openId, validatePhotos(images)) : []
    if (attachments.length) await checkQuota(openId)
    const save = (client: Prisma.TransactionClient) =>
      client.feedback.create({
        data: {
          openId,
          title: title?.trim(),
          category,
          images: { create: attachments },
          clientToken,
          content: content.trim(),
          minuteBucket: Math.floor(Date.now() / 60000),
        },
      })
    try {
      if (imageToken === undefined) await save(getPrisma())
      else
        await getPrisma().$transaction(async (tx) => {
          attachments = await consumeReceipt(tx, openId, imageToken)
          await save(tx)
        })
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err
      const previous = await feedback.findUnique({
        include: { images: { orderBy: { position: 'asc' } } },
        where: { openId_clientToken: { openId, clientToken } },
      })
      if (
        !previous ||
        previous.content !== content.trim() ||
        previous.title !== (title?.trim() ?? null) ||
        previous.category !== (category ?? null) ||
        previous.images.length !== attachments.length ||
        previous.images.some((img, i) => img.url !== attachments[i].url)
      ) {
        res.status(429).json({
          code: 429,
          message: '提交过于频繁，请稍后再试',
          data: null,
          serverTime: Date.now(),
        })
        return
      }
    }
    res.json({ code: 0, data: null, serverTime: Date.now() })
  } catch (err) {
    fail(res, err)
  }
})
