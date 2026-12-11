/**
 * 唯一 REST 出口（替代 Decide 的云函数 request，适配自建 Node 后端）
 * 所有页面/组件通过此函数访问 API，不直接调 uni.request
 */
import { ErrorCode } from '@/constants/error-code'
import { useCardStore } from '@/stores/card'
import { logger } from '@/utils/logger'
import { usesLocalApi } from '@/utils/runtimeEnvironment'

/** 微信开发版走局域网；体验版和正式版走 HTTPS 域名。 */
// 手机预览时 localhost 指向手机本身；电脑和手机需连同一 Wi-Fi。
const LOCAL_BASE_URL = 'http://192.168.1.17:3000/api'
const ONLINE_BASE_URL = 'https://api.card-score-notes.ccwu.cc/api'

const TIMEOUT = 15000
const REQUEST_FAILED_MESSAGE = '请求失败，请稍后重试'
const RESPONSE_ERROR_MESSAGE = '服务响应异常，请稍后重试'
const NETWORK_ERROR_MESSAGE = '网络连接失败，请检查网络后重试'

function errorMessage(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

export interface ApiResult<T> {
  code: number
  data: T
  message?: string
  serverTime: number
}

export class ApiError extends Error {
  readonly code: number
  readonly detail: string

  constructor(code: number, message: string, detail = '') {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.detail = detail
  }
}

export interface RequestOptions {
  silent?: boolean
  timeout?: number
  noAuth?: boolean
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

function buildUrl(path: string, params?: Record<string, string>): string {
  let url = `${usesLocalApi() ? LOCAL_BASE_URL : ONLINE_BASE_URL}${path}`
  if (params) {
    const qs = Object.entries(params)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&')
    url += `?${qs}`
  }
  return url
}

function rawRequest<T>(
  method: Method,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
  params?: Record<string, string>,
): Promise<ApiResult<T>> {
  return new Promise((resolve, reject) => {
    const url = buildUrl(path, params)
    const finalHeaders: Record<string, string> = { 'Content-Type': 'application/json' }

    // 自动注入 JWT
    if (!options.noAuth) {
      const token = useCardStore().getToken()
      if (token) finalHeaders['Authorization'] = `Bearer ${token}`
    }

    uni.request({
      url,
      method,
      data: (body as Record<string, unknown>) ?? undefined,
      header: finalHeaders,
      timeout: options.timeout ?? TIMEOUT,
      success: (res) => {
        const result = res.data as ApiResult<T>
        if (!result || typeof result.code !== 'number') {
          const message = (res.data as { message?: unknown } | null)?.message
          reject(
            new ApiError(ErrorCode.SERVER_ERROR, errorMessage(message, RESPONSE_ERROR_MESSAGE)),
          )
          return
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(
            new ApiError(
              result.code || res.statusCode,
              errorMessage(result.message, REQUEST_FAILED_MESSAGE),
            ),
          )
          return
        }
        resolve(result)
      },
      fail: (err) => {
        logger.error('api', `${method} ${path} 传输失败`, err)
        reject(new ApiError(ErrorCode.SERVER_ERROR, NETWORK_ERROR_MESSAGE, err.errMsg || ''))
      },
    })
  })
}

async function callOnce<T>(
  method: Method,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
  params?: Record<string, string>,
): Promise<T> {
  try {
    const result = await rawRequest<T>(method, path, body, options, params)

    if (result.code === ErrorCode.OK) return result.data

    throw new ApiError(result.code, errorMessage(result.message, REQUEST_FAILED_MESSAGE))
  } catch (err) {
    const apiError =
      err instanceof ApiError
        ? err
        : new ApiError(ErrorCode.SERVER_ERROR, REQUEST_FAILED_MESSAGE, String(err))
    if (!options.silent) {
      uni.showToast({ title: apiError.message, icon: 'none', duration: 2000 })
    }
    throw apiError
  }
}

/** GET 请求 */
export function get<T>(
  path: string,
  options: RequestOptions = {},
  params?: Record<string, string>,
): Promise<T> {
  return callOnce<T>('GET', path, undefined, options, params)
}

/** POST 请求 */
export function post<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  return callOnce<T>('POST', path, body, options)
}

/** PUT 请求 */
export function put<T>(path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
  return callOnce<T>('PUT', path, body, options)
}
