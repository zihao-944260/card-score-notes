/**
 * API 通用类型
 */

export interface ApiResult<T> {
  code: number
  data: T
  message?: string
  serverTime: number
}

export interface PageResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}
