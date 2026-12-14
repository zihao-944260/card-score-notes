import { Router } from 'express'
import { readMiniProgramConfig, saveMiniProgramConfig } from '../services/miniProgramConfig'
import { adminAuthMiddleware, type AdminRequest } from './middleware'
import type { MiniProgramConfig } from './contracts'
import { adminFail, adminOk, type BeforeJson } from './respond'

export const configRouter = Router()
configRouter.use(adminAuthMiddleware)

configRouter.get('/', async (_req, res) => {
  res.set('Cache-Control', 'no-store')
  try {
    adminOk<BeforeJson<MiniProgramConfig, 'updatedAt'>>(res, await readMiniProgramConfig())
  } catch (error) {
    console.error('[admin] 读取小程序配置失败', error)
    adminFail(res, 500, 500, '读取配置失败，请稍后重试')
  }
})

configRouter.post('/', async (req: AdminRequest, res) => {
  const enabled = req.body?.lanModeEnabled
  if (typeof enabled !== 'boolean') {
    adminFail(res, 400, 400, '请选择是否开启局域网模式')
    return
  }
  try {
    adminOk<BeforeJson<MiniProgramConfig, 'updatedAt'>>(
      res,
      await saveMiniProgramConfig(enabled, req.adminDisplayName!),
    )
  } catch (error) {
    console.error('[admin] 保存小程序配置失败', error)
    adminFail(res, 500, 500, '保存配置失败，请稍后重试')
  }
})
