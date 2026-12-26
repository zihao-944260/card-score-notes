import { beijingDateLabel } from '../admin/time'
import { getPrisma } from '../db/prisma'

function snapshot(content: string, roomCode?: string) {
  const recordedAt = new Date()
  return { recordedAt, day: beijingDateLabel(recordedAt), content, roomCode }
}

export function recordXfyunCall(content: string, roomCode?: string) {
  // 统计写入失败不能阻塞音频返回。
  void getPrisma()
    .voiceMetric.create({
      data: { ...snapshot(content, roomCode), kind: 'xfyun' },
    })
    .catch(() => console.warn('[voice] 讯飞调用统计写入失败'))
}

export async function recordPlayback(
  claimId: string,
  kind: unknown,
  content: string,
  roomCode: string,
) {
  if (kind !== 'local' && kind !== 'server' && kind !== 'fresh' && kind !== 'shared') return false
  await getPrisma().voiceMetric.createMany({
    data: [{ id: 'play:' + claimId, ...snapshot(content, roomCode), kind }],
    skipDuplicates: true,
  })
  return true
}
