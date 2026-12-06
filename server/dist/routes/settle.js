"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.settleRouter = void 0;
/**
 * 结算路由（§6.2）
 * POST /rooms/:id/settle — 结算（仅房主，Σnet==0 校验 → 贪心 plan + matrix）
 */
const express_1 = require("express");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
const cardLedger_1 = require("../ledger/cardLedger");
const roomChannel_1 = require("../ws/roomChannel");
const wxacode_1 = require("../wechat/wxacode");
exports.settleRouter = (0, express_1.Router)();
// GET /:id/settlements — 本房间历史结算列表（局明细只读）
exports.settleRouter.get('/:id/settlements', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id: roomId } = req.params;
    const prisma = (0, prisma_1.getPrisma)();
    try {
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId } }
        });
        if (!member) {
            res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() });
            return;
        }
        const rows = await prisma.cardSettlement.findMany({
            where: { roomId },
            orderBy: { round: 'desc' }
        });
        const data = rows.map((s) => ({
            settlementId: s.id,
            round: s.round,
            balances: JSON.parse(s.balances),
            plan: JSON.parse(s.plan),
            matrix: JSON.parse(s.matrix),
            claimCount: s.claimCount,
            createdAt: s.createdAt.toISOString()
        }));
        res.json({ code: 0, data, serverTime: Date.now() });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '获取结算列表失败', serverTime: Date.now() });
    }
});
// POST /rooms/:id/settle
exports.settleRouter.post('/:id/settle', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id: roomId } = req.params;
    const prisma = (0, prisma_1.getPrisma)();
    try {
        const room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
        if (!room) {
            res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            return;
        }
        // 仅房主可结算（§12 权限矩阵）
        if (room.ownerOpenId !== openId) {
            res.status(403).json({ code: 6004, data: null, message: '仅房主可结算', serverTime: Date.now() });
            return;
        }
        if (room.status === 'archived') {
            res.status(400).json({ code: 6008, data: null, message: '房间已归档', serverTime: Date.now() });
            return;
        }
        // 拉当前轮次的所有 active 流水
        const claims = await prisma.cardClaim.findMany({
            where: { roomId, round: room.round, status: 'active' }
        });
        // 计算净额
        const claimsAsLedger = claims.map((c) => ({
            fromOpenId: c.fromOpenId,
            toOpenId: c.toOpenId,
            amountCent: c.amountCent,
            status: c.status
        }));
        const balances = (0, cardLedger_1.computeBalances)(claimsAsLedger);
        // 零和校验（§2.4 第 3 条）
        if (!(0, cardLedger_1.validateZeroSum)(balances)) {
            res.status(500).json({ code: 500, data: null, message: '账本净额不为零，拒绝结算', serverTime: Date.now() });
            return;
        }
        // 贪心最少转账
        const plan = (0, cardLedger_1.minimizeTransfers)(balances);
        // P1 #2：matrix 与 plan 同源，避免多债权人时被反复累加 |bi| 导致 over-count。
        // 每笔转账（from 付 to）净额即该笔实付额，与最少转账方案严格一致。
        const matrix = plan.map((t) => ({
            from: t.from,
            to: t.to,
            netCent: t.amountCent
        }));
        // 落 card_settlements
        const settlement = await prisma.cardSettlement.create({
            data: {
                roomId,
                round: room.round,
                creatorOpenId: openId,
                balances: JSON.stringify(balances),
                plan: JSON.stringify(plan),
                matrix: JSON.stringify(matrix),
                claimCount: claims.length,
                paidMarks: JSON.stringify([])
            }
        });
        // 结算 = 终态（需求变更 2026-12-05）：结算即整场结束。
        // 不再 round+1 开下一局，而是把房间归档为 archived，此后不可再记分 / 进房 / 再次结算。
        await prisma.cardRoom.update({
            where: { id: roomId },
            data: {
                status: 'archived',
                archivedAt: new Date(),
                stateVersion: { increment: 1 }
            }
        });
        // 结算后二维码立即失效并删除；房间已归档，之后需要重新生成也不会允许进房。
        try {
            (0, wxacode_1.deleteRoomQrcode)(roomId);
        }
        catch (err) {
            console.error('[qrcode] 结算后删除失败:', err);
        }
        // WS 广播（终态：客户端据此把房间切到"已结束"态）
        (0, roomChannel_1.broadcastToRoom)(roomId, 'round.settled', {
            settlementId: settlement.id,
            round: room.round,
            balances,
            plan,
            matrix,
            status: 'archived',
            archived: true
        });
        res.json({
            code: 0,
            data: {
                settlementId: settlement.id,
                round: room.round,
                balances,
                plan,
                matrix
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '结算失败', serverTime: Date.now() });
    }
});
//# sourceMappingURL=settle.js.map