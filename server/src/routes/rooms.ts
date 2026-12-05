/**
 * 房间路由（§6.2）
 * POST /rooms — 建房间
 * POST /rooms/join — 进房
 * GET  /rooms/:id/state — 房间全量态
 */
import { Router } from 'express'
import { authMiddleware, getOpenId } from '../auth/middleware'
import { getPrisma } from '../db/prisma'
import { broadcastToRoom } from '../ws/roomChannel'
import { generateRoomTitle } from '../utils/roomTitle'

export const roomRouter = Router()

// 生成 4 位房号（§5 code VARCHAR(4) unique）
function generateRoomCode(): string {
  const chars = '0123456789'
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * 10)]
  }
  return code
}

// 开发/联调期：为新房间自动塞入第二成员 B（昵称 B），便于手动测试；生产环境不生效
function seedDevMembers(): boolean {
  return process.env.NODE_ENV !== 'production'
}

// POST /rooms — 建房间
roomRouter.post('/', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const body = req.body || {}
  const prisma = getPrisma()

  // 房号唯一索引冲突重试（§15 碰撞概率低）
  let code = generateRoomCode()
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await prisma.cardRoom.findUnique({ where: { code } })
    if (!existing) break
    code = generateRoomCode()
  }

  try {
    const room = await prisma.cardRoom.create({
      data: {
        code,
        ownerOpenId: openId,
        title: generateRoomTitle(),
        unitCent: body.unitCent ?? 0,
        memberLimit: Math.min(Number(body.memberLimit ?? 8), 8)
      }
    })

    // 房主自动成为成员（昵称默认 A）
    await prisma.cardMember.create({
      data: {
        roomId: room.id,
        openId,
        role: 'owner',
        seatNo: 1,
        nickName: body.nickName || 'A',
        avatarUrl: body.avatarUrl || null
      }
    })

    // 开发期保留一个 mock 成员方便界面联调，同时给真实扫码/输房号预留座位。
    if (seedDevMembers()) {
      const mockSeats = ['B']
      const extraMembers = mockSeats.map((nickName, index) => ({
        openId: `mock_${nickName}`,
        seatNo: index + 2,
        nickName,
        avatarUrl: `/static/design/avatar-${['b', 'c', 'd', 'a'][index % 4]}.png`
      }))
      for (const m of extraMembers) {
        await prisma.cardMember.create({
          data: {
            roomId: room.id,
            openId: m.openId,
            role: 'member',
            seatNo: m.seatNo,
            nickName: m.nickName,
            avatarUrl: m.avatarUrl
          }
        })
      }
    }

    res.json({
      code: 0,
      data: {
        roomId: room.id,
        code: room.code,
        title: room.title,
        ownerOpenId: openId
      },
      serverTime: Date.now()
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '创建房间失败', serverTime: Date.now() })
  }
})

// POST /rooms/join — 进房（§8.1 三入口）
roomRouter.post('/join', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { code, roomId, invCode } = req.body || {}
  const prisma = getPrisma()

  try {
    let room = null
    if (code) {
      room = await prisma.cardRoom.findUnique({ where: { code } })
    } else if (roomId) {
      room = await prisma.cardRoom.findUnique({ where: { id: roomId } })
    } else if (invCode) {
      // invCode 为分享卡片带的房号
      room = await prisma.cardRoom.findUnique({ where: { code: invCode } })
    }

    if (!room) {
      res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }

    if (room.status === 'archived') {
      res.status(400).json({ code: 6008, data: null, message: '房间已归档', serverTime: Date.now() })
      return
    }

    // 检查满员
    const memberCount = await prisma.cardMember.count({ where: { roomId: room.id } })
    if (memberCount >= room.memberLimit) {
      res.status(400).json({ code: 6002, data: null, message: '房间已满员', serverTime: Date.now() })
      return
    }

    // 幂等：(roomId, openId) 成员
    let member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId: room.id, openId } }
    })

    if (!member) {
      const seatNo = memberCount + 1
      member = await prisma.cardMember.create({
        data: {
          roomId: room.id,
          openId,
          role: 'member',
          seatNo,
          nickName: typeof req.body?.nickName === 'string' ? req.body.nickName : '',
          avatarUrl: typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl : null
        }
      })
      // stateVersion+1
      await prisma.cardRoom.update({
        where: { id: room.id },
        data: { stateVersion: { increment: 1 } }
      })
      // P1 #3：新成员进房广播，其他在线成员据此重拉 state（§6.3）
      broadcastToRoom(room.id, 'member.joined', {
        openId,
        seatNo,
        stateVersion: (await prisma.cardRoom.findUnique({ where: { id: room.id } }))?.stateVersion
      })
    }

    res.json({
      code: 0,
      data: { roomId: room.id, seatNo: member.seatNo },
      serverTime: Date.now()
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '进房失败', serverTime: Date.now() })
  }
})

// GET /rooms/:id/state — 房间全量态
roomRouter.get('/:id/state', authMiddleware, async (req, res) => {
  const openId = getOpenId(req)
  const { id } = req.params
  const sinceVersion = req.query.sinceVersion ? parseInt(req.query.sinceVersion as string, 10) : 0
  const prisma = getPrisma()

  try {
    const room = await prisma.cardRoom.findUnique({ where: { id } })
    if (!room) {
      res.status(404).json({ code: 6001, data: null, message: '房间不存在', serverTime: Date.now() })
      return
    }

    // 成员校验
    const member = await prisma.cardMember.findUnique({
      where: { roomId_openId: { roomId: room.id, openId } }
    })
    if (!member) {
      res.status(403).json({ code: 6003, data: null, message: '非本房间成员', serverTime: Date.now() })
      return
    }

    // sinceVersion 短路
    if (sinceVersion > 0 && sinceVersion === room.stateVersion) {
      res.json({
        code: 0,
        data: { changed: false, stateVersion: room.stateVersion },
        serverTime: Date.now()
      })
      return
    }

    const members = await prisma.cardMember.findMany({ where: { roomId: room.id } })
    const claims = await prisma.cardClaim.findMany({
      where: { roomId: room.id, round: room.round, status: 'active' }
    })

    // 计算净额
    const { computeBalances } = await import('../ledger/cardLedger')
    const claimsAsLedger: import('../ledger/cardLedger').Claim[] = claims.map((c) => ({
      fromOpenId: c.fromOpenId,
      toOpenId: c.toOpenId,
      amountCent: c.amountCent,
      status: c.status as 'active' | 'reversed'
    }))
    const balances = computeBalances(claimsAsLedger)

    res.json({
      code: 0,
      data: {
        changed: true,
        roomId: room.id,
        code: room.code,
        title: room.title,
        round: room.round,
        stateVersion: room.stateVersion,
        status: room.status,
        ownerOpenId: room.ownerOpenId,
        members: members.map((m) => ({
          openId: m.openId,
          nickName: m.nickName,
          avatarUrl: m.avatarUrl,
          role: m.role,
          seatNo: m.seatNo
        })),
        balances,
        lastClaimSeq: claims.length > 0 ? claims[claims.length - 1].seq : 0
      },
      serverTime: Date.now()
    })
  } catch (err) {
    res.status(500).json({ code: 500, data: null, message: '获取房间状态失败', serverTime: Date.now() })
  }
})
