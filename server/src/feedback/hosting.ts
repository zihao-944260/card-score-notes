import { createHash, randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { getPrisma } from '../db/prisma'
import type { parseImages } from './images'

type Photo = ReturnType<typeof parseImages>[number]
type Hosted = { position: number; format: string; url: string }

const recent = new Map<string, number[]>()

export class UploadError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function upload({ data, format, position }: Photo, signal: AbortSignal): Promise<Hosted> {
  const form = new FormData()
  form.set(
    'image',
    new Blob([new Uint8Array(data)], { type: 'image/' + format }),
    'image.' + format,
  )
  form.set('cdn_domain', 'img.scdn.io')
  const response = await fetch('https://img.scdn.io/api/v1.php', {
    method: 'POST',
    body: form,
    signal,
    redirect: 'error',
  })
  if (response.status === 429) throw new UploadError(429, '图片上传过于频繁，请稍后重试')
  if (!response.ok) throw new Error()
  const result = (await response.json()) as {
    success?: boolean
    url?: string
    data?: { url?: string }
  }
  const url = result.data?.url ?? result.url
  if (
    result.success !== true ||
    typeof url !== 'string' ||
    url.length > 512 ||
    !/^https:\/\/img\.scdn\.io\/i\/[\w-]+\.(?:webp|gif|jpe?g|png)$/i.test(url)
  )
    throw new Error()
  return { position, format, url }
}

export async function hostPhotos(openId: string, photos: Photo[]) {
  if (!photos.length) return []
  const now = Date.now()
  for (const [id, times] of recent) if (times[times.length - 1] <= now - 60000) recent.delete(id)
  const times = (recent.get(openId) ?? []).filter((t) => t > now - 60000)
  if (times.length >= 3) throw new UploadError(429, '图片上传过于频繁，请稍后重试')
  recent.set(openId, [...times, now])
  const signal = AbortSignal.timeout(40000)
  const images: Hosted[] = []
  try {
    for (const photo of photos) images.push(await upload(photo, signal))
    return images
  } catch (err) {
    if (err instanceof UploadError) throw err
    throw new UploadError(502, '图片上传失败，请稍后重试或移除图片')
  }
}

export async function issueReceipt(openId: string, images: Hosted[]) {
  const token = randomBytes(32).toString('base64url')
  await getPrisma().feedbackImageReceipt.create({
    data: {
      tokenHash: createHash('sha256').update(token).digest('hex'),
      openId,
      images,
      expiresAt: new Date(Date.now() + 15 * 60000),
    },
  })
  return token
}

// Delete in the feedback transaction so a failed save leaves the token usable.
export async function consumeReceipt(
  tx: Prisma.TransactionClient,
  openId: string,
  token: unknown,
): Promise<Hosted[]> {
  const invalid = new UploadError(400, '图片凭证无效或已过期，请重新提交')
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalid
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const receipt = await tx.feedbackImageReceipt.findUnique({ where: { tokenHash } })
  if (!receipt || receipt.openId !== openId || receipt.expiresAt.getTime() <= Date.now())
    throw invalid
  const deleted = await tx.feedbackImageReceipt.deleteMany({
    where: { tokenHash, expiresAt: { gt: new Date() } },
  })
  if (!deleted.count) throw invalid
  return receipt.images as Hosted[]
}

export function startReceiptCleanup() {
  const cleanup = () =>
    getPrisma()
      .feedbackImageReceipt.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      })
      .catch(() => console.error('[feedback] 清理过期图片凭证失败'))
  void cleanup()
  const timer = setInterval(cleanup, 60000)
  timer.unref()
  return () => clearInterval(timer)
}
