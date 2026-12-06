"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getOpenId = getOpenId;
exports.signJwt = signJwt;
exports.verifyJwt = verifyJwt;
exports.authMiddleware = authMiddleware;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
/** 从 AuthRequest 取 openId（类型安全） */
function getOpenId(req) {
    return req.openId;
}
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
function signJwt(openId) {
    return jsonwebtoken_1.default.sign({ openId }, JWT_SECRET, { expiresIn: '7d' });
}
function verifyJwt(token) {
    try {
        return jsonwebtoken_1.default.verify(token, JWT_SECRET);
    }
    catch {
        return null;
    }
}
/** JWT 鉴权中间件 */
function authMiddleware(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) {
        res.status(401).json({ code: 401, data: null, message: '未登录', serverTime: Date.now() });
        return;
    }
    const payload = verifyJwt(token);
    if (!payload) {
        res.status(401).json({ code: 401, data: null, message: 'token 无效或过期', serverTime: Date.now() });
        return;
    }
    req.openId = payload.openId;
    next();
}
//# sourceMappingURL=middleware.js.map