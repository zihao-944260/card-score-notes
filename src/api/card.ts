/**
 * 打牌记账 REST API 封装（§6.2 路由）
 */
import { get, post } from './request'

// ─── 登录 ─────────────────────────────────────────────────

export interface LoginReq {
  code: string
}
export interface LoginRes {
  token: string
  openId: string
}

export function login(data: LoginReq): Promise<LoginRes> {
  return post<LoginRes>('/auth/login', data, { noAuth: true })
}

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
  return post<CreateRoomRes>('/rooms', data)
}

export interface JoinRoomReq {
  code?: string
  roomId?: string
  invCode?: string
}
export interface JoinRoomRes {
  roomId: string
  seatNo: number
}

export function joinRoom(data: JoinRoomReq): Promise<JoinRoomRes> {
  return post<JoinRoomRes>('/rooms/join', data)
}

export interface RoomStateRes {
  roomId: string
  code: string
  title: string
  round: number
  stateVersion: number
  status: string
  ownerOpenId: string
  members: Array<{
    openId: string
    nickName: string
    avatarUrl?: string
    role: string
    seatNo: number
  }>
  balances: Array<{ openId: string; netCent: number }>
  lastClaimSeq: number
}

export function getRoomState(
  roomId: string,
  sinceVersion?: number,
  silent = false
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

export function createClaim(roomId: string, data: CreateClaimReq): Promise<CreateClaimRes> {
  return post<CreateClaimRes>(`/rooms/${roomId}/claims`, data)
}

export interface ListClaimsRes {
  items: Array<{
    id: string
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

export function listClaims(roomId: string, page = 1, pageSize = 20): Promise<ListClaimsRes> {
  return get<ListClaimsRes>(`/rooms/${roomId}/claims`, {}, { page: String(page), pageSize: String(pageSize) })
}

// ─── 结算 ─────────────────────────────────────────────────

export interface SettleReq {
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

// ─── 二维码 ───────────────────────────────────────────────

export interface QrcodeRes {
  imageUrl: string
  expiresAt: string
}

export function getQrcode(roomId: string): Promise<QrcodeRes> {
  return post<QrcodeRes>(`/rooms/${roomId}/qrcode`)
}

// ─── 战绩 ─────────────────────────────────────────────────

export interface MyStatsRes {
  totalRounds: number
  winRate: number
  totalNetCent: number
  rooms: Array<{
    roomId: string
    title: string
    round: number
    myNetCent: number
    memberCount: number
    settledAt: string
  }>
}

export function getMyStats(): Promise<MyStatsRes> {
  return get<MyStatsRes>('/stats/me')
}

export function getMyRooms(): Promise<
  Array<{
    roomId: string
    code: string
    title: string
    status: string
    round: number
    myNetCent: number
  }>
> {
  return get('/stats/me/rooms')
}
