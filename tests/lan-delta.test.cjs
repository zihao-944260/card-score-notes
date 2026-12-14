const assert = require('node:assert/strict')
const { test } = require('node:test')
const { prepare } = require('../scripts/bench-lan.cjs')
const { device } = require('./lan-device.cjs')

const flush = () => new Promise((resolve) => setImmediate(resolve))
function checkLedger(host, ...apps) {
  const expected = JSON.parse(JSON.stringify(host.state))
  for (const app of apps) assert.deepEqual(app.loadLanRoom(host.state.roomId).state, expected)
}

test('记分、撤回、开底池和连续领取按版本同步，资料和结算保留全量', async () => {
  const { host, owner, guests, command } = await prepare(4, 100)
  const { roomId } = host.state
  const send = host.transport.send
  const sent = []
  host.transport.send = (peer, message) => {
    sent.push(message)
    send(peer, message)
  }
  async function run(app, payload, token, expected = 'delta') {
    sent.length = 0
    const version = host.state.stateVersion
    await app.sendLanCommand(roomId, payload, token)
    await flush()
    assert.equal(sent.length, app === owner ? 3 : 4)
    for (const message of sent) {
      assert.equal(message.type, expected)
      if (expected === 'delta') {
        assert.equal(message.baseVersion, version)
        assert.equal(message.payload.stateVersion, version + 1)
        assert.equal(message.payload.kind, payload.kind)
        assert.equal('state' in message.payload, false)
        assert.equal('claims' in message.payload, false)
      }
    }
    checkLedger(host, ...guests)
  }
  await run(guests[0], { ...command, note: '双倍🃏' }, 'claim1')
  await run(guests[0], { kind: 'withdraw', claimId: 'claim1' }, 'withdraw1')
  assert.equal(host.state.claims.at(-1).status, 'reversed')
  await run(owner, { kind: 'pot-settings', enabled: true, stakeCent: 10 }, 'pot')
  for (const app of [guests[1], owner, guests[0]]) {
    const handId = host.state.currentPot.id
    await run(app, { kind: 'pot-claim', handId }, 'win_' + handId)
    assert.equal(host.state.lastPot.id, handId)
    assert.equal(host.state.claims.at(-1).amountCent, 40)
  }
  await run(
    guests[0],
    { kind: 'profile', nickName: '成员甲', avatarUrl: owner.PROFILE_AVATARS[0] },
    'profile',
    'snapshot',
  )
  await run(owner, { kind: 'settle' }, 'end', 'settled')
  assert.equal(host.peers.size, 0)
})

test('漏掉一版立即请求快照，重复及乱序增量不会重复入账或覆盖结算', async () => {
  const {
    host,
    owner,
    guests: [guest],
  } = await prepare(2, 1)
  const { roomId } = host.state
  const send = host.transport.send
  const held = []
  let snapshots = 0
  host.transport.send = (peer, message) => {
    if (message.type === 'delta') held.push([peer, structuredClone(message)])
    else {
      if (message.type === 'snapshot') snapshots++
      send(peer, message)
    }
  }
  const pay = () =>
    owner.sendLanCommand(roomId, {
      kind: 'claim',
      toMemberId: guest.localMemberId(),
      amountCent: 7,
    })
  await pay()
  await pay()
  send(...held[1])
  await flush()
  assert.equal(snapshots, 1)
  checkLedger(host, guest)
  await pay()
  send(...held[2])
  send(...held[2])
  send(...held[0])
  await flush()
  checkLedger(host, guest)
  assert.equal(snapshots, 1)
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  send(...held[2])
  await flush()
  checkLedger(host, guest)
})

test('新旧成员混用时按握手能力分发，旧版心跳也保留快照', async () => {
  const {
    host,
    owner,
    guests: [guest],
    network,
    hostIp,
    command,
  } = await prepare(2, 1)
  const legacyIp = '192.168.1.3'
  const legacy = device(network, legacyIp)
  const socket = network.get(hostIp)
  const receive = socket.receive
  socket.receive = (event) => {
    if (event.remoteInfo.address === legacyIp) {
      const request = JSON.parse(Buffer.from(event.message).toString())
      delete request.payload.deltaVersion
      delete request.payload.pageVersion
      event.message = owner.encodePackets(request)[0]
    }
    receive(event)
  }
  await legacy.joinLanRoom(host.invite, '旧版')
  const { roomId } = host.state
  const send = host.transport.send
  const sent = []
  host.transport.send = (peer, message) => {
    sent.push([peer.ip, message.type])
    send(peer, message)
  }
  for (let i = 0; i < 2; i++) {
    sent.length = 0
    await legacy.sendLanCommand(roomId, command)
    assert.deepEqual(sent, [
      ['192.168.1.2', 'delta'],
      [legacyIp, 'snapshot'],
      [legacyIp, 'snapshot'],
    ])
    checkLedger(host, guest, legacy)
    legacy.syncLanMember(roomId)
    await flush()
  }
})

test('丢失一版后成员撤回仍以房主结果为准，重放原命令不产生第二次变更', async () => {
  const {
    host,
    owner,
    guests: [guest],
    command,
    network,
    guestIp,
  } = await prepare(2, 1)
  const { roomId } = host.state
  await guest.sendLanCommand(roomId, command, 'first')
  const socket = network.get(guestIp)
  socket.drop = () => true
  await owner.sendLanCommand(roomId, {
    kind: 'claim',
    toMemberId: guest.localMemberId(),
    amountCent: 5,
  })
  socket.drop = undefined
  const undo = () => guest.sendLanCommand(roomId, { kind: 'withdraw', claimId: 'first' }, 'undo')
  await undo()
  const version = host.state.stateVersion
  await undo()
  assert.equal(host.state.stateVersion, version)
  checkLedger(host, guest)
})

test('增量先于入房欢迎包到达时主动补快照，迟到的欢迎包不回退账本', async () => {
  const { host, owner, network } = await prepare(2, 1)
  const joiner = device(network, '192.168.1.3')
  const send = host.transport.send
  let welcome
  host.transport.send = (peer, message) => {
    if (message.type === 'welcome') welcome = [peer, structuredClone(message)]
    else send(peer, message)
  }
  const joining = joiner.joinLanRoom(host.invite, '入房中')
  await flush()
  assert.ok(welcome)
  await owner.sendLanCommand(host.state.roomId, {
    kind: 'claim',
    amountCent: 8,
    toMemberId: joiner.localMemberId(),
  })
  await flush()
  checkLedger(host, joiner)
  send(...welcome)
  const record = await joining
  assert.equal(record.state.stateVersion, host.state.stateVersion)
  checkLedger(host, joiner)
})

test('流水数不符时不保存残缺增量，只通知一次完整对账结果', async () => {
  const {
    host,
    owner,
    guests: [guest],
  } = await prepare(2, 10)
  const send = host.transport.send
  const received = []
  host.transport.send = (peer, message) => {
    received.push(message.type)
    if (message.type === 'delta') message.payload.claimCount++
    send(peer, message)
  }
  let saves = 0
  guest.subscribeLanRooms(() => saves++)
  await owner.sendLanCommand(host.state.roomId, {
    kind: 'claim',
    amountCent: 15,
    toMemberId: guest.localMemberId(),
  })
  await flush()
  assert.deepEqual(received, ['delta', 'snapshot'])
  assert.equal(saves, 1)
  checkLedger(host, guest)
})
