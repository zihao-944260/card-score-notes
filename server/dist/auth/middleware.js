import jwt from 'jsonwebtoken';
/** 从 AuthRequest 取 openId（类型安全） */
export function getOpenId(req) {
    return req.openId;
}
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
export function signJwt(openId) {
    return jwt.sign({ openId }, JWT_SECRET, { expiresIn: '7d' });
}
export function verifyJwt(token) {
    try {
        return jwt.verify(token, JWT_SECRET);
    }
    catch {
        return null;
    }
}
/** JWT 鉴权中间件 */
export function authMiddleware(req, res, next) {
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
/** 房主权限中间件（在 authMiddleware 之后使用） */
export async function ownerMiddleware(_req, _res, next) {
    // 需要结合 Prisma 查房间 ownerOpenId == req.openId
    // 此处为占位，实际实现在 routes 中结合 db 查询
    next();
}
//# sourceMappingURL=middleware.js.map