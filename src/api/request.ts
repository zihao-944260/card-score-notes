import { ensureRoomMode } from '@/utils/roomMode'
import { ErrorCode } from '@/constants/error-code'
import { useCardStore } from '@/stores/card'
import { usesLocalApi } from '@/utils/runtimeEnvironment'
import { sessionToken } from './auth'
import { ApiError, callOnce, type Method, type RequestOptions } from './http'

export { ApiError, type ApiResult, type RequestOptions } from './http'

// 只有能力探测可以在模式确定前发出。所有业务请求等待同一次探测完成。
async function request<T>(
  method: Method,
  path: string,
  body: unknown,
  options: RequestOptions,
  params?: Record<string, string>,
): Promise<T> {
  if ((await ensureRoomMode()) !== 'server') {
    throw new ApiError(ErrorCode.SERVER_ERROR, '当前为局域网模式，无法访问服务器')
  }
  if (options.noAuth) return callOnce<T>(method, path, body, options, params)

  const card = useCardStore()
  const local = usesLocalApi()
  let openId = card.authOpenId
  try {
    for (let attempt = 0; ; attempt++) {
      const token = await sessionToken()
      // 禁止把记分、结算等操作重放到其他账号或接口环境。
      if (local !== usesLocalApi() || (openId && openId !== card.authOpenId)) {
        throw new ApiError(ErrorCode.UNAUTHORIZED, '登录身份或环境已变更，请重新操作')
      }
      openId = card.authOpenId
      try {
        return await callOnce<T>(method, path, body, { ...options, token, silent: true }, params)
      } catch (err) {
        if (!(err instanceof ApiError) || err.code !== ErrorCode.UNAUTHORIZED) throw err
        if (local !== usesLocalApi()) throw err
        card.invalidateToken(token)
        // 下一轮复用并发请求已换好的 token，或等待同一次静默登录。
        if (attempt > 0) throw err
      }
    }
  } catch (err) {
    if (!options.silent && err instanceof ApiError) {
      uni.showToast({ title: err.message, icon: 'none', duration: 2000 })
    }
    throw err
  }
}

/** GET 请求 */
export function get<T>(
  path: string,
  options: RequestOptions = {},
  params?: Record<string, string>,
): Promise<T> {
  return request<T>('GET', path, undefined, options, params)
}

/** POST 请求 */
export function post<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>('POST', path, body, options)
}

/** PUT 请求 */
export function put<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>('PUT', path, body, options)
}
