/**
 * 后台鉴权中间件（技术方案 §5.3）
 * 只认 verifyAdminJwt 的结果，且必须与 authMiddleware 无任何共享：
 * 小程序 openId token 走到这里一律 401，反之亦然。
 */
import type { NextFunction, Request, Response } from 'express'
import { getPrisma } from '../db/prisma'
import { AdminErrorCode, adminFail } from './respond'
import { verifyAdminJwt } from './token'

export interface AdminRequest extends Request {
  adminId?: string
  adminDisplayName?: string
}

export function getAdminId(req: Request): string {
  return (req as AdminRequest).adminId ?? ''
}

function bearer(req: Request): string {
  const header = req.headers.authorization || ''
  return header.startsWith('Bearer ') ? header.slice(7).trim() : ''
}

export function adminAuthMiddleware(req: AdminRequest, res: Response, next: NextFunction): void {
  const token = bearer(req)
  if (!token) {
    adminFail(res, 401, AdminErrorCode.ADMIN_UNAUTHORIZED, '未登录')
    return
  }

  const payload = verifyAdminJwt(token)
  if (!payload) {
    adminFail(res, 401, AdminErrorCode.ADMIN_UNAUTHORIZED, '登录状态无效或已过期，请重新登录')
    return
  }

  getPrisma()
    .adminUser.findUnique({ where: { id: payload.sub } })
    .then((admin) => {
      if (!admin || !admin.enabled) {
        adminFail(res, 401, AdminErrorCode.ADMIN_ACCOUNT_UNAVAILABLE, '账号不存在或已停用')
        return
      }
      // 改密即失效：签发时间早于最近一次凭证变更的旧 token 一律作废（§9 验收项 1）
      const issuedAtMs = payload.iat * 1000
      if (issuedAtMs < admin.credentialsChangedAt.getTime()) {
        adminFail(res, 401, AdminErrorCode.ADMIN_UNAUTHORIZED, '密码已变更，请重新登录')
        return
      }
      req.adminId = admin.id
      req.adminDisplayName = admin.displayName
      next()
    })
    .catch((err: unknown) => {
      console.error('[adminAuthMiddleware] 查询管理员失败:', err)
      adminFail(res, 500, 500, '服务异常，请稍后重试')
    })
}
