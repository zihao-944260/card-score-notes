"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.feedbackRouter = void 0;
const express_1 = require("express");
const client_1 = require("@prisma/client");
const middleware_1 = require("../auth/middleware");
const prisma_1 = require("../db/prisma");
const images_1 = require("../feedback/images");
exports.feedbackRouter = (0, express_1.Router)();
exports.feedbackRouter.post('/', middleware_1.authMiddleware, (0, express_1.json)({ limit: '9mb' }), async (req, res) => {
    const { content, clientToken, title, category, images = [] } = req.body ?? {};
    if (typeof content !== 'string' ||
        !content.trim() ||
        content.length > 1000 ||
        typeof clientToken !== 'string' ||
        !/^[\w-]{1,64}$/.test(clientToken)) {
        res.status(400).json({
            code: 400,
            message: '请填写 1 至 1000 字的反馈内容',
            data: null,
            serverTime: Date.now(),
        });
        return;
    }
    // Older clients submit only content and clientToken.
    const legacy = title === undefined && category === undefined && req.body.images === undefined;
    if (!legacy &&
        (typeof title !== 'string' || !title.trim() || title.length > 80 || /[\r\n]/.test(title))) {
        res.status(400).json({
            code: 400,
            message: '请用 1 至 80 字写一句话标题',
            data: null,
            serverTime: Date.now(),
        });
        return;
    }
    if (category != null && !['展示问题', '逻辑问题', '建议', '其他'].includes(category)) {
        res
            .status(400)
            .json({ code: 400, message: '请选择有效的反馈类型', data: null, serverTime: Date.now() });
        return;
    }
    let attachments;
    try {
        attachments = (0, images_1.parseImages)(images);
    }
    catch (err) {
        res
            .status(400)
            .json({ code: 400, message: err.message, data: null, serverTime: Date.now() });
        return;
    }
    const openId = (0, middleware_1.getOpenId)(req);
    const feedback = (0, prisma_1.getPrisma)().feedback;
    try {
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const submittedToday = await feedback.count({
            where: { openId, createdAt: { gte: startOfToday } },
        });
        if (submittedToday >= 1) {
            res.status(429).json({
                code: 429,
                message: '每天只能提交一篇意见反馈，请明天再试',
                data: null,
                serverTime: Date.now(),
            });
            return;
        }
        try {
            await feedback.create({
                data: {
                    openId,
                    title: title?.trim(),
                    category,
                    images: { create: attachments },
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
                include: { images: { orderBy: { position: 'asc' } } },
                where: { openId_clientToken: { openId, clientToken } },
            });
            if (!previous ||
                previous.content !== content.trim() ||
                previous.title !== (title?.trim() ?? null) ||
                previous.category !== (category ?? null) ||
                previous.images.length !== attachments.length ||
                previous.images.some((img, i) => !img.data.equals(attachments[i].data))) {
                res.status(429).json({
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