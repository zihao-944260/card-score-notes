import type { MonthlyRecord } from '@/api/card'
import type { LanRoomRecord } from '@/room/lan/storage'

export function monthIndex(date: Date) {
  return date.getFullYear() * 12 + date.getMonth()
}

export function monthRange(index: number) {
  const year = Math.floor(index / 12)
  const month = index % 12
  return {
    year,
    month: month + 1,
    start: new Date(year, month, 1).getTime(),
    end: new Date(year, month + 1, 1).getTime(),
  }
}

export function swipeStep(dx: number, dy: number) {
  if (Math.abs(dy) < 14 || Math.abs(dx) > Math.abs(dy)) return 0
  return dy < 0 ? 1 : -1
}

export function localRecords(rooms: LanRoomRecord[], id: string, start: number, end: number) {
  const rows: MonthlyRecord[] = []
  for (const { state, updatedAt } of rooms) {
    const s = state.settlement
    const at = s?.createdAt ?? updatedAt
    const time = Date.parse(at)
    if (!(time >= start && time < end)) continue
    const me = s?.balances.find((b) => b.memberId === id)
    if (s ? !me : state.status !== 'active' || !state.members.some((m) => m.memberId === id))
      continue
    rows.push({
      roomId: state.roomId,
      title: state.title,
      memberCount: state.members.length,
      round: s?.round ?? 1,
      at,
      settlementId: s?.settlementId ?? null,
      net: me?.netCent ?? null,
    })
  }
  return rows
}

export function summarize(records: MonthlyRecord[]) {
  let total = 0,
    wins = 0,
    losses = 0,
    rounds = 0
  const rooms = new Set<string>()
  for (const row of records) {
    rooms.add(row.roomId)
    if (row.net === null) continue
    total += row.net
    rounds++
    if (row.net > 0) wins++
    if (row.net < 0) losses++
  }
  return {
    total,
    rooms: rooms.size,
    rounds,
    wins,
    losses,
    rate: wins + losses ? Math.round((100 * wins) / (wins + losses)) + '%' : '—',
  }
}

type Bounds = { left: number; right: number; top: number; bottom: number }

export function recordAtPoint(x: number, y: number, list: Bounds, cards: Bounds[]) {
  const contains = (box: Bounds) => x >= box.left && x < box.right && y >= box.top && y < box.bottom
  return contains(list) ? cards.findIndex(contains) : -1
}

export function dialPosition(dy: number, pitch: number) {
  const distance = Math.abs(dy) / pitch
  // 一个月以后渐进增加阻力，松手只吸附一格。
  return -Math.sign(dy) * (distance <= 1 ? distance : 1 + 0.13 * (1 - 1 / distance))
}
