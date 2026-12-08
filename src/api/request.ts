/**
 * 唯一 REST 出口（替代 Decide 的云函数 request，适配自建 Node 后端）
 * 所有页面/组件通过此函数访问 API，不直接调 uni.request
 */
import { ErrorCode } from '@/constants/error-code'
import { useCardStore } from '@/stores/card'
import { logger } from '@/utils/logger'

/** 后端基础 URL：开发预览走局域网，正式构建走 HTTPS 域名。 */
// 手机预览时 localhost 指向手机本身；电脑和手机需连同一 Wi-Fi。
const BASE_URL = import.meta.env.PROD
  ? 'https://api.card-score-notes.ccwu.cc/api'
  : 'http://192.168.1.17:3000/api'

const TIMEOUT = 15000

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
  let url = `${BASE_URL}${path}`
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
          reject(new ApiError(ErrorCode.SERVER_ERROR, '服务端返回格式异常'))
          return
        }
        resolve(result)
      },
      fail: (err) => {
        logger.error('api', `${method} ${path} 传输失败`, err)
        reject(new ApiError(ErrorCode.SERVER_ERROR, '网络异常，请稍后重试', err.errMsg || ''))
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

    const error = new ApiError(result.code, result.message || '请求失败')
    if (!options.silent) {
      uni.showToast({ title: error.message, icon: 'none', duration: 2000 })
    }
    throw error
  } catch (err) {
    const apiError =
      err instanceof ApiError
        ? err
        : new ApiError(ErrorCode.SERVER_ERROR, '网络异常，请稍后重试', String(err))
    if (!(err instanceof ApiError) && !options.silent) {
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
