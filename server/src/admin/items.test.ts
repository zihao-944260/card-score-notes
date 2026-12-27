import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express from 'express'
import dotenv from 'dotenv'
import { it, expect } from 'vitest'
import { getPrisma, disconnectPrisma } from '../db/prisma'
import { adminUsersRouter } from './users'
import { roomRouter } from '../routes/rooms'
import { signJwt } from '../auth/middleware'
import { itemsRouter } from './items'
import { signAdminJwt } from './token'

it.skipIf(process.env.ITEMS_INTEGRATION !== '1')(
  '后台发卡保留初始余额，并发重试仅发一次，用户完播次数只统计激励广告发卡',
  async () => {
    dotenv.config()
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname))
      throw new Error('仅限本机数据库')
    const db = getPrisma()
    const app = express()
    app.use(express.json())
    app.use('/rooms', roomRouter)
    app.use('/admin', adminUsersRouter)
    app.use(itemsRouter)
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
    const openId = 'items_' + randomUUID()
    const id = randomUUID()
    const requestId = randomUUID().replace(/-/g, '')
    const headers = {
      authorization: 'Bearer ' + signAdminJwt(id),
      'content-type': 'application/json',
    }
    const url = base + '/' + openId + '/grants'
    const post = (quantity: number, key = requestId, target = url) =>
      fetch(target, {
        method: 'POST',
        headers,
        body: JSON.stringify({ quantity, requestId: key }),
      })
    async function data(response: Promise<Response>) {
      const res = await response
      expect(res.status).toBe(200)
      return ((await res.json()) as { data: unknown }).data
    }
    const list = () => data(fetch(base + '/?keyword=' + openId, { headers }))
    try {
      await db.adminUser.create({
        data: {
          id,
          username: requestId,
          passwordHash: '!',
          displayName: '测试',
          credentialsChangedAt: new Date(0),
        },
      })
      await db.cardRoom.create({ data: { id, code: id.slice(0, 4), ownerOpenId: openId } })
      await db.cardMember.create({ data: { roomId: id, openId, nickName: '测试发放' } })
      expect((await fetch(url, { method: 'POST' })).status).toBe(401)
      expect((await post(1, requestId, base + '/missing-' + openId + '/grants')).status).toBe(404)
      for (const count of [0, -1, 1.5, 101]) expect((await post(count)).status).toBe(400)
      expect(await list()).toMatchObject({ list: [{ remaining: 3, granted: 0 }] })
      const results = await Promise.all([post(2), post(2)])
      expect(results.map((r) => r.status)).toEqual([200, 200])
      expect((await post(3)).status).toBe(409)
      expect(await list()).toMatchObject({ list: [{ remaining: 5, granted: 2 }] })
      expect(await data(fetch(url, { headers }))).toMatchObject({
        total: 1,
        list: [{ operator: requestId, quantity: 2 }],
      })
      const usageUrl = base + '/' + openId + '/usage'
      expect((await fetch(usageUrl)).status).toBe(401)
      const room = { openId, code: id.slice(0, 4), title: '周末牌局' }
      const usedAt = new Date()
      await db.voiceCardUsage.createMany({
        data: [
          { ...room, roomId: id, scope: 'room', usedAt },
          { ...room, roomId: randomUUID(), scope: null, usedAt: null },
        ],
      })
      expect(await data(fetch(usageUrl, { headers }))).toMatchObject({
        total: 2,
        list: [
          {
            roomId: id,
            code: room.code,
            title: room.title,
            scope: 'room',
            usedAt: usedAt.toISOString(),
          },
          { scope: null, usedAt: null },
        ],
      })
      expect(await data(fetch(base + '/' + id + '/usage', { headers }))).toMatchObject({
        total: 0,
        list: [],
      })
      await db.voiceWallet.update({ where: { openId }, data: { remaining: 0 } })
      expect(await data(post(4, randomUUID().replace(/-/g, '')))).toEqual({ remaining: 4 })

      const users = base + '/admin/users'
      const detail = () => data(fetch(users + '/' + openId, { headers }))
      expect(await detail()).toMatchObject({ rewardedAdCount: 0 })
      const video = (path: string, ticket?: string) =>
        data(
          fetch(base + '/rooms/voice-cards/' + path, {
            method: 'POST',
            headers: { ...headers, authorization: 'Bearer ' + signJwt(openId) },
            body: JSON.stringify({ ticket }),
          }),
        )
      const { ticket } = (await video('video')) as { ticket: string }
      expect(await detail()).toMatchObject({ rewardedAdCount: 0 })
      await Promise.all([video('reward', ticket), video('reward', ticket)])
      const second = (await video('video')) as { ticket: string }
      await video('reward', second.ticket)
      expect(await detail()).toMatchObject({ rewardedAdCount: 2 })
      expect(
        await data(fetch(users + '?keyword=' + openId + '&sort=rewardedAdCount:desc', { headers })),
      ).toMatchObject({ list: [{ openId, rewardedAdCount: 2 }] })
    } finally {
      server.close()
      await db.voiceCardUsage.deleteMany({ where: { openId } })
      await db.voiceCardGrant.deleteMany({ where: { openId } })
      await db.voiceWallet.deleteMany({ where: { openId } })
      await db.cardMember.deleteMany({ where: { openId } })
      await db.cardRoom.deleteMany({ where: { id, ownerOpenId: openId } })
      await db.adminUser.deleteMany({ where: { id } })
      await disconnectPrisma()
    }
  },
)
