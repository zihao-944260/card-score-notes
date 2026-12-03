/**
 * 二维码路由（§6.4）
 * POST /rooms/:id/qrcode — 生成小程序码（仅房主）
 */
import { Router } from 'express';
import { authMiddleware, getOpenId } from '../auth/middleware';
import { getPrisma } from '../db/prisma';
import { getQrcode } from '../wechat/wxacode';
export const qrcodeRouter = Router();
qrcodeRouter.post('/:id/qrcode', authMiddleware, async (req, res) => {
    const openId = getOpenId(req);
    const { id: roomId } = req.params;
    const prisma = getPrisma();
    try {
        const room = await prisma.cardRoom.findUnique({ where: { id: roomId } });
        if (!room) {
            res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() });
            return;
        }
        // 仅房主可生成二维码
        if (room.ownerOpenId !== openId) {
            res.status(403).json({ code: 6004, data: null, message: '仅房主可生成二维码', serverTime: Date.now() });
            return;
        }
        const result = await getQrcode(room.code);
        res.json({
            code: 0,
            data: {
                imageUrl: result.imageUrl,
                expiresAt: result.expiresAt
            },
            serverTime: Date.now()
        });
    }
    catch (err) {
        res.status(500).json({ code: 500, data: null, message: '生成二维码失败', serverTime: Date.now() });
    }
});
//# sourceMappingURL=qrcode.js.map