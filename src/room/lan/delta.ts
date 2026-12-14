import type { LanRoomState } from '@/room/contracts'
import type { LanCommandPayload } from './protocol'

type Claim = LanRoomState['claims'][number]
type Pot = Pick<LanRoomState, 'potEnabled' | 'potStakeCent' | 'currentPot' | 'lastPot'>

export type LanDelta = Pick<LanRoomState, 'balances' | 'stateVersion'> & {
  claimCount: number
} & (
    | { kind: 'claim'; claim: Claim }
    | { kind: 'withdraw'; claimId: string }
    | { kind: 'pot-settings'; pot: Pot }
    | { kind: 'pot-claim'; claim: Claim; pot: Pot }
  )

// 只摘取房主已提交的结果。成员端不重新计算底注、余额、时间和下一把 ID。
export function createDelta(state: LanRoomState, command: LanCommandPayload): LanDelta | undefined {
  const { balances, stateVersion, claims, potEnabled, potStakeCent, currentPot, lastPot } = state
  const common = { balances, stateVersion, claimCount: claims.length }
  const { kind } = command
  switch (kind) {
    case 'claim':
      return { ...common, kind, claim: claims[claims.length - 1] }
    case 'withdraw':
      return { ...common, kind, claimId: command.claimId }
    case 'pot-settings':
      return { ...common, kind, pot: { potEnabled, potStakeCent, currentPot, lastPot } }
    case 'pot-claim':
      return {
        ...common,
        kind,
        claim: claims[claims.length - 1],
        pot: { potEnabled, potStakeCent, currentPot, lastPot },
      }
  }
}

// 返回 null 表示无法从本机这一版安全合并，调用方应向房主补完整快照。
export function mergeDelta(
  previous: LanRoomState,
  baseVersion: number,
  delta: LanDelta,
): LanRoomState | null {
  if (
    previous.status !== 'active' ||
    previous.stateVersion !== baseVersion ||
    delta.stateVersion !== baseVersion + 1
  )
    return null
  const { balances, stateVersion, kind } = delta
  if (
    !Array.isArray(balances) ||
    balances.length !== previous.balances.length ||
    !balances.every(
      (item, i) =>
        item?.memberId === previous.balances[i].memberId && Number.isInteger(item.netCent),
    )
  )
    return null
  const next = { ...previous, balances, stateVersion }
  if (kind === 'claim' || kind === 'pot-claim') {
    const { claim } = delta
    if (
      !claim?.operationId ||
      !Number.isInteger(claim.amountCent) ||
      typeof claim.createdAt !== 'string' ||
      !balances.some((item) => item.memberId === claim.toMemberId) ||
      (kind === 'claim' && !balances.some((item) => item.memberId === claim.fromMemberId)) ||
      claim.status !== 'active' ||
      (kind === 'pot-claim') !== (claim.type === 'pot_out') ||
      previous.claims.some((item) => item.operationId === claim.operationId)
    )
      return null
    next.claims = [...previous.claims, claim]
  } else if (kind === 'withdraw') {
    const index = previous.claims.findIndex((item) => item.operationId === delta.claimId)
    const original = previous.claims[index]
    if (!original || original.status !== 'active' || original.type === 'pot_out') return null
    next.claims = previous.claims.slice()
    next.claims[index] = { ...original, status: 'reversed' }
  } else if (kind !== 'pot-settings') return null
  if (next.claims.length !== delta.claimCount) return null
  if (kind === 'pot-settings' || kind === 'pot-claim') {
    const pot = delta.pot
    if (
      !pot ||
      typeof pot.potEnabled !== 'boolean' ||
      !Number.isInteger(pot.potStakeCent) ||
      (pot.potEnabled ? pot.currentPot?.status !== 'open' : pot.currentPot !== null) ||
      (pot.lastPot !== null && pot.lastPot?.status !== 'claimed')
    )
      return null
    if (
      kind === 'pot-claim' &&
      (!previous.currentPot ||
        previous.currentPot.id !== delta.claim.potHandId ||
        pot.lastPot?.id !== previous.currentPot.id)
    )
      return null
    next.potEnabled = pot.potEnabled
    next.potStakeCent = pot.potStakeCent
    next.currentPot = pot.currentPot
    next.lastPot = pot.lastPot
  }
  return next
}
