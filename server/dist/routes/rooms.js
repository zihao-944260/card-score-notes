/**
 * 房间路由（§6.2）
 * POST /rooms — 建房间
 * POST /rooms/join — 进房
 * GET  /rooms/:id/state — 房间全量态
 */
import { Router } from 'express';
import { authMiddleware, getOpenId } from '../auth/middleware';
import { getPrisma } from '../db/prisma';
import { broadcastToRoom } from '../ws/roomChannel';
export const roomRouter = Router();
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
roomRouter.post('/', authMiddleware, async (req, res) => {
    const openId = getOpenId(req);
    const body = req.body || {};
    const prisma = getPrisma();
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
                title: body.title || '',
                unitCent: body.unitCent ?? 0,
                memberLimit: body.memberLimit ?? 12
            }
        });
        // 房主自动成为成员
        await prisma.cardMember.create({
            data: {
                roomId: room.id,
                openId,
                role: 'owner',
                seatNo: 1,
                nickName: body.nickName || ''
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
roomRouter.post('/join', authMiddleware, async (req, res) => {
    const openId = getOpenId(req);
    const { code, roomId, invCode } = req.body || {};
    const prisma = getPrisma();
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
                    seatNo
                }
            });
            // stateVersion+1
            await prisma.cardRoom.update({
                where: { id: room.id },
                data: { stateVersion: { increment: 1 } }
            });
            // P1 #3：新成员进房广播，其他在线成员据此重拉 state（§6.3）
            broadcastToRoom(room.id, 'member.joined', {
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
// GET /rooms/:id/state — 房间全量态
roomRouter.get('/:id/state', authMiddleware, async (req, res) => {
    const openId = getOpenId(req);
    const { id } = req.params;
    const sinceVersion = req.query.sinceVersion ? parseInt(req.query.sinceVersion, 10) : 0;
    const prisma = getPrisma();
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
        const { computeBalances } = await import('../ledger/cardLedger');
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