/**
 * 后台接口的响应类型（技术方案 §5.4、§6.2）
 *
 * 这里是接口形状的唯一出处，admin/src/types/admin-api.ts 与之手工对齐。
 * 改动本文件时，同一次提交里改前端类型，避免两侧漂移。
 *
 * 约定：
 * - 时间一律 ISO 字符串，由前端按本地时区渲染；
 * - 积分一律整数分（amountCent / netCent），前端格式化成积分展示；
 * - 未结算房间的本房净额是 null，前端显示「—」，不能回落成 0。
 */
import type { AdminListResult } from './respond'

export type RoomStatusFilter = 'active' | 'archived' | 'all'
export type MemberRole = 'owner' | 'member'
export type ClaimStatus = 'active' | 'reversed'
/** schema 注释只写了 pay/score/adjust，实际还会写入 pot_in/pot_out（§5.6） */
export type ClaimType = 'pay' | 'score' | 'adjust' | 'pot_in' | 'pot_out' | string

export interface AdminSession {
  token: string
  admin: AdminAccount
}

export interface AdminAccount {
  id: string
  username: string
  displayName: string
  lastLoginAt: string | null
}

/** 功能一：由 CardMember 聚合派生的用户行，不是独立注册表（§5.6 已知偏差） */
export interface AdminUserRow {
  openId: string
  nickName: string
  avatarUrl: string | null
  /** 参与过的房间数（含已离开、已归档） */
  roomCount: number
  /** 作为房主创建的房间数 */
  ownedRoomCount: number
  /** 完整观看激励广告并成功领取奖励的累计次数 */
  rewardedAdCount: number
  /** 首次进房时间，近似注册时间 */
  firstSeenAt: string
  /** 最近一次在任一房间出现的时间 */
  lastSeenAt: string
  /** 启发式判断：openId 不像微信下发的 28 位串，可能是 /api/debugger 注入 */
  suspicious: boolean
}

/** 功能二：某个用户的房间记录 */
export interface AdminUserRoomRow {
  roomId: string
  code: string
  title: string
  role: MemberRole
  status: 'active' | 'archived'
  joinedAt: string
  leftAt: string | null
  settledAt: string | null
  /** 该房结算净额；未结算为 null */
  netCent: number | null
  memberCount: number
  claimCount: number
}

/** 用户详情里的统计块（§5.6：累计净额是有界计算，不做全表 JSON 扫描） */
export interface AdminUserStats {
  joinedRoomCount: number
  ownedRoomCount: number
  activeRoomCount: number
  settledRoomCount: number
  claimCount: number
  /** 仅累加最近 NET_ROOM_CAP 间房的结算净额 */
  totalNetCent: number
  /** true 表示房间数超出上限，净额只是部分口径 */
  netCentTruncated: boolean
}

export interface AdminUserDetail extends AdminUserRow {
  stats: AdminUserStats
  recentRooms: AdminUserRoomRow[]
}

/** 功能四：房间列表行 */
export interface AdminRoomRow {
  id: string
  code: string
  title: string
  ownerOpenId: string
  ownerNickName: string
  status: 'active' | 'archived'
  memberCount: number
  claimCount: number
  potEnabled: boolean
  potStakeCent: number
  conversionRate: number
  conversionRateLocked: boolean
  createdAt: string
  updatedAt: string
  archivedAt: string | null
}

export interface AdminRoomMemberRow {
  openId: string
  nickName: string
  avatarUrl: string | null
  role: MemberRole
  seatNo: number
  joinedAt: string
  leftAt: string | null
  lastSeenAt: string
  /** 结算净额；房间未结算为 null */
  netCent: number | null
}

