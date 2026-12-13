/**
 * useTableRequest 状态机单测（技术方案 §6.3 的两条硬口径）
 *
 * 只测纯逻辑：不引 jsdom、不加载 element-plus。
 * 对 @/api/http 打桩（isCanceled），把 axios/ElMessage 那条链整体挡在测试之外。
 *
 * 覆盖：
 * - normalizePageSize 白名单回落
 * - 筛选/排序/pageSize 变化一律回第 1 页；翻页不回第 1 页
 * - 竞态：新请求取消旧请求，旧结果被丢弃
 * - 错误态：真实错误落 error；取消错误静默（不算失败）
 * - reset 恢复默认
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'

vi.mock('@/api/http', () => ({
  isCanceled: (e: unknown) => (e as { __canceled?: boolean })?.__canceled === true,
}))

import {
  normalizePageSize,
  useTableRequest,
  type ListFetcher,
  type TableQuery,
} from './useTableRequest'
import type { ListResult } from '@/types/admin-api'

type R = string

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

interface Harness {
  calls: { q: TableQuery; signal: AbortSignal }[]
  fetcher: ListFetcher<R>
  /** 按调用顺序取下一个未决请求并 resolve */
  resolve: (result: ListResult<R>) => void
  reject: (err: unknown) => void
}

function makeHarness(): Harness {
  const calls: { q: TableQuery; signal: AbortSignal }[] = []
  const pending: Array<{ res: (v: ListResult<R>) => void; rej: (e: unknown) => void }> = []
  const fetcher: ListFetcher<R> = (q, signal) => {
    calls.push({ q, signal })
    return new Promise<ListResult<R>>((res, rej) => {
      pending.push({ res, rej })
    })
  }
  return {
    calls,
    fetcher,
    resolve: (result) => pending.shift()?.res(result),
    reject: (err) => pending.shift()?.rej(err),
  }
}

let scope: EffectScope

beforeEach(() => {
  scope = effectScope()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
})

function create(fetcher: ListFetcher<R>, options: { immediate?: boolean } = {}) {
  return scope.run(() => useTableRequest(fetcher, { immediate: false, ...options }))!
}

describe('normalizePageSize', () => {
  it('命中白名单原样返回', () => {
    for (const size of [10, 20, 50, 100]) expect(normalizePageSize(size)).toBe(size)
  })
  it('非白名单回落默认（25→20、0→20、非法串→20）', () => {
    expect(normalizePageSize(25)).toBe(20)
    expect(normalizePageSize(0)).toBe(20)
    expect(normalizePageSize('abc')).toBe(20)
    expect(normalizePageSize('25')).toBe(20)
    expect(normalizePageSize('50')).toBe(50)
  })
  it('支持自定义默认值', () => {
    expect(normalizePageSize(25, 100)).toBe(100)
  })
})

describe('useTableRequest 取数', () => {
  it('immediate 时立即发起一次请求并落地数据', async () => {
    const h = makeHarness()
    const r = create(h.fetcher, { immediate: true })
    expect(h.calls.length).toBe(1)
    expect(r.loading.value).toBe(true)

    h.resolve({ list: ['a', 'b'], total: 5, page: 1, pageSize: 20 })
    await flush()

    expect(r.loading.value).toBe(false)
    expect(r.list.value).toEqual(['a', 'b'])
    expect(r.total.value).toBe(5)
    expect(r.error.value).toBeNull()
  })

  it('真实错误落到 error，列表清空、loading 复位', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.setFilters({ keyword: 'x' })
    h.reject(new Error('boom'))
    await flush()

    expect(r.error.value).toBe('boom')
    expect(r.list.value).toEqual([])
    expect(r.total.value).toBe(0)
    expect(r.loading.value).toBe(false)
  })

  it('取消错误静默（不当失败、不清空既有数据）', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.run()
    h.resolve({ list: ['kept'], total: 1, page: 1, pageSize: 20 })
    await flush()
    expect(r.list.value).toEqual(['kept'])

    void r.run()
    h.reject(Object.assign(new Error('aborted'), { __canceled: true }))
    await flush()

    expect(r.error.value).toBeNull()
    expect(r.list.value).toEqual(['kept'])
    expect(r.loading.value).toBe(false)
  })
})

