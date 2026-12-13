/**
 * 后台接口冒烟（阶段二）：真发 HTTP，逐个接口断言形状与关键口径
 * 用法：node scripts/smoke-admin.mjs        （需 server 已起，ADMIN_JWT_SECRET 已配）
 */
const BASE = process.env.ADMIN_BASE_URL || 'http://127.0.0.1:3220'
const API = `${BASE}/api/admin`
const USERNAME = process.env.ADMIN_USERNAME || 'duan'
const PASSWORD = process.env.ADMIN_PASSWORD || ''

let token = ''
let failures = 0

function check(label, ok, detail) {
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}

async function hit(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json()
  return { status: res.status, body: json }
}

function shape(r) {
  return JSON.stringify(r).slice(0, 160)
}

async function main() {
  console.log(`=== 后台接口冒烟 ${API} ===\n`)

  const noAuth = await hit('GET', '/users')
  check(
    '未登录访问 /users → 401',
    noAuth.status === 401 && noAuth.body.code === 401,
    `code=${noAuth.body.code}`,
  )

  const login = await hit('POST', '/login', { username: USERNAME, password: PASSWORD })
  check('登录', login.body.code === 0, `status=${login.status}`)
  if (login.body.code !== 0) {
    console.log(login.body)
    process.exit(1)
  }
  token = login.body.data.token

  // 概览
  const overview = await hit('GET', '/overview')
  const ov = overview.body.data
  check(
    'GET /overview 字段齐全',
    [
      'todayNewUsers',
      'newUsers7d',
      'activeRooms',
      'totalUsers',
      'totalRooms',
      'settledRooms',
      'staleRooms',
      'staleDays',
      'totalClaims',
      'trend',
      'generatedAt',
      'cacheSeconds',
    ].every((key) => key in ov),
    `totalUsers=${ov.totalUsers} activeRooms=${ov.activeRooms} settledRooms=${ov.settledRooms} stale=${ov.staleRooms} claims=${ov.totalClaims}`,
  )
  check(
    'trend 是 7 天且日期为 YYYY-MM-DD',
    ov.trend.length === 7 && /^\d{4}-\d{2}-\d{2}$/.test(ov.trend[0].date),
    shape(ov.trend.slice(-2)),
  )
  const again = await hit('GET', '/overview')
  check('60 秒缓存命中（generatedAt 不变）', again.body.data.generatedAt === ov.generatedAt)

  // 用户列表
  const users = await hit('GET', '/users?page=1&pageSize=10&sort=lastSeenAt:desc')
  const ul = users.body.data
  check(
    'GET /users 分页形状 { list,total,page,pageSize }',
    Array.isArray(ul.list) && typeof ul.total === 'number' && ul.page === 1 && ul.pageSize === 10,
    `total=${ul.total} list=${ul.list.length}`,
  )
  const first = ul.list[0]
  check(
    '用户行字段与脱敏：不含 passwordHash / credentialsChangedAt',
    first &&
      [
        'openId',
        'nickName',
        'roomCount',
        'ownedRoomCount',
        'firstSeenAt',
        'lastSeenAt',
        'suspicious',
      ].every((k) => k in first) &&
      !JSON.stringify(ul).includes('passwordHash') &&
      !JSON.stringify(ul).includes('credentialsChangedAt'),
    shape(first),
  )
  check(
    'pageSize 白名单：25 → 回落 20',
    (await hit('GET', '/users?pageSize=25')).body.data.pageSize === 20,
  )
  check(
    'sort 白名单：非法列不影响查询',
    (await hit('GET', '/users?sort=passwordHash:asc')).body.code === 0,
  )
  const kw = await hit(
    'GET',
    `/users?keyword=${encodeURIComponent(first.nickName || first.openId.slice(0, 6))}`,
  )
  check(
    'keyword 过滤可用',
    kw.body.code === 0 && kw.body.data.list.length >= 1,
    `命中 ${kw.body.data.list.length}`,
  )
  const suspicious = await hit('GET', '/users?suspicious=1')
  const normal = await hit('GET', '/users?suspicious=0')
  check(
    'suspicious 三态筛选互斥',
    suspicious.body.code === 0 &&
      normal.body.code === 0 &&
      suspicious.body.data.list.every((u) => u.suspicious) &&
      normal.body.data.list.every((u) => !u.suspicious) &&
      suspicious.body.data.total + normal.body.data.total === ul.total,
    `疑似=${suspicious.body.data.total} 正常=${normal.body.data.total} 全部=${ul.total}`,
  )

  // 用户详情 + 该用户房间
  const openId = first.openId
  const detail = await hit('GET', `/users/${encodeURIComponent(openId)}`)
  const ud = detail.body.data
  check(
    'GET /users/:openId 含 stats 与 recentRooms',
    ud && ud.stats && Array.isArray(ud.recentRooms) && ud.stats.joinedRoomCount === ud.roomCount,
    `房间 ${ud?.stats?.joinedRoomCount} 房主 ${ud?.stats?.ownedRoomCount} 净额 ${ud?.stats?.totalNetCent} 截断 ${ud?.stats?.netCentTruncated}`,
  )
  const uRooms = await hit('GET', `/users/${encodeURIComponent(openId)}/rooms?page=1&pageSize=10`)
  const ur = uRooms.body.data.list[0]
  check(
    'GET /users/:openId/rooms 行形状',
    uRooms.body.code === 0 && ur && 'roomId' in ur && 'netCent' in ur && 'role' in ur,
    shape(ur),
  )
  check(
    '未结算房间净额为 null（不回落 0）',
    uRooms.body.data.list.every((row) =>
      row.status === 'archived' ? row.netCent !== undefined : row.netCent === null,
    ),
  )
  check('非法 openId → 400', (await hit('GET', '/users/%27%20OR%201%3D1--')).status === 400)
  check('不存在的用户 → 404', (await hit('GET', '/users/notARealOpenId123')).status === 404)

  // 房间列表
  const rooms = await hit('GET', '/rooms?status=all&page=1&pageSize=10&sort=createdAt:desc')
  const rl = rooms.body.data
  check('GET /rooms?status=all', rl.list.length >= 1 && rl.total >= 1, `total=${rl.total}`)
  const active = await hit('GET', '/rooms?status=active')
  const archived = await hit('GET', '/rooms?status=archived')
  check(
    'status 筛选：active + archived = all',
    active.body.data.total + archived.body.data.total === rl.total &&
      active.body.data.list.every((r) => r.status === 'active') &&
      archived.body.data.list.every((r) => r.status === 'archived'),
    `进行中=${active.body.data.total} 已结束=${archived.body.data.total}`,
  )
  const room = rl.list[0]
  check(
    '房间行含成员数/流水数/换算比例',
    room &&
      typeof room.memberCount === 'number' &&
      typeof room.claimCount === 'number' &&
      'conversionRate' in room &&
      'ownerNickName' in room,
    shape(room),
  )
  check(
    '创建时间区间过滤（北京日界）',
    (
      await hit(
        'GET',
        `/rooms?createdFrom=2000-01-01&createdTo=${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)}`,
      )
    ).body.code === 0,
  )
  check(
    '非法日期串被忽略而非报错',
    (await hit('GET', '/rooms?createdFrom=2026-13-45')).body.code === 0,
  )

  // 房间详情 + 流水
  const rd = await hit('GET', `/rooms/${room.id}`)
  const rdData = rd.body.data
  check(
    'GET /rooms/:id 含 members/settlement/potHands',
    rdData &&
      Array.isArray(rdData.members) &&
      Array.isArray(rdData.potHands) &&
      'settlement' in rdData,
    `成员 ${rdData?.members?.length} 结算 ${rdData?.settlement ? '有' : '无'} 底池 ${rdData?.potHands?.length}`,
  )
  check(
    '进行中房间 settlement=null',
    room.status === 'archived' || rdData.settlement === null,
    `status=${room.status}`,
  )
  const claims = await hit('GET', `/rooms/${room.id}/claims?page=1&pageSize=10&sort=seq:asc`)
  const cl = claims.body.data
  check(
    'GET /rooms/:id/claims 分页',
    cl.list.length >= 0 && typeof cl.total === 'number',
    `total=${cl.total}`,
  )
  check(
    '流水带 clientToken 排障字段，且底池类型有映射',
    cl.list.every((c) => typeof c.clientToken === 'string' && c.clientToken.length > 0) &&
      !JSON.stringify(cl).includes('passwordHash') &&
      cl.list.every(
        (c) =>
          ['pay', 'score', 'adjust', 'pot_in', 'pot_out'].includes(c.type) &&
          typeof c.fromNickName === 'string',
      ),
    cl.list.map((c) => `${c.seq}:${c.type}:${c.status}`).join(' ') || '（无流水）',
  )
  check(
    '不存在的房间 → 404',
    (await hit('GET', '/rooms/00000000-0000-4000-8000-000000000000')).status === 404,
  )
  check('房间 ID 注入尝试 → 400', (await hit('GET', "/rooms/1'%20OR%20'1'='1")).status === 400)

  console.log(
    `\n${failures === 0 ? '=== ✅ 后台接口冒烟全部通过 ===' : `=== ❌ ${failures} 项未通过 ===`}`,
  )
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((err) => {
  console.error('❌ 冒烟脚本异常:', err)
  process.exit(1)
})
