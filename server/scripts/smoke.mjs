/**
 * 打牌记账 · 接口闭环 smoke 测试
 *
 * 前置：MySQL 8 已起 + Prisma 迁移已跑 + server 已跑（yarn dev 或 docker）
 * 用法：node scripts/smoke.mjs
 *
 * 语义（2026-12-05 需求变更：结算 = 终态，结束整场）：
 *   两 openid 开房→join→A 记 A→B→B 反向冲销→[可选 WS 实时推送]→A 结算(归档终态)
 *   → 校验"再次结算 / 结算后再记分"均被拒(6008)→ 战绩 → 房间态 archived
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

/** 不抛错的原始调用（用于校验预期的拒绝） */
async function callRaw(method, path, body, token) {
  const headers = token ? auth(token) : { 'Content-Type': 'application/json' }
  const opts = { method, headers }
  if (body) opts.body = JSON.stringify(body)
  const resp = await fetch(`${API}${path}`, opts)
  const data = await resp.json()
  console.log(`\n── ${method} ${path}`)
  if (body) console.log(`   body:`, JSON.stringify(body))
  console.log(`   ← ${resp.status}:`, JSON.stringify(data, null, 2))
  return data
}

async function main() {
  console.log('=== 打牌记账 · Smoke 测试（结算=终态） ===\n')

  // 1. 房主 A 开房
  const createRes = await call(
    'POST',
    '/rooms',
    {
      title: '测试牌局',
      unitCent: 0,
    },
    TOKEN_A,
  )
  const roomId = createRes.data.roomId
  const roomCode = createRes.data.code
  console.log(`\n✅ 1. 开房成功: roomId=${roomId}, code=${roomCode}`)

  // 2. B 进房
  const joinRes = await call('POST', '/rooms/join', { code: roomCode }, TOKEN_B)
  console.log(`✅ 2. B 进房成功: seatNo=${joinRes.data.seatNo}`)

  // 3. A 记一笔：A→B 100 分
  const claimRes = await call(
    'POST',
    `/rooms/${roomId}/claims`,
    {
      toOpenId: 'openId_B',
      amountCent: 100,
      clientToken: 'smoke-claim-1',
    },
    TOKEN_A,
  )
  console.log(`✅ 3. A 记一笔: claimId=${claimRes.data.claimId}, seq=${claimRes.data.seq}`)

  // 4. B 反向冲销：B→A 100 分
  const reversalRes = await call(
    'POST',
    `/rooms/${roomId}/claims`,
    {
      toOpenId: 'openId_A',
      amountCent: 100,
      clientToken: 'smoke-claim-2',
    },
    TOKEN_B,
  )
  console.log(`✅ 4. B 冲销: claimId=${reversalRes.data.claimId}, seq=${reversalRes.data.seq}`)

  // 4.5 [可选 WS] 结算前验证 claim.created 实时推送（房间仍 active）
  if (process.env.WS_TEST === '1') {
    await testWebSocketClaim(roomId, TOKEN_B)
  }

  // 5. A（房主）结算 → 终态（归档，整场结束）
  const settleRes = await call('POST', `/rooms/${roomId}/settle`, {}, TOKEN_A)
  const balances = settleRes.data.balances
  const plan = settleRes.data.plan
  console.log(`✅ 5. 结算(归档): round=${settleRes.data.round}`)
  console.log(`   balances:`, JSON.stringify(balances))
  console.log(`   plan:`, JSON.stringify(plan))

  // 验证：全房间净额恒 0（零和不变量，§2.4）
  const aNet = balances.find((b) => b.openId === 'openId_A')?.netCent
  const bNet = balances.find((b) => b.openId === 'openId_B')?.netCent
  if ((aNet ?? 0) + (bNet ?? 0) !== 0) {
    throw new Error(`结算后净额不为零: A=${aNet}, B=${bNet}`)
  }
  console.log(`   ✅ 零和校验通过（A=${aNet}, B=${bNet}）`)

  // 6. 再次结算应被拒（房间已归档，6008）
  const reSettle = await callRaw('POST', `/rooms/${roomId}/settle`, {}, TOKEN_A)
  if (reSettle.code !== 6008) {
    throw new Error(`预期再次结算被拒(6008)，实际 code=${reSettle.code}`)
  }
  console.log(`\n✅ 6. 再次结算被拒（房间已归档, 6008）`)

  // 7. 结算后再记分应被拒（6008）
  const lateClaim = await callRaw(
    'POST',
    `/rooms/${roomId}/claims`,
    {
      toOpenId: 'openId_B',
      amountCent: 50,
      clientToken: 'smoke-claim-late',
    },
    TOKEN_A,
  )
  if (lateClaim.code !== 6008) {
    throw new Error(`预期结算后记分被拒(6008)，实际 code=${lateClaim.code}`)
  }
  console.log(`✅ 7. 结算后再记分被拒（房间已归档, 6008）`)

  // 8. 查战绩：本房间只结算一次（stats 是跨历史累计，故按本 roomId 过滤断言）
  const statsRes = await call('GET', '/stats/me', undefined, TOKEN_A)
  const myRoomRounds = (statsRes.data.rooms || []).filter((r) => r.roomId === roomId)
  if (myRoomRounds.length !== 1) {
    throw new Error(`预期本房间结算 1 次，实际 ${myRoomRounds.length}`)
  }
  console.log(
    `✅ 8. A 的战绩: 本房间结算 ${myRoomRounds.length} 次（累计 totalRounds=${statsRes.data.totalRounds}）`,
  )

  // 9. 房间全量态：应为 archived
  const stateRes = await call('GET', `/rooms/${roomId}/state`, undefined, TOKEN_A)
  if (stateRes.data.status !== 'archived') {
    throw new Error(`预期房间态=archived，实际 ${stateRes.data.status}`)
  }
  console.log(
    `✅ 9. 房间态: status=archived, round=${stateRes.data.round}, stateVersion=${stateRes.data.stateVersion}`,
  )

  console.log('\n=== ✅ Smoke 测试全部通过 ===\n')
}

/**
 * WS 测试（结算前）：B 连接房间频道，A 记一笔，验证 B 即时收到 claim.created
 */
async function testWebSocketClaim(roomId, tokenB) {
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
      if (msg.event === 'room.state') {
        // 收到全量态后（房间仍 active），A 记一笔
        console.log('\n── WS 测试：A 记一笔，验证 B 即时收到 claim.created')
        const claimRes = await call(
          'POST',
          `/rooms/${roomId}/claims`,
          {
            toOpenId: 'openId_B',
            amountCent: 10,
            clientToken: 'smoke-ws-1',
          },
          TOKEN_A,
        )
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
