/**
 * 打牌记账 REST API 封装（§6.2 路由）
 */
import { get, post } from './request'
import { DEFAULT_PROFILE, readLocalProfile, type LocalProfile } from '@/utils/profile'

function currentProfile(): LocalProfile {
  const openId = uni.getStorageSync('card_openid') || ''
  return readLocalProfile(openId)
}

export { login, type LoginReq, type LoginRes } from './auth'

// ─── 房间 ─────────────────────────────────────────────────

export interface CreateRoomReq {
  title?: string
  unitCent?: number
  memberLimit?: number
}
export interface CreateRoomRes {
  roomId: string
  code: string
  title: string
  ownerOpenId: string
}

export function createRoom(data: CreateRoomReq = {}): Promise<CreateRoomRes> {
  return post<CreateRoomRes>('/rooms', { ...DEFAULT_PROFILE, ...currentProfile(), ...data })
}

export interface JoinRoomReq {
  code?: string
  roomId?: string
  invCode?: string
  nickName?: string
  avatarUrl?: string
}
export interface JoinRoomRes {
  roomId: string
  seatNo: number
}

export function joinRoom(data: JoinRoomReq): Promise<JoinRoomRes> {
  return post<JoinRoomRes>('/rooms/join', { ...currentProfile(), ...data })
}

export interface InjectFakeUserReq {
  nickname: string
}

export interface InjectFakeUserRes {
  roomId: string
  code: string
  openId: string
  nickName: string
  avatarUrl: string
  seatNo: number
  stateVersion: number
}

export function injectFakeUser(
  roomCode: string,
  data: InjectFakeUserReq,
): Promise<InjectFakeUserRes> {
  return post<InjectFakeUserRes>(`/debugger/rooms/${encodeURIComponent(roomCode)}/fake-users`, data)
}

export function updateMyProfile(profile: LocalProfile): Promise<LocalProfile> {
  return post<LocalProfile>('/stats/me/profile', profile)
}

export interface RoomStateRes {
  roomId: string
  code: string
  title: string
  round: number
  stateVersion: number
  status: string
  ownerOpenId: string
  conversionRate: number
  roomVoice?: boolean
  conversionRateLocked: boolean
  potEnabled: boolean
  potStakeCent: number
  currentPot: PotHand | null
  lastPot: PotHand | null
  members: Array<{
    personalVoice?: boolean | null
    openId: string
    nickName: string
    avatarUrl?: string
    role: string
    seatNo: number
  }>
  balances: Array<{ openId: string; netCent: number }>
  lastClaimSeq: number
}

export interface PotHand {
  id: string
  roomId: string
  roomRound: number
  handNo: number
  stakeCent: number
  totalCent: number
  participants: Array<{ openId: string; nickName: string; avatarUrl?: string | null }>
  status: 'open' | 'claimed'
  winnerOpenId?: string | null
  claimantOpenId?: string | null
  createdAt: string
  claimedAt?: string | null
}

export function updatePotSettings(roomId: string, enabled: boolean, stakeCent: number) {
  return post<{ enabled: boolean; stakeCent: number; stateVersion: number }>(
    `/rooms/${roomId}/pot-settings`,
    { enabled, stakeCent },
  )
}

export function startPotHand(roomId: string) {
  return post<{ hand: PotHand; stateVersion: number }>(`/rooms/${roomId}/pot/start`)
}

export function claimPot(roomId: string, handId: string) {
  return post<{
    handId: string
    winnerOpenId: string
    claimantOpenId: string
    stateVersion: number
  }>(`/rooms/${roomId}/pot/claim`, { handId })
}

export function setRoomConversionRate(
  roomId: string,
  conversionRate: number,
): Promise<{ conversionRate: number; conversionRateLocked: boolean; stateVersion: number }> {
  return post(`/rooms/${roomId}/conversion-rate`, { conversionRate })
}

export function getRoomState(
  roomId: string,
  sinceVersion?: number,
  silent = false,
): Promise<RoomStateRes> {
  const params: Record<string, string> = {}
  if (sinceVersion !== undefined) params['sinceVersion'] = String(sinceVersion)
  return get<RoomStateRes>(`/rooms/${roomId}/state`, { silent }, params)
}

// ─── 流水 ─────────────────────────────────────────────────

export interface CreateClaimReq {
  toOpenId: string
  amountCent: number
  note?: string
  clientToken: string
}
export interface CreateClaimRes {
  claimId: string
  seq: number
  stateVersion: number
}

export function createClaim(
  roomId: string,
  data: CreateClaimReq,
  options: { silent?: boolean } = {},
): Promise<CreateClaimRes> {
  return post<CreateClaimRes>(`/rooms/${roomId}/claims`, data, options)
}

export async function findOwnClaim(roomId: string, clientToken: string) {
  const result = await get<ListClaimsRes>(
    `/rooms/${roomId}/claims`,
    { silent: true },
    { clientToken },
  )
  return result.items.find((item) => item.clientToken === clientToken)
}

