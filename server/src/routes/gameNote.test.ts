import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express from 'express'
import dotenv from 'dotenv'
import { it, expect } from 'vitest'
import { signJwt } from '../auth/middleware'
import { getPrisma, disconnectPrisma } from '../db/prisma'
import { statsRouter } from './stats'
import { settleRouter } from './settle'

it.skipIf(process.env.NOTE_INTEGRATION !== '1')(
  '同桌随记、同房多次结算隔离，修改删除不改变战绩',
  async () => {
    dotenv.config()
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname))
      throw Error('仅限本机数据库')
    const db = getPrisma()
    const owner = randomUUID(),
      peer = randomUUID(),
      outsider = randomUUID()
    const app = express().use(express.json()).use('/stats', statsRouter).use('/rooms', settleRouter)
    const server = app.listen(0, '127.0.0.1')
    let roomId = ''
    try {
      await once(server, 'listening')
      const { port } = server.address() as { port: number }
      const base = 'http://127.0.0.1:' + port
      const room = await db.cardRoom.create({
        data: {
          code: 'N' + randomUUID().slice(0, 3),
          ownerOpenId: owner,
          members: { create: [{ openId: owner, role: 'owner' }, { openId: peer }] },
        },
      })
      roomId = room.id
      async function settle(round: number) {
        return db.cardSettlement.create({
          data: {
            roomId,
            round,
            creatorOpenId: owner,
            balances: JSON.stringify([
              { openId: owner, netCent: round },
              { openId: peer, netCent: -round },
            ]),
            plan: '[]',
            matrix: '[]',
          },
        })
      }
      const first = await settle(1),
        second = await settle(2)
      const headers = (id: string) => ({
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + signJwt(id),
      })
      async function post(id: string, path: string, body = {}) {
        const res = await fetch(base + '/stats/me' + path, {
          method: 'POST',
          headers: headers(id),
          body: JSON.stringify(body),
        })
        return res.json() as Promise<{
          code: number
          data: {
            note: string
            totalNetCent: number
            rooms: { note: string; settlementId: string }[]
          }
        }>
      }
      const write = (id: string, settlementId: string, content: string) =>
        post(id, '/note', { action: 'save', settlementId, content, openId: peer })
      expect((await write(owner, first.id, '第一局👨‍👩‍👧')).code).toBe(0)
      expect((await write(peer, first.id, '同桌私密')).code).toBe(0)
      expect((await write(owner, second.id, '第二局')).code).toBe(0)
      expect((await write(outsider, first.id, '无权限')).code).toBe(6003)
      const stats = (await post(owner, '')).data
      expect(stats.totalNetCent).toBe(3)
      expect(stats.rooms.find((r) => r.settlementId === first.id)?.note).toBe('第一局👨‍👩‍👧')
      expect(stats.rooms.find((r) => r.settlementId === second.id)?.note).toBe('第二局')
      const history = await fetch(base + '/rooms/' + roomId + '/settlements', {
        headers: headers(peer),
      })
      expect(history.status).toBe(200)
      expect(await history.text()).not.toMatch(/第一局|同桌私密|第二局/)
      expect((await write(owner, first.id, '修改')).code).toBe(0)
      expect(
        (await post(owner, '/note', { action: 'read', settlementId: first.id })).data.note,
      ).toBe('修改')
      expect((await post(owner, '/note', { action: 'delete', settlementId: first.id })).code).toBe(
        0,
      )
      const after = (await post(owner, '')).data
      expect(after.totalNetCent).toBe(3)
      expect(after.rooms.find((r) => r.settlementId === first.id)?.note).toBe('')
      expect(after.rooms.find((r) => r.settlementId === second.id)?.note).toBe('第二局')
      expect(
        (await post(peer, '/note', { action: 'read', settlementId: first.id })).data.note,
      ).toBe('同桌私密')
    } finally {
      server.close()
      if (roomId) {
        await db.cardSettlement.deleteMany({ where: { roomId } })
        await db.cardMember.deleteMany({ where: { roomId } })
        await db.cardRoom.delete({ where: { id: roomId } })
      }
      await disconnectPrisma()
    }
  },
)
