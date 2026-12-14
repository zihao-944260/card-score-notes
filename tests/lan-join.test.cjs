const { test } = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { buildSync } = require('esbuild')

const bundle = buildSync({
  stdin: {
    contents:
      "export * from './client'; export * from './host'; export * from './protocol'; export * from './storage'; export * from './localData'; export * from '../../utils/profile'",
    resolveDir: require('node:path').resolve(__dirname, '../src/room/lan'),
  },
  platform: 'node',
  external: ['@/utils/roomMode'],
  bundle: true,
  write: false,
}).outputFiles[0].text

// 独立小程序运行环境，没有浏览器的 TextEncoder / TextDecoder。
function device(network, ip, storage = new Map(), createSocket, schedule = setTimeout) {
  const context = {
    module: {},
    require(id) {
      assert.equal(id, '@/utils/roomMode')
      return { isLanOnlyMode: () => true }
    },
    setTimeout: schedule,
    clearTimeout,
    setInterval,
    clearInterval,
    uni: {
      getStorageInfoSync: () => ({ keys: [...storage.keys()] }),
      getStorageSync: (key) => structuredClone(storage.get(key)),
      setStorageSync: (key, value) => storage.set(key, structuredClone(value)),
      removeStorageSync: (key) => storage.delete(key),
    },
    wx: {
      getAccountInfoSync: () => ({ miniProgram: { envVersion: 'release' } }),
      getLocalIPAddress: ({ success }) => success({ localip: ip }),
      createUDPSocket:
        createSocket ??
        function () {
          const socket = {
            onError(fn) {
              this.error = fn
            },
            onListening(fn) {
              this.ready = fn
            },
            onMessage(fn) {
              this.receive = fn
            },
            onClose(fn) {
              this.closed = fn
            },
            close() {
              this.closed()
            },
            bind(port) {
              if (port === 39001) return this.error({ errMsg: 'bind EADDRINUSE' })
              this.port = port
              this.ip = ip
              network.set(ip, this)
              queueMicrotask(this.ready)
            },
            send({ address, port, message, setBroadcast }) {
              for (const peer of network.values()) {
                if (peer.port !== port || (address !== peer.ip && !setBroadcast)) continue
                assert.ok(message.byteLength <= 3800)
                if (peer.drop?.(message)) continue
                queueMicrotask(() =>
                  peer.receive({ message, remoteInfo: { address: ip, port: this.port } }),
                )
              }
            },
          }
          return socket
        },
    },
  }
  vm.runInNewContext(bundle, context)
  return context.module.exports
}

test('备用端口开房、重启恢复、扫码与四位房号加入并同步成员', async () => {
  const network = new Map()
  const storage = new Map()
  const owner = device(network, '192.168.1.1', storage)
  const room = await owner.createLanHost()
  assert.equal(room.port, 39002)
  const id = room.state.roomId
  const saved = owner.loadLanRoom(id)
  network.clear()
  const restarted = device(network, '192.168.1.2', storage)
  const host = await restarted.resumeLanHost(saved)
  const scanner = device(network, '192.168.1.3')
  const invite = scanner.decodeInvite(restarted.inviteText(host))
  assert.equal(invite.hostIp, '192.168.1.2')
  await scanner.joinLanRoom(invite, '扫码🃏')
  const guest = device(network, '192.168.1.4')
  const found = await guest.discoverLanRoom(saved.state.displayCode)
  assert.equal(found.port, host.port)
  await guest.joinLanRoom(found, '房号')
  for (const app of [restarted, scanner, guest]) {
    assert.deepEqual(
      app.loadLanRoom(id).state.members.map((m) => m.nickName),
      [room.state.members[0].nickName, '扫码🃏', '房号'],
    )
  }
})

