"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.claimRouter = void 0;
/**
 * 流水路由（§6.2）
 * POST /rooms/:id/claims — 记一笔（幂等 clientToken，creator==from 强校验）
 * GET  /rooms/:id/claims — 流水明细（分页）
 */
const express_1 = require("express");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
const roomChannel_1 = require("../ws/roomChannel");
const cardLedger_1 = require("../ledger/cardLedger");
exports.claimRouter = (0, express_1.Router)();
// 单笔上限：1 万元 = 1,000,000 分
const MAX_AMOUNT_CENT = 1000000;
const WITHDRAW_WINDOW_MS = 15000;
/** 构建广播给所有在线用户的完整房间快照。流水保留 active/reversed，净额只计算 active。 */
async function buildClaimSnapshot(roomId, round) {
    const prisma = (0, prisma_1.getPrisma)();
    const [room, members, allClaims] = await Promise.all([
        prisma.cardRoom.findUnique({ where: { id: roomId } }),
        prisma.cardMember.findMany({ where: { roomId } }),
        prisma.cardClaim.findMany({
            where: { roomId, round, status: { in: ['active', 'reversed'] } },
            orderBy: { seq: 'desc' },
            take: 50
        })
    ]);
    if (!room)
        throw new Error('房间不存在');
    const activeClaims = allClaims.filter((item) => item.status === 'active');
    const balances = (0, cardLedger_1.computeBalances)(activeClaims.map((item) => ({
        fromOpenId: item.fromOpenId,
        toOpenId: item.toOpenId,
        amountCent: item.amountCent,
        status: 'active'
    })));
    return {
        roomState: {
            changed: true,
            roomId: room.id,
            code: room.code,
            title: room.title,
            round: room.round,
            stateVersion: room.stateVersion,
            status: room.status,
            ownerOpenId: room.ownerOpenId,
            conversionRate: room.conversionRate,
            conversionRateLocked: room.conversionRateLocked,
            members: members.map((item) => ({
                openId: item.openId,
                nickName: item.nickName,
                avatarUrl: item.avatarUrl,
                role: item.role,
                seatNo: item.seatNo
            })),
            balances,
            lastClaimSeq: allClaims.length > 0 ? allClaims[0].seq : 0
        },
        claims: { items: allClaims, total: allClaims.length },
        members
    };
}
// POST /rooms/:id/claims — 记一笔流水
exports.claimRouter.post('/:id/claims', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id: roomId } = req.params;
    const { toOpenId, amountCent, note, clientToken } = req.body || {};
    const prisma = (0, prisma_1.getPrisma)();
    // 输入校验
    if (!toOpenId || !Number.isInteger(amountCent) || amountCent <= 0) {
        res.status(400).json({ code: 6005, data: null, message: '金额必须为正整数分', serverTime: Date.now() });
        return;
    }
    if (amountCent > MAX_AMOUNT_CENT) {
        res.status(400).json({ code: 6009, data: null, message: '单笔超过上限（1 万元）', serverTime: Date.now() });
        return;
    }
    try {
        // 校验成员身份
        const room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
        if (!room) {
            res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            return;
        }
        // 结算 = 终态：房间归档后不可再记分（需求变更 2026-12-05）
        if (room.status === 'archived') {
            res.status(400).json({ code: 6008, data: null, message: '房间已结束，不可再记分', serverTime: Date.now() });
            return;
        }
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId } }
        });
        if (!member) {
            res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() });
            return;
        }
        // creator == from 强校验（§2.3）：仅本人支出
        // 这里 from = req.openId（JWT 里的 openid），creator 也是 req.openId
        // toOpenId 必须是房间内另一成员
        const toMember = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId: toOpenId } }
        });
        if (!toMember) {
            res.status(400).json({ code: 6006, data: null, message: '收款方不是本房间成员', serverTime: Date.now() });
            return;
        }
        if (toOpenId === openId) {
            res.status(400).json({ code: 6006, data: null, message: '不能向自己转积分', serverTime: Date.now() });
            return;
        }
        // 幂等检查：(roomId, creatorOpenId, clientToken) 唯一
        if (clientToken) {
            const existing = await prisma.cardClaim.findUnique({
                where: {
                    roomId_creatorOpenId_clientToken: {
                        roomId,
                        creatorOpenId: openId,
                        clientToken
                    }
                }
            });
            if (existing) {
                res.json({
                    code: 6007,
                    data: { claimId: existing.id, seq: existing.seq, stateVersion: room.stateVersion },
                    message: '幂等命中，返回原结果',
                    serverTime: Date.now()
                });
                return;
            }
        }
        // 流水 seq 自增
        const claimCount = await prisma.cardClaim.count({
            where: { roomId, round: room.round }
        });
        const seq = claimCount + 1;
        const claim = await prisma.cardClaim.create({
            data: {
                roomId,
                round: room.round,
                seq,
                type: 'pay',
                fromOpenId: openId,
                toOpenId,
                amountCent,
                creatorOpenId: openId,
                clientToken: clientToken || `auto-${Date.now()}`,
                note: note || null
            }
        });
        // stateVersion+1
        await prisma.cardRoom.update({
            where: { id: roomId },
            data: { stateVersion: { increment: 1 } }
        });
        // 广播完整房间快照：所有在线客户端可直接更新净额、头像积分和本局流水，避免再发 REST 对账请求。
        const snapshot = await buildClaimSnapshot(roomId, room.round);
        (0, roomChannel_1.broadcastToRoom)(roomId, 'claim.created', {
            claimId: claim.id,
            from: openId,
            fromName: snapshot.members.find((item) => item.openId === openId)?.nickName || '用户',
            to: toOpenId,
            amountCent,
            note: note || '',
            stateVersion: snapshot.roomState.stateVersion,
            roomState: snapshot.roomState,
            claims: snapshot.claims
        });
        res.json({
            code: 0,
            data: { claimId: claim.id, seq, stateVersion: snapshot.roomState.stateVersion },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '记分失败', serverTime: Date.now() });
    }
});
// POST /rooms/:id/claims/:claimId/withdraw — 赠予后 15 秒内撤回原流水
exports.claimRouter.post('/:id/claims/:claimId/withdraw', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id: roomId, claimId } = req.params;
    const prisma = (0, prisma_1.getPrisma)();
    try {
        const [room, claim] = await Promise.all([
            prisma.cardRoom.findUnique({ where: { id: roomId } }),
            prisma.cardClaim.findUnique({ where: { id: claimId } })
        ]);
        if (!room || !claim || claim.roomId !== roomId) {
            res.status(404).json({ code: 6001, data: null, message: '流水不存在', serverTime: Date.now() });
            return;
        }
        if (room.status === 'archived') {
            res.status(400).json({ code: 6008, data: null, message: '房间已结束，不可撤回', serverTime: Date.now() });
            return;
        }
        if (claim.creatorOpenId !== openId || claim.fromOpenId !== openId) {
            res.status(403).json({ code: 6003, data: null, message: '只能撤回自己赠予的积分', serverTime: Date.now() });
            return;
        }
        if (claim.round !== room.round || claim.status !== 'active') {
            res.status(400).json({ code: 6010, data: null, message: '该流水已不可撤回', serverTime: Date.now() });
            return;
        }
        if (Date.now() - claim.createdAt.getTime() > WITHDRAW_WINDOW_MS) {
            res.status(400).json({ code: 6010, data: null, message: '撤回时间已超过 15 秒', serverTime: Date.now() });
            return;
        }
        const updated = await prisma.$transaction(async (tx) => {
            const changed = await tx.cardClaim.updateMany({
                where: { id: claim.id, status: 'active' },
                data: { status: 'reversed' }
            });
            if (changed.count !== 1)
                throw new Error('流水已被处理');
            return tx.cardRoom.update({
                where: { id: roomId },
                data: { stateVersion: { increment: 1 } }
            });
        });
        const snapshot = await buildClaimSnapshot(roomId, room.round);
        (0, roomChannel_1.broadcastToRoom)(roomId, 'claim.withdrawn', {
            claimId: claim.id,
            from: claim.fromOpenId,
            to: claim.toOpenId,
            amountCent: claim.amountCent,
            fromName: snapshot.members.find((item) => item.openId === claim.fromOpenId)?.nickName || '用户',
            stateVersion: updated.stateVersion,
            roomState: snapshot.roomState,
            claims: snapshot.claims
        });
        res.json({ code: 0, data: { claimId: claim.id, stateVersion: updated.stateVersion }, serverTime: Date.now() });
    }
    catch (err) {
        res.status(400).json({ code: 6010, data: null, message: err instanceof Error ? err.message : '撤回失败', serverTime: Date.now() });
    }
});
// GET /rooms/:id/claims — 流水明细（分页）
exports.claimRouter.get('/:id/claims', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id: roomId } = req.params;
    const page = parseInt(req.query.page, 10) || 1;
    const pageSize = parseInt(req.query.pageSize, 10) || 20;
    const prisma = (0, prisma_1.getPrisma)();
    try {
        // 成员校验
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId } }
        });
        if (!member) {
            res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() });
            return;
        }
        const room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
        const round = room?.round ?? 1;
        const total = await prisma.cardClaim.count({ where: { roomId, round, status: { in: ['active', 'reversed'] } } });
        const items = await prisma.cardClaim.findMany({
            where: { roomId, round, status: { in: ['active', 'reversed'] } },
            orderBy: { seq: 'desc' },
            skip: (page - 1) * pageSize,
            take: pageSize
        });
        res.json({
            code: 0,
            data: { items, total, page, pageSize },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '获取流水失败', serverTime: Date.now() });
    }
});
//# sourceMappingURL=claims.js.map