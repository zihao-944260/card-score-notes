const assert = require('node:assert/strict')
const { device } = require('../tests/lan-device.cjs')

// 只预填历史，计时区内走实际记分、分片、重组、存储和重连代码。
async function prepare(players, count) {
  const network = new Map()
  const storage = new Map()
  const hostIp = '192.168.1.1'
  const guestIp = '192.168.1.2'
  const hostStorage = new Map()
  const owner = device(network, hostIp, hostStorage)
  const host = await owner.createLanHost()
  const guests = []
  for (let i = 2; i <= players; i++) {
    const guest = device(network, '192.168.1.' + i, i === 2 ? storage : new Map())
    await guest.joinLanRoom(host.invite, '玩家' + i)
    guests.push(guest)
  }

  const { state } = host
  const { roomId, ownerMemberId } = state
  const command = { kind: 'claim', toMemberId: ownerMemberId, amountCent: 100 }
  // 取一条实际流水作模板，历史按座位循环转账。
  if (count > 1) {
    await guests[0].sendLanCommand(roomId, command)
    for (let i = 1; i < count - 1; i++) {
      const from = state.balances[i % players]
      const to = state.balances[(i + 1) % players]
      const operationId = 'op_1700000000000_' + String(i).padStart(11, '0')
      state.claims.push({
        ...state.claims[0],
        operationId,
        fromMemberId: from.memberId,
        toMemberId: to.memberId,
      })
      host.processedOperations.add(operationId)
      from.netCent -= command.amountCent
      to.netCent += command.amountCent
      state.stateVersion++
    }
    // 成员历史经过 JSON 传输，不保留值为 undefined 的可选字段。
    const wireState = JSON.parse(JSON.stringify(state))
    for (const app of [owner, ...guests]) {
      app.saveLanRoom({ ...app.loadLanRoom(roomId), state: app === owner ? state : wireState })
    }
  }
  return { network, storage, hostStorage, hostIp, guestIp, owner, host, guests, command }
}

// 同时统计逻辑消息与实际交给 wx.send 的 UDP 载荷，计时结束后再序列化统计。
function observe(host, socket) {
  const messages = []
  const send = host.transport.send
  const sendPacket = socket.send.bind(socket)
  host.transport.send = (endpoint, message, ...args) => {
    messages.push({ message, packets: 0, bytes: 0 })
    return send(endpoint, message, ...args)
  }
  socket.send = (packet) => {
    const current = messages.at(-1)
    current.packets++
    current.bytes += packet.message.byteLength
    return sendPacket(packet)
  }
  return messages
}

async function sample(players, count) {
  const { network, storage, hostIp, guestIp, host, guests, command } = await prepare(players, count)
  const { state } = host
  const { roomId } = state
  const stale = structuredClone(storage)
  const messages = observe(host, network.get(hostIp))
  const start = performance.now()
  await guests[0].sendLanCommand(roomId, command)
  const confirmMs = performance.now() - start
  assert.equal(state.claims.length, count)
  assert.equal(
    state.balances.reduce((sum, b) => sum + b.netCent, 0),
    0,
  )
  for (const guest of guests)
    assert.deepEqual(
      structuredClone(guest.loadLanRoom(roomId).state),
      JSON.parse(JSON.stringify(state)),
    )

  const outgoing = messages.splice(0)
  assert.equal(outgoing.length, players)
  assert.ok(outgoing.every((item) => item.message.type === 'delta' && item.packets === 1))
  const delta = outgoing[0]
  const restarted = device(network, guestIp, stale)
  const previous = restarted.loadLanRoom(roomId)
  assert.equal(previous.state.claims.length, count - 1)
  const reconnectStart = performance.now()
  await restarted.reconnectLanMember(previous)
  const reconnectMs = performance.now() - reconnectStart
  assert.deepEqual(
    structuredClone(restarted.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(state)),
  )
  const welcome = messages.find((item) => item.message.type === 'welcome')
  assert.ok(welcome?.packets)
  return {
    players,
    count,
    deltaBytes: Buffer.byteLength(JSON.stringify(delta.message)),
    fragments: delta.packets,
    hostPackets: outgoing.reduce((sum, item) => sum + item.packets, 0),
    hostBytes: outgoing.reduce((sum, item) => sum + item.bytes, 0),
    confirmMs,
    welcomeBytes: welcome.bytes,
    welcomePackets: welcome.packets,
    reconnectMs,
  }
}

