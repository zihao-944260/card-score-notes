/**
 * 后台接口的统一响应与错误码（技术方案 §5.4）
 * 响应包沿用业务侧形状 { code, data, message, serverTime }，便于前端一套拦截器处理。
 * 业务错误码另辟 7xxx 段，避免与 src/constants/error-code.ts 的 6xxx 房间域冲突。
 */
import type { Response } from 'express'

export const AdminErrorCode = {
  /** 用户名或密码错误（不区分两者，避免账号枚举） */
  ADMIN_PASSWORD_ERROR: 7001,
  /** 账号被锁定 */
  ADMIN_LOCKED: 7002,
  /** 账号不存在或已停用 */
  ADMIN_ACCOUNT_UNAVAILABLE: 7003,
  /** 未登录 / token 无效 */
  ADMIN_UNAUTHORIZED: 401,
  /** 无权限 */
  ADMIN_FORBIDDEN: 403,
  /** 参数不合法 */
  ADMIN_BAD_REQUEST: 400,
  /** 服务端未配置后台密钥 */
  ADMIN_NOT_CONFIGURED: 503,
} as const

export interface AdminListResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

// Express 序列化响应时自动把 Date 转成 ISO 字符串。
export type BeforeJson<T, Dates extends keyof T> = {
  [K in keyof T]: K extends Dates ? Date | Extract<T[K], null> : T[K]
}

export function adminOk<T>(res: Response, data: T): void {
  res.json({ code: 0, data, serverTime: Date.now() })
}

export function adminFail(res: Response, httpStatus: number, code: number, message: string): void {
  res.status(httpStatus).json({ code, data: null, message, serverTime: Date.now() })
}

/**
 * 分页参数归一（§5.4）：pageSize 只接受白名单值，非法一律回落默认，避免被拿去拖库。
 */
const PAGE_SIZES = [10, 20, 50, 100]
const DEFAULT_PAGE_SIZE = 20

export function readPage(value: unknown): number {
  const page = Number.parseInt(String(value ?? '1'), 10)
  return Number.isFinite(page) && page > 0 ? page : 1
}

export function readPageSize(value: unknown): number {
  const size = Number.parseInt(String(value ?? String(DEFAULT_PAGE_SIZE)), 10)
  return PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE
}

/**
 * 排序白名单：只允许映射到声明过的库列，防止用 orderBy 探测任意字段。
 */
export function readSort<K extends string>(
  value: unknown,
  allowed: Record<K, string>,
  fallbackKey: K,
): { field: string; direction: 'asc' | 'desc' } {
  const raw = typeof value === 'string' ? value.trim() : ''
  const [key, dir] = raw.split(':')
  const field = allowed[key as K]
  if (!field) {
    return { field: allowed[fallbackKey], direction: 'desc' }
  }
  return { field, direction: dir === 'asc' ? 'asc' : 'desc' }
}
