/**
 * AdminTable 的类型契约（技术方案 §6.3）
 * 组件不认识任何业务字段，页面只声明列 + 取数函数。
 */
import type { TagType } from '@/utils/dict'

export interface TableColumn<T> {
  /** 数据字段名；纯插槽列可以不填 */
  prop?: keyof T & string
  label: string
  width?: number | string
  minWidth?: number | string
  align?: 'left' | 'center' | 'right'
  /** 'custom' = 服务端排序（必须命中服务端白名单，§5.4） */
  sortable?: boolean | 'custom'
  formatter?: (row: T, value: unknown) => string
  /** 值 → tag 文案与颜色，命中即渲染 el-tag */
  tagMap?: Record<string, { text: string; type: TagType }>
  /** 渲染成可点击样式（配合页面 row-click 进详情） */
  link?: boolean
  /** 自定义渲染插槽名，实际插槽是 #column-<slot> */
  slot?: string
  fixed?: 'left' | 'right'
  showOverflowTooltip?: boolean
  /** 行级 class 由页面决定，例如撤回流水灰化 */
  headerNote?: string
}

export interface AdminTableExpose<T> {
  loading: boolean
  data: T[]
  total: number
  query: Record<string, unknown>
  refresh: () => Promise<void>
  reset: () => Promise<void>
}