// 构造距 v1 上限仅约半条流水的房间，先验证能同步，再检查跨过边界的写入结果。
async function probeLimit() {
  const {
    host,
    owner,
    guests: [guest],
    network,
    hostIp,
    command,
  } = await prepare(2, 4800)
  const { state } = host
  const { roomId } = state
  const messages = observe(host, network.get(hostIp))
  await guest.sendLanCommand(roomId, command)
  state.stateVersion++
  guest.syncLanMember(roomId)
  await new Promise((resolve) => setImmediate(resolve))
  const snapshot = messages.at(-1).message
  assert.equal(snapshot.type, 'snapshot')
  const size = () => Buffer.byteLength(JSON.stringify(snapshot))
  let remaining = (owner.LAN_MAX_PACKET_BYTES - 12) * 256 - 100 - size()
  for (const claim of state.claims) {
    if (remaining < 11) break
    const length = Math.min(10, remaining - 10)
    claim.note = 'a'.repeat(length)
    remaining -= 10 + length
  }
  state.stateVersion++
  owner.saveLanRoom({ ...owner.loadLanRoom(roomId), state })
  guest.syncLanMember(roomId)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(state)),
  )
  const beforeBytes = Buffer.byteLength(JSON.stringify(messages.at(-1).message))
  assert.equal(messages.at(-1).packets, 256)
  messages.length = 0
  const before = owner.loadLanRoom(roomId)
  // 模拟已协商增量但不支持分页的上一版成员。
  host.peers.get(guest.localMemberId()).pages = false
  const token = 'op_limit_probe'
  await assert.rejects(guest.sendLanCommand(roomId, command, token), /局域网房间数据过大/)
  assert.deepEqual(owner.loadLanRoom(roomId), before)
  assert.deepEqual(
    structuredClone(guest.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(before.state)),
  )
  assert.equal(host.processedOperations.has(token), false)
  assert.deepEqual(
    messages.map((item) => item.message.type),
    ['error'],
  )
  return {
    beforeBytes,
    result: messages[0].message.payload.message,
    hostClaims: owner.loadLanRoom(roomId).state.claims.length,
    guestClaims: guest.loadLanRoom(roomId).state.claims.length,
  }
}

async function probePages(count = 6000) {
  const {
    host,
    owner,
    network,
    storage,
    hostIp,
    guestIp,
    guests: [guest],
    command,
  } = await prepare(2, count)
  const { roomId } = host.state
  const stale = structuredClone(storage)
  await guest.sendLanCommand(roomId, command)
  const bytes = Buffer.byteLength(JSON.stringify(host.state))
  assert.ok(bytes > owner.LAN_MAX_MESSAGE_BYTES)
  const messages = observe(host, network.get(hostIp))
  const restarted = device(network, guestIp, stale)
  const start = performance.now()
  await restarted.reconnectLanMember(restarted.loadLanRoom(roomId))
  const reconnectMs = Math.round(performance.now() - start)
  assert.deepEqual(
    structuredClone(restarted.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
  const welcomePages = messages
    .splice(0)
    .filter((item) => item.message.type === 'snapshot-page').length
  assert.ok(welcomePages > 1)
  const settleStart = performance.now()
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  await new Promise((resolve) => setImmediate(resolve))
  const settleMs = Math.round(performance.now() - settleStart)
  assert.equal(host.peers.size, 0)
  assert.equal(host.state.status, 'archived')
  assert.deepEqual(
    structuredClone(restarted.loadLanRoom(roomId).state),
    JSON.parse(JSON.stringify(host.state)),
  )
  const settlementPages = messages.filter((item) => item.message.type === 'snapshot-page').length
  assert.ok(settlementPages > 1)
  return { count, bytes, welcomePages, reconnectMs, settlementPages, settleMs }
}

async function main() {
  const runs = Number(process.env.LAN_RUNS ?? 3)
  assert.ok(Number.isSafeInteger(runs) && runs > 0, 'LAN_RUNS 必须为正整数')
  console.log(
    'Node',
    process.version,
    process.platform,
    process.arch,
    '模拟 UDP，每档取中位数，轮数',
    runs,
  )
  await sample(4, 10)
  const rows = []
  for (const players of [4, 8]) {
    for (const count of [10, 100, 500, 1000, 2000, 4000]) {
      const results = []
      for (let i = 0; i < runs; i++) results.push(await sample(players, count))
      const row = { players, count }
      for (const key of Object.keys(results[0])) {
        const values = results.map((r) => r[key]).sort((a, b) => a - b)
        row[key] = Number(
          ((values[Math.floor((runs - 1) / 2)] + values[Math.floor(runs / 2)]) / 2).toFixed(1),
        )
      }
      rows.push(row)
      console.error(players + ' 人', count + ' 笔完成')
    }
  }
  console.table(rows)
  const limit = await probeLimit()
  console.log('旧版兼容边界探测', limit)
  console.log('分页重连和结算', await probePages())
}

if (require.main === module)
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
module.exports = { sample, prepare, probeLimit, probePages }
