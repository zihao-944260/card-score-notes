"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authRouter = void 0;
/**
 * POST /auth/login（§6.4 微信适配）
 * wx.login code → code2Session → openid → JWT
 */
const express_1 = require("express");
const code2Session_1 = require("../wechat/code2Session");
const middleware_1 = require("../auth/middleware");
exports.authRouter = (0, express_1.Router)();
exports.authRouter.post('/login', async (req, res) => {
    const { code } = req.body;
    if (!code || typeof code !== 'string') {
        res.status(400).json({ code: 6005, data: null, message: '缺少 code', serverTime: Date.now() });
        return;
    }
    try {
        const result = await (0, code2Session_1.code2Session)(code);
        const token = (0, middleware_1.signJwt)(result.openid);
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