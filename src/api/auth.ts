import { ErrorCode } from '@/constants/error-code'
import { useCardStore } from '@/stores/card'
import { logger } from '@/utils/logger'
import { ensureRoomMode } from '@/utils/roomMode'
import { usesLocalApi } from '@/utils/runtimeEnvironment'
import { ApiError, callOnce } from './http'

export interface LoginReq {
  code: string
}
export interface LoginRes {
  token: string
  openId: string
}

// 登录直接走单次传输，避免登录接口自身的 401 再触发登录。
export async function login(data: LoginReq, silent = false): Promise<LoginRes> {
  if ((await ensureRoomMode()) !== 'server') {
    throw new ApiError(ErrorCode.SERVER_ERROR, '当前为局域网模式，无法访问服务器')
  }
  return callOnce<LoginRes>('POST', '/auth/login', data, { noAuth: true, silent })
}

/** 获取 code（uni.login） */
function getCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    uni.login({
      provider: 'weixin',
      success: (res) => {
        if (res.code) resolve(res.code)
        else reject(new Error('uni.login 未返回 code'))
      },
      fail: (err) => reject(new Error(err.errMsg || 'uni.login 失败')),
    })
  })
}

let pending: { local: boolean; task: Promise<string> } | undefined

async function signIn(local: boolean, silent: boolean): Promise<string> {
  const card = useCardStore()
  const code = await getCode()
  if (local !== usesLocalApi()) throw new ApiError(ErrorCode.UNAUTHORIZED, '接口环境已切换')
  const res = await login({ code }, silent)
  if (local !== usesLocalApi()) throw new ApiError(ErrorCode.UNAUTHORIZED, '接口环境已切换')
  if (!res?.token || !res.openId) throw new ApiError(ErrorCode.UNAUTHORIZED, '登录失败，请重试')
  if (card.authOpenId && card.authOpenId !== res.openId) card.setToken('')
  card.setToken(res.token)
  card.authOpenId = res.openId
  uni.setStorageSync('card_openid', res.openId)
  logger.info('useAuth', '登录成功')
  return res.token
}

/** 仅在服务端模式调用。并发请求和页面登录共用同一个任务，失败后允许重新登录。 */
export function sessionToken(silent = true): Promise<string> {
  const token = useCardStore().getToken()
  if (token) return Promise.resolve(token)
  const local = usesLocalApi()
  if (pending?.local === local) return pending.task

  const task = signIn(local, silent)
    .catch((error: unknown) => {
      // 登录超时不代表记分请求丢失回执，不能触发业务层的流水核对。
      if (error instanceof ApiError && error.code === ErrorCode.UNAUTHORIZED) throw error
      throw new ApiError(ErrorCode.UNAUTHORIZED, '登录失败，请稍后重试')
    })
    .finally(() => {
      if (pending?.task === task) pending = undefined
    })
  pending = { local, task }
  return task
}
