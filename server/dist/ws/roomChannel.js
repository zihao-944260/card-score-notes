import WebSocket from 'ws';
import { verifyJwt } from '../auth/middleware';
import { getPrisma } from '../db/prisma';
import { computeBalances } from '../ledger/cardLedger';
/** 房间频道客户端注册表：roomId → Set<ws> */
const roomClients = new Map();
/** ws → 该 ws 订阅的 roomId */
const wsRoom = new Map();
/** 心跳间隔 25s（§6.3） */
const HEARTBEAT_INTERVAL = 25000;
let heartbeatTimer = null;
/** 初始化 WS 服务端（在 index.ts 中调用） */
export function init(wss) {
    wss.on('connection', async (ws, req) => {
        const url = new URL(req.url || '/', 'http://localhost');
        const token = url.searchParams.get('token') || '';
        const roomId = url.searchParams.get('roomId') || '';
        if (!token || !roomId) {
            ws.close(4001, 'missing token or roomId');
            return;
        }
        // JWT 验证
        const payload = verifyJwt(token);
        if (!payload) {
            ws.close(4001, 'invalid token');
            return;
        }
        // 成员校验
        const prisma = getPrisma();
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId: payload.openId } }
        });
        if (!member) {
            ws.close(4001, 'not a member of this room');
            return;
        }
        // 订阅房间频道
        if (!roomClients.has(roomId)) {
            roomClients.set(roomId, new Set());
        }
        const clients = roomClients.get(roomId);
        clients.add(ws);
        wsRoom.set(ws, roomId);
        // 首推全量态（§6.3 room.state）
        try {
            const room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
            if (room) {
                const claims = await prisma.cardClaim.findMany({
                    where: { roomId, round: room.round, status: 'active' }
                });
                const members = await prisma.cardMember.findMany({ where: { roomId } });
                const claimsAsLedger = claims.map((c) => ({
                    fromOpenId: c.fromOpenId,
                    toOpenId: c.toOpenId,
                    amountCent: c.amountCent,
                    status: c.status
                }));
                const balances = computeBalances(claimsAsLedger);
                ws.send(JSON.stringify({
                    event: 'room.state',
                    payload: {
                        roomId,
                        code: room.code,
                        title: room.title,
                        round: room.round,
                        stateVersion: room.stateVersion,
                        status: room.status,
                        ownerOpenId: room.ownerOpenId,
                        members: members.map((m) => ({
                            openId: m.openId,
                            nickName: m.nickName,
                            avatarUrl: m.avatarUrl,
                            role: m.role,
                            seatNo: m.seatNo
                        })),
                        balances,
                        lastClaimSeq: claims.length > 0 ? claims[claims.length - 1].seq : 0
                    }
                }));
            }
        }
        catch {
            // 首推失败不断连，客户端重连对账兜底
        }
        // 处理客户端 ping
        ws.on('message', (data) => {
            try {
                const msg = JSON.parse(data.toString());
                if (msg.type === 'ping') {
                    ws.send(JSON.stringify({ event: 'pong' }));
                }
            }
            catch {
                // 忽略非 JSON 消息
            }
        });
        ws.isAlive = true;
        ws.on('pong', () => {
            ;
            ws.isAlive = true;
        });
        // 断开
        ws.on('close', () => {
            const rId = wsRoom.get(ws);
            if (rId) {
                const c = roomClients.get(rId);
                if (c) {
                    c.delete(ws);
                    if (c.size === 0)
                        roomClients.delete(rId);
                }
                wsRoom.delete(ws);
            }
        });
    });
    // 心跳（P1 #6：isAlive 标记回收死连接）
    heartbeatTimer = setInterval(() => {
        for (const [, clients] of roomClients) {
            for (const client of clients) {
                if (client.readyState === WebSocket.OPEN) {
                    ;
                    client.isAlive = false;
                    client.ping();
                }
            }
        }
        // 回收：上一个心跳周期内未回 pong 的连接判定为死连接
        for (const [clientId, clients] of roomClients) {
            for (const client of clients) {
                if (client.isAlive === false && client.readyState === WebSocket.OPEN) {
                    client.terminate();
                    clients.delete(client);
                }
            }
            if (clients.size === 0)
                roomClients.delete(clientId);
        }
    }, HEARTBEAT_INTERVAL);
}
/**
 * 广播事件到指定房间的所有在线客户端（§6.3 服务端→客户端事件）
 * 在 REST 路由写库后调用
 */
export function broadcastToRoom(roomId, event, payload) {
    const clients = roomClients.get(roomId);
    if (!clients)
        return;
    const msg = JSON.stringify({ event, payload, serverTime: Date.now() });
    for (const client of clients) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(msg);
        }
    }
}
/** 关闭所有连接（优雅停机） */
export function closeAll() {
    if (heartbeatTimer)
        clearInterval(heartbeatTimer);
    for (const [, clients] of roomClients) {
        for (const client of clients) {
            client.close(1001, 'server shutting down');
        }
    }
    roomClients.clear();
    wsRoom.clear();
}
//# sourceMappingURL=roomChannel.js.map