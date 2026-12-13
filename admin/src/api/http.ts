/**
 * 请求层（技术方案 §6.2）
 *
 * - 单实例 axios，baseURL 读 VITE_API_BASE；开发期由 Vite dev proxy 指向本地 server
 * - 统一响应包 { code, data, message, serverTime }：code===0 直接吐 data，否则抛 ApiError
 * - 401 触发全局登出回调；403/5xx 只提示不跳登录（避免服务端异常把人踢出会话）
 * - 超时 15 秒，与小程序侧一致
 * - 每个列表请求可传 AbortSignal，切筛选条件时取消上一次，防止旧响应覆盖新数据
 *
 * 与 store / router 的耦合通过注册回调完成，不在本文件 import 它们，避免循环依赖。
 */
import axios, { AxiosError, type Method } from 'axios'
import { ElMessage } from 'element-plus'
import type { AdminAccount, AdminSession } from '@/types/admin-api'

export interface ApiEnvelope<T = unknown> {
  code: number
  data: T
  message?: string
  serverTime?: number
}

export class ApiError extends Error {
  readonly code: number
  readonly httpStatus: number

  constructor(code: number, message: string, httpStatus = 0) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.httpStatus = httpStatus
  }
}

export interface RequestOptions {
  signal?: AbortSignal
  /** 跳过自动 ElMessage，交给调用方渲染错误态（AdminTable 用） */
  silent?: boolean
}

const instance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE || '/api',
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
})

let tokenGetter: () => string = () => ''
let unauthorizedHandler: () => void = () => {}

export function setAuthTokenGetter(getter: () => string): void {
  tokenGetter = getter
}

export function setUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler
}

/** 被 401 踢出时的统一出口：清会话 + 回登录页（由 store/router 注入） */
export function notifyUnauthorized(): void {
  unauthorizedHandler()
}

function isCanceled(error: unknown): boolean {
  return (
    axios.isCancel(error) ||
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof ApiError && error.code === -2)
  )
}

export { isCanceled }

async function call<T>(
  method: Method,
  path: string,
  payload: unknown,
  options: RequestOptions,
): Promise<T> {
  const isBody = method === 'post' || method === 'put' || method === 'patch'
  try {
    const response = await instance.request<ApiEnvelope<T>>({
      method,
      url: path,
      data: isBody ? payload : undefined,
      params: isBody ? undefined : payload,
      signal: options.signal,
      headers: tokenGetter() ? { Authorization: `Bearer ${tokenGetter()}` } : {},
    })
    const body = response.data
    if (body && typeof body.code === 'number') {
      if (body.code === 0) return body.data
      if (!options.silent) ElMessage.error(body.message || '请求失败')
      throw new ApiError(body.code, body.message || '请求失败', response.status)
    }
    if (!options.silent) ElMessage.error('服务返回格式异常')
    throw new ApiError(-1, '服务返回格式异常', response.status)
  } catch (error) {
    if (error instanceof ApiError || isCanceled(error)) throw error
    if (error instanceof AxiosError) {
      const status = error.response?.status ?? 0
      const body = error.response?.data as ApiEnvelope | undefined
      const message =
        body?.message || (status === 0 ? '网络异常，请检查服务是否已启动' : `请求失败(${status})`)
      if (status === 401) {
        unauthorizedHandler()
        ElMessage.error(body?.message || '登录已过期，请重新登录')
      } else if (!options.silent) {
        ElMessage.error(message)
      }
      throw new ApiError(body?.code ?? status ?? -1, message, status)
    }
    throw error
  }
}

export const api = {
  get: <T>(path: string, params?: unknown, options: RequestOptions = {}) =>
    call<T>('get', path, params, options),
  post: <T>(path: string, body?: unknown, options: RequestOptions = {}) =>
    call<T>('post', path, body, options),
}

export interface LoginResult extends AdminSession {
  token: string
  admin: AdminAccount
}

export async function getImageBlob(path: string, signal: AbortSignal): Promise<Blob> {
  try {
    const response = await instance.get<Blob>(path, {
      responseType: 'blob',
      signal,
      headers: { Authorization: `Bearer ${tokenGetter()}` },
    })
    return response.data
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) notifyUnauthorized()
    throw error
  }
}