test('多人连续领取底池、结算分片丢失后重发，旧快照不能覆盖结算', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const guest = device(network, '192.168.1.2')
  const peer = device(network, '192.168.1.3')
  const host = await owner.createLanHost()
  const id = host.state.roomId
  await guest.joinLanRoom(host.invite, '甲')
  await peer.joinLanRoom(host.invite, '乙')
  await owner.sendLanCommand(id, { kind: 'pot-settings', enabled: true, stakeCent: 5 })
  for (let i = 0; i < 12; i++) {
    const handId = host.state.currentPot.id
    await guest.sendLanCommand(id, { kind: 'pot-claim', handId })
    assert.equal(host.state.claims.length, i + 1)
    assert.equal(host.state.claims[i].potHandId, handId)
  }
  const stale = structuredClone(host.state)
  const socket = network.get('192.168.1.2')
  let dropped = false
  socket.drop = (message) => {
    if (dropped || message.byteLength !== 3800) return false
    dropped = true
    return true
  }
  let archived = 0
  guest.subscribeLanRooms(() => {
    if (guest.loadLanRoom(id).state.status === 'archived') archived++
  })
  await owner.sendLanCommand(id, { kind: 'settle' })
  assert.equal(dropped, true)
  assert.equal(peer.loadLanRoom(id).state.status, 'archived')
  assert.equal(guest.loadLanRoom(id).state.status, 'active')
  await new Promise((resolve) => setTimeout(resolve, 550))
  assert.equal(host.peers.size, 0)
  host.transport.send(
    { ip: socket.ip, port: socket.port },
    {
      protocolVersion: 1,
      type: 'snapshot',
      roomId: id,
      memberId: host.state.ownerMemberId,
      operationId: 'late',
      auth: host.secret,
      payload: { state: stale },
    },
  )
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(archived, 1)
  for (const app of [owner, guest, peer]) {
    const local = app.loadLanRoom(id)
    const claims = app.localRoomClaims(local)
    assert.equal(claims.length, 12)
    assert.equal(claims[0].note, '第12把底池')
    assert.ok(
      claims.every(
        (c) => c.type === 'pot_out' && c.amountCent === 15 && c.toOpenId === guest.localMemberId(),
      ),
    )
    assert.equal(app.localRoomSettlement(local).claimCount, 12)
    assert.equal(local.state.settlement.settlementId, host.state.settlement.settlementId)
    assert.deepEqual(
      local.state.settlement.balances.map((b) => b.netCent),
      [-60, 120, -60],
    )
    assert.equal(local.state.currentPot, null)
  }
})

test('成员回到前台主动同步错过的结算', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const guest = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const id = host.state.roomId
  await guest.joinLanRoom(host.invite, '甲')
  host.peers.clear()
  await owner.sendLanCommand(id, { kind: 'settle' })
  assert.equal(guest.loadLanRoom(id).state.status, 'active')
  guest.syncLanMember(id)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(guest.loadLanRoom(id).state.status, 'archived')
})

test('旧房间只补可验证的最后一把，不重复入账', async () => {
  const owner = device(new Map(), '192.168.1.1')
  const host = await owner.createLanHost()
  const id = host.state.roomId
  await owner.sendLanCommand(id, { kind: 'pot-settings', enabled: true, stakeCent: 10 })
  await owner.sendLanCommand(id, { kind: 'pot-claim', handId: host.state.currentPot.id })
  const old = owner.loadLanRoom(id)
  old.state.claims = []
  owner.saveLanRoom(old)
  const recovered = owner.loadLanRoom(id)
  assert.equal(recovered.state.claims.length, 1)
  assert.equal(recovered.state.claims[0].potHandId, old.state.lastPot.id)
  owner.saveLanRoom(recovered)
  assert.equal(owner.loadLanRoom(id).state.claims.length, 1)
  assert.deepEqual(recovered.state.balances, old.state.balances)
})

test('微信未返回 UDP 实例或提示实例已存在时，开房和查找房间都显示中文提示', async () => {
  for (const create of [
    () => undefined,
    () => {
      throw new Error('createUDPSocket:fail UDPSocket(socketId = 1) is already created')
    },
  ]) {
    let attempts = 0
    const app = device(new Map(), '192.168.1.2', new Map(), () => {
      attempts++
      return create()
    })
    const expected = { message: '局域网连接正忙，请稍后重试' }
    await assert.rejects(app.createLanHost(), expected)
    await assert.rejects(app.discoverLanRoom('1234'), expected)
    assert.equal(attempts, 2)
  }
})

