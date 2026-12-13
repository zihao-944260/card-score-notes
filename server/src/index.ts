/**
 * 打牌记账 · 服务入口
 * Express + ws + Prisma + 优雅停机
 */
import dotenv from 'dotenv'
dotenv.config()

import express from 'express'
import http from 'http'
import { WebSocketServer } from 'ws'
import cors from 'cors'
import path from 'path'

import { authRouter } from './routes/auth'
import { roomRouter } from './routes/rooms'
import { claimRouter } from './routes/claims'
import { settleRouter } from './routes/settle'
import { potRouter } from './routes/pot'
import { statsRouter } from './routes/stats'
import { qrcodeRouter } from './routes/qrcode'
import { debuggerRouter } from './routes/debugger'
import { adminRouter } from './admin'
import { init as initRoomChannel, closeAll as closeAllRoomChannel } from './ws/roomChannel'
import { disconnectPrisma, getPrisma } from './db/prisma'
import { scheduleDailyQrcodeCleanup } from './wechat/wxacode'

const PORT = parseInt(process.env.PORT || '3000', 10)

const app = express()
// 生产走 nginx 反代（docs/spikes/wss-whitelist.md），不信任代理头时后台登录日志只能记到 127.0.0.1
app.set('trust proxy', 1)
app.use(cors())
app.use(express.json())
app.use('/public', express.static(path.join(process.cwd(), 'public')))

// REST 路由（§6.2）
app.use('/api/auth', authRouter)
app.use('/api/rooms', roomRouter)
app.use('/api/rooms', claimRouter)
app.use('/api/rooms', settleRouter)
app.use('/api/rooms', potRouter)
app.use('/api/rooms', qrcodeRouter)
app.use('/api/stats', statsRouter)
app.use('/api/debugger', debuggerRouter)
// 后台管理系统（docs/后台管理系统技术方案.md §5）：独立密钥 + 独立中间件，与 /api/auth 体系无交集
app.use('/api/admin', adminRouter)

// 健康检查
app.get('/api/health', (_req, res) => {
  res.json({ code: 0, data: { ok: true }, serverTime: Date.now() })
})

// 首页建房探测：与进程健康分开，必须实际验证数据库可用性；不会影响已有房间。
app.get('/api/capabilities', async (_req, res) => {
  if (process.env.DISABLE_SERVER_ROOMS === 'true') {
    res.json({
      code: 0,
      data: { serverRoomsAvailable: false, reason: 'server_rooms_disabled' },
      serverTime: Date.now(),
    })
    return
  }
  try {
    await getPrisma().$queryRaw`SELECT 1`
    res.json({ code: 0, data: { serverRoomsAvailable: true }, serverTime: Date.now() })
  } catch (error) {
    console.error('[GET /api/capabilities] database unavailable:', error)
    res.json({
      code: 0,
      data: { serverRoomsAvailable: false, reason: 'database_unavailable' },
      serverTime: Date.now(),
    })
  }
})

// 404 兜底
app.use((_req, res) => {
  res.status(404).json({ code: 404, data: null, message: 'Not Found', serverTime: Date.now() })
})

const server = http.createServer(app)

// WebSocket（§6.3）
const wss = new WebSocketServer({ server, path: '/ws' })
initRoomChannel(wss)
scheduleDailyQrcodeCleanup()

server.listen(PORT, () => {
  console.log(`[card-score-notes] listening on :${PORT}`)
})

// 优雅停机（SIGTERM/SIGINT）
function shutdown(signal: string): void {
  console.log(`[card-score-notes] ${signal} received, shutting down...`)
  closeAllRoomChannel()
  server.close(() => {
    void disconnectPrisma().finally(() => {
      console.log('[card-score-notes] server closed')
      process.exit(0)
    })
  })
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
