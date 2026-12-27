/**
 * 后台接口响应类型
 *
 * ⚠️ 与 `server/src/admin/contracts.ts` 手工同步（技术方案 §6.2）：
 * 接口形状的唯一出处是服务端 contracts.ts，本文件只做镜像；
 * 改一侧必须同一次提交改另一侧，否则前端拿到的是想当然的形状。
 */

export type RoomStatusFilter = 'active' | 'archived' | 'all'
export type MemberRole = 'owner' | 'member'
export type ClaimStatus = 'active' | 'reversed'
export type ClaimType = 'pay' | 'score' | 'adjust' | 'pot_in' | 'pot_out' | string

/** 统一分页形状（§5.4），AdminTable 的 fetcher 必须返回它 */
export interface ListResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export interface AdminAccount {
  id: string
  username: string
  displayName: string
  lastLoginAt: string | null
}

export interface AdminSession {
  token: string
  admin: AdminAccount
}

export interface AdminUserRow {
  openId: string
  nickName: string
  avatarUrl: string | null
  roomCount: number
  ownedRoomCount: number
  /** 完整观看激励广告并成功领取奖励的累计次数 */
  rewardedAdCount: number
  firstSeenAt: string
  lastSeenAt: string
  suspicious: boolean
}

export interface AdminUserRoomRow {
  roomId: string
  code: string
  title: string
  role: MemberRole
  status: 'active' | 'archived'
  joinedAt: string
  leftAt: string | null
  settledAt: string | null
  /** 未结算为 null，展示成「—」，不能当 0 */
  netCent: number | null
  memberCount: number
  claimCount: number
}

export interface AdminUserStats {
  joinedRoomCount: number
  ownedRoomCount: number
  activeRoomCount: number
  settledRoomCount: number
  claimCount: number
  totalNetCent: number
  netCentTruncated: boolean
}

export interface AdminUserDetail extends AdminUserRow {
  stats: AdminUserStats
  recentRooms: AdminUserRoomRow[]
}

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
  netCent: number | null
}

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
  reversalOf: string | null
  potHandId: string | null
  clientToken: string
  createdAt: string
}

export interface AdminSettlementSummary {
  id: string
  round: number
  createdAt: string
  claimCount: number
  balances: Array<{ openId: string; nickName: string; netCent: number }>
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

export interface AdminOverview {
  todayNewUsers: number
  newUsers7d: number
  activeRooms: number
  totalUsers: number
  totalRooms: number
  settledRooms: number
  staleRooms: number
  staleDays: number
  totalClaims: number
  trend: Array<{ date: string; newUsers: number; newRooms: number }>
  generatedAt: string
  cacheSeconds: number
}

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

export type AdminUserList = ListResult<AdminUserRow>
export type AdminUserRoomList = ListResult<AdminUserRoomRow>
export type AdminRoomList = ListResult<AdminRoomRow>
export type AdminClaimList = ListResult<AdminClaimRow>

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
