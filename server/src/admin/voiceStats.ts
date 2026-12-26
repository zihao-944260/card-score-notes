import { Router } from 'express'
import { getPrisma } from '../db/prisma'
import { adminAuthMiddleware } from './middleware'
import { adminFail, adminOk, readPage, readPageSize } from './respond'
import { beijingDateLabel, beijingDayStartUtc, beijingDateStartUtc } from './time'
import type { VoiceDay, VoiceDetail, ListResult } from './contracts'

export const voiceStatsRouter = Router()

voiceStatsRouter.get('/', adminAuthMiddleware, async (req, res) => {
  const days = Number(req.query.days ?? 7)
  if (![7, 30, 90].includes(days)) return adminFail(res, 400, 400, '统计范围无效')
  const now = Date.now()
  const label = (offset: number) => beijingDateLabel(beijingDayStartUtc(offset, now))
  const metrics = getPrisma().voiceMetric
  try {
    const start = await metrics.findUniqueOrThrow({ where: { id: 'start' } })
    const list = new Map<string, VoiceDay>()
    for (let i = 0; i < days; i++) {
      const day = label(i)
      if (day < start.day) break
      list.set(day, { day, plays: 0, local: 0, server: 0, shared: 0, xfyun: 0 })
    }
    const counts = await metrics.groupBy({
      by: ['day', 'kind'],
      where: { day: { gte: label(days - 1), lte: label(0) } },
      _count: true,
    })
    for (const { day, kind, _count } of counts) {
      const row = list.get(day)
      if (!row || kind === 'start') continue
      if (kind !== 'xfyun') row.plays += _count
      if (kind === 'local' || kind === 'server' || kind === 'shared' || kind === 'xfyun')
        row[kind] = _count
    }
    res.set('Cache-Control', 'no-store')
    adminOk(res, { start: start.day, list: Array.from(list.values()) })
  } catch (err) {
    console.error('[admin:voice-stats]', err)
    adminFail(res, 500, 500, '语音播报统计查询失败')
  }
})

const filters = new Map<string, string[]>([
  ['plays', ['fresh', 'local', 'server', 'shared']],
  ['cache', ['local', 'server']],
  ...['local', 'server', 'shared', 'xfyun', 'fresh'].map((kind): [string, string[]] => [
    kind,
    [kind],
  ]),
])

voiceStatsRouter.get('/details', adminAuthMiddleware, async (req, res) => {
  const day = String(req.query.day ?? '').trim()
  const kinds = filters.get(String(req.query.filter ?? 'plays'))
  if (!beijingDateStartUtc(day) || !kinds) return adminFail(res, 400, 400, '日期或记录类型无效')
  const page = readPage(req.query.page)
  const pageSize = readPageSize(req.query.pageSize)
  const db = getPrisma()
  const where = { day, kind: { in: kinds } }
  try {
    const [rows, total] = await db.$transaction([
      db.voiceMetric.findMany({
        where,
        orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { id: true, kind: true, recordedAt: true, content: true, roomCode: true },
      }),
      db.voiceMetric.count({ where }),
    ])
    res.set('Cache-Control', 'no-store')
    adminOk<ListResult<VoiceDetail>>(res, {
      list: rows.map((row) => ({ ...row, recordedAt: row.recordedAt?.toISOString() ?? null })),
      total,
      page,
      pageSize,
    })
  } catch {
    adminFail(res, 500, 500, '语音详情查询失败')
  }
})