/** 房间详情下钻：流水明细（含已撤回） */
export interface AdminClaimRow {
  id: string
  seq: number
  round: number
  type: ClaimType
  fromOpenId: string
  fromNickName: string
  toOpenId: string
  toNickName: string
  amountCent: number
  status: ClaimStatus
  note: string | null
  /** 仅 UI 展示，标记该笔是哪笔的冲销 */
  reversalOf: string | null
  potHandId: string | null
  /** 幂等键：排查"我这笔没记上"时要能看到（§6.4），非敏感字段 */
  clientToken: string
  createdAt: string
}

export interface AdminSettlementSummary {
  id: string
  round: number
  createdAt: string
  claimCount: number
  /** { openId, netCent }[] */
  balances: Array<{ openId: string; nickName: string; netCent: number }>
  /** 贪心转账方案 { from, to, amountCent }[] */
  plan: Array<{
    from: string
    to: string
    fromNickName: string
    toNickName: string
    amountCent: number
  }>
}

export interface AdminPotHandRow {
  id: string
  handNo: number
  stakeCent: number
  totalCent: number
  status: 'open' | 'claimed' | 'cancelled'
  participantCount: number
  claimantOpenId: string | null
  claimantNickName: string
  createdAt: string
  claimedAt: string | null
}

export interface AdminRoomDetail {
  room: AdminRoomRow
  members: AdminRoomMemberRow[]
  settlement: AdminSettlementSummary | null
  potHands: AdminPotHandRow[]
}

/** 概览看板（§5.8：日界按 +08 换算，滞留房间是核心信号） */
export interface AdminOverview {
  /** 北京时间今日新增用户数 */
  todayNewUsers: number
  /** 近 7 日（含今日）新增用户数 */
  newUsers7d: number
  activeRooms: number
  totalUsers: number
  totalRooms: number
  settledRooms: number
  /** status=active 且 updatedAt 早于 staleDays 天前 */
  staleRooms: number
  /** 判定「滞留」的天数阈值，前端在指标旁展示，便于校准（§12.3） */
  staleDays: number
  totalClaims: number
  trend: Array<{ date: string; newUsers: number; newRooms: number }>
  /** 进程内缓存写入时间，前端提示数据延迟（§5.7） */
  generatedAt: string
  cacheSeconds: number
}

export type AdminUserList = AdminListResult<AdminUserRow>
export type AdminUserRoomList = AdminListResult<AdminUserRoomRow>
export type AdminRoomList = AdminListResult<AdminRoomRow>
export type AdminClaimList = AdminListResult<AdminClaimRow>

export type ListResult<T> = AdminListResult<T>

export interface MiniProgramConfig {
  lanModeEnabled: boolean
  updatedAt: string | null
  updatedBy: string | null
}

export type FeedbackStatus = 'new' | 'reading' | 'resolved' | 'ignored'
interface FeedbackBase {
  id: string
  openId: string
  title: string | null
  category: string | null
  status: FeedbackStatus
  createdAt: string
  notifiedAt: string | null
  attempts: number
  imageCount: number
}
export interface FeedbackRow extends FeedbackBase {
  nickName: string
  summary: string
}
export interface FeedbackDetail extends FeedbackBase {
  content: string
  imageUrls: string[]
  hostedImages?: { position: number; url: string; password: string | null }[]
  handledAt: string | null
  handledBy: string | null
  adminNote: string | null
}

export interface FeedbackSaved {
  saved: boolean
}
export interface PasswordChanged {
  changed: boolean
}
export type FeedbackList = ListResult<FeedbackRow>

export interface ItemRow {
  openId: string
  nickName: string
  avatarUrl: string | null
  remaining: number
  granted: number
  lastSeenAt: string
}

export interface GrantRow {
  requestId: string
  operator: string
  quantity: number
  createdAt: string
}

export interface UsageRow {
  roomId: string
  code: string
  title: string
  scope: string | null
  usedAt: string | null
}

export interface VoiceDay {
  day: string
  plays: number
  local: number
  server: number
  shared: number
  xfyun: number
}

export interface VoiceDetail {
  id: string
  kind: string
  recordedAt: string | null
  content: string | null
  roomCode: string | null
}
