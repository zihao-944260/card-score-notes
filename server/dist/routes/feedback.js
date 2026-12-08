"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.feedbackRouter = void 0;
const express_1 = require("express");
const client_1 = require("@prisma/client");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
exports.feedbackRouter = (0, express_1.Router)();
exports.feedbackRouter.post('/', middleware_1.authMiddleware, async (req, res) => {
    const { content, clientToken } = req.body ?? {};
    if (typeof content !== 'string' ||
        !content.trim() ||
        content.length > 1000 ||
        typeof clientToken !== 'string' ||
        !/^[\w-]{1,64}$/.test(clientToken)) {
        res
            .status(400)
            .json({
            code: 400,
            message: '请填写 1 至 1000 字的反馈内容',
            data: null,
            serverTime: Date.now(),
        });
        return;
    }
    const openId = (0, middleware_1.getOpenId)(req);
    const feedback = (0, prisma_1.getPrisma)().feedback;
    try {
        try {
            await feedback.create({
                data: {
                    openId,
                    clientToken,
                    content: content.trim(),
                    minuteBucket: Math.floor(Date.now() / 60000),
                },
            });
        }
        catch (err) {
            if (!(err instanceof client_1.Prisma.PrismaClientKnownRequestError && err.code === 'P2002'))
                throw err;
            const previous = await feedback.findUnique({
                where: { openId_clientToken: { openId, clientToken } },
            });
            if (previous?.content !== content.trim()) {
                res
                    .status(429)
                    .json({
                    code: 429,
                    message: '提交过于频繁，请稍后再试',
                    data: null,
                    serverTime: Date.now(),
                });
                return;
            }
        }
        res.json({ code: 0, data: null, serverTime: Date.now() });
    }
    catch {
        console.error('[feedback] 保存反馈失败');
        res
            .status(500)
            .json({ code: 500, message: '反馈保存失败，请稍后重试', data: null, serverTime: Date.now() });
    }
});
//# sourceMappingURL=feedback.js.map