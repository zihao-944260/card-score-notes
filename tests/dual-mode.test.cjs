const { test } = require('node:test')
const assert = require('node:assert/strict')
const cases = require('../server/src/ledger/dualModeCases.json')
const { device } = require('./lan-device.cjs')

for (const scenario of cases) {
  test('双模式 · 局域网 · ' + scenario.name, async () => {
    const network = new Map()
    const owner = device(network, '192.168.1.1')
    const host = await owner.createLanHost()
    const { state } = host
    const apps = [owner]
    const join = async () => {
      const app = device(network, '192.168.1.' + (apps.length + 1))
      await app.joinLanRoom(host.invite, '成员' + apps.length)
      apps.push(app)
    }
    while (apps.length < scenario.members) await join()
    const send = (actor, payload, id) => apps[actor].sendLanCommand(state.roomId, payload, id)
    const rate = { kind: 'conversion-rate', conversionRate: scenario.rate }
    await send(0, rate)
    await assert.rejects(send(0, rate), /换算比例/)
    for (const [i, pay] of scenario.payments.entries()) {
      const token = 'payment_' + i
      const command = {
        kind: 'claim',
        amountCent: pay.amount,
        toMemberId: apps[pay.to].localMemberId(),
      }
      await send(pay.from, command, token)
      if (pay.repeat) await send(pay.from, command, token)
      if (pay.withdraw) await send(pay.from, { kind: 'withdraw', claimId: token })
    }
    if (scenario.stake)
      await send(0, { kind: 'pot-settings', enabled: true, stakeCent: scenario.stake })
    for (const [i, winner] of scenario.winners.entries()) {
      if (i === 1 && scenario.joinAfterFirst) await join()
      assert.equal(state.currentPot.totalCent, apps.length * scenario.stake)
      await send(winner, { kind: 'pot-claim', handId: state.currentPot.id })
    }
    assert.equal(state.claims.length, scenario.payments.length + scenario.winners.length)
    await send(0, { kind: 'settle' })
    await assert.rejects(
      send(0, { kind: 'claim', amountCent: 1, toMemberId: apps[1].localMemberId() }),
      /结束/,
    )
    assert.equal(state.conversionRate, scenario.rate)
    assert.equal(state.currentPot, null)
    const ids = apps.map((app) => app.localMemberId())
    const { balances, plan } = state.settlement
    assert.deepEqual(
      ids.map((id) => balances.find((b) => b.memberId === id).netCent),
      scenario.net,
    )
    assert.equal(
      balances.reduce((sum, b) => sum + b.netCent, 0),
      0,
    )
    assert.deepEqual(
      Array.from(plan, (t) => [ids.indexOf(t.from), ids.indexOf(t.to), t.amountCent]),
      scenario.lanPlan,
    )
    for (const app of apps)
      assert.deepEqual(
        JSON.parse(JSON.stringify(app.loadLanRoom(state.roomId).state)),
        JSON.parse(JSON.stringify(state)),
      )
  })
}
