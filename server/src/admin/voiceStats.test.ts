import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express from 'express'
import dotenv from 'dotenv'
import { it, expect } from 'vitest'
import { getPrisma, disconnectPrisma } from '../db/prisma'
import { claimRouter } from '../routes/claims'
import { signJwt } from '../auth/middleware'
import { voiceStatsRouter } from './voiceStats'
import { signAdminJwt } from './token'
import { beijingDateLabel } from './time'
import type { VoiceDay, VoiceDetail } from './contracts'

it.skipIf(process.env.VOICE_INTEGRATION !== '1')(
  '播报上报按流水去重，缓存与实际请求分开统计',
  async () => {
    dotenv.config()
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname))
      throw new Error('仅限本地测试')
    const db = getPrisma()
    const app = express()
    app.use(express.json())
    app.use('/stats', voiceStatsRouter)
    app.use(claimRouter)
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port
    const id = randomUUID()
    const user = 'voice_' + id
    const claims = Array.from({ length: 4 }, () => randomUUID())
    const headers = { authorization: 'Bearer ' + signAdminJwt(id) }
    const today = async () => {
      const res = await fetch(base + '/stats?days=7', { headers })
      expect(res.status).toBe(200)
      return ((await res.json()) as { data: { list: VoiceDay[] } }).data.list[0]
    }
    try {
      await db.adminUser.create({
        data: {
          id,
          username: id.slice(0, 28),
          passwordHash: '!',
          displayName: '测试',
          credentialsChangedAt: new Date(0),
        },
      })
      await db.cardRoom.create({
        data: {
          id,
          code: id.slice(0, 4),
          ownerOpenId: user,
          members: {
            create: [
              { openId: user, personalVoice: true },
              { openId: id, nickName: '小明🐱' },
            ],
          },
        },
      })
      await db.cardClaim.createMany({
        data: claims.map((claim) => ({
          id: claim,
          roomId: id,
          round: 1,
          fromOpenId: id,
          toOpenId: user,
          creatorOpenId: id,
          clientToken: claim,
          amountCent: 20,
        })),
      })
      const report = (i: number, source: string, actor = user) =>
        fetch(base + '/' + id + '/claims/' + claims[i] + '/voice-played', {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + signJwt(actor),
            'content-type': 'application/json',
          },
          body: JSON.stringify({ source }),
        })
      expect((await fetch(base + '/stats')).status).toBe(401)
      expect((await fetch(base + '/stats?days=999', { headers })).status).toBe(400)
      const before = await today()
      expect((await report(0, 'xfyun')).status).toBe(400)
      expect((await report(0, 'local', id)).status).toBe(404)
      const requests = await Promise.all(
        ['local', 'server', 'fresh', 'shared']
          .map((kind, i) => report(i, kind))
          .concat(report(0, 'local')),
      )
      expect(requests.every((r) => r.ok)).toBe(true)
      await db.voiceMetric.create({
        data: {
          id,
          day: beijingDateLabel(new Date()),
          kind: 'xfyun',
          content: '收到小明转送二十分。',
          recordedAt: new Date(),
          roomCode: id.slice(0, 4),
        },
      })
      const details = base + '/stats/details?day=' + before.day + '&filter='
      expect((await fetch(details + 'xfyun')).status).toBe(401)
      expect((await fetch(details + 'start', { headers })).status).toBe(400)
      const list = async (filter: string) => {
        const res = await fetch(details + filter, { headers })
        expect(res.status).toBe(200)
        return ((await res.json()) as { data: { list: VoiceDetail[] } }).data.list
      }
      const expected = {
        content: '收到小明转送二十分。',
        roomCode: id.slice(0, 4),
        recordedAt: expect.any(String),
      }
      expect(await list('xfyun')).toContainEqual({ ...expected, id, kind: 'xfyun' })
      const cached = await list('cache')
      expect(cached).toContainEqual({ ...expected, id: 'play:' + claims[0], kind: 'local' })
      expect(cached.every((row) => ['local', 'server'].includes(row.kind))).toBe(true)
      expect((await list('plays')).some((row) => row.kind === 'xfyun')).toBe(false)
      expect(await today()).toEqual({
        day: before.day,
        plays: before.plays + 4,
        local: before.local + 1,
        server: before.server + 1,
        shared: before.shared + 1,
        xfyun: before.xfyun + 1,
      })
    } finally {
      server.close()
      await db.voiceMetric.deleteMany({
        where: { id: { in: [id, ...claims.map((c) => 'play:' + c)] } },
      })
      await db.cardClaim.deleteMany({ where: { roomId: id } })
      await db.cardMember.deleteMany({ where: { roomId: id } })
      await db.cardRoom.deleteMany({ where: { id } })
      await db.adminUser.deleteMany({ where: { id } })
      await disconnectPrisma()
    }
  },
)
