/**
 * 房间 WebSocket 频道（§6.3）
 * 握手鉴权（JWT+成员校验），服务端事件广播，心跳 ping/pong
 * 客户端不在 WS 上写数据（写走 REST）
 */
import type { WebSocketServer } from 'ws'
import WebSocket from 'ws'
import { verifyJwt } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { computeBalances, type Claim } from '../ledger/cardLedger'

/** 房间频道客户端注册表：roomId → Set<ws> */
const roomClients = new Map<string, Set<WebSocket>>()
/** ws → 该 ws 订阅的 roomId */
const wsRoom = new Map<WebSocket, string>()
/** ws → 最近一次收到"应用层 ping"的时间戳（用应用层心跳做存活判断，不用传输层 ping/pong） */
const lastAppPing = new Map<WebSocket, number>()
/** 心跳检查间隔 25s（§6.3） */
const HEARTBEAT_INTERVAL = 25_000
/** 超过该时长没收到应用层 ping 才回收：75s = 3 个心跳周期（客户端每 25s 发一次） */
const REAP_AFTER = HEARTBEAT_INTERVAL * 3
let heartbeatTimer: ReturnType<typeof setInterval> | null = null

/** 初始化 WS 服务端（在 index.ts 中调用） */
export function init(wss: WebSocketServer): void {
  wss.on('connection', async (ws: WebSocket, req: import('http').IncomingMessage) => {
    const url = new URL(req.url || '/', 'http://localhost')
    const token = url.searchParams.get('token') || ''
    const roomId = url.searchParams.get('roomId') || ''

    if (!token || !roomId) {
      ws.close(4001, 'missing token or roomId')
      return
    }

    // JWT 验证
    const payload = verifyJwt(token)
    if (!payload) {
      ws.close(4001, 'invalid token')
      return
    }

    // 成员校验
    const prisma = getPrisma()
    const member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId, openId: payload.openId } },
    })
    if (!member) {
      ws.close(4001, 'not a member of this room')
      return
    }

    // 订阅房间频道
    if (!roomClients.has(roomId)) {
      roomClients.set(roomId, new Set())
    }
    const clients = roomClients.get(roomId)!
    clients.add(ws)
    wsRoom.set(ws, roomId)
    lastAppPing.set(ws, Date.now())

    // 首推全量态（§6.3 room.state）
    try {
      const room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
      if (room) {
        const claims = await prisma.cardClaim.findMany({
          where: { roomId, round: room.round, status: { in: ['active', 'reversed'] } },
          orderBy: { seq: 'desc' },
        })
        const members = await prisma.cardMember.findMany({ where: { roomId } })
        const potHands = await prisma.cardPotHand.findMany({
          where: { roomId, roomRound: room.round },
          orderBy: { handNo: 'desc' },
          take: 2,
        })
        const claimsAsLedger: Claim[] = claims.map((c) => ({
          fromOpenId: c.fromOpenId,
          toOpenId: c.toOpenId,
          amountCent: c.amountCent,
          status: c.status as 'active' | 'reversed',
        }))
        const balances = computeBalances(claimsAsLedger)

        ws.send(
          JSON.stringify({
            event: 'room.state',
            payload: {
              roomId,
              code: room.code,
              title: room.title,
              round: room.round,
              stateVersion: room.stateVersion,
              status: room.status,
              ownerOpenId: room.ownerOpenId,
              conversionRate: room.conversionRate,
              conversionRateLocked: room.conversionRateLocked,
              potEnabled: room.potEnabled,
              potStakeCent: room.potStakeCent,
              currentPot: potHands.find((hand) => hand.status === 'open') ?? null,
              lastPot: potHands.find((hand) => hand.status === 'claimed') ?? null,
              members: members.map((m) => ({
                openId: m.openId,
                nickName: m.nickName,
                avatarUrl: m.avatarUrl,
                role: m.role,
                seatNo: m.seatNo,
              })),
              balances,
              lastClaimSeq: claims.length > 0 ? claims[0].seq : 0,
              claims: { items: claims, total: claims.length },
            },
          }),
        )
      }
    } catch {
      // 首推失败不断连，客户端重连对账兜底
    }

    // 处理客户端 ping
    ws.on('message', (data: Buffer) => {
      try {
        const msg = JSON.parse(data.toString())
        if (msg.type === 'ping') {
          // 收到应用层 ping：刷新存活时间戳，并回 pong（客户端据此判断连接健康）
          lastAppPing.set(ws, Date.now())
          ws.send(JSON.stringify({ event: 'pong' }))
        }
      } catch {
        // 忽略非 JSON 消息
      }
    })

    // 断开
    ws.on('close', () => {
      const rId = wsRoom.get(ws)
      if (rId) {
        const c = roomClients.get(rId)
        if (c) {
          c.delete(ws)
          if (c.size === 0) roomClients.delete(rId)
        }
        wsRoom.delete(ws)
      }
      lastAppPing.delete(ws)
    })
  })

  // 回收死连接：仅当"超过 REAP_AFTER 没收到应用层 ping"才 terminate。
  // 关键：微信小程序的 SocketTask 不会自动应答服务端"传输层 ping"，若按传输层
  // ping/pong 回收会误杀存活连接（表现为客户端 ~25s 一次 1006 断开）。改用客户端
  // 实际会发的应用层 {type:'ping'}（每 25s）作为存活信号，只有真死了才回收。
  heartbeatTimer = setInterval(() => {
    const now = Date.now()
    for (const [clientId, clients] of roomClients) {
      for (const client of clients) {
        const seen = lastAppPing.get(client) ?? 0
        if (client.readyState === WebSocket.OPEN && now - seen > REAP_AFTER) {
          client.terminate()
          clients.delete(client)
          lastAppPing.delete(client)
        }
      }
      if (clients.size === 0) roomClients.delete(clientId)
    }
  }, HEARTBEAT_INTERVAL)
}

/**
 * 广播事件到指定房间的所有在线客户端（§6.3 服务端→客户端事件）
 * 在 REST 路由写库后调用
 */
export function broadcastToRoom(
  roomId: string,
  event: string,
  payload: Record<string, unknown>,
): void {
  const clients = roomClients.get(roomId)
  if (!clients) return

  const msg = JSON.stringify({ event, payload, serverTime: Date.now() })
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg)
    }
  }
}

/** 关闭所有连接（优雅停机） */
export function closeAll(): void {
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  for (const [, clients] of roomClients) {
    for (const client of clients) {
      client.close(1001, 'server shutting down')
    }
  }
  roomClients.clear()
  wsRoom.clear()
}
