import { createHash, randomUUID } from 'node:crypto'
import express from 'express'
import { afterEach, expect, it, vi } from 'vitest'
import { signJwt, verifyJwt } from '../auth/middleware'
import { feedbackRouter } from '../routes/feedback'

const db = vi.hoisted(() => ({ count: vi.fn(), create: vi.fn() }))
const receipts = vi.hoisted(() => ({ create: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() }))
vi.mock('../db/prisma', () => ({
  getPrisma: () => ({
    feedback: db,
    feedbackImageReceipt: receipts,
    $transaction: (callback: (tx: object) => unknown) =>
      callback({ feedback: db, feedbackImageReceipt: receipts }),
  }),
}))
const localFetch = fetch
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const url = 'https://img.scdn.io/i/demo.webp'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function run(
  test: (post: (path: string, body: object, id?: string) => Promise<Response>) => Promise<void>,
) {
  const app = express()
  app.use('/feedback', feedbackRouter)
  const server = app.listen(0, '127.0.0.1')
  const user = randomUUID()
  try {
    await new Promise<void>((resolve) => server.once('listening', resolve))
    const { port } = server.address() as { port: number }
    await test((path, body, id = user) =>
      localFetch(`http://127.0.0.1:${port}/feedback${path}`, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
          'Content-Type': 'application/json',
          Authorization: id ? 'Bearer ' + signJwt(id) : '',
        },
      }),
    )
  } finally {
    server.close()
  }
}

const fields = { title: 'test', content: 'test', clientToken: 'test' }
it('uploads public photos once and stores only verified references', async () => {
  const upstream = vi.fn().mockResolvedValue(Response.json({ success: true, data: { url } }))
  vi.stubGlobal('fetch', upstream)
  await run(async (post) => {
    const response = await post('/images', { images: [png] })
    expect(response.status).toBe(200)
    const {
      data: { imageToken },
    } = (await response.json()) as { data: { imageToken: string } }
    expect(imageToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(verifyJwt(imageToken)).toBeNull()
    const record = receipts.create.mock.calls[0][0].data
    expect(record.tokenHash).toBe(createHash('sha256').update(imageToken).digest('hex'))
    expect(record.expiresAt.getTime() - Date.now()).toBeGreaterThan(14 * 60000)
    receipts.findUnique.mockResolvedValue(record)
    receipts.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 })
    const form = upstream.mock.calls[0][1].body as FormData
    expect(form.has('password_enabled')).toBe(false)
    expect(form.has('image_password')).toBe(false)
    expect(form.get('image')).toBeInstanceOf(Blob)
    expect((await post('', { ...fields, imageToken }, 'other')).status).toBe(400)
    expect((await post('', { ...fields, imageToken: imageToken + 'x' })).status).toBe(400)
    receipts.findUnique.mockResolvedValueOnce({ ...record, expiresAt: new Date(0) })
    expect((await post('', { ...fields, imageToken })).status).toBe(400)
    expect(receipts.deleteMany).not.toHaveBeenCalled()
    expect((await post('', { ...fields, imageToken })).status).toBe(200)
    expect((await post('', { ...fields, imageToken })).status).toBe(400)
    expect(db.create).toHaveBeenCalledTimes(1)
    expect(upstream).toHaveBeenCalledTimes(1)
    expect(db.create.mock.calls[0][0].data.images.create).toEqual([
      { url, format: 'png', position: 0 },
    ])
  })
})

it('checks authorization, image limits and quota before upload, rejects protected links and never falls back to blobs', async () => {
  const upstream = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: true, url: url.replace('/i/', '/p/') }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ success: true, url }))
  vi.stubGlobal('fetch', upstream)
  await run(async (post) => {
    const body = { images: [png] }
    expect((await post('/images', body, '')).status).toBe(401)
    expect((await post('/images', { images: [url] })).status).toBe(400)
    expect((await post('/images', { images: Array(4).fill(png) })).status).toBe(400)
    db.count.mockResolvedValueOnce(1)
    expect((await post('/images', body)).status).toBe(429)
    expect(upstream).not.toHaveBeenCalled()
    expect((await post('/images', body)).status).toBe(502)
    expect((await post('', { ...fields, ...body })).status).toBe(429)
    expect(db.create).not.toHaveBeenCalled()
    expect((await post('', { ...fields, ...body })).status).toBe(200)
    expect(db.create.mock.calls[0][0].data.images.create[0]).not.toHaveProperty('data')
    expect((await post('/images', body)).status).toBe(429)
    expect((await post('', fields)).status).toBe(200)
  })
})
