/** 双模式房间的共享契约。局域网数据不得复用服务端 openId。 */
export type RoomMode = 'server' | 'lan'

export interface RoomRef {
  mode: RoomMode
  roomId: string
}

export interface LanMember {
  memberId: string
  nickName: string
  avatarUrl?: string
  seatNo: number
  role: 'owner' | 'member'
}

export interface LanRoomState {
  schemaVersion: 1
  mode: 'lan'
  roomId: string
  displayCode: string
  title: string
  stateVersion: number
  status: 'active' | 'archived'
  ownerMemberId: string
  members: LanMember[]
  balances: Array<{ memberId: string; netCent: number }>
  conversionRate: number
  roomVoice?: boolean
  conversionRateLocked: boolean
  potEnabled: boolean
  potStakeCent: number
  currentPot: LanPotHand | null
  lastPot: LanPotHand | null
  claims: Array<{
    operationId: string
    type?: 'claim' | 'pot_out'
    potHandId?: string
    fromMemberId: string
    toMemberId: string
    amountCent: number
    note?: string
    createdAt: string
    status: 'active' | 'reversed'
  }>
  settlement?: {
    settlementId: string
    round: number
    balances: Array<{ memberId: string; netCent: number }>
    plan: Array<{ from: string; to: string; amountCent: number }>
    createdAt: string
  }
}

export interface LanPotHand {
  id: string
  roomId: string
  roomRound: number
  handNo: number
  stakeCent: number
  totalCent: number
  participants: Array<{ memberId: string; nickName: string; avatarUrl?: string | null }>
  status: 'open' | 'claimed'
  winnerMemberId?: string | null
  claimantMemberId?: string | null
  createdAt: string
  claimedAt?: string | null
}
