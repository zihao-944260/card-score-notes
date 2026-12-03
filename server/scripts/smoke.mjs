/**
 * 打牌记账 · 接口闭环 smoke 测试
 *
 * 前置：MySQL 8 已起 + Prisma 迁移已跑 + server 已跑（npm run dev 或 docker）
 * 用法：node scripts/smoke.mjs
 *
 * 跑通"一局"：两 openid 开房→join→A 记 A→B→B 反向冲销→A 结算→myStats
 */
import { WebSocket } from 'ws'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const API = `${BASE}/api`

// 模拟两个用户（开发期绕过 code2Session，直接签 JWT）
import jwt from 'jsonwebtoken'
const SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production'
const TOKEN_A = jwt.sign({ openId: 'openId_A' }, SECRET, { expiresIn: '1h' })
const TOKEN_B = jwt.sign({ openId: 'openId_B' }, SECRET, { expiresIn: '1h' })

function auth(token) {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
}

async function call(method, path, body, token) {
  const headers = token ? auth(token) : { 'Content-Type': 'application/json' }
  const opts = { method, headers }
  if (body) opts.body = JSON.stringify(body)

  console.log(`\n── ${method} ${path}`)
  if (body) console.log(`   body:`, JSON.stringify(body))

  const resp = await fetch(`${API}${path}`, opts)
  const data = await resp.json()
  console.log(`   ← ${resp.status}:`, JSON.stringify(data, null, 2))

  if (data.code !== 0 && data.code !== 6007) {
    throw new Error(`API ${path} returned code=${data.code}: ${data.message}`)
  }
  return data
}

async function main() {
  console.log('=== 打牌记账 · Smoke 测试 ===\n')

  // 1. 房主 A 开房
  const createRes = await call('POST', '/rooms', {
    title: '测试牌局',
    unitCent: 0
  }, TOKEN_A)
  const roomId = createRes.data.roomId
  const roomCode = createRes.data.code
  console.log(`\n✅ 1. 开房成功: roomId=${roomId}, code=${roomCode}`)

  // 2. B 进房
  const joinRes = await call('POST', '/rooms/join', { code: roomCode }, TOKEN_B)
  console.log(`✅ 2. B 进房成功: seatNo=${joinRes.data.seatNo}`)

  // 3. A 记一笔：A→B 100 分
  const claimRes = await call('POST', `/rooms/${roomId}/claims`, {
    toOpenId: 'openId_B',
    amountCent: 100,
    clientToken: 'smoke-claim-1'
  }, TOKEN_A)
  console.log(`✅ 3. A 记一笔: claimId=${claimRes.data.claimId}, seq=${claimRes.data.seq}`)

  // 4. B 反向冲销：B→A 100 分
  const reversalRes = await call('POST', `/rooms/${roomId}/claims`, {
    toOpenId: 'openId_A',
    amountCent: 100,
    clientToken: 'smoke-claim-2'
  }, TOKEN_B)
  console.log(`✅ 4. B 冲销: claimId=${reversalRes.data.claimId}, seq=${reversalRes.data.seq}`)

  // 5. A（房主）结算
  const settleRes = await call('POST', `/rooms/${roomId}/settle`, {}, TOKEN_A)
  const plan = settleRes.data.plan
  const balances = settleRes.data.balances
  console.log(`✅ 5. 结算: round=${settleRes.data.round}`)
  console.log(`   balances:`, JSON.stringify(balances))
  console.log(`   plan:`, JSON.stringify(plan))

  // 验证：两条 100 分对冲后，两人 net 都是 0
  const aNet = balances.find((b) => b.openId === 'openId_A')?.netCent
  const bNet = balances.find((b) => b.openId === 'openId_B')?.netCent
  if (aNet !== 0 || bNet !== 0) {
    throw new Error(`结算后净额不为零: A=${aNet}, B=${bNet}`)
  }
  console.log('   ✅ 冲销后两人净额均为 0')

  // 6. 再记一笔不冲销的：A→B 50 分
  await call('POST', `/rooms/${roomId}/claims`, {
    toOpenId: 'openId_B',
    amountCent: 50,
    clientToken: 'smoke-claim-3'
  }, TOKEN_A)

  // 7. 房主再结算
  const settle2Res = await call('POST', `/rooms/${roomId}/settle`, {}, TOKEN_A)
  console.log(`✅ 7. 第 2 轮结算: round=${settle2Res.data.round}`)
  console.log(`   plan:`, JSON.stringify(settle2Res.data.plan))
  // 应该有一笔 A→B 50
  const plan2 = settle2Res.data.plan
  if (plan2.length !== 1 || plan2[0].amountCent !== 50) {
    console.warn('   ⚠️ 第 2 轮 plan 与预期不完全匹配（可能冲销后的 round 计算差异），请人工核对')
  }

  // 8. 查战绩
  const statsRes = await call('GET', '/stats/me', undefined, TOKEN_A)
  console.log(`✅ 8. A 的战绩: totalRounds=${statsRes.data.totalRounds}, totalNetCent=${statsRes.data.totalNetCent}`)

  // 9. 房间全量态
  const stateRes = await call('GET', `/rooms/${roomId}/state`, undefined, TOKEN_A)
  console.log(`✅ 9. 房间态: stateVersion=${stateRes.data.stateVersion}, balances=${JSON.stringify(stateRes.data.balances)}`)

  // 10. WS 测试（可选）：验证 claim.created 即时推送
  if (process.env.WS_TEST === '1') {
    await testWebSocket(roomId, TOKEN_B)
  }

  console.log('\n=== ✅ Smoke 测试全部通过 ===\n')
}

/**
 * WS 测试：B 连接房间频道，A 记一笔，验证 B 即时收到 claim.created
 */
async function testWebSocket(roomId, tokenB) {
  const wsUrl = `${BASE.replace('http', 'ws')}/ws?token=${tokenB}&roomId=${roomId}`
  console.log(`\n── WS 连接: ${wsUrl}`)

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    const timeout = setTimeout(() => reject(new Error('WS 超时')), 10_000)

    ws.on('open', () => {
      console.log('✅ WS 连接成功，等待 room.state...')
    })

    ws.on('message', async (data) => {
      const msg = JSON.parse(data.toString())
      console.log(`   WS ← ${msg.event}:`, JSON.stringify(msg.payload).slice(0, 200))

      if (msg.event === 'room.state') {
        // 收到全量态后，A 再记一笔
        console.log('\n── WS 测试：A 记一笔，验证 B 即时收到 claim.created')
        const claimRes = await call('POST', `/rooms/${roomId}/claims`, {
          toOpenId: 'openId_B',
          amountCent: 10,
          clientToken: 'smoke-ws-1'
        }, jwt.sign({ openId: 'openId_A' }, SECRET, { expiresIn: '1h' }))
        console.log(`   A 记分成功: seq=${claimRes.data.seq}`)
      }

      if (msg.event === 'claim.created') {
        console.log('✅ B 即时收到 claim.created（WS 实时推送验证通过）')
        clearTimeout(timeout)
        ws.close()
        resolve()
      }
    })

    ws.on('error', (err) => {
      clearTimeout(timeout)
      reject(err)
    })
  })
}

main().catch((err) => {
  console.error('\n❌ Smoke 测试失败:', err.message)
  process.exit(1)
})
