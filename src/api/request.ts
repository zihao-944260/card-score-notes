import { ensureRoomMode } from '@/utils/roomMode'
import { ErrorCode } from '@/constants/error-code'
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
  return callOnce<T>(method, path, body, options, params)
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
