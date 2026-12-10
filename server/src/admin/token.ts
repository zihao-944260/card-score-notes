/**
 * 后台专用 JWT（技术方案 §5.3）
 *
 * 与小程序用户 token 的三条隔离，缺一不可：
 * 1. 密钥分离：用 ADMIN_JWT_SECRET，绝不复用 JWT_SECRET。两侧密钥相同时，
 *    任何小程序用户的合法 token 都能过 verifyJwt，等同于后台凭证。
 * 2. 载荷带 scope==='admin'，中间件强制校验。
 * 3. 载荷不放 openId，sub 是 AdminUser.id，从结构上排除与用户 token 混淆。
 *
 * 单独成文件（而非写在 auth.ts）是为了让 middleware.ts 只依赖本模块，
 * 避免「路由 → 中间件 → 路由」的循环引用。
 */
import jwt from 'jsonwebtoken'

export const ADMIN_TOKEN_TTL_SECONDS = 8 * 60 * 60
const ADMIN_TOKEN_TTL = `${ADMIN_TOKEN_TTL_SECONDS}s`
const ADMIN_ISSUER = 'card-score-notes-admin'

export interface AdminJwtPayload {
  sub: string
  scope: 'admin'
  iss: string
  iat: number
  exp: number
}

/** 生产环境缺少密钥时返回 null，由调用方给出明确故障，而不是退回一个可猜测的默认值 */
export function adminJwtSecret(): string | null {
  const configured = process.env.ADMIN_JWT_SECRET
  if (configured && configured.length >= 16) return configured
  if (process.env.NODE_ENV === 'production') return null
  return 'dev-admin-secret-not-for-production'
}

export function signAdminJwt(adminId: string): string {
  const secret = adminJwtSecret()
  if (!secret) throw new Error('ADMIN_JWT_SECRET 未配置，无法签发后台令牌')
  return jwt.sign({ scope: 'admin' }, secret, {
    subject: adminId,
    issuer: ADMIN_ISSUER,
    expiresIn: ADMIN_TOKEN_TTL,
  })
}

export function verifyAdminJwt(token: string): AdminJwtPayload | null {
  const secret = adminJwtSecret()
  if (!secret) return null
  try {
    const decoded = jwt.verify(token, secret, { issuer: ADMIN_ISSUER })
    if (typeof decoded === 'string') return null
    if (decoded.scope !== 'admin' || typeof decoded.sub !== 'string') return null
    return decoded as unknown as AdminJwtPayload
  } catch {
    return null
  }
}
