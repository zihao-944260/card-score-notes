"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.roomRouter = void 0;
/**
 * 房间路由（§6.2）
 * POST /rooms — 建房间
 * POST /rooms/join — 进房
 * POST /rooms/:id/conversion-rate — 房主一次性设置换算比例
 * GET  /rooms/:id/state — 房间全量态
 */
const express_1 = require("express");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
const roomChannel_1 = require("../ws/roomChannel");
const roomTitle_1 = require("../utils/roomTitle");
exports.roomRouter = (0, express_1.Router)();
// 生成 4 位房号（§5 code VARCHAR(4) unique）
function generateRoomCode() {
    const chars = '0123456789';
    let code = '';
    for (let i = 0; i < 4; i++) {
        code += chars[Math.floor(Math.random() * 10)];
    }
    return code;
}
// POST /rooms — 建房间
exports.roomRouter.post('/', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const body = req.body || {};
    const prisma = (0, prisma_1.getPrisma)();
    // 房号唯一索引冲突重试（§15 碰撞概率低）
    let code = generateRoomCode();
    for (let attempt = 0; attempt < 5; attempt++) {
        const existing = await prisma.cardRoom.findUnique({ where: { code } });
        if (!existing)
            break;
        code = generateRoomCode();
    }
    try {
        const room = await prisma.cardRoom.create({
            data: {
                code,
                ownerOpenId: openId,
                title: (0, roomTitle_1.generateRoomTitle)(),
                unitCent: body.unitCent ?? 0,
                memberLimit: Math.min(Number(body.memberLimit ?? 8), 8)
            }
        });
        // 房主自动成为成员
        await prisma.cardMember.create({
            data: {
                roomId: room.id,
                openId,
                role: 'owner',
                seatNo: 1,
                nickName: typeof body.nickName === 'string' ? body.nickName.trim() : '',
                avatarUrl: body.avatarUrl || null
            }
        });
        res.json({
            code: 0,
            data: {
                roomId: room.id,
                code: room.code,
                title: room.title,
                ownerOpenId: openId
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '创建房间失败', serverTime: Date.now() });
    }
});
// POST /rooms/join — 进房（§8.1 三入口）
exports.roomRouter.post('/join', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { code, roomId, invCode } = req.body || {};
    const prisma = (0, prisma_1.getPrisma)();
    try {
        let room = null;
        if (code) {
            room = await prisma.cardRoom.findUnique({ where: { code } });
        }
        else if (roomId) {
            room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
        }
        else if (invCode) {
            // invCode 为分享卡片带的房号
            room = await prisma.cardRoom.findUnique({ where: { code: invCode } });
        }
        if (!room) {
            res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            return;
        }
        if (room.status === 'archived') {
            res.status(400).json({ code: 6008, data: null, message: '房间已归档', serverTime: Date.now() });
            return;
        }
        // 检查满员
        const memberCount = await prisma.cardMember.count({ where: { roomId: room.id } });
        if (memberCount >= room.memberLimit) {
            res.status(400).json({ code: 6002, data: null, message: '房间已满员', serverTime: Date.now() });
            return;
        }
        // 幂等：(roomId, openId) 成员
        let member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId: room.id, openId } }
        });
        if (!member) {
            const seatNo = memberCount + 1;
            member = await prisma.cardMember.create({
                data: {
                    roomId: room.id,
                    openId,
                    role: 'member',
                    seatNo,
                    nickName: typeof req.body?.nickName === 'string' ? req.body.nickName : '',
                    avatarUrl: typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : null
                }
            });
            // stateVersion+1
            await prisma.cardRoom.update({
                where: { id: room.id },
                data: { stateVersion: { increment: 1 } }
            });
            // P1 #3：新成员进房广播，其他在线成员据此重拉 state（§6.3）
            (0, roomChannel_1.broadcastToRoom)(room.id, 'member.joined', {
                openId,
                seatNo,
                stateVersion: (await prisma.cardRoom.findUnique({ where: { id: room.id } }))?.stateVersion
            });
        }
        res.json({
            code: 0,
            data: { roomId: room.id, seatNo: member.seatNo },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '进房失败', serverTime: Date.now() });
    }
});
// POST /rooms/:id/conversion-rate — 仅房主可设置一次
exports.roomRouter.post('/:id/conversion-rate', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id } = req.params;
    const rate = Number(req.body?.conversionRate);
    const prisma = (0, prisma_1.getPrisma)();
    if (!Number.isInteger(rate) || rate <= 0) {
        res.status(400).json({ code: 400, data: null, message: '换算比例必须是大于 0 的整数', serverTime: Date.now() });
        return;
    }
    try {
        const updated = await prisma.cardRoom.updateMany({
            where: { id, ownerOpenId: openId, status: 'active', conversionRateLocked: false },
            data: { conversionRate: rate, conversionRateLocked: true, stateVersion: { increment: 1 } }
        });
        if (updated.count !== 1) {
            const room = await prisma.cardRoom.findUnique({ where: { id } });
            if (!room) {
                res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            }
            else if (room.ownerOpenId !== openId) {
                res.status(403).json({ code: 6004, data: null, message: '仅房主可设置换算比例', serverTime: Date.now() });
            }
            else {
                res.status(400).json({ code: 6011, data: null, message: '换算比例已确认，不可再次修改', serverTime: Date.now() });
            }
            return;
        }
        const room = await prisma.cardRoom.findUnique({ where: { id } });
        (0, roomChannel_1.broadcastToRoom)(id, 'room.conversion-rate.updated', {
            conversionRate: rate,
            conversionRateLocked: true,
            stateVersion: room?.stateVersion
        });
        res.json({ code: 0, data: { conversionRate: rate, conversionRateLocked: true, stateVersion: room?.stateVersion }, serverTime: Date.now() });
    }
    catch {
        res.status(500).json({ code: 500, data: null, message: '保存换算比例失败', serverTime: Date.now() });
    }
});
// GET /rooms/:id/state — 房间全量态
exports.roomRouter.get('/:id/state', middleware_1.authMiddleware, async (req, res) => {
    const openId = (0, middleware_1.getOpenId)(req);
    const { id } = req.params;
    const sinceVersion = req.query.sinceVersion ? parseInt(req.query.sinceVersion, 10) : 0;
    const prisma = (0, prisma_1.getPrisma)();
    try {
        const room = await prisma.cardRoom.findUnique({ where: { id } });
        if (!room) {
            res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            return;
        }
        // 成员校验
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId: room.id, openId } }
        });
        if (!member) {
            res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() });
            return;
        }
        // sinceVersion 短路
        if (sinceVersion > 0 && sinceVersion === room.stateVersion) {
            res.json({
                code: 0,
                data: { changed: false, stateVersion: room.stateVersion },
                serverTime: Date.now()
            });
            return;
        }
        const members = await prisma.cardMember.findMany({ where: { roomId: room.id } });
        const claims = await prisma.cardClaim.findMany({
            where: { roomId: room.id, round: room.round, status: 'active' }
        });
        // 计算净额
        const { computeBalances } = await Promise.resolve().then(() => __importStar(require('../ledger/cardLedger')));
        const claimsAsLedger = claims.map((c) => ({
            fromOpenId: c.fromOpenId,
            toOpenId: c.toOpenId,
            amountCent: c.amountCent,
            status: c.status
        }));
        const balances = computeBalances(claimsAsLedger);
        res.json({
            code: 0,
            data: {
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
                members: members.map((m) => ({
                    openId: m.openId,
                    nickName: m.nickName,
                    avatarUrl: m.avatarUrl,
                    role: m.role,
                    seatNo: m.seatNo
                })),
                balances,
                lastClaimSeq: claims.length > 0 ? claims[claims.length - 1].seq : 0
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '获取房间状态失败', serverTime: Date.now() });
    }
});
//# sourceMappingURL=rooms.js.map