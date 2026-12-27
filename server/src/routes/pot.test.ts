import dualModeCases from '../ledger/dualModeCases.json'
import type { Balance, Transfer } from '../ledger/cardLedger'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { once } from 'node:events'
import WebSocket, { WebSocketServer } from 'ws'
import { init, closeAll } from '../ws/roomChannel'
import express from 'express'
import type { Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import dotenv from 'dotenv'
import { getPrisma, disconnectPrisma } from '../db/prisma'
import * as speech from '../services/transferVoice'
import { signJwt } from '../auth/middleware'
import { potRouter } from './pot'
import { settleRouter } from './settle'
import { claimRouter } from './claims'
import { roomRouter } from './rooms'
import { debuggerRouter } from './debugger'

// 显式开启，使用本机 MySQL；仅创建和清理本测试自己的房间。
const enabled = process.env.POT_INTEGRATION === '1'
describe.skipIf(!enabled)('房间账本与真实数据库事务', () => {
  let server: Server
  let base: string
  let wss: WebSocketServer
  const rooms: string[] = []
  const owner = `pot-test-${randomUUID()}`
  const peer = `pot-test-${randomUUID()}`
  const newcomer = `pot-test-${randomUUID()}`
  beforeAll(async () => {
    dotenv.config()
    if (!['localhost', '127.0.0.1'].includes(new URL(process.env.DATABASE_URL!).hostname)) {
      throw new Error('底池集成测试仅允许本机数据库')
    }
    const app = express()
    app.use(express.json(), potRouter, settleRouter, claimRouter, roomRouter)
    app.use('/debugger', debuggerRouter)
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    wss = new WebSocketServer({ server })
    init(wss)
    const address = server.address() as { port: number }
    base = `http://127.0.0.1:${address.port}`
  })
  afterAll(async () => {
    closeAll()
    wss?.close()
    const db = getPrisma()
    for (const roomId of rooms) {
      await db.cardSettlement.deleteMany({ where: { roomId } })
      await db.cardClaim.deleteMany({ where: { roomId } })
      await db.cardPotHand.deleteMany({ where: { roomId } })
      await db.cardMember.deleteMany({ where: { roomId } })
      await db.cardRoom.delete({ where: { id: roomId } })
    }
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()))
    await disconnectPrisma()
  })
  async function createRoom(solo = false) {
    const db = getPrisma()
    // 事务逻辑不依赖四位数字房号，测试使用独立命名空间避免占用真实房号。
    let code: string
    do {
      code = `T${randomUUID().slice(0, 3)}`
    } while (await db.cardRoom.findUnique({ where: { code } }))
    const room = await db.cardRoom.create({
      data: {
        code,
        ownerOpenId: owner,
        potEnabled: false,
        potStakeCent: 5,
        members: {
          create: [
            { openId: owner, nickName: '房主', role: 'owner', seatNo: 1 },
            ...(solo ? [] : [{ openId: peer, nickName: '玩家', seatNo: 2 }]),
          ],
        },
      },
    })
    rooms.push(room.id)
    return room.id
  }
  async function post(room: string, path: string, body = {}, actor = owner) {
    const response = await fetch(`${base}/${room}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(actor)}` },
      body: JSON.stringify(body),
    })
    return response.json() as Promise<{
      code: number
      data: { hand: { id: string; handNo: number; totalCent: number } }
    }>
  }

  async function join(roomId: string, actor: string) {
    const response = await fetch(`${base}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(actor)}` },
      body: JSON.stringify({ roomId, nickName: '新玩家' }),
    })
    return response.json() as Promise<{ code: number }>
  }
  async function current(roomId: string) {
    return getPrisma().cardPotHand.findFirstOrThrow({ where: { roomId, status: 'open' } })
  }

  it('激励视频每个凭证只发一张，拒绝跨账号领取', async () => {
    const openId = 'reward-' + randomUUID()
    const db = getPrisma()
    async function post(path: string, ticket?: string, actor = openId) {
      const res = await fetch(base + '/voice-cards/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + signJwt(actor) },
        body: JSON.stringify({ ticket, quantity: 100 }),
      })
      return res.json() as Promise<{ code: number; data: { ticket: string; remaining: number } }>
    }
    try {
      const { ticket } = (await post('video')).data
      expect((await post('reward', ticket, peer)).code).toBe(6010)
      expect((await post('reward', ticket + 'x')).code).toBe(6010)
      const results = await Promise.all([post('reward', ticket), post('reward', ticket)])
      expect(results.map((r) => r.data.remaining)).toEqual([4, 4])
      const next = (await post('video')).data.ticket
      expect((await post('reward', next)).data.remaining).toBe(5)
      expect(await db.voiceCardGrant.count({ where: { openId } })).toBe(2)
    } finally {
      await db.voiceCardGrant.deleteMany({ where: { openId } })
      await db.voiceWallet.deleteMany({ where: { openId } })
    }
  })

  it('播报卡按账号和房间扣减，防止重复和跨房超扣', async () => {
    const balance = async (actor = owner) => {
      const res = await fetch(base + '/voice-cards', {
        headers: { Authorization: 'Bearer ' + signJwt(actor) },
      })
      return ((await res.json()) as { data: { remaining: number } }).data.remaining
    }
    const first = await createRoom()
    const toggle = (
      room: string,
      scope = 'personal',
      enabled = true,
      consume = true,
      actor = owner,
    ) => post(room, 'room-voice', { scope, enabled, consume }, actor)
    try {
      expect(await balance()).toBe(3)
      expect((await toggle(first, 'personal', true, false)).code).not.toBe(0)
      expect((await toggle(first, 'room', true, true, peer)).code).not.toBe(0)
      expect((await toggle(first, 'room', false)).code).toBe(0)
      expect(await balance()).toBe(3)
      const repeated = await Promise.all([toggle(first, 'room'), toggle(first, 'room')])
      expect(repeated.map((r) => r.code)).toEqual([0, 0])
      expect(await balance()).toBe(2)
      expect((await toggle(first, 'personal', true, true, peer)).code).not.toBe(0)
      expect(await balance(peer)).toBe(3)
      expect((await toggle(first, 'room', false, false)).code).toBe(0)
      expect((await toggle(first, 'personal', true, false)).code).toBe(0)
      expect((await toggle(first, 'personal', true, true, peer)).code).toBe(0)
      expect(await balance(peer)).toBe(2)
      expect(await balance()).toBe(2)
      const others = [await createRoom(), await createRoom(), await createRoom()]
      const results = await Promise.all(others.map((r) => toggle(r)))
      expect(results.filter((r) => r.code === 0)).toHaveLength(2)
      expect(await balance()).toBe(0)
      expect((await toggle(first, 'personal', false, false)).code).toBe(0)
      expect((await toggle(first, 'personal', true, false)).code).toBe(0)
      expect((await toggle(first, 'room', true, false)).code).toBe(0)
      expect(await balance()).toBe(0)
      const usage = getPrisma().voiceCardUsage
      const records = await usage.findMany({ where: { openId: owner } })
      expect(records).toHaveLength(3)
      expect(records.find((row) => row.roomId === first)).toMatchObject({
        scope: 'room',
        usedAt: expect.any(Date),
      })
      expect(await usage.findMany({ where: { openId: peer } })).toMatchObject([
        { roomId: first, scope: 'personal', usedAt: expect.any(Date) },
      ])
    } finally {
      await getPrisma().voiceCardUsage.deleteMany({ where: { openId: { in: [owner, peer] } } })
      await getPrisma().voiceWallet.deleteMany({ where: { openId: { in: [owner, peer] } } })
    }
  })

  it.each(dualModeCases)('双模式 · 服务端 · $name', async (scenario) => {
    const roomId = await createRoom()
    const db = getPrisma()
    const ids = [owner, peer, newcomer, randomUUID()]
    for (let i = 2; i < scenario.members; i++) expect((await join(roomId, ids[i])).code).toBe(0)
    const rate = () => post(roomId, 'conversion-rate', { conversionRate: scenario.rate })
    expect((await rate()).code).toBe(0)
    expect((await rate()).code).toBe(6011)
    for (const payment of scenario.payments) {
      const clientToken = randomUUID()
      const pay = () =>
        post(
          roomId,
          'claims',
          { toOpenId: ids[payment.to], amountCent: payment.amount, clientToken },
          ids[payment.from],
        )
      expect((await pay()).code).toBe(0)
      if (payment.repeat) expect((await pay()).code).toBe(6007)
      if (payment.withdraw) {
        const row = await db.cardClaim.findFirstOrThrow({ where: { roomId, clientToken } })
        expect((await post(roomId, `claims/${row.id}/withdraw`, {}, ids[payment.from])).code).toBe(
          0,
        )
      }
    }
    if (scenario.stake)
      expect(
        (await post(roomId, 'pot-settings', { enabled: true, stakeCent: scenario.stake })).code,
      ).toBe(0)
    for (const [i, winner] of scenario.winners.entries()) {
      if (i === 1 && scenario.joinAfterFirst) expect((await join(roomId, newcomer)).code).toBe(0)
      const hand = await current(roomId)
      expect(hand.totalCent).toBe(
        (scenario.members + (i >= 1 && scenario.joinAfterFirst ? 1 : 0)) * scenario.stake,
      )
      expect((await post(roomId, 'pot/claim', { handId: hand.id }, ids[winner])).code).toBe(0)
    }
    expect((await post(roomId, 'settle')).code).toBe(0)
    expect(
      (await post(roomId, 'claims', { toOpenId: peer, amountCent: 1, clientToken: randomUUID() }))
        .code,
    ).toBe(6008)
    expect((await db.cardRoom.findUniqueOrThrow({ where: { id: roomId } })).conversionRate).toBe(
      scenario.rate,
    )
    expect(await db.cardPotHand.count({ where: { roomId, status: 'open' } })).toBe(0)
    const stored = await db.cardSettlement.findFirstOrThrow({ where: { roomId } })
    const balances = JSON.parse(stored.balances as string) as Balance[]
    const plan = JSON.parse(stored.plan as string) as Transfer[]
    expect(balances).toHaveLength(scenario.net.length)
    expect(scenario.net.map((_, i) => balances.find((b) => b.openId === ids[i])?.netCent)).toEqual(
      scenario.net,
    )
    expect(balances.reduce((sum, b) => sum + b.netCent, 0)).toBe(0)
    expect(plan.map((t) => [ids.indexOf(t.from), ids.indexOf(t.to), t.amountCent])).toEqual(
      scenario.serverPlan,
    )
  })

  it('房号唯一冲突后换号重试，房主仅占一个座位', async () => {
    const db = getPrisma()
    const occupied = await createRoom()
    const code = (await db.cardRoom.findUniqueOrThrow({ where: { id: occupied } })).code
    const original = Math.random
    // 令首个候选为已占用的数字房号。
    const numeric = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, '0'))
    const taken = new Set(
      (await db.cardRoom.findMany({ select: { code: true } })).map((r) => r.code),
    )
    const free = numeric.filter((n) => !taken.has(n)).slice(0, 2)
    expect(free).toHaveLength(2)
    await db.cardRoom.update({ where: { id: occupied }, data: { code: free[0] } })
    const digits = [...free[0], '0', ...free[1]].map((n) => (Number(n) + 0.1) / 10)
    const random = vi.spyOn(Math, 'random').mockImplementation(() => digits.shift() ?? original())
    try {
      const response = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(owner)}` },
        body: '{}',
      })
      const result = (await response.json()) as { data: { roomId: string; code: string } }
      expect(response.status).toBe(200)
      rooms.push(result.data.roomId)
      expect(result.data.code).toBe(free[1])
      expect(await db.cardMember.count({ where: { roomId: result.data.roomId } })).toBe(1)
    } finally {
      random.mockRestore()
      await db.cardRoom.update({ where: { id: occupied }, data: { code } })
    }
  })

  it('房主成员写入失败时不保留空房间', async () => {
    const actor = randomUUID()
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(actor)}` },
      body: JSON.stringify({ nickName: 'x'.repeat(40) }),
    })
    expect(response.status).toBe(500)
    const leftover = await getPrisma().cardRoom.findMany({ where: { ownerOpenId: actor } })
    rooms.push(...leftover.map((r) => r.id))
    expect(leftover).toHaveLength(0)
  })

  it('同一个 token 不允许更换金额或备注', async () => {
    const id = await createRoom()
    const pay = { toOpenId: peer, amountCent: 10, clientToken: randomUUID() }
    expect((await post(id, 'claims', pay)).code).toBe(0)
    for (const actor of [owner, peer]) {
      const response = await fetch(`${base}/${id}/claims?clientToken=${pay.clientToken}`, {
        headers: { Authorization: `Bearer ${signJwt(actor)}` },
      })
      const { data } = (await response.json()) as { data: { items: unknown[] } }
      expect(data.items).toEqual(actor === owner ? [expect.objectContaining(pay)] : [])
    }
    for (const change of [{ amountCent: 20 }, { note: 'changed' }]) {
      expect((await post(id, 'claims', { ...pay, ...change })).code).toBe(409)
    }
  })

  async function stateOf(id: string, query = '') {
    const response = await fetch(`${base}/${id}/state${query}`, {
      headers: { Authorization: `Bearer ${signJwt(owner)}` },
    })
    return ((await response.json()) as { data: Record<string, unknown> }).data
  }

  it('底池领取播报本把总额，个人仅领取人可播，全房仅房主可播', async () => {
    const roomId = await createRoom()
    const db = getPrisma()
    await db.cardMember.updateMany({ where: { roomId }, data: { personalVoice: true } })
    await post(roomId, 'pot-settings', { enabled: true, stakeCent: 5 })
    const socket = new WebSocket(
      `${base.replace('http', 'ws')}/?roomId=${roomId}&token=${signJwt(peer)}`,
    )
    const synth = vi
      .spyOn(speech, 'transferVoice')
      .mockResolvedValue({ audio: 'bXAz', source: 'server' })
    try {
      await once(socket, 'message')
      const broadcast = once(socket, 'message')
      const hand = await current(roomId)
      expect((await post(roomId, 'pot/claim', { handId: hand.id }, peer)).code).toBe(0)
      const [message] = await broadcast
      const { event, payload } = JSON.parse(message.toString())
      expect(event).toBe('room.pot.updated')
      expect(payload.payout).toMatchObject({ toOpenId: peer, amountCent: 10 })
      const path = 'claims/' + payload.payout.id + '/voice'
      expect((await post(roomId, path, { roomVoice: false }, owner)).code).toBe(6001)
      expect((await post(roomId, path, { roomVoice: false }, peer)).data).toMatchObject({
        name: '玩家',
        points: 10,
        pot: true,
      })
      await db.cardRoom.update({ where: { id: roomId }, data: { roomVoice: true } })
      expect((await post(roomId, path, { roomVoice: false }, peer)).code).toBe(6001)
      expect((await post(roomId, path, { roomVoice: true }, peer)).code).toBe(6001)
      expect((await post(roomId, path, { roomVoice: true }, owner)).data).toMatchObject({
        name: '底池',
        toName: '玩家',
        points: 10,
        pot: true,
      })
      expect(synth.mock.calls.map((call) => call[0])).toEqual([
        '玩家领取本次底池积分十分。',
        '玩家领取本次底池积分十分。',
      ])
    } finally {
      synth.mockRestore()
      socket.close()
    }
  })

  it('空房、底池续把、末笔撤回和归档时 REST、首推与流水广播口径一致', async () => {
    const id = await createRoom()
    const connect = () =>
      new WebSocket(`${base.replace('http', 'ws')}/?roomId=${id}&token=${signJwt(owner)}`)
    async function next(socket: WebSocket, event: string) {
      const [buffer] = await once(socket, 'message')
      const msg = JSON.parse(buffer.toString())
      expect(msg.event).toBe(event)
      return msg.payload
    }
    async function compareFirst() {
      const socket = connect()
      try {
        const { claims, ...state } = await next(socket, 'room.state')
        expect({ changed: true, ...state }).toEqual(await stateOf(id))
        expect(state.lastClaimSeq).toBe(claims.items[0]?.seq ?? 0)
        return claims
      } finally {
        socket.close()
      }
    }
    expect(await compareFirst()).toEqual({ items: [], total: 0 })
    await post(id, 'pot-settings', { enabled: true, stakeCent: 5 })
    await post(id, 'pot/claim', { handId: (await current(id)).id })
    const socket = connect()
    try {
      const initial = await next(socket, 'room.state')
      expect(initial.currentPot.handNo).toBe(2)
      expect(initial.lastPot.handNo).toBe(1)
      const created = next(socket, 'claim.created')
      await post(id, 'claims', { toOpenId: peer, amountCent: 12, clientToken: randomUUID() })
      const write = await created
      expect(write.roomState).toEqual(await stateOf(id))
      const reversed = next(socket, 'claim.withdrawn')
      await post(id, `claims/${write.claimId}/withdraw`)
      const undo = await reversed
      expect(undo.roomState).toEqual(await stateOf(id))
      expect(undo.claims).toEqual(await compareFirst())
      expect(undo.claims.items[0].status).toBe('reversed')
      expect(undo.roomState.balances).toEqual(initial.balances)
      const [settled, reading] = await Promise.all([post(id, 'settle'), stateOf(id)])
      expect(settled.code).toBe(0)
      const final = await stateOf(id)
      expect([undo.roomState, final]).toContainEqual(reading)
      expect(final.status).toBe('archived')
      await compareFirst()
    } finally {
      socket.close()
    }
  })

  it('两人同时互转时逐笔递增序号和版本，同一请求并发重试只记一次', async () => {
    const roomId = await createRoom()
    const db = getPrisma()
    const payment = { toOpenId: peer, amountCent: 10, clientToken: randomUUID() }
    const results = await Promise.all([
      post(roomId, 'claims', payment),
      post(roomId, 'claims', { toOpenId: owner, amountCent: 20, clientToken: randomUUID() }, peer),
      post(roomId, 'claims', payment),
    ])
    expect(results.map((r) => r.code).sort()).toEqual([0, 0, 6007])
    const rows = await db.cardClaim.findMany({ where: { roomId }, orderBy: { seq: 'asc' } })
    expect(rows.map((row) => row.seq)).toEqual([1, 2])
    expect(results.find((r) => r.code === 6007)?.data).toMatchObject({
      claimId: rows.find((row) => row.creatorOpenId === owner)!.id,
    })
    for (const [index, row] of rows.entries()) {
      expect(results.filter((r) => r.code === 0).map((r) => r.data)).toContainEqual({
        claimId: row.id,
        seq: index + 1,
        stateVersion: index + 1,
      })
    }
    expect((await post(roomId, 'settle')).code).toBe(0)
    const stored = await db.cardSettlement.findFirstOrThrow({ where: { roomId } })
    expect(JSON.parse(stored.balances as string)).toEqual(
      expect.arrayContaining([
        { openId: owner, netCent: 10 },
        { openId: peer, netCent: -10 },
      ]),
    )
  })

  it('并发撤回只生效一次，后续记分从已撤回的最大序号继续', async () => {
    const roomId = await createRoom()
    const db = getPrisma()
    const pay = () =>
      post(roomId, 'claims', { toOpenId: peer, amountCent: 10, clientToken: randomUUID() })
    expect((await pay()).code).toBe(0)
    const first = await db.cardClaim.findFirstOrThrow({ where: { roomId } })
    // 模拟旧账本序号不连续。
    await db.cardClaim.update({ where: { id: first.id }, data: { seq: 5 } })
    const withdraw = () => post(roomId, `claims/${first.id}/withdraw`)
    const results = await Promise.all([withdraw(), withdraw()])
    expect(results.map((r) => r.code).sort()).toEqual([0, 6010])
    expect(await stateOf(roomId)).toMatchObject({ lastClaimSeq: 5, balances: [], stateVersion: 2 })
    expect(await stateOf(roomId, '?sinceVersion=2')).toEqual({ changed: false, stateVersion: 2 })
    expect(await pay()).toMatchObject({ code: 0, data: { seq: 6, stateVersion: 3 } })
  })

  it.each(['记分', '撤回'])('%s和结算并发时，归档净额与有效流水一致', async (action) => {
    const roomId = await createRoom()
    const db = getPrisma()
    const pay = () =>
      post(roomId, 'claims', { toOpenId: peer, amountCent: 10, clientToken: randomUUID() })
    expect((await pay()).code).toBe(0)
    const first = await db.cardClaim.findFirstOrThrow({ where: { roomId } })
    const withdraw = () => post(roomId, `claims/${first.id}/withdraw`)
    const [write, settle] = await Promise.all([
      action === '记分' ? pay() : withdraw(),
      post(roomId, 'settle'),
    ])
    expect(settle.code).toBe(0)
    expect([0, 6008]).toContain(write.code)
    expect((await pay()).code).toBe(6008)
    expect((await withdraw()).code).toBe(6008)
    const count = write.code === 6008 ? 1 : action === '记分' ? 2 : 0
    expect(await db.cardClaim.count({ where: { roomId, status: 'active' } })).toBe(count)
    const stored = await db.cardSettlement.findFirstOrThrow({ where: { roomId } })
    expect(stored.claimCount).toBe(count)
    expect(JSON.parse(stored.balances as string)).toEqual(
      count
        ? expect.arrayContaining([
            { openId: owner, netCent: -10 * count },
            { openId: peer, netCent: 10 * count },
          ])
        : [],
    )
  })

  it('新建房间默认比例和底注均为 1，不自动开启底池', async () => {
    const response = await fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(owner)}` },
      body: JSON.stringify({ memberLimit: 8 }),
    })
    const result = (await response.json()) as { code: number; data: { roomId: string } }
    expect(result.code).toBe(0)
    const id = result.data.roomId
    rooms.push(id)
    const room = await getPrisma().cardRoom.findUniqueOrThrow({ where: { id } })
    expect(await getPrisma().cardMember.findMany({ where: { roomId: id } })).toEqual([
      expect.objectContaining({ openId: owner, seatNo: 1, role: 'owner' }),
    ])
    expect(room).toMatchObject({
      conversionRate: 1,
      potStakeCent: 1,
      potEnabled: false,
      conversionRateLocked: false,
    })
    expect(await getPrisma().cardClaim.count({ where: { roomId: id } })).toBe(0)
  })

  it('开启即扣底注，重复开启和重复进房不会重复扣分，领取自动续把', async () => {
    const room = await createRoom()
    expect((await post(room, 'pot-settings', { enabled: true, stakeCent: 5 }, peer)).code).toBe(
      6004,
    )
    expect((await post(room, 'pot-settings', { enabled: true, stakeCent: 0 })).code).toBe(6005)
    const enabled = await Promise.all([
      post(room, 'pot-settings', { enabled: true, stakeCent: 5 }),
      post(room, 'pot-settings', { enabled: true, stakeCent: 5 }),
    ])
    expect(enabled.every((r) => r.code === 0)).toBe(true)
    const first = await current(room)
    expect(first.handNo).toBe(1)
    expect(first.totalCent).toBe(10)
    expect(await getPrisma().cardClaim.count({ where: { roomId: room, type: 'pot_in' } })).toBe(2)
    const joins = await Promise.all([join(room, newcomer), join(room, newcomer)])
    expect(joins.every((r) => r.code === 0)).toBe(true)
    expect((await current(room)).totalCent).toBe(15)
    expect(
      await getPrisma().cardClaim.count({ where: { potHandId: first.id, fromOpenId: newcomer } }),
    ).toBe(1)
    await getPrisma().cardRoom.update({ where: { id: room }, data: { memberLimit: 3 } })
    expect((await join(room, newcomer)).code).toBe(0)
    expect((await join(room, 'outsider')).code).toBe(6002)
    expect(
      (await post(room, 'pot/claim', { handId: first.id, winnerOpenId: 'outsider' })).code,
    ).toBe(6005)
    const claims = await Promise.all([
      post(room, 'pot/claim', { handId: first.id }, newcomer),
      post(room, 'pot/claim', { handId: first.id }, newcomer),
    ])
    expect(claims.filter((r) => r.code === 0)).toHaveLength(1)
    const second = await current(room)
    expect(second.handNo).toBe(2)
    expect(second.totalCent).toBe(15)
    expect(await getPrisma().cardPotHand.count({ where: { roomId: room } })).toBe(2)
    expect(await getPrisma().cardClaim.count({ where: { roomId: room, type: 'pot_in' } })).toBe(6)
    expect((await post(room, 'pot/claim', { handId: first.id, winnerOpenId: owner })).code).toBe(
      6011,
    )
    const award = await getPrisma().cardClaim.findFirstOrThrow({
      where: { roomId: room, type: 'pot_out' },
    })
    expect(award.toOpenId).toBe(newcomer)
    expect(award.creatorOpenId).toBe(newcomer)
    expect((await post(room, `claims/${award.id}/withdraw`)).code).toBe(6011)
    const related = await fetch(`${base}/${room}/claims?scope=related`, {
      headers: { Authorization: `Bearer ${signJwt(newcomer)}` },
    })
    expect(((await related.json()) as { data: { total: number } }).data.total).toBe(1)
    expect((await post(room, 'settle')).code).toBe(0)
    expect(
      await getPrisma().cardClaim.count({ where: { potHandId: second.id, status: 'reversed' } }),
    ).toBe(3)
    expect(await getPrisma().cardPotHand.count({ where: { roomId: room, status: 'open' } })).toBe(0)
    const stored = await getPrisma().cardSettlement.findFirstOrThrow({ where: { roomId: room } })
    const balances = JSON.parse(stored.balances as string) as Array<{
      openId: string
      netCent: number
    }>
    expect(Object.fromEntries(balances.map((b) => [b.openId, b.netCent]))).toEqual({
      [owner]: -5,
      [peer]: -5,
      [newcomer]: 10,
    })
    expect((await post(room, 'pot-settings', { enabled: true, stakeCent: 5 })).code).toBe(6008)
    expect((await join(room, newcomer)).code).toBe(6008)
  })

  it('按双方筛选排除第三人转账和底池，和我有关只保留自己领取的底池', async () => {
    const room = await createRoom()
    await join(room, newcomer)
    await post(room, 'pot-settings', { enabled: true, stakeCent: 5 })
    for (const winner of [peer, owner]) {
      expect(
        (await post(room, 'pot/claim', { handId: (await current(room)).id }, winner)).code,
      ).toBe(0)
    }
    for (const toOpenId of [owner, newcomer]) {
      expect(
        (await post(room, 'claims', { toOpenId, amountCent: 7, clientToken: randomUUID() }, peer))
          .code,
      ).toBe(0)
    }
    async function list(scope: string) {
      const res = await fetch(`${base}/${room}/claims?scope=${scope}&peerOpenId=${peer}`, {
        headers: { Authorization: `Bearer ${signJwt(owner)}` },
      })
      const { data } = (await res.json()) as {
        data: { total: number; items: { type: string; toOpenId: string }[] }
      }
      expect(data.total).toBe(data.items.length)
      return data.items.map((item) => [item.type, item.toOpenId])
    }
    expect(await list('all')).toHaveLength(4)
    expect(await list('related')).toEqual([
      ['pay', owner],
      ['pot_out', owner],
    ])
    expect(await list('peer')).toEqual([['pay', owner]])
  })

  it('房主独自开启立即扣分，随后加入的玩家投入当前把', async () => {
    const room = await createRoom(true)
    expect((await post(room, 'pot-settings', { enabled: true, stakeCent: 10 })).code).toBe(0)
    expect((await current(room)).totalCent).toBe(10)
    const handId = (await current(room)).id
    expect((await join(room, peer)).code).toBe(0)
    expect((await current(room)).totalCent).toBe(20)
    for (const expectedPot of [null, { handId, totalCent: 10 }, { handId: 'old', totalCent: 20 }]) {
      expect((await post(room, 'settle', { expectedPot })).code).toBe(6012)
    }
    expect(
      await getPrisma().cardClaim.count({ where: { potHandId: handId, status: 'active' } }),
    ).toBe(2)
    expect((await post(room, 'settle', { expectedPot: { handId, totalCent: 20 } })).code).toBe(0)
    expect((await post(room, 'settle')).code).toBe(6008)
    const settlement = await getPrisma().cardSettlement.findFirstOrThrow({
      where: { roomId: room },
    })
    expect(JSON.parse(settlement.balances as string)).toEqual(
      expect.arrayContaining([
        { openId: owner, netCent: 0 },
        { openId: peer, netCent: 0 },
      ]),
    )
    expect(JSON.parse(settlement.plan as string)).toEqual([])
  })

  it('开启与加入并发时每人恰好投入一次', async () => {
    const room = await createRoom()
    const results = await Promise.all([
      post(room, 'pot-settings', { enabled: true, stakeCent: 5 }),
      join(room, newcomer),
    ])
    expect(results.every((r) => r.code === 0)).toBe(true)
    expect((await current(room)).totalCent).toBe(15)
    expect(await getPrisma().cardClaim.count({ where: { roomId: room, type: 'pot_in' } })).toBe(3)
  })

  it('领取与加入并发时底池总额始终等于参与者投入，下一把不漏扣', async () => {
    const room = await createRoom()
    await post(room, 'pot-settings', { enabled: true, stakeCent: 5 })
    const first = await current(room)
    const results = await Promise.all([
      post(room, 'pot/claim', { handId: first.id }, peer),
      join(room, newcomer),
    ])
    expect(results.every((r) => r.code === 0)).toBe(true)
    const next = await current(room)
    expect(next.handNo).toBe(2)
    expect(next.totalCent).toBe(15)
    const hands = await getPrisma().cardPotHand.findMany({ where: { roomId: room } })
    for (const hand of hands) {
      const input = await getPrisma().cardClaim.aggregate({
        where: { potHandId: hand.id, type: 'pot_in' },
        _sum: { amountCent: true },
      })
      expect(hand.totalCent).toBe(input._sum.amountCent)
      expect(hand.totalCent).toBe((hand.participants as unknown[]).length * 5)
    }
  })

  it('领取与结算并发不会产生归档后的新底池或重复派奖', async () => {
    const room = await createRoom()
    await post(room, 'pot-settings', { enabled: true, stakeCent: 5 })
    const hand = await current(room)
    const results = await Promise.all([
      post(room, 'pot/claim', { handId: hand.id }, peer),
      post(room, 'settle'),
    ])
    expect(results[1].code).toBe(0)
    expect(await getPrisma().cardPotHand.count({ where: { roomId: room, status: 'open' } })).toBe(0)
    const settlement = await getPrisma().cardSettlement.findFirstOrThrow({
      where: { roomId: room },
    })
    const balances = JSON.parse(settlement.balances as string) as Array<{ netCent: number }>
    expect(balances.reduce((sum, b) => sum + b.netCent, 0)).toBe(0)
  })

  it('旧房间已开启但没有当前底池时，进房补建第一把并给所有人扣注', async () => {
    const room = await createRoom()
    await getPrisma().cardRoom.update({ where: { id: room }, data: { potEnabled: true } })
    const results = await Promise.all([join(room, newcomer), join(room, newcomer)])
    expect(results.every((r) => r.code === 0)).toBe(true)
    const hand = await current(room)
    expect(hand.handNo).toBe(1)
    expect(hand.totalCent).toBe(15)
    expect(
      await getPrisma().cardClaim.count({ where: { potHandId: hand.id, type: 'pot_in' } }),
    ).toBe(3)
    expect(await getPrisma().cardPotHand.count({ where: { roomId: room } })).toBe(1)
  })

  it('旧房间重复保存开启设置可补建底池，并保持幂等', async () => {
    const room = await createRoom()
    await getPrisma().cardRoom.update({ where: { id: room }, data: { potEnabled: true } })
    for (let i = 0; i < 2; i++) {
      expect((await post(room, 'pot-settings', { enabled: true, stakeCent: 5 })).code).toBe(0)
    }
    expect((await current(room)).totalCent).toBe(10)
    expect(await getPrisma().cardClaim.count({ where: { roomId: room, type: 'pot_in' } })).toBe(2)
  })

  it('调试假用户加入旧房间也补建底池，之后加入继续自动扣注', async () => {
    const room = await createRoom()
    let code = ''
    for (let i = 0; i < 10000; i++) {
      const candidate = String(i).padStart(4, '0')
      if (!(await getPrisma().cardRoom.findUnique({ where: { code: candidate } }))) {
        code = candidate
        break
      }
    }
    if (!code) throw new Error('没有空闲测试房号')
    await getPrisma().cardRoom.update({ where: { id: room }, data: { code, potEnabled: true } })
    for (let i = 0; i < 2; i++) {
      const response = await fetch(`${base}/debugger/rooms/${code}/fake-users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${signJwt(owner)}` },
        body: JSON.stringify({ nickname: `测试假用户${i}` }),
      })
      expect(((await response.json()) as { code: number }).code).toBe(0)
      expect((await current(room)).totalCent).toBe((3 + i) * 5)
    }
    expect(await getPrisma().cardClaim.count({ where: { roomId: room, type: 'pot_in' } })).toBe(4)
  })
})
