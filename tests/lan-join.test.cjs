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
  bundle: true,
  write: false,
}).outputFiles[0].text

// 独立小程序运行环境，没有浏览器的 TextEncoder / TextDecoder。
function device(network, ip, storage = new Map(), createSocket) {
  const context = {
    module: {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    uni: {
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
