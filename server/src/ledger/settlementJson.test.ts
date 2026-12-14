import { expect, it } from 'vitest'
import { parseBalances, parsePlan, firstNetForOpenId, netForOpenId } from './settlementJson'

it('数组及字符串解析一致，保留首条和全量累加两种口径', () => {
  const rows = [
    { openId: 'a', netCent: 0 },
    { openId: 'b', netCent: 12 },
    { openId: 'a', netCent: '-8' },
  ]
  for (const raw of [rows, JSON.stringify(rows)]) {
    expect(firstNetForOpenId(raw, 'a')).toBe(0)
    expect(netForOpenId(parseBalances(raw), 'a')).toBe(-8)
    expect(firstNetForOpenId(raw, 'missing')).toBe(0)
  }
})

it('缺失、非数组和损坏的历史 JSON 不影响其余记录', () => {
  for (const raw of [null, undefined, '', '  ', '{', 'null', '{}', {}, false]) {
    expect(parseBalances(raw)).toEqual([])
    expect(parsePlan(raw)).toEqual([])
    expect(firstNetForOpenId(raw, 'a')).toBe(0)
  }
  expect(
    parseBalances([null, {}, { openId: 'a', netCent: 'bad' }, { openId: 'b', netCent: -9 }]),
  ).toEqual([
    { openId: 'a', netCent: 0 },
    { openId: 'b', netCent: -9 },
  ])
  expect(
    parsePlan(JSON.stringify([null, { from: 'a' }, { from: 'a', to: 'b', amountCent: '10' }])),
  ).toEqual([{ from: 'a', to: 'b', amountCent: 10 }])
})
