import { callOnce } from '@/api/http'
import type { RoomMode } from '@/room/contracts'

// 整次运行共用同一个探测结果，房间链接和扫码均不能切换模式。
let currentMode: RoomMode | null = null
let modePromise: Promise<RoomMode> | null = null

export function ensureRoomMode(): Promise<RoomMode> {
  if (!modePromise) {
    modePromise = callOnce<{ serverRoomsAvailable: boolean }>('GET', '/capabilities', undefined, {
      noAuth: true,
      silent: true,
    })
      .then((data): RoomMode => (data.serverRoomsAvailable === true ? 'server' : 'lan'))
      .catch((): RoomMode => 'lan')
      .then((mode) => {
        currentMode = mode
        return mode
      })
  }
  return modePromise
}

export function isLanOnlyMode(): boolean {
  return currentMode === 'lan'
}

export function isServerMode(): boolean {
  return currentMode === 'server'
}

export async function guardRoomEntry(roomId: string, requested?: string): Promise<RoomMode | null> {
  const mode = await ensureRoomMode()
  // 旧链接没有 mode。局域网 ID 由 createLanRoomId 生成，服务端使用 UUID。
  const origin = roomId.startsWith('lan_') ? 'lan' : 'server'
  if (mode === origin && (requested === undefined || requested === mode)) return mode
  uni.switchTab({
    url: '/pages/home/index',
    complete: () => uni.showToast({ title: '当前模式无法打开该房间', icon: 'none' }),
  })
  return null
}
