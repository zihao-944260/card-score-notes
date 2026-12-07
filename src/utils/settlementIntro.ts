/** A live settlement grants one intro per participant. History URLs never grant one. */
export interface SettlementIntroIdentity {
  roomId: string
  settlementId: string
  openId: string
}

export type SettlementOutcome = 'win' | 'lose'

export function settlementOutcome(score: number | undefined): SettlementOutcome | null {
  if (score === undefined || !Number.isFinite(score) || score === 0) return null
  return score > 0 ? 'win' : 'lose'
}

export function createSettlementIntroGate() {
  const pending = new Set<string>()
  const consumed = new Set<string>()
  const key = (id: SettlementIntroIdentity): string | null =>
    id.roomId && id.settlementId && id.openId ? JSON.stringify([id.roomId, id.settlementId, id.openId]) : null

  return {
    prepare(id: SettlementIntroIdentity): boolean {
      const value = key(id)
      if (!value || consumed.has(value)) return false
      pending.add(value)
      return true
    },
    consume(id: SettlementIntroIdentity): boolean {
      const value = key(id)
      if (!value || !pending.delete(value)) return false
      consumed.add(value)
      return true
    }
  }
}