test('房主恢复后忽略已记账、已撤回和领池请求的重放，允许另记同额流水', async () => {
  const network = new Map()
  const storage = new Map()
  const owner = device(network, '192.168.1.1', storage)
  const peer = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  await peer.joinLanRoom(host.invite, '甲')
  const { roomId, ownerMemberId, members } = host.state
  const claim = { kind: 'claim', toMemberId: members[1].memberId, amountCent: 10 }
  owner.applyLanCommand(host, ownerMemberId, 'first', claim)
  owner.applyLanCommand(host, ownerMemberId, 'second', claim)
  await owner.sendLanCommand(roomId, { kind: 'withdraw', claimId: 'second' })
  await owner.sendLanCommand(roomId, { kind: 'pot-settings', enabled: true, stakeCent: 5 })
  const pot = { kind: 'pot-claim', handId: host.state.currentPot.id }
  owner.applyLanCommand(host, ownerMemberId, 'winner', pot)

  const restarted = device(new Map(), '192.168.1.1', storage)
  const restored = await restarted.resumeLanHost(restarted.loadLanRoom(roomId))
  const before = restarted.loadLanRoom(roomId)
  restarted.applyLanCommand(restored, ownerMemberId, 'first', claim)
  restarted.applyLanCommand(restored, ownerMemberId, 'second', claim)
  restarted.applyLanCommand(restored, ownerMemberId, 'winner', pot)
  assert.deepEqual(structuredClone(restored.state), before.state)
  assert.deepEqual(restarted.loadLanRoom(roomId), before)

  restarted.applyLanCommand(restored, ownerMemberId, 'third', claim)
  const after = restarted.loadLanRoom(roomId).state
  assert.equal(after.claims.length, before.state.claims.length + 1)
  assert.equal(after.balances[0].netCent, before.state.balances[0].netCent - 10)
  assert.equal(after.balances[1].netCent, before.state.balances[1].netCent + 10)
})

test('房主本机可撤回进行中的普通流水，结算后即使未满 15 秒也不能撤回', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const peer = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const { roomId, members } = host.state
  await peer.joinLanRoom(host.invite, '甲')
  const claim = { kind: 'claim', toMemberId: members[1].memberId, amountCent: 10 }
  const withdraw = (claimId) => owner.sendLanCommand(roomId, { kind: 'withdraw', claimId })

  await owner.sendLanCommand(roomId, claim)
  await withdraw(host.state.claims[0].operationId)
  assert.equal(host.state.claims[0].status, 'reversed')

  await owner.sendLanCommand(roomId, claim)
  const claimId = host.state.claims[1].operationId
  await owner.sendLanCommand(roomId, { kind: 'settle' })
  const archived = owner.loadLanRoom(roomId)
  assert.equal(archived.state.status, 'archived')
  await assert.rejects(withdraw(claimId), /房间已结束/)
  assert.deepEqual(structuredClone(host.state), archived.state)
  assert.deepEqual(owner.loadLanRoom(roomId), archived)
})

test('局域网结算只退当前把，人数变化后须重新确认，重复结算不再退分', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const peer = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const id = host.state.roomId
  await owner.sendLanCommand(id, { kind: 'pot-settings', enabled: true, stakeCent: 5 })
  const handId = host.state.currentPot.id
  await peer.joinLanRoom(host.invite, '甲')
  const settle = (totalCent) =>
    owner.sendLanCommand(id, { kind: 'settle', expectedPot: { handId, totalCent } })
  await assert.rejects(settle(5), /底池已变化/)
  assert.deepEqual(
    owner.loadLanRoom(id).state.balances.map((b) => b.netCent),
    [-5, -5],
  )
  await settle(10)
  await assert.rejects(settle(10), /房间已结束/)
  for (const app of [owner, peer]) {
    const result = app.loadLanRoom(id).state.settlement
    assert.deepEqual(
      result.balances.map((b) => b.netCent),
      [0, 0],
    )
    assert.equal(result.plan.length, 0)
  }
})

test('新建局域网房间底注和比例均为 1，预选底注不会扣分', async () => {
  const owner = device(new Map(), '192.168.1.1')
  const { state } = await owner.createLanHost()
  assert.equal(state.conversionRate, 1)
  assert.equal(state.potStakeCent, 1)
  assert.equal(state.potEnabled, false)
  assert.equal(state.balances[0].netCent, 0)
  await owner.sendLanCommand(state.roomId, { kind: 'pot-settings', enabled: false, stakeCent: 5 })
  assert.equal(owner.loadLanRoom(state.roomId).state.potStakeCent, 5)
  assert.equal(state.balances[0].netCent, 0)
})

