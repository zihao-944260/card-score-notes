import dotenv from 'dotenv'
import express from 'express'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { PrismaClient } from '@prisma/client'
import * as database from '../db/prisma'
import { adminRouter } from './index'
import { signAdminJwt } from './token'

// FEEDBACK_DB_TEST=1 时使用已迁移的本地 MySQL，路由与夹具共用事务，结束后回滚。
it.runIf(process.env.FEEDBACK_DB_TEST === '1')(
  '反馈查询、图片鉴权、处理留痕和并发保护',
  async () => {
    dotenv.config()
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) {
      throw new Error('反馈集成测试仅允许本机数据库')
    }
    const db = new PrismaClient()
    const rollback = new Error('rollback feedback fixtures')
    const app = express()
    app.use(express.json())
    app.use('/api/admin', adminRouter)
    const server = app.listen(0, '127.0.0.1')
    try {
      await new Promise<void>((resolve) => server.once('listening', resolve))
      const { port } = server.address() as { port: number }
      const base = `http://127.0.0.1:${port}/api`
      await db.$transaction(
        async (tx) => {
          vi.spyOn(database, 'getPrisma').mockReturnValue(tx as PrismaClient)
          const openId = randomUUID()
          const admin = await tx.adminUser.create({
            data: {
              username: openId.slice(0, 25),
              displayName: '测试管理员',
              passwordHash: 'disabled',
              credentialsChangedAt: new Date(0),
            },
          })
          const headers = {
            Authorization: 'Bearer ' + signAdminJwt(admin.id),
            'Content-Type': 'application/json',
          }
          const get = (path: string) => fetch(base + path, { headers })
          const bytes = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
            'base64',
          )
          const item = await tx.feedback.create({
            data: {
              openId,
              clientToken: openId,
              minuteBucket: 1,
              content: '回归测试',
              createdAt: new Date('2026-12-12T16:00:00Z'),
              images: {
                create: [2, 0, 1].map((position) => ({ position, format: 'png', data: bytes })),
              },
            },
          })
          const path = '/admin/feedbacks/' + item.id
          const query = new URLSearchParams({
            openId,
            category: '未分类',
            keyword: '回归',
            createdFrom: '2026-12-13',
            createdTo: '2026-12-13',
            status: 'new',
          })
          const getList = async (url: string) =>
            (await get(url)).json() as Promise<{ data: { total: number; list: unknown[] } }>
          const list = await getList('/admin/feedbacks?' + query)
          expect(list.data.total).toBe(1)
          expect(list.data.list[0]).toMatchObject({
            id: item.id,
            imageCount: 3,
            summary: '回归测试',
          })
          expect(list.data.list[0]).not.toHaveProperty('images')
          expect(
            (await getList('/admin/users/' + openId + '/feedbacks?openId=other')).data.total,
          ).toBe(1)
          const detail = await (await get(path)).text()
          expect(detail.length).toBeLessThan(100000)
          expect(JSON.parse(detail).data.imageUrls).toEqual(
            [0, 1, 2].map((i) => path + '/images/' + i),
          )
          for (const url of JSON.parse(detail).data.imageUrls) {
            expect((await fetch(base + url)).status).toBe(401)
            const response = await get(url)
            expect(response.headers.get('content-type')).toBe('image/png')
            expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
          }
          const hosted = {
            position: 0,
            url: 'https://img.scdn.io/p/test.webp',
            password: randomUUID(),
          }
          await tx.feedbackImage.update({
            where: { feedbackId_position: { feedbackId: item.id, position: 0 } },
            data: { url: hosted.url, password: hosted.password, data: null },
          })
          const publicImage = {
            position: 1,
            url: 'https://img.scdn.io/i/test.webp',
            password: null,
          }
          await tx.feedbackImage.update({
            where: { feedbackId_position: { feedbackId: item.id, position: 1 } },
            data: { url: publicImage.url, data: null },
          })
          const updated = await get(path)
          expect(updated.headers.get('cache-control')).toContain('no-store')
          expect(await updated.json()).toMatchObject({
            data: {
              hostedImages: [hosted, publicImage],
              imageUrls: [path + '/images/2'],
              imageCount: 3,
            },
          })
          expect((await get(path + '/images/0')).status).toBe(404)
          expect(JSON.stringify(await getList('/admin/feedbacks?' + query))).not.toContain(
            hosted.password,
          )
          const save = (status: string) =>
            fetch(base + path + '/status', {
              method: 'POST',
              headers,
              body: JSON.stringify({ status, adminNote: '已核对', handledAt: null }),
            })
          expect((await save('bad')).status).toBe(400)
          expect((await save('resolved')).status).toBe(200)
          expect((await save('ignored')).status).toBe(409)
          const saved = await (await get(path)).json()
          expect(saved).toMatchObject({
            data: {
              handledBy: admin.id,
              handledAt: expect.any(String),
              status: 'resolved',
              adminNote: '已核对',
            },
          })
          expect((await getList('/admin/feedbacks?' + query)).data.total).toBe(0)
          throw rollback
        },
        { timeout: 15000 },
      )
    } catch (err) {
      if (err !== rollback) throw err
    } finally {
      vi.restoreAllMocks()
      server.close()
      await db.$disconnect()
    }
  },
  20000,
)
