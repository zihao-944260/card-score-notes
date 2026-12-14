import { once } from 'node:events'
import express from 'express'
import { expect, it, vi } from 'vitest'
import { signJwt } from '../auth/middleware'
import { netCentByRoomForOpenId } from '../admin/agg'
import { getPrisma } from '../db/prisma'
import { statsRouter } from './stats'

const db = vi.hoisted(() => ({
  cardMember: { findMany: vi.fn(), count: vi.fn().mockResolvedValue(2) },
  cardRoom: { findUnique: vi.fn().mockResolvedValue(null), findMany: vi.fn(), count: vi.fn() },
  cardSettlement: { findMany: vi.fn() },
  cardClaim: { findMany: vi.fn().mockResolvedValue([]) },
}))
vi.mock('../db/prisma', () => ({ getPrisma: () => db }))

it('两个战绩入口按首条计算，后台累加重复项并区分未结算和平局', async () => {
  const openId = 'me'
  const values = [
    [
      { openId, netCent: 9 },
      { openId, netCent: 4 },
    ],
    JSON.stringify([{ openId, netCent: -3 }]),
    [{ openId, netCent: 0 }],
    null,
    [{ openId: 'other', netCent: 8 }],
  ]
  const rows = values.map((balances, i) => ({
    roomId: String(i),
    balances,
    round: 1,
    createdAt: new Date(),
  }))
  const rooms = rows.map((r) => ({ id: r.roomId, status: 'archived', members: [] }))
  db.cardMember.findMany.mockResolvedValue(rows)
  db.cardRoom.findMany.mockResolvedValue(rooms)
  db.cardRoom.count.mockResolvedValue(rows.length)
  db.cardSettlement.findMany.mockResolvedValue(rows)
  const server = express().use(express.json(), statsRouter).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const { port } = server.address() as { port: number }
    for (const path of ['me', 'me/rooms']) {
      const response = await fetch('http://127.0.0.1:' + port + '/' + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + signJwt(openId) },
      })
      expect(response.status).toBe(200)
      type Rooms = Array<{ myNetCent: number }>
      const { data } = (await response.json()) as {
        data: { rooms?: Rooms; items: Rooms; summary?: unknown }
      }
      expect(data.summary ?? data).toMatchObject({
        totalRounds: values.length,
        winRate: 0.5,
        totalNetCent: 6,
      })
      expect((data.rooms ?? data.items).map((item) => item.myNetCent)).toEqual([9, -3, 0, 0, 0])
    }
    const nets = await netCentByRoomForOpenId(
      getPrisma(),
      [...rows.map((r) => r.roomId), 'pending'],
      openId,
    )
    expect(nets).toEqual({ '0': 13, '1': -3, '2': 0, '3': 0, '4': 0, pending: null })
  } finally {
    server.close()
  }
})
