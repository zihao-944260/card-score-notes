/**
 * 二维码路由（§6.4）
 * POST /rooms/:id/qrcode — 房间成员按需获取共享小程序码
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
        if (room.status === 'archived') {
            res.status(400).json({ code: 6008, data: null, message: '房间已归档，不能生成二维码', serverTime: Date.now() });
            return;
        }
        const member = await prisma.cardMember.findUnique({
            where: { roomId_openId: { roomId, openId } }
        });
        if (!member) {
            res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() });
            return;
        }
        const requestBaseUrl = `${req.protocol}://${req.get('host')}`;
        const result = await getQrcode(room.id, room.code, requestBaseUrl);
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
        console.error('[qrcode] 生成失败:', err);
        const detail = err instanceof Error ? err.message : '';
        let message = '生成二维码失败，请查看服务端日志';
        if (detail.includes('未配置 WX_APPID')) {
            message = '服务端未配置微信小程序凭据（WX_APPID/WX_SECRET）';
        }
        else if (detail.includes('85412')) {
            message = '微信拒绝生成小程序码：当前个人主体小程序未完成认证（85412）。请完成微信主体认证后重试。';
        }
        else if (detail.startsWith('获取 access_token 失败') || detail.startsWith('微信小程序码接口失败')) {
            // 只向客户端返回微信错误码和 errmsg；不返回请求 URL 或 access_token。
            message = detail.slice(0, 180);
        }
        else if (detail.startsWith('微信小程序码接口返回非图片响应')) {
            message = detail;
        }
        res.status(500).json({ code: 500, data: null, message, serverTime: Date.now() });
    }
});
//# sourceMappingURL=qrcode.js.map