test('局域网默认资料独立持久化，房主与成员从房间和我的修改后同步，积分不变', async () => {
  const network = new Map()
  const storage = new Map([
    ['card_openid', 'server'],
    ['card_profile_server_nickName', '线上昵称'],
    ['card_profile_server_avatarUrl', 'server.jpg'],
  ])
  const owner = device(network, '192.168.1.1', storage)
  const guest = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const { roomId, ownerMemberId, members } = host.state
  assert.match(members[0].nickName, /^牌友\d{4}$/)
  assert.ok(owner.PROFILE_AVATARS.includes(members[0].avatarUrl))
  const profile = owner.readLanProfile(ownerMemberId)
  assert.equal(profile.avatarUrl, members[0].avatarUrl)
  assert.equal(profile.nickName, members[0].nickName)
  await guest.joinLanRoomWithProfile(await guest.discoverLanRoom(host.state.displayCode))
  assert.ok(guest.PROFILE_AVATARS.includes(members[1].avatarUrl))
  await owner.sendLanCommand(roomId, { kind: 'pot-settings', enabled: true, stakeCent: 5 })
  const before = structuredClone(host.state.balances)
  const first = { nickName: '阿明', avatarUrl: owner.PROFILE_AVATARS[7] }
  const second = { nickName: '小月', avatarUrl: guest.PROFILE_AVATARS[3] }
  await owner.saveLanProfile(first, roomId)
  await guest.saveLanProfile(second, roomId)
  for (const app of [owner, guest]) {
    const state = app.loadLanRoom(roomId).state
    assert.deepEqual(
      state.members.map(({ nickName, avatarUrl }) => ({ nickName, avatarUrl })),
      [first, second],
    )
    assert.deepEqual(
      state.currentPot.participants.map((m) => m.nickName),
      ['阿明', '小月'],
    )
    assert.equal(state.currentPot.totalCent, 10)
    assert.deepEqual(state.balances, before)
    assert.equal(state.claims.length, 0)
  }
  await assert.rejects(
    guest.saveLanProfile({ ...first, avatarUrl: 'bad' }, roomId),
    /昵称或头像无效/,
  )
  assert.equal(guest.readLanProfile(members[1].memberId).nickName, '小月')
  await guest.saveLanProfile({ ...second, nickName: '月月' })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(members[1].nickName, '月月')
  const restarted = device(new Map(), '192.168.1.1', storage)
  assert.deepEqual({ ...restarted.readLanProfile(ownerMemberId) }, first)
  assert.equal(storage.get('card_profile_server_nickName'), '线上昵称')
  assert.equal(storage.get('card_profile_server_avatarUrl'), 'server.jpg')
})

test('局域网入房确认晚于记分广播时，入房结果和本机账本都保留最新积分', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const guest = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const socket = network.get(host.hostIp)
  const send = socket.send.bind(socket)
  let release
  socket.send = (packet) => {
    if (!release) release = () => send(packet)
    else send(packet)
  }
  const pending = guest.joinLanRoom(host.invite, '甲')
  await new Promise((resolve) => setImmediate(resolve))
  await owner.sendLanCommand(host.state.roomId, {
    kind: 'claim',
    toMemberId: guest.localMemberId(),
    amountCent: 10,
  })
  release()
  const joined = await pending
  for (const record of [joined, guest.loadLanRoom(host.state.roomId)]) {
    assert.equal(record.state.stateVersion, host.state.stateVersion)
    assert.deepEqual(
      Array.from(record.state.balances, (b) => b.netCent),
      [-10, 10],
    )
  }
})

test('第八人可入房，满员拒绝新人但原成员可重连且底注只扣一次', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const host = await owner.createLanHost()
  await owner.sendLanCommand(host.state.roomId, {
    kind: 'pot-settings',
    enabled: true,
    stakeCent: 5,
  })
  const guests = Array.from({ length: 8 }, (_, i) => device(network, `192.168.1.${i + 2}`))
  for (const guest of guests.slice(0, 7)) await guest.joinLanRoom(host.invite, '甲')
  await assert.rejects(guests[7].joinLanRoom(host.invite, '乙'), /已满员/)
  await guests[0].joinLanRoom(host.invite, '甲')
  assert.equal(host.peers.size, 7)
  assert.equal(host.state.members.length, 8)
  assert.equal(host.state.currentPot.totalCent, 40)
})

