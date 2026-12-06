"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.statsRouter = void 0;
/**
 * 战绩路由（§6.2）
 * GET /stats/me — 我的战绩（总局数/胜率/累计积分/局列表）
 * GET /stats/me/rooms — 我的房间列表
 */
const express_1 = require("express");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
const cardLedger_1 = require("../ledger/cardLedger");
const roomChannel_1 = require("../ws/roomChannel");
exports.statsRouter = (0, express_1.Router)();
const PAGE_SIZE = 10;
function requestedPage(value) {
    const page = Number.parseInt(String(value ?? '1'), 10);
    return Number.isFinite(page) && page > 0 ? page : 1;
}
// POST /stats/me/profile
exports.statsRouter.post('/me/profile', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const nickName = typeof req.body?.nickName === 'string' ? req.body.nickName.trim() : '';
    const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : '';
    if (!nickName || nickName.length > 12 || (avatarUrl && !/^https?:\/\//.test(avatarUrl))) {
        res.status(400).json({ code: 6005, data: null, message: '昵称或头像无效', serverTime: Date.now() });
        return;
    }
    try {
        const prisma = (0, prisma_1.getPrisma)();
        const memberships = await prisma.cardMember.findMany({ where: { openId }, select: { roomId: true } });
        await prisma.cardMember.updateMany({
            where: { openId },
            data: { nickName, avatarUrl }
        });
        for (const { roomId } of memberships) {
            (0, roomChannel_1.broadcastToRoom)(roomId, 'member.updated', { openId, nickName, avatarUrl });
        }
        res.json({ code: 0, data: { nickName, avatarUrl }, serverTime: Date.now() });
    }
    catch (err) {
        console.error('[POST /stats/me/profile] failed:', err);
        res.status(500).json({ code: 500, data: null, message: '保存个人资料失败', serverTime: Date.now() });
    }
});
// GET /stats/me
exports.statsRouter.post('/me', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const prisma = (0, prisma_1.getPrisma)();
    const page = requestedPage(req.body?.page);
    const offset = (page - 1) * PAGE_SIZE;
    try {
        // 查我参与过的所有结算
        const myMemberships = await prisma.cardMember.findMany({ where: { openId } });
        const roomIds = myMemberships.map((m) => m.roomId);
        if (roomIds.length === 0) {
            res.json({
                code: 0,
                data: { totalRounds: 0, winRate: 0, totalNetCent: 0, rooms: [], page, pageSize: PAGE_SIZE, total: 0, hasMore: false },
                serverTime: Date.now()
            });
            return;
        }
        const settlements = await prisma.cardSettlement.findMany({
            where: { roomId: { in: roomIds } },
            orderBy: { createdAt: 'desc' }
        });
        // 按 openid 聚合
        let winCount = 0;
        let loseCount = 0;
        let drawCount = 0;
        let totalNetCent = 0;
        const rooms = [];
        for (const [index, s] of settlements.entries()) {
            const balArray = typeof s.balances === 'string'
                ? JSON.parse(s.balances)
                : Array.isArray(s.balances)
                    ? s.balances
                    : [];
            const myBalance = balArray.find((b) => b.openId === openId);
            const myNet = myBalance?.netCent ?? 0;
            if (myNet > 0)
                winCount++;
            else if (myNet < 0)
                loseCount++;
            else
                drawCount++;
            totalNetCent += myNet;
            // The complete settlement set is needed for summary metrics; only hydrate
            // room metadata for the requested page.
            if (index >= offset && index < offset + PAGE_SIZE) {
                const room = await prisma.cardRoom.findUnique({ where: { id: s.roomId } });
                const memberCount = await prisma.cardMember.count({ where: { roomId: s.roomId } });
                rooms.push({
                    roomId: s.roomId,
                    title: room?.title || '',
                    round: s.round,
                    myNetCent: myNet,
                    memberCount,
                    settledAt: s.createdAt.toISOString()
                });
            }
        }
        const decisive = winCount + loseCount;
        const winRate = decisive > 0 ? Math.round((winCount / decisive) * 100) / 100 : 0;
        res.json({
            code: 0,
            data: {
                totalRounds: settlements.length,
                winRate,
                totalNetCent,
                rooms,
                page,
                pageSize: PAGE_SIZE,
                total: settlements.length,
                hasMore: offset + PAGE_SIZE < settlements.length
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        console.error('[GET /stats/me] failed:', err);
        res.status(500).json({ code: 500, data: null, message: '获取战绩失败', serverTime: Date.now() });
    }
});
// GET /stats/me/rooms
exports.statsRouter.post('/me/rooms', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const prisma = (0, prisma_1.getPrisma)();
    const activeOnly = req.body?.status === 'active';
    const page = requestedPage(req.body?.page);
    const offset = (page - 1) * PAGE_SIZE;
    try {
        const myMemberships = await prisma.cardMember.findMany({ where: { openId } });
        const roomIds = myMemberships.map((m) => m.roomId);
        const whereRooms = { id: { in: roomIds }, ...(activeOnly ? { status: 'active' } : {}) };
        const [rooms, total] = await Promise.all([prisma.cardRoom.findMany({
                where: whereRooms,
                include: {
                    members: {
                        select: {
                            openId: true,
                            nickName: true,
                            avatarUrl: true,
                            role: true,
                            seatNo: true
                        },
                        orderBy: { seatNo: 'asc' }
                    }
                },
                orderBy: { updatedAt: 'desc' },
                skip: offset,
                take: PAGE_SIZE
            }), prisma.cardRoom.count({ where: whereRooms })]);
        const pageRoomIds = rooms.map((room) => room.id);
        const [claims, settlements] = await Promise.all([
            prisma.cardClaim.findMany({
                where: { roomId: { in: pageRoomIds }, status: 'active' }
            }),
            prisma.cardSettlement.findMany({
                where: { roomId: { in: activeOnly ? pageRoomIds : roomIds } },
                orderBy: { round: 'desc' }
            })
        ]);
        const latestSettlementByRoom = new Map();
        for (const settlement of settlements) {
            if (!latestSettlementByRoom.has(settlement.roomId))
                latestSettlementByRoom.set(settlement.roomId, settlement);
        }
        let wins = 0;
        let losses = 0;
        let totalNetCent = 0;
        if (!activeOnly) {
            for (const settlement of settlements) {
                const balances = typeof settlement.balances === 'string'
                    ? JSON.parse(settlement.balances)
                    : Array.isArray(settlement.balances)
                        ? settlement.balances
                        : [];
                const netCent = balances.find((balance) => balance.openId === openId)?.netCent ?? 0;
                totalNetCent += netCent;
                if (netCent > 0)
                    wins++;
                else if (netCent < 0)
                    losses++;
            }
        }
        const decisive = wins + losses;
        res.json({
            code: 0,
            data: {
                items: rooms.map((r) => {
                    let myNetCent = 0;
                    if (r.status === 'active') {
                        const roomClaims = claims
                            .filter((claim) => claim.roomId === r.id && claim.round === r.round)
                            .map((claim) => ({
                            fromOpenId: claim.fromOpenId,
                            toOpenId: claim.toOpenId,
                            amountCent: claim.amountCent,
                            status: claim.status
                        }));
                        myNetCent = (0, cardLedger_1.computeBalances)(roomClaims).find((balance) => balance.openId === openId)?.netCent ?? 0;
                    }
                    else {
                        const rawBalances = latestSettlementByRoom.get(r.id)?.balances;
                        const balances = typeof rawBalances === 'string'
                            ? JSON.parse(rawBalances)
                            : Array.isArray(rawBalances)
                                ? rawBalances
                                : [];
                        myNetCent = balances?.find((balance) => balance.openId === openId)?.netCent ?? 0;
                    }
                    return {
                        roomId: r.id,
                        code: r.code,
                        title: r.title,
                        status: r.status,
                        round: r.round,
                        myNetCent,
                        ownerOpenId: r.ownerOpenId,
                        members: r.members
                    };
                }),
                page,
                pageSize: PAGE_SIZE,
                total,
                hasMore: offset + rooms.length < total,
                ...(!activeOnly ? {
                    summary: {
                        totalRounds: settlements.length,
                        winRate: decisive > 0 ? Math.round((wins / decisive) * 100) / 100 : 0,
                        totalNetCent
                    }
                } : {})
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        console.error('[GET /stats/me/rooms] failed:', err);
        res.status(500).json({ code: 500, data: null, message: '获取房间列表失败', serverTime: Date.now() });
    }
});
//# sourceMappingURL=stats.js.map