export interface WithdrawClaimRes {
  claimId: string
  stateVersion: number
}

export function withdrawClaim(roomId: string, claimId: string): Promise<WithdrawClaimRes> {
  return post<WithdrawClaimRes>(`/rooms/${roomId}/claims/${claimId}/withdraw`)
}

export interface ListClaimsRes {
  items: Array<{
    clientToken?: string
    id: string
    type: string
    potHandId?: string | null
    seq: number
    fromOpenId: string
    toOpenId: string
    amountCent: number
    note?: string
    status: string
    createdAt: string
  }>
  total: number
}

export type ClaimFilter =
  { scope: 'all' } | { scope: 'related' } | { scope: 'peer'; peerOpenId: string }

export function listClaims(
  roomId: string,
  page = 1,
  pageSize = 20,
  filter: ClaimFilter = { scope: 'all' },
): Promise<ListClaimsRes> {
  return get<ListClaimsRes>(
    `/rooms/${roomId}/claims`,
    {},
    {
      page: String(page),
      pageSize: String(pageSize),
      scope: filter.scope,
      ...(filter.scope === 'peer' ? { peerOpenId: filter.peerOpenId } : {}),
    },
  )
}

// ─── 结算 ─────────────────────────────────────────────────

export interface SettleReq {
  expectedPot?: { handId: string; totalCent: number } | null
  paidMarks?: Array<{ from: string; to: string; amountCent: number }>
}
export interface SettleRes {
  settlementId: string
  round: number
  balances: Array<{ openId: string; netCent: number }>
  plan: Array<{ from: string; to: string; amountCent: number }>
  matrix: Array<{ from: string; to: string; netCent: number }>
}

export function settle(roomId: string, data: SettleReq = {}): Promise<SettleRes> {
  return post<SettleRes>(`/rooms/${roomId}/settle`, data)
}

// ─── 历史结算（局明细） ─────────────────────────────────────

export interface RoomSettlement {
  settlementId: string
  round: number
  balances: Array<{ openId: string; netCent: number }>
  plan: Array<{ from: string; to: string; amountCent: number }>
  matrix: Array<{ from: string; to: string; netCent: number }>
  claimCount: number
  createdAt: string
}

export function listSettlements(roomId: string): Promise<RoomSettlement[]> {
  return get<RoomSettlement[]>(`/rooms/${roomId}/settlements`)
}

// ─── 战绩 ─────────────────────────────────────────────────

export interface MyStatsRes {
  totalRounds: number
  winRate: number
  totalNetCent: number
  rooms: Array<{
    settlementId: string
    note: string
    roomId: string
    title: string
    round: number
    myNetCent: number
    memberCount: number
    settledAt: string
  }>
  page: number
  pageSize: number
  total: number
  hasMore: boolean
}

export function getMyStats(page = 1): Promise<MyStatsRes> {
  return post<MyStatsRes>('/stats/me', { page })
}

export interface MyRoomItem {
  roomId: string
  code: string
  title: string
  status: string
  round: number
  myNetCent: number
  ownerOpenId: string
  members: Array<{
    openId: string
    nickName: string
    avatarUrl?: string
    role: string
    seatNo: number
  }>
}

export interface MyRoomsPage {
  items: MyRoomItem[]
  page: number
  pageSize: number
  total: number
  hasMore: boolean
  summary?: {
    totalRounds: number
    winRate: number
    totalNetCent: number
  }
}

export function getMyRooms(page = 1): Promise<MyRoomsPage> {
  return post<MyRoomsPage>('/stats/me/rooms', { page })
}

/** 首页只需要用户参加的进行中牌局 */
export function getMyActiveRooms(): Promise<MyRoomsPage> {
  return post<MyRoomsPage>('/stats/me/rooms', { status: 'active', page: 1 })
}

export function getVoiceCards() {
  return get<{ remaining: number }>('/rooms/voice-cards', { silent: true })
}

export function startVoiceCardVideo() {
  return post<{ ticket: string }>('/rooms/voice-cards/video', {}, { silent: true })
}

export function claimVoiceCard(ticket: string) {
  return post<{ remaining: number }>('/rooms/voice-cards/reward', { ticket }, { silent: true })
}

export function setRoomVoice(
  roomId: string,
  enabled: boolean,
  scope: 'personal' | 'room',
  consume: boolean,
) {
  return post<RoomStateRes>(
    `/rooms/${roomId}/room-voice`,
    { enabled, scope, consume },
    { silent: true },
  )
}

export function myGameNote(
  settlementId: string,
  action: 'read' | 'save' | 'delete',
  content?: string,
) {
  return post<{ note: string }>(
    '/stats/me/note',
    { settlementId, action, content },
    { silent: true },
  )
}

export interface MonthlyRecord {
  note?: string
  roomId: string
  title: string
  memberCount: number
  round: number
  at: string
  settlementId: string | null
  net: number | null
}

export function getMonthlyRecords(start: number, end: number) {
  return post<MonthlyRecord[]>('/stats/me/monthly', { start, end })
}
