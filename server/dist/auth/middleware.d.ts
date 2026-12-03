/**
 * JWT 鉴权中间件（§12 安全）
 * 全接口 JWT 鉴权（除 /auth/login）；写接口再校验房间成员身份。
 */
import type { NextFunction, Request, Response } from 'express';
export interface AuthRequest extends Request {
    openId?: string;
}
/** 从 AuthRequest 取 openId（类型安全） */
export declare function getOpenId(req: Request): string;
export interface JwtPayload {
    openId: string;
    userId?: string;
}
export declare function signJwt(openId: string): string;
export declare function verifyJwt(token: string): JwtPayload | null;
/** JWT 鉴权中间件 */
export declare function authMiddleware(req: AuthRequest, res: Response, next: NextFunction): void;
/** 房主权限中间件（在 authMiddleware 之后使用） */
export declare function ownerMiddleware(_req: AuthRequest, _res: Response, next: NextFunction): Promise<void>;
//# sourceMappingURL=middleware.d.ts.map