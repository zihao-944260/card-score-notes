/**
 * 后台接口函数（技术方案 §5.5）
 * 路径相对 baseURL（VITE_API_BASE=/api），所以都带 /admin 前缀。
 */
import { api, type RequestOptions } from './http'
import type {
  ItemRow,
  GrantRow,
  UsageRow,
  VoiceDay,
  VoiceDetail,
  ListResult,
  FeedbackList,
  FeedbackDetail,
  FeedbackStatus,
  AdminAccount,
  MiniProgramConfig,
  AdminClaimList,
  AdminOverview,
  AdminRoomDetail,
  AdminRoomList,
  AdminSession,
  AdminUserDetail,
  AdminUserRoomList,
  AdminUserList,
  PasswordChanged,
  FeedbackSaved,
  RoomStatusFilter,
} from '@/types/admin-api'

export interface PageQuery {
  page?: number
  pageSize?: number
  sort?: string
}

export interface UserListQuery extends PageQuery {
  keyword?: string
  /** YYYY-MM-DD，北京日历日（服务端按 +08 换算日界，§5.8） */
  activeFrom?: string
  activeTo?: string
  /** '1' 只看疑似测试号，'0' 只看正常 */
  suspicious?: '1' | '0' | ''
}

export interface UserRoomsQuery extends PageQuery {
  status?: RoomStatusFilter
}

export interface RoomListQuery extends PageQuery {
  status?: RoomStatusFilter
  keyword?: string
  ownerOpenId?: string
  createdFrom?: string
  createdTo?: string
  staleOnly?: '1' | ''
  staleDays?: number
}

export interface ClaimListQuery extends PageQuery {
  type?: string
  status?: 'active' | 'reversed' | ''
  openId?: string
}

function dropEmpty(query: object): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value === '' || value === null || value === undefined) continue
    result[key] = value
  }
  return result
}

function pageParams<T extends object>(query: T) {
  return dropEmpty(query)
}

export const adminApi = {
  feedbacks: (query: Record<string, unknown>, openId?: string, options?: RequestOptions) =>
    api.get<FeedbackList>(
      openId ? `/admin/users/${encodeURIComponent(openId)}/feedbacks` : '/admin/feedbacks',
      pageParams(query),
      options,
    ),
  feedback: (id: string, options?: RequestOptions) =>
    api.get<FeedbackDetail>(`/admin/feedbacks/${encodeURIComponent(id)}`, undefined, options),
  saveFeedback: (id: string, status: FeedbackStatus, adminNote: string, handledAt: string | null) =>
    api.post<FeedbackSaved>(`/admin/feedbacks/${encodeURIComponent(id)}/status`, {
      status,
      adminNote,
      handledAt,
    }),

  miniProgramConfig: () => api.get<MiniProgramConfig>('/admin/mini-program-config'),

  saveMiniProgramConfig: (lanModeEnabled: boolean) =>
    api.post<MiniProgramConfig>('/admin/mini-program-config', { lanModeEnabled }),

  login: (username: string, password: string, options?: RequestOptions) =>
    api.post<AdminSession>('/admin/login', { username, password }, options),

  profile: (options?: RequestOptions) =>
    api.get<AdminAccount>('/admin/profile', undefined, options),

  changePassword: (currentPassword: string, newPassword: string, options?: RequestOptions) =>
    api.post<PasswordChanged>('/admin/profile/password', { currentPassword, newPassword }, options),

  overview: (staleDays?: number, options?: RequestOptions) =>
    api.get<AdminOverview>('/admin/overview', { staleDays }, options),

  voiceDetails: (query: PageQuery & { day: string; filter: string }, options?: RequestOptions) =>
    api.get<ListResult<VoiceDetail>>('/admin/voice-stats/details', pageParams(query), options),

  voiceStats: (days: number, options?: RequestOptions) =>
    api.get<{ start: string; list: VoiceDay[] }>('/admin/voice-stats', { days }, options),

  items: (query: UserListQuery, options?: RequestOptions) =>
    api.get<ListResult<ItemRow>>('/admin/items', pageParams(query), options),

  cardUsage: (openId: string, query: PageQuery, options?: RequestOptions) =>
    api.get<ListResult<UsageRow>>(
      `/admin/items/${encodeURIComponent(openId)}/usage`,
      pageParams(query),
      options,
    ),

  grants: (openId: string, query: PageQuery, options?: RequestOptions) =>
    api.get<ListResult<GrantRow>>(
      `/admin/items/${encodeURIComponent(openId)}/grants`,
      pageParams(query),
      options,
    ),

  grantCards: (openId: string, quantity: number, requestId: string) =>
    api.post<{ remaining: number }>(`/admin/items/${encodeURIComponent(openId)}/grants`, {
      quantity,
      requestId,
    }),

  users: (query: UserListQuery, options?: RequestOptions) =>
    api.get<AdminUserList>('/admin/users', pageParams(query), options),

  userDetail: (openId: string, options?: RequestOptions) =>
    api.get<AdminUserDetail>(`/admin/users/${encodeURIComponent(openId)}`, undefined, options),

  userRooms: (openId: string, query: UserRoomsQuery, options?: RequestOptions) =>
    api.get<AdminUserRoomList>(
      `/admin/users/${encodeURIComponent(openId)}/rooms`,
      pageParams(query),
      options,
    ),

  rooms: (query: RoomListQuery, options?: RequestOptions) =>
    api.get<AdminRoomList>('/admin/rooms', pageParams(query), options),

  roomDetail: (id: string, options?: RequestOptions) =>
    api.get<AdminRoomDetail>(`/admin/rooms/${encodeURIComponent(id)}`, undefined, options),

  roomClaims: (id: string, query: ClaimListQuery, options?: RequestOptions) =>
    api.get<AdminClaimList>(
      `/admin/rooms/${encodeURIComponent(id)}/claims`,
      pageParams(query),
      options,
    ),
}
