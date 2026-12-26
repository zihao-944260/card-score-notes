/**
 * 后台路由装配（技术方案 §5.5）
 * 挂在 /api/admin 下；除 login 外全部经 adminAuthMiddleware。
 * 生产未配置 ADMIN_JWT_SECRET 时所有后台接口一律 503，避免用可猜测的默认密钥上线。
 */
import { Router } from 'express'
import { adminFeedbacksRouter } from './feedbacks'
import { configRouter } from './miniProgramConfig'
import { adminAuthRouter } from './auth'
import { adminOverviewRouter } from './overview'
import { adminRoomsRouter } from './rooms'
import { AdminErrorCode, adminFail } from './respond'
import { voiceStatsRouter } from './voiceStats'
import { itemsRouter } from './items'
import { adminUsersRouter } from './users'
import { adminJwtSecret } from './token'

export const adminRouter = Router()

adminRouter.use((_req, res, next) => {
  if (adminJwtSecret()) {
    next()
    return
  }
  console.error('[admin] 缺少 ADMIN_JWT_SECRET，拒绝所有后台请求')
  adminFail(res, 503, AdminErrorCode.ADMIN_NOT_CONFIGURED, '后台未配置，请联系部署方补全环境变量')
})

adminRouter.use(adminAuthRouter)
adminRouter.use('/items', itemsRouter)
adminRouter.use('/voice-stats', voiceStatsRouter)
adminRouter.use('/mini-program-config', configRouter)

// 查询类接口：每个子路由内部第一句就挂 adminAuthMiddleware，避免漏挂
adminRouter.use(adminFeedbacksRouter)
adminRouter.use(adminUsersRouter)
adminRouter.use(adminRoomsRouter)
adminRouter.use(adminOverviewRouter)
