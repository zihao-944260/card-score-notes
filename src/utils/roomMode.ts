import { getCapabilities } from '@/api/card'

type RoomMode = 'server' | 'lan'

// 模式只在当前小程序运行期间有效，不写入 storage。
let currentMode: RoomMode | null = null
let modePromise: Promise<RoomMode> | null = null

export async function ensureRoomMode(): Promise<RoomMode> {
  if (currentMode) return currentMode
  if (modePromise) return modePromise

  modePromise = getCapabilities()
    .then((capabilities) => {
      currentMode = capabilities.serverRoomsAvailable ? 'server' : 'lan'
      return currentMode
    })
    .catch(() => {
      // 能力探测失败时按离线局域网处理，避免触发登录阻断本地功能。
      currentMode = 'lan'
      return currentMode
    })
    .finally(() => {
      modePromise = null
    })

  return modePromise
}

export function isLanOnlyMode(): boolean {
  return currentMode === 'lan'
}

export function setRoomMode(mode: RoomMode): void {
  currentMode = mode
}
