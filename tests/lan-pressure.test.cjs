const assert = require('node:assert/strict')
const { test } = require('node:test')
const { device } = require('./lan-device.cjs')
const { sample, prepare, probeLimit } = require('../scripts/bench-lan.cjs')

test('长局成员记分后全员账本一致，旧账本重连追平', async () => {
  const row = await sample(4, 100)
  assert.equal(row.fragments, 1)
  assert.equal(row.hostPackets, 4)
  assert.ok(row.hostBytes >= row.deltaBytes)
  assert.ok(row.welcomePackets > 1)
})

test('LAN v1 满 256 片时乱序与重复可恢复，缺片不交付，超一字节拒绝', () => {
  const { encodePackets, createPacketDecoder, LAN_MAX_PACKET_BYTES } = device(
    new Map(),
    '192.168.1.1',
  )
  const message = { protocolVersion: 1, type: 'snapshot', roomId: 'r', payload: '记分🃏' }
  const limit = (LAN_MAX_PACKET_BYTES - 12) * 256
  message.payload += 'x'.repeat(limit - Buffer.byteLength(JSON.stringify(message)))
  const packets = encodePackets(message)
  assert.equal(packets.length, 256)
  const decode = createPacketDecoder()
  assert.equal(decode(packets[255], 'host'), null)
  for (let i = 255; i > 0; i--) assert.equal(decode(packets[i], 'host'), null)
  assert.equal(decode(packets[0], 'host').payload, message.payload)
  message.payload += 'x'
  assert.throws(() => encodePackets(message), /局域网房间数据过大/)
})

test('千笔长局增量广播和回执都丢失，主动同步追平且只入账一次', async () => {
  const {
    host,
    guests: [guest],
    network,
    guestIp,
    command,
  } = await prepare(2, 1000)
  const { roomId } = host.state
  const socket = network.get(guestIp)
  let dropped = 0
  socket.drop = () => {
    dropped++
    return true
  }
  const pending = guest.sendLanCommand(roomId, command, 'op_loss')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(dropped, 2)
  assert.equal(guest.loadLanRoom(roomId).state.claims.length, 999)
  socket.drop = undefined
  guest.syncLanMember(roomId)
  await pending
  assert.equal(host.state.claims.length, 1000)
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
})

test('旧房跨过分片上限时拒绝成员记分，房主和成员仍保留同一账本', async () => {
  const result = await probeLimit()
  assert.equal(result.hostClaims, 4800)
  assert.equal(result.guestClaims, 4800)
})

test('含旧版成员的临界房间拒绝新增流水仍可重连及结算，房主本机操作也受保护', async () => {
  const {
    host,
    owner,
    guests: [guest],
    storage,
    network,
    guestIp,
    command,
  } = await prepare(2, 10)
  const { state } = host
  const { roomId } = state
  host.peers.get(guest.localMemberId()).pages = false
  const token = 'op_boundary'
  // 用多字节文本把历史补到只剩约 1.5 KB，随后实际记分、同步。
  const padding = owner.LAN_MAX_MESSAGE_BYTES - 1500 - Buffer.byteLength(JSON.stringify(state))
  state.claims[0].note = '🃏'.repeat(1024) + 'x'.repeat(padding - 4096)
  guest.saveLanRoom({ ...guest.loadLanRoom(roomId), state: JSON.parse(JSON.stringify(state)) })
  assert.equal(owner.jsonBytes(state), Buffer.byteLength(JSON.stringify(state)))
  await guest.sendLanCommand(roomId, command)
  const before = owner.loadLanRoom(roomId)
  // 当前广播还装得下，但新增流水会挤占结算空间。
  const oversized = { ...command, toMemberId: guest.localMemberId(), note: '局'.repeat(230) }
  await assert.rejects(owner.sendLanCommand(roomId, oversized, token), /局域网房间数据过大/)
  assert.deepEqual(owner.loadLanRoom(roomId), before)
  assert.equal(host.processedOperations.has(token), false)
  assert.deepEqual(JSON.parse(JSON.stringify(state)), JSON.parse(JSON.stringify(before.state)))
  // 同一操作 ID 未被占用，较小的流水仍可入账。
  await owner.sendLanCommand(roomId, { ...oversized, note: '' }, token)
  assert.equal(state.claims.length, 11)
  const restarted = device(network, guestIp, storage)
  await restarted.reconnectLanMember(restarted.loadLanRoom(roomId))
  assert.deepEqual(
    structuredClone(restarted.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(state)),
  )
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(state.status, 'archived')
  assert.deepEqual(
    structuredClone(restarted.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(state)),
  )
  assert.equal(host.peers.size, 0)
})

test('提交后单独回执发送异常不再回报写入失败', async () => {
  const {
    host,
    guests: [guest],
    command,
  } = await prepare(2, 1)
  const send = host.transport.send
  const types = []
  host.transport.send = (peer, message) => {
    types.push(message.type)
    if (message.type === 'delta' && message.operationId === 'op_reply') throw new Error('socket')
    send(peer, message)
  }
  await guest.sendLanCommand(host.state.roomId, command, 'op_reply')
  assert.deepEqual(types, ['delta', 'delta'])
  assert.equal(guest.loadLanRoom(host.state.roomId).state.claims.length, 1)
})
