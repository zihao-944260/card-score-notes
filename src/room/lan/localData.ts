import { localNote } from './gameNote'
import type {
  ClaimFilter,
  ListClaimsRes,
  MyRoomItem,
  MyStatsRes,
  PotHand,
  RoomSettlement,
  RoomStateRes,
} from '@/api/card'
import type { LanRoomRecord } from './storage'
import { getLanIdentity } from './identity'

function localPotHand(
  hand: NonNullable<import('@/room/contracts').LanRoomState['currentPot']>,
): PotHand {
  return {
    id: hand.id,
    roomId: hand.roomId,
    roomRound: hand.roomRound,
    handNo: hand.handNo,
    stakeCent: hand.stakeCent,
    totalCent: hand.totalCent,
    participants: hand.participants.map((member) => ({
      openId: member.memberId,
      nickName: member.nickName,
      avatarUrl: member.avatarUrl,
    })),
    status: hand.status,
    winnerOpenId: hand.winnerMemberId,
    claimantOpenId: hand.claimantMemberId,
    createdAt: hand.createdAt,
    claimedAt: hand.claimedAt,
  }
}

export function localMemberId(): string {
  return getLanIdentity().memberId
}

export function localRoomMembers(record: LanRoomRecord): RoomStateRes['members'] {
  return record.state.members.map((member) => ({
    openId: member.memberId,
    nickName: member.nickName,
    avatarUrl: member.avatarUrl,
    role: member.role,
    seatNo: member.seatNo,
  }))
}

export function localRoomClaims(record: LanRoomRecord): ListClaimsRes['items'] {
  return record.state.claims
    .map((claim, index) => ({
      id: claim.operationId,
      type: claim.type ?? 'claim',
      potHandId: claim.potHandId,
      seq: index + 1,
      fromOpenId: claim.fromMemberId,
      toOpenId: claim.toMemberId,
      amountCent: claim.amountCent,
      note: claim.note,
      status: claim.status,
      createdAt: claim.createdAt,
    }))
    .reverse()
}

export function filterLocalClaims(
  items: ListClaimsRes['items'],
  filter: ClaimFilter,
  myOpenId: string,
): ListClaimsRes['items'] {
  if (filter.scope === 'all') return items
  return items.filter(({ type, fromOpenId, toOpenId }) => {
    if (type === 'pot_out') return filter.scope === 'related' && toOpenId === myOpenId
    if (filter.scope === 'related') return fromOpenId === myOpenId || toOpenId === myOpenId
    return (
      (fromOpenId === myOpenId && toOpenId === filter.peerOpenId) ||
      (fromOpenId === filter.peerOpenId && toOpenId === myOpenId)
    )
  })
}

export function localRoomState(record: LanRoomRecord): RoomStateRes {
  const state = record.state
  return {
    roomId: state.roomId,
    code: state.displayCode,
    title: `${state.title} · 局域网`,
    round: state.settlement?.round ?? 1,
    stateVersion: state.stateVersion,
    status: state.status,
    ownerOpenId: state.ownerMemberId,
    conversionRate: state.conversionRate ?? 1,
    conversionRateLocked: state.conversionRateLocked === true,
    roomVoice: false,
    potEnabled: state.potEnabled === true,
    potStakeCent: state.potStakeCent || 1,
    currentPot: state.currentPot ? localPotHand(state.currentPot) : null,
    lastPot: state.lastPot ? localPotHand(state.lastPot) : null,
    members: localRoomMembers(record),
    balances: record.state.balances.map((balance) => ({
      openId: balance.memberId,
      netCent: balance.netCent,
    })),
    lastClaimSeq: record.state.claims.length,
  }
}

export function localRoomItem(record: LanRoomRecord, memberId = localMemberId()): MyRoomItem {
  return {
    roomId: record.state.roomId,
    code: record.state.displayCode,
    title: record.state.title,
    status: record.state.status === 'active' ? 'active' : 'settled',
    round: record.state.settlement?.round ?? 1,
    myNetCent: record.state.balances.find((item) => item.memberId === memberId)?.netCent ?? 0,
    ownerOpenId: record.state.ownerMemberId,
    members: localRoomMembers(record),
  }
}

export function localRoomSettlement(record: LanRoomRecord): RoomSettlement | null {
  const settlement = record.state.settlement
  if (!settlement) return null
  return {
    settlementId: settlement.settlementId,
    round: settlement.round,
    balances: settlement.balances.map((item) => ({ openId: item.memberId, netCent: item.netCent })),
    plan: settlement.plan,
    matrix: [],
    claimCount: record.state.claims.length,
    createdAt: settlement.createdAt,
  }
}

export function localStats(records: LanRoomRecord[], memberId = localMemberId()): MyStatsRes {
  const settled = records
    .map((record) => ({ record, settlement: localRoomSettlement(record) }))
    .filter((item): item is { record: LanRoomRecord; settlement: RoomSettlement } =>
      Boolean(item.settlement),
    )
  const myNets = settled.map(
    ({ record }) =>
      record.state.settlement?.balances.find((item) => item.memberId === memberId)?.netCent ?? 0,
  )
  const totalRounds = settled.reduce((sum, { settlement }) => sum + settlement.round, 0)
  const decisive = myNets.filter((net) => net !== 0)
  return {
    totalRounds,
    winRate: decisive.length ? decisive.filter((net) => net > 0).length / decisive.length : 0,
    totalNetCent: myNets.reduce((sum, net) => sum + net, 0),
    rooms: settled.map(({ record, settlement }) => ({
      settlementId: settlement.settlementId,
      note: localNote(memberId, record.state.roomId, settlement.settlementId),
      roomId: record.state.roomId,
      title: record.state.title,
      round: settlement.round,
      myNetCent:
        record.state.settlement?.balances.find((item) => item.memberId === memberId)?.netCent ?? 0,
      memberCount: record.state.members.length,
      settledAt: settlement.createdAt,
    })),
    page: 1,
    pageSize: settled.length,
    total: settled.length,
    hasMore: false,
  }
}
