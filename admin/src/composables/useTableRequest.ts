/**
 * 表格取数状态机（技术方案 §6.3）
 *
 * 把「分页 / 排序 / 筛选 / loading / error / 竞态」从页面里抽出来，
 * AdminTable 只是它的一个消费者，看板刷新、详情弹窗也能复用同一套逻辑。
 *
 * 两条必须守住的行为：
 * - 筛选、排序、pageSize 变化一律回第 1 页，否则会出现「第 5 页只剩 3 条」；
 * - 每次请求带 AbortController，新请求发起时取消上一次，避免旧响应覆盖新数据。
 */
import { computed, onScopeDispose, ref, type ComputedRef, type Ref } from 'vue'
import { isCanceled, type ApiError } from '@/api/http'
import type { ListResult } from '@/types/admin-api'

export interface TableQuery {
  page: number
  pageSize: number
  sort?: string
  [filter: string]: unknown
}

export type ListFetcher<T> = (query: TableQuery, signal: AbortSignal) => Promise<ListResult<T>>

export interface UseTableRequestOptions {
  defaultPageSize?: number
  defaultSort?: string
  defaultFilters?: Record<string, unknown>
  immediate?: boolean
}

export interface TableRequest<T> {
  loading: Ref<boolean>
  error: Ref<string | null>
  list: Ref<T[]>
  total: Ref<number>
  page: Ref<number>
  pageSize: Ref<number>
  sort: Ref<string | undefined>
  filters: Ref<Record<string, unknown>>
  query: ComputedRef<TableQuery>
  run: () => Promise<void>
  /** 保持当前页重查（顶部刷新按钮） */
  refresh: () => Promise<void>
  /** 回第 1 页重查（筛选变化、进入页面） */
  reload: () => Promise<void>
  setPage: (page: number) => Promise<void>
  setPageSize: (size: number) => Promise<void>
  setSort: (sort: string | undefined) => Promise<void>
  setFilters: (filters: Record<string, unknown>) => Promise<void>
  reset: () => Promise<void>
}

const PAGE_SIZES = [10, 20, 50, 100]

export function normalizePageSize(value: unknown, fallback = 20): number {
  const size = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  return PAGE_SIZES.includes(size) ? size : fallback
}

export function useTableRequest<T>(
  fetcher: ListFetcher<T>,
  options: UseTableRequestOptions = {},
): TableRequest<T> {
  const defaultPageSize = normalizePageSize(options.defaultPageSize ?? 20)
  const defaultFilters = () => ({ ...(options.defaultFilters ?? {}) })

  const loading = ref(false)
  const error = ref<string | null>(null)
  const list = ref([]) as Ref<T[]>
  const total = ref(0)
  const page = ref(1)
  const pageSize = ref(defaultPageSize)
  const sort = ref<string | undefined>(options.defaultSort)
  const filters = ref<Record<string, unknown>>(defaultFilters())

  let controller: AbortController | null = null
  let sequence = 0

  const query = computed<TableQuery>(() => ({
    ...filters.value,
    page: page.value,
    pageSize: pageSize.value,
    ...(sort.value ? { sort: sort.value } : {}),
  }))

  async function run(): Promise<void> {
    // 取消上一次未完成的请求，并给它分配一个序号，回来的旧结果直接丢弃
    controller?.abort()
    const local = new AbortController()
    controller = local
    const my = ++sequence

    loading.value = true
    error.value = null
    try {
      const result = await fetcher(query.value, local.signal)
      if (my !== sequence) return
      list.value = result.list ?? []
      total.value = result.total ?? 0
    } catch (err) {
      if (my !== sequence || isCanceled(err)) return
      error.value = err instanceof Error ? err.message : '加载失败'
      list.value = []
      total.value = 0
      // 错误态由组件展示"重试"，不再向上抛，避免未处理的 promise rejection
      console.warn('[useTableRequest] 取数失败:', (err as ApiError)?.code, error.value)
    } finally {
      if (my === sequence) loading.value = false
      if (controller === local) controller = null
    }
  }

  async function reload(): Promise<void> {
    page.value = 1
    await run()
  }

  async function setPage(next: number): Promise<void> {
    page.value = next > 0 ? next : 1
    await run()
  }

  async function setPageSize(next: number): Promise<void> {
    pageSize.value = normalizePageSize(next)
    page.value = 1
    await run()
  }

  async function setSort(next: string | undefined): Promise<void> {
    sort.value = next
    page.value = 1
    await run()
  }

  async function setFilters(next: Record<string, unknown>): Promise<void> {
    filters.value = { ...next }
    page.value = 1
    await run()
  }

  async function reset(): Promise<void> {
    filters.value = defaultFilters()
    sort.value = options.defaultSort
    page.value = 1
    pageSize.value = defaultPageSize
    await run()
  }

  onScopeDispose(() => controller?.abort())

  if (options.immediate !== false) void run()

  return {
    loading,
    error,
    list,
    total,
    page,
    pageSize,
    sort,
    filters,
    query,
    run,
    refresh: run,
    reload,
    setPage,
    setPageSize,
    setSort,
    setFilters,
    reset,
  }
}