test('写房间失败不发布、不去重，重试只生效一次，索引写失败后能恢复', async () => {
  const network = new Map()
  const storage = new Map()
  const owner = device(network, '192.168.1.1', storage)
  const guest = device(network, '192.168.1.2')
  const host = await owner.createLanHost()
  const id = host.state.roomId
  let failKey = 'card_lan_room_v1:' + id
  storage.set = (key, value) => {
    if (key === failKey) throw new Error('存储失败')
    return Map.prototype.set.call(storage, key, value)
  }
  await assert.rejects(guest.joinLanRoom(host.invite, '甲'), /入房失败/)
  assert.equal(host.state.members.length, 1)
  assert.equal(host.peers.size, 0)
  failKey = ''
  await guest.joinLanRoom(host.invite, '甲')
  for (const command of [
    { kind: 'claim', toMemberId: guest.localMemberId(), amountCent: 10 },
    { kind: 'withdraw', claimId: 'claim' },
    { kind: 'pot-settings', enabled: true, stakeCent: 5 },
    { kind: 'pot-claim' },
    { kind: 'settle' },
  ]) {
    if (command.kind === 'pot-claim') command.handId = host.state.currentPot.id
    const before = owner.loadLanRoom(id)
    failKey = 'card_lan_room_v1:' + id
    const submit = () =>
      owner.applyLanCommand(host, host.state.ownerMemberId, command.kind, command)
    assert.throws(submit, /存储失败/)
    assert.equal(host.processedOperations.has(command.kind), false)
    assert.deepEqual(structuredClone(host.state), before.state)
    assert.deepEqual(owner.loadLanRoom(id), before)
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(guest.loadLanRoom(id).state, JSON.parse(JSON.stringify(before.state)))
    failKey = 'card_lan_rooms_v1'
    submit()
    submit()
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(host.state.stateVersion, before.state.stateVersion + 1)
    assert.deepEqual(
      guest.loadLanRoom(id).state,
      JSON.parse(JSON.stringify(owner.loadLanRoom(id).state)),
    )
  }
  failKey = ''
  assert.equal(device(new Map(), '192.168.1.1', storage).listLanRooms()[0].state.status, 'archived')
})

test('记分确认丢失后凭广播对账，同 ID 重试不重复，新 ID 可再记同额', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const host = await owner.createLanHost()
  const guest = device(network, '192.168.1.2')
  await guest.joinLanRoom(host.invite, '甲')
  const payload = { kind: 'claim', toMemberId: host.state.ownerMemberId, amountCent: 10 }
  const socket = network.get('192.168.1.2')
  let packets = 0
  socket.drop = () => ++packets === 2
  const pay = (token) => guest.sendLanCommand(host.state.roomId, payload, token)
  await pay('op_one')
  await pay('op_one')
  await pay('op_two')
  assert.deepEqual(
    Array.from(host.state.claims, (c) => c.operationId),
    ['op_one', 'op_two'],
  )
  await assert.rejects(
    guest.sendLanCommand(host.state.roomId, { ...payload, amountCent: 15 }, 'op_one'),
    /不一致/,
  )
})

test('新房间首次写索引失败，重启后从房间键重建最近三房间', async () => {
  const storage = new Map()
  const owner = device(new Map(), '192.168.1.1', storage)
  const host = await owner.createLanHost()
  const record = owner.loadLanRoom(host.state.roomId)
  storage.set = (key, value) => {
    if (key === 'card_lan_rooms_v1') throw new Error('index')
    return Map.prototype.set.call(storage, key, value)
  }
  for (let i = 1; i <= 4; i++) {
    record.ref.roomId = record.state.roomId = 'r' + i
    record.updatedAt = new Date(Date.now() + i * 1000).toISOString()
    owner.saveLanRoom(record)
  }
  delete storage.set
  const restarted = device(new Map(), '192.168.1.1', storage)
  assert.deepEqual(
    Array.from(restarted.listLanRooms(), (r) => r.state.roomId),
    ['r4', 'r3', 'r2'],
  )
  assert.deepEqual(storage.get('card_lan_rooms_v1'), ['r4', 'r3', 'r2'])
  assert.equal(restarted.loadLanRoom('r1'), null)
})

test('丢请求后重试，丢全部回包时心跳对账', async () => {
  const network = new Map()
  const owner = device(network, '192.168.1.1')
  const host = await owner.createLanHost()
  const guest = device(network, '192.168.1.2', new Map(), undefined, (fn, ms) =>
    setTimeout(fn, ms / 100),
  )
  await guest.joinLanRoom(host.invite, '甲')
  const pay = () =>
    guest.sendLanCommand(
      host.state.roomId,
      { kind: 'claim', toMemberId: host.state.ownerMemberId, amountCent: 10 },
      'same',
    )
  const socket = network.get(host.hostIp)
  socket.drop = () => true
  await assert.rejects(pay(), /未确认/)
  assert.equal(host.state.claims.length, 0)
  socket.drop = () => false
  let count = 0
  network.get('192.168.1.2').drop = () => ++count <= 2
  await pay()
  assert.equal(host.state.claims.length, 1)
  assert.equal(host.state.claims[0].operationId, 'same')
})
