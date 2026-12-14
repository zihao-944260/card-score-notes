/**
 * 后台账号与登录（技术方案 §5.2、§5.3）
 * POST /admin/login、GET /admin/profile、POST /admin/profile/password
 * 没有注册接口：首个管理员由 server/scripts/seed-admin.mjs 创建。
 */
import { Router, type Request } from 'express'
import type { AdminAccount, AdminSession, PasswordChanged } from './contracts'
import { getPrisma } from '../db/prisma'
import { AdminErrorCode, adminFail, adminOk } from './respond'
import { signAdminJwt } from './token'
import { adminAuthMiddleware, getAdminId, type AdminRequest } from './middleware'
import { hashPassword, validatePasswordStrength, verifyPassword } from './password'

export const adminAuthRouter = Router()

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/
const LOCK_THRESHOLD = 5
const LOCK_MINUTES = 15

function toPublicAdmin(admin: {
  id: string
  username: string
  displayName: string
  lastLoginAt: Date | null
}): AdminAccount {
  return {
    id: admin.id,
    username: admin.username,
    displayName: admin.displayName,
    lastLoginAt: admin.lastLoginAt ? admin.lastLoginAt.toISOString() : null,
  }
}

function clientIp(req: Request): string {
  // 反代场景下 express 默认拿不到真实 IP，部署时给 app 设 trust proxy（见部署说明）
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0]!.trim()
  return req.ip || 'unknown'
}

adminAuthRouter.post('/login', async (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''

  if (!USERNAME_RE.test(username) || !password) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, '请输入用户名和密码')
    return
  }

  const prisma = getPrisma()
  try {
    const admin = await prisma.adminUser.findUnique({ where: { username } })

    // 账号不存在与密码错误给同一个提示，避免把用户名当字典来试
    if (!admin || !admin.enabled) {
      console.warn(`[admin:login] 拒绝未知或停用账号 username=${username} ip=${clientIp(req)}`)
      adminFail(res, 401, AdminErrorCode.ADMIN_PASSWORD_ERROR, '用户名或密码错误')
      return
    }

    if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil((admin.lockedUntil.getTime() - Date.now()) / 60000)
      console.warn(`[admin:login] 账号锁定中 username=${username} ip=${clientIp(req)}`)
      adminFail(res, 429, AdminErrorCode.ADMIN_LOCKED, `失败次数过多，请 ${minutes} 分钟后再试`)
      return
    }

    const matched = await verifyPassword(password, admin.passwordHash)
    if (!matched) {
      const failedCount = admin.failedCount + 1
      const shouldLock = failedCount >= LOCK_THRESHOLD
      await prisma.adminUser.update({
        where: { id: admin.id },
        data: {
          failedCount,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        },
      })
      console.warn(
        `[admin:login] 密码错误 username=${username} ip=${clientIp(req)} failedCount=${failedCount}`,
      )
      adminFail(
        res,
        401,
        shouldLock ? AdminErrorCode.ADMIN_LOCKED : AdminErrorCode.ADMIN_PASSWORD_ERROR,
        shouldLock ? `失败次数过多，账号已锁定 ${LOCK_MINUTES} 分钟` : '用户名或密码错误',
      )
      return
    }

    const updated = await prisma.adminUser.update({
      where: { id: admin.id },
      data: { failedCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    })
    console.log(`[admin:login] 登录成功 username=${username} ip=${clientIp(req)}`)
    adminOk<AdminSession>(res, { token: signAdminJwt(admin.id), admin: toPublicAdmin(updated) })
  } catch (err) {
    console.error('[admin:login] 登录处理失败:', err)
    adminFail(res, 500, 500, '登录失败，请稍后重试')
  }
})

adminAuthRouter.get('/profile', adminAuthMiddleware, async (req: AdminRequest, res) => {
  const admin = await getPrisma().adminUser.findUnique({ where: { id: getAdminId(req) } })
  if (!admin) {
    adminFail(res, 401, AdminErrorCode.ADMIN_ACCOUNT_UNAVAILABLE, '账号不存在')
    return
  }
  adminOk(res, toPublicAdmin(admin))
})

adminAuthRouter.post('/profile/password', adminAuthMiddleware, async (req: AdminRequest, res) => {
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : ''
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : ''

  const weak = validatePasswordStrength(newPassword)
  if (weak) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, weak)
    return
  }

  const prisma = getPrisma()
  const adminId = getAdminId(req)
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId } })
  if (!admin) {
    adminFail(res, 401, AdminErrorCode.ADMIN_ACCOUNT_UNAVAILABLE, '账号不存在')
    return
  }
  if (!(await verifyPassword(currentPassword, admin.passwordHash))) {
    adminFail(res, 401, AdminErrorCode.ADMIN_PASSWORD_ERROR, '当前密码不正确')
    return
  }
  if (currentPassword === newPassword) {
    adminFail(res, 400, AdminErrorCode.ADMIN_BAD_REQUEST, '新密码不能与当前密码相同')
    return
  }

  await prisma.adminUser.update({
    where: { id: adminId },
    // credentialsChangedAt 一并推后，让此前签发的 token 全部作废（§9 验收项 1）
    data: {
      passwordHash: await hashPassword(newPassword),
      failedCount: 0,
      lockedUntil: null,
      // JWT 的 iat 只精确到秒：这里同样向下取整到秒，
      // 否则改密当秒内重新登录拿到的新 token 会被误判为"早于改密时间"而立刻失效。
      credentialsChangedAt: new Date(Math.floor(Date.now() / 1000) * 1000),
    },
  })
  console.log(`[admin:password] 管理员改密成功 id=${adminId}`)
  adminOk<PasswordChanged>(res, { changed: true })
})
