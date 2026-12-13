import express from 'express'
import type { Server } from 'node:http'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { adminRouter } from './index'
import { signAdminJwt } from './token'
import { roomCapabilities } from '../services/miniProgramConfig'

const db = vi.hoisted(() => ({
  adminUser: {
    findUnique: vi.fn().mockResolvedValue({
      enabled: true,
      displayName: '测试管理员',
      credentialsChangedAt: new Date(0),
    }),
  },
  miniProgramConfig: { findUnique: vi.fn(), upsert: vi.fn() },
}))
vi.mock('../db/prisma', () => ({ getPrisma: () => db }))

let server: Server
let url: string
beforeAll(async () => {
  vi.stubEnv('ADMIN_JWT_SECRET', 'config-test-only-secret')
  vi.stubEnv('DISABLE_SERVER_ROOMS', 'true')
  const app = express()
  app.use(express.json())
  app.use('/api/admin', adminRouter)
  server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const { port } = server.address() as { port: number }
  url = `http://127.0.0.1:${port}/api/admin/mini-program-config`
})
afterAll(() => {
  server.close()
  vi.unstubAllEnvs()
})

function request(lanModeEnabled?: unknown) {
  return fetch(url, {
    method: lanModeEnabled === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Bearer ' + signAdminJwt('test'),
      'Content-Type': 'application/json',
    },
    body:
      lanModeEnabled === undefined
        ? undefined
        : JSON.stringify({ lanModeEnabled, updatedBy: '伪造' }),
  })
}

it('配置读写需要管理员登录，拒绝非布尔值', async () => {
  expect((await fetch(url)).status).toBe(401)
  expect((await fetch(url, { method: 'POST' })).status).toBe(401)
  expect((await request('false')).status).toBe(400)
  expect(db.miniProgramConfig.upsert).not.toHaveBeenCalled()
})

it('首次沿用环境设置，保存后开关双向影响能力探测，不公开管理员资料', async () => {
  const table = db.miniProgramConfig
  table.findUnique.mockResolvedValue(null)
  expect(await roomCapabilities()).toEqual({
    serverRoomsAvailable: false,
    reason: 'server_rooms_disabled',
  })
  table.upsert.mockImplementation(({ create, update }) => {
    expect(update).toEqual({ lanModeEnabled: create.lanModeEnabled, updatedBy: '测试管理员' })
    const saved = { ...update, updatedAt: new Date() }
    table.findUnique.mockResolvedValue(saved)
    return saved
  })
  for (const enabled of [false, true]) {
    expect((await request(enabled)).status).toBe(200)
    expect(await (await request()).json()).toMatchObject({
      code: 0,
      data: { lanModeEnabled: enabled, updatedBy: '测试管理员' },
    })
    expect(await roomCapabilities()).toEqual(
      enabled
        ? { serverRoomsAvailable: false, reason: 'server_rooms_disabled' }
        : { serverRoomsAvailable: true },
    )
  }
})

it('数据库不可用时保留局域网兜底', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  db.miniProgramConfig.findUnique.mockRejectedValueOnce(new Error('offline'))
  expect(await roomCapabilities()).toEqual({
    serverRoomsAvailable: false,
    reason: 'database_unavailable',
  })
  log.mockRestore()
})
