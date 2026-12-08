"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * 打牌记账 · 服务入口
 * Express + ws + Prisma + 优雅停机
 */
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const express_1 = __importDefault(require("express"));
const http_1 = __importDefault(require("http"));
const ws_1 = require("ws");
const cors_1 = __importDefault(require("cors"));
const path_1 = __importDefault(require("path"));
const auth_1 = require("./routes/auth");
const rooms_1 = require("./routes/rooms");
const claims_1 = require("./routes/claims");
const settle_1 = require("./routes/settle");
const stats_1 = require("./routes/stats");
const qrcode_1 = require("./routes/qrcode");
const feedback_1 = require("./routes/feedback");
const mail_1 = require("./feedback/mail");
const debugger_1 = require("./routes/debugger");
const roomChannel_1 = require("./ws/roomChannel");
const prisma_1 = require("./db/prisma");
const wxacode_1 = require("./wechat/wxacode");
const PORT = parseInt(process.env.PORT || '3000', 10);
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json());
app.use('/public', express_1.default.static(path_1.default.join(process.cwd(), 'public')));
// REST 路由（§6.2）
app.use('/api/auth', auth_1.authRouter);
app.use('/api/rooms', rooms_1.roomRouter);
app.use('/api/rooms', claims_1.claimRouter);
app.use('/api/rooms', settle_1.settleRouter);
app.use('/api/rooms', qrcode_1.qrcodeRouter);
app.use('/api/stats', stats_1.statsRouter);
app.use('/api/feedback', feedback_1.feedbackRouter);
app.use('/api/debugger', debugger_1.debuggerRouter);
// 健康检查
app.get('/api/health', (_req, res) => {
    res.json({ code: 0, data: { ok: true }, serverTime: Date.now() });
});
// 404 兜底
app.use((_req, res) => {
    res.status(404).json({ code: 404, data: null, message: 'Not Found', serverTime: Date.now() });
});
const server = http_1.default.createServer(app);
// WebSocket（§6.3）
const wss = new ws_1.WebSocketServer({ server, path: '/ws' });
(0, roomChannel_1.init)(wss);
(0, wxacode_1.scheduleDailyQrcodeCleanup)();
const stopFeedbackMail = (0, mail_1.startFeedbackMail)();
server.listen(PORT, () => {
    console.log(`[card-score-notes] listening on :${PORT}`);
});
// 优雅停机（SIGTERM/SIGINT）
function shutdown(signal) {
    console.log(`[card-score-notes] ${signal} received, shutting down...`);
    stopFeedbackMail();
    (0, roomChannel_1.closeAll)();
    server.close(() => {
        void (0, prisma_1.disconnectPrisma)().finally(() => {
            console.log('[card-score-notes] server closed');
            process.exit(0);
        });
    });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
//# sourceMappingURL=index.js.map