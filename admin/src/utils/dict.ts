/**
 * 枚举字典（技术方案 §5.6）
 *
 * `CardClaim.type` 的实际取值超出 schema 注释（注释只有 pay/score/adjust），
 * 代码里还会写入 pot_in / pot_out，五个都要有名字，否则底池流水在页面上是空白；
 * 同时保留「未知类型」兜底，新增类型时不至于整列空。
 *
 * *_TAG 同时带 text 与颜色，AdminTable 的 column.tagMap 直接吃它。
 */
import type { ClaimStatus } from '@/types/admin-api'

export type TagType = 'success' | 'warning' | 'info' | 'danger' | 'primary'

export const CLAIM_TYPE_LABEL: Record<string, string> = {
  pay: '支付',
  score: '记分',
  adjust: '调整',
  pot_in: '底池投入',
  pot_out: '底池支出',
}

export function claimTypeLabel(type: string): string {
  return CLAIM_TYPE_LABEL[type] ?? `未知(${type || '空'})`
}

export const CLAIM_TYPE_OPTIONS = [
  { label: '全部', value: 'all' },
  ...Object.entries(CLAIM_TYPE_LABEL).map(([value, label]) => ({ label, value })),
]

export const CLAIM_STATUS_TAG: Record<ClaimStatus, { text: string; type: TagType }> = {
  active: { text: '有效', type: 'success' },
  reversed: { text: '已撤回', type: 'danger' },
}

export const ROOM_STATUS_TAG: Record<'active' | 'archived', { text: string; type: TagType }> = {
  /** §5.8：archived 由 settle 唯一写入，等价于"已结算"，不是被删除 */
  active: { text: '进行中', type: 'success' },
  archived: { text: '已结束', type: 'info' },
}

export const ROOM_STATUS_OPTIONS = [
  { label: '全部', value: 'all' },
  { label: '进行中', value: 'active' },
  { label: '已结束', value: 'archived' },
]

export const MEMBER_ROLE_TAG: Record<string, { text: string; type: TagType }> = {
  owner: { text: '房主', type: 'warning' },
  member: { text: '成员', type: 'info' },
}

export const POT_HAND_STATUS_TAG: Record<string, { text: string; type: TagType }> = {
  open: { text: '进行中', type: 'primary' },
  claimed: { text: '已领取', type: 'success' },
  cancelled: { text: '已取消', type: 'info' },
}

export const FEEDBACK_STATUS_TAG = {
  new: { text: '待处理', type: 'warning' },
  reading: { text: '处理中', type: 'primary' },
  resolved: { text: '已解决', type: 'success' },
  ignored: { text: '已忽略', type: 'info' },
} as const

export function mailStatus(row: { notifiedAt: string | null; attempts: number }) {
  return row.notifiedAt ? '已通知' : row.attempts ? `重试 ${row.attempts} 次` : '待发送'
}