describe('useTableRequest 分页/筛选/排序', () => {
  it('setFilters 回第 1 页并带上筛选值', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.setFilters({ status: 'archived' })
    expect(h.calls[0].q).toMatchObject({ status: 'archived', page: 1, pageSize: 20 })
    h.resolve({ list: ['x'], total: 1, page: 1, pageSize: 20 })
    await flush()
    expect(r.page.value).toBe(1)
    expect(r.filters.value.status).toBe('archived')
  })

  it('setSort 回第 1 页并把 sort 写进 query；无 sort 时不写', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.setSort('lastSeenAt:desc')
    expect(h.calls[0].q).toMatchObject({ sort: 'lastSeenAt:desc', page: 1 })
    h.resolve({ list: [], total: 0, page: 1, pageSize: 20 })
    await flush()

    void r.setSort(undefined)
    expect(h.calls[1].q.sort).toBeUndefined()
    h.resolve({ list: [], total: 0, page: 1, pageSize: 20 })
    await flush()
  })

  it('setPageSize 走白名单并回第 1 页', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.setPageSize(50)
    expect(h.calls[0].q).toMatchObject({ pageSize: 50, page: 1 })
    h.resolve({ list: [], total: 0, page: 1, pageSize: 50 })
    await flush()
    expect(r.pageSize.value).toBe(50)
  })

  it('setPage 只改页、不回第 1 页；refresh/run 保持当前页', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)

    void r.setPage(3)
    expect(h.calls[0].q.page).toBe(3)
    h.resolve({ list: [], total: 0, page: 3, pageSize: 20 })
    await flush()
    expect(r.page.value).toBe(3)

    void r.refresh()
    expect(h.calls[1].q.page).toBe(3)
    h.resolve({ list: [], total: 0, page: 3, pageSize: 20 })
    await flush()
  })

  it('非法页码（<=0）归一到第 1 页', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)
    void r.setPage(0)
    expect(h.calls[0].q.page).toBe(1)
    h.resolve({ list: [], total: 0, page: 1, pageSize: 20 })
    await flush()
  })

  it('reset 恢复默认筛选/排序/页码并重新取数', async () => {
    const h = makeHarness()
    const r = create(h.fetcher, { immediate: true })
    h.resolve({ list: ['a'], total: 1, page: 1, pageSize: 20 })
    await flush()

    void r.setFilters({ status: 'archived' })
    void r.setPage(5)
    // 前两次请求仍未决，把队列清掉
    h.reject(Object.assign(new Error('aborted'), { __canceled: true }))
    h.reject(Object.assign(new Error('aborted'), { __canceled: true }))
    await flush()

    void r.reset()
    const last = h.calls.length - 1
    expect(h.calls[last].q).toMatchObject({ page: 1, pageSize: 20 })
    expect(h.calls[last].q.status).toBeUndefined()
    expect(h.calls[last].q.sort).toBeUndefined()
    h.resolve({ list: ['reset'], total: 9, page: 1, pageSize: 20 })
    await flush()
    expect(r.filters.value).toEqual({})
    expect(r.page.value).toBe(1)
    expect(r.list.value).toEqual(['reset'])
  })
})

describe('useTableRequest 竞态', () => {
  it('新请求取消旧请求的 signal，旧结果被丢弃', async () => {
    const h = makeHarness()
    const r = create(h.fetcher)

    void r.setFilters({ k: 'x' }) // 调用 1 在途
    void r.setFilters({ k: 'y' }) // 调用 2，应 abort 调用 1
    expect(h.calls.length).toBe(2)
    expect(h.calls[0].signal.aborted).toBe(true)
    expect(h.calls[1].signal.aborted).toBe(false)
    expect(h.calls[1].q.k).toBe('y')

    // 先让「旧」请求（k=x）回来 → 必须被丢弃
    h.resolve({ list: ['stale'], total: 999, page: 1, pageSize: 20 })
    // 再让「新」请求（k=y）回来 → 生效
    h.resolve({ list: ['latest'], total: 1, page: 1, pageSize: 20 })
    await flush()

    expect(r.list.value).toEqual(['latest'])
    expect(r.total.value).toBe(1)
  })
})
