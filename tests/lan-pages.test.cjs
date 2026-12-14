const assert = require('node:assert/strict')
const { test } = require('node:test')
const { device } = require('./lan-device.cjs')
const { prepare, probePages } = require('../scripts/bench-lan.cjs')
const flush = () => new Promise((resolve) => setImmediate(resolve))

test('六千笔账本超出单条 UDP 上限后分页重连、结算和确认', async () => {
  const result = await probePages()
  assert.ok(result.bytes > 1024 * 1024)
})

test('结算缺页、重复、乱序及损坏时不提前落盘或确认，只重试缺页', async () => {
  const {
    host,
    owner,
    guests: [guest],
  } = await prepare(2, 5200)
  const { roomId } = host.state
  await owner.sendLanCommand(roomId, { kind: 'pot-settings', enabled: true, stakeCent: 7 })
  const before = guest.loadLanRoom(roomId)
  const send = host.transport.send
  const attempts = new Map()
  let saves = 0
  const saved = new Promise((resolve) => {
    guest.subscribeLanRooms(() => {
      saves++
      resolve()
    })
  })
  host.transport.send = (peer, message) => {
    if (message.type === 'snapshot-page') {
      const index = message.payload.index
      const count = (attempts.get(index) ?? 0) + 1
      attempts.set(index, count)
      if (index === 0) {
        send(peer, message)
        send(peer, message)
        send(peer, { ...message, payload: { ...message.payload, index: 3 } })
        return
      }
      if (index === 1 && count === 1) return
      if (index === 1 && count === 2) {
        send(peer, {
          ...message,
          payload: { ...message.payload, text: '!' + message.payload.text.slice(1) },
        })
        return
      }
    }
    send(peer, message)
  }
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  await flush()
  assert.equal(host.peers.size, 1)
  assert.equal(saves, 0)
  assert.deepEqual(guest.loadLanRoom(roomId), before)
  await saved
  await flush()
  assert.equal(attempts.get(0), 1)
  assert.equal(attempts.get(1), 3)
  assert.equal(saves, 1)
  assert.equal(host.peers.size, 0)
  assert.equal(host.state.currentPot, null)
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
})

test('超长房间中不同版本交错，晚到的旧快照不覆盖已归档结果', async () => {
  const {
    host,
    owner,
    guests: [guest],
    network,
    guestIp,
  } = await prepare(2, 5200)
  const { roomId } = host.state
  const socket = network.get(guestIp)
  socket.drop = () => true
  await owner.sendLanCommand(
    roomId,
    { kind: 'claim', amountCent: 123, toMemberId: guest.localMemberId() },
    'missed',
  )
  socket.drop = undefined
  const send = host.transport.send
  const held = []
  const version = host.state.stateVersion
  host.transport.send = (peer, message) => {
    if (
      message.type === 'snapshot-page' &&
      message.baseVersion === version &&
      message.payload.index === 1
    ) {
      held.push([peer, message])
      return
    }
    send(peer, message)
  }
  guest.syncLanMember(roomId)
  await flush()
  assert.ok(held.length)
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  await flush()
  assert.equal(host.peers.size, 0)
  for (const args of held) send(...args)
  await flush()
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
})

test('大账本提交中断保留旧版本，重启能读取，移出最近三房时回收块', async () => {
  const {
    storage,
    guestIp,
    host,
    guests: [guest],
  } = await prepare(2, 6000)
  const { roomId } = host.state
  const old = guest.loadLanRoom(roomId)
  const next = structuredClone(old)
  next.state.claims[0].note = '🃏'.repeat(200)
  next.state.stateVersion++
  const keys = [...storage.keys()]
  assert.ok(keys.some((key) => key.startsWith('card_lan_block_v1:')))
  for (const value of storage.values())
    assert.ok(Buffer.byteLength(JSON.stringify(value)) < 1024 * 1024)
  for (const failure of ['block', 'manifest']) {
    let n = 0
    storage.set = (key, value) => {
      if (
        (failure === 'block' && key.startsWith('card_lan_block_v1:') && ++n === 2) ||
        (failure === 'manifest' && key === 'card_lan_room_v1:' + roomId)
      )
        throw new Error('存储失败')
      return Map.prototype.set.call(storage, key, value)
    }
    assert.throws(() => guest.saveLanRoom(next), /存储失败/)
    delete storage.set
    assert.deepEqual([...storage.keys()], keys)
    assert.deepEqual(guest.loadLanRoom(roomId), old)
  }
  guest.saveLanRoom(next)
  const app = device(new Map(), guestIp, storage)
  assert.deepEqual(structuredClone(app.loadLanRoom(roomId)), next)
  for (let i = 1; i <= 3; i++) {
    const state = { ...next.state, roomId: 'new' + i, claims: [] }
    app.saveLanRoom({
      ...next,
      state,
      ref: { mode: 'lan', roomId: state.roomId },
      updatedAt: new Date(Date.parse(next.updatedAt) + i * 1000).toISOString(),
    })
  }
  assert.equal(app.listLanRooms().length, 3)
  assert.equal(app.loadLanRoom(roomId), null)
  assert.ok(![...storage.keys()].some((key) => key.startsWith('card_lan_block_v1:')))
})

test('分页房主重启后仍可记分，离线成员重连取回已结算账本', async () => {
  const {
    host,
    hostStorage,
    owner,
    storage,
    hostIp,
    guestIp,
    guests: [guest],
    command,
  } = await prepare(2, 5300)
  const { roomId } = host.state
  await guest.sendLanCommand(roomId, command, 'before_restart')
  const network = new Map()
  const resumed = device(network, hostIp, hostStorage)
  const restored = await resumed.resumeLanHost(resumed.loadLanRoom(roomId))
  assert.equal(restored.state.claims.length, 5300)
  await resumed.sendLanCommand(
    roomId,
    { ...command, toMemberId: guest.localMemberId() },
    'after_restart',
  )
  await resumed.sendLanCommand(roomId, { kind: 'settle' })
  const returning = device(network, guestIp, storage)
  await returning.reconnectLanMember(returning.loadLanRoom(roomId))
  assert.equal(returning.loadLanRoom(roomId).state.claims.length, 5301)
  assert.deepEqual(
    structuredClone(returning.loadLanRoom(roomId).state),
    structuredClone(owner.loadLanRoom(roomId).state),
  )
})

test('成员写入失败时房主不收到确认，重发完整结算后才确认', async () => {
  const {
    host,
    owner,
    storage,
    guests: [guest],
  } = await prepare(2, 5300)
  const { roomId } = host.state
  storage.set = (key, value) => {
    if (key === 'card_lan_room_v1:' + roomId) throw new Error('存储失败')
    return Map.prototype.set.call(storage, key, value)
  }
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  await flush()
  assert.equal(guest.loadLanRoom(roomId).state.status, 'active')
  assert.equal(host.peers.size, 1)
  delete storage.set
  guest.syncLanMember(roomId)
  await flush()
  assert.equal(host.peers.size, 0)
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
})
