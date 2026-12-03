/**
 * POST /auth/login（§6.4 微信适配）
 * wx.login code → code2Session → openid → JWT
 */
import { Router } from 'express';
import { code2Session } from '../wechat/code2Session';
import { signJwt } from '../auth/middleware';
export const authRouter = Router();
authRouter.post('/login', async (req, res) => {
    const { code } = req.body;
    if (!code || typeof code !== 'string') {
        res.status(400).json({ code: 6005, data: null, message: '缺少 code', serverTime: Date.now() });
        return;
    }
    try {
        const result = await code2Session(code);
        const token = signJwt(result.openid);
        res.json({
            code: 0,
            data: { token, openId: result.openid },
            serverTime: Date.now()
        });
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : '登录失败';
        res.status(500).json({ code: 500, data: null, message: msg, serverTime: Date.now() });
    }
});
//# sourceMappingURL=auth.js.map