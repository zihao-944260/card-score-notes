import { once } from 'node:events'
import express from 'express'
import { expect, it, vi } from 'vitest'
import { signJwt } from '../auth/middleware'
import { netCentByRoomForOpenId } from '../admin/agg'
import { getPrisma } from '../db/prisma'
import { statsRouter } from './stats'

const db = vi.hoisted(() => ({
  cardMember: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn().mockResolvedValue(2) },
  cardRoom: { findUnique: vi.fn().mockResolvedValue(null), findMany: vi.fn(), count: vi.fn() },
  cardSettlement: { findMany: vi.fn(), findUnique: vi.fn() },
  gameNote: {
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  },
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

it('随记仅限本人当局，平局可写，拒绝越权、空白及超长内容', async () => {
  const server = express().use(express.json(), statsRouter).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const { port } = server.address() as { port: number }
    const call = async (action: string, content?: string, actor = 'me') =>
      fetch('http://127.0.0.1:' + port + '/me/note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + signJwt(actor) },
        body: JSON.stringify({ action, content, settlementId: 'game', openId: 'someone-else' }),
      })
    db.cardSettlement.findUnique.mockResolvedValue({
      roomId: 'room',
      balances: JSON.stringify([{ openId: 'me', netCent: 0 }]),
    })
    db.cardMember.findUnique.mockResolvedValue({ openId: 'me' })
    for (const action of ['read', 'save', 'delete'])
      expect((await call(action, 'text', 'other')).status).toBe(403)
    expect((await call('save', '  ')).status).toBe(400)
    expect((await call('save', '字'.repeat(201))).status).toBe(400)
    expect(db.gameNote.upsert).not.toHaveBeenCalled()
    const note = '👩‍👧'.repeat(200)
    expect((await call('save', ' ' + note + ' ')).status).toBe(200)
    const key = { settlementId: 'game', openId: 'me' }
    expect(db.gameNote.upsert).toHaveBeenCalledWith({
      where: { openId_settlementId: key },
      create: { ...key, content: note },
      update: { content: note },
    })
    db.gameNote.findUnique.mockResolvedValue({ content: note })
    expect(await (await call('read')).json()).toMatchObject({ data: { note } })
    expect(db.gameNote.findUnique).toHaveBeenCalledWith({ where: { openId_settlementId: key } })
    expect((await call('delete')).status).toBe(200)
    expect(db.gameNote.deleteMany).toHaveBeenCalledWith({ where: key })
  } finally {
    server.close()
  }
})

it('月度查询限定当前账号和时间范围，只返回自己的已结算分数和当月活动房间', async () => {
  const start = Date.UTC(2026, 11, 1)
  const end = Date.UTC(2027, 0, 1)
  const at = new Date(start)
  const base = {
    id: 'a',
    title: '房间',
    round: 3,
    status: 'active',
    updatedAt: at,
    _count: { members: 2 },
  }
  db.cardRoom.findMany.mockResolvedValueOnce([
    {
      ...base,
      settlements: [
        {
          id: 's',
          notes: [{ content: '我的随记' }],
          round: 1,
          createdAt: at,
          balances: [
            { openId: 'me', netCent: 9 },
            { openId: 'other', netCent: -9 },
          ],
        },
        { id: 't', round: 2, createdAt: at, balances: [{ openId: 'other', netCent: 10 }] },
      ],
    },
    { ...base, id: 'b', updatedAt: new Date(end), settlements: [] },
  ])
  const server = express().use(express.json(), statsRouter).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const { port } = server.address() as { port: number }
    const query = (to: number) =>
      fetch('http://127.0.0.1:' + port + '/me/monthly', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + signJwt('me'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ start, end: to, openId: 'other' }),
      })
    expect((await query(start)).status).toBe(400)
    const result = (await (await query(end)).json()) as { data: unknown }
    expect(result.data).toMatchObject([
      { settlementId: null, net: null },
      { settlementId: 's', net: 9, note: '我的随记' },
    ])
    const range = { gte: at, lt: new Date(end) }
    expect(db.cardRoom.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          members: { some: { openId: 'me' } },
          OR: [
            { status: 'active', updatedAt: range },
            { settlements: { some: { createdAt: range } } },
          ],
        },
        select: expect.objectContaining({
          settlements: expect.objectContaining({
            where: { createdAt: range },
            select: expect.objectContaining({
              notes: { where: { openId: 'me' }, select: { content: true } },
            }),
          }),
        }),
      }),
    )
  } finally {
    server.close()
  }
})
