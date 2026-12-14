import { joinRoom } from '@/api/card'
import { ensureAuth } from '@/composables/useAuth'
import type { RoomMode } from '@/room/contracts'
import { decodeScene, sceneRoomCode } from '@/room/scene'
import type { ActiveRooms } from './useActiveRooms'
import { decodeInvite } from '@/room/lan/protocol'
import { joinLanRoomWithProfile } from '@/room/lan/client'
import { ensureRoomMode } from '@/utils/roomMode'

export function useRoomScan(
  { findHostedRoom, refreshLanRooms }: Pick<ActiveRooms, 'findHostedRoom' | 'refreshLanRooms'>,
  goRoom: (roomId: string, mode?: RoomMode) => void,
) {
  return async function onScan(): Promise<void> {
    uni.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode', 'barCode'],
      success: async (res) => {
        try {
          const raw = (res.result || '').trim()
          const mode = await ensureRoomMode()
          if (mode === 'lan') {
            const lanInvite = decodeInvite(raw)
            if (!lanInvite?.roomId?.startsWith('lan_')) {
              uni.showToast({ title: '请扫描局域网房间二维码', icon: 'none' })
              return
            }
            const local = findHostedRoom(
              (room) => room.state.roomId === lanInvite.roomId && room.secret === lanInvite.secret,
            )
            if (local) return goRoom(local.state.roomId, 'lan')
            try {
              const joined = await joinLanRoomWithProfile(lanInvite)
              refreshLanRooms()
              goRoom(joined.state.roomId, 'lan')
            } catch (error) {
              uni.showToast({
                title: error instanceof Error ? error.message : '局域网入房失败，请确认同一 Wi-Fi',
                icon: 'none',
              })
            }
            return
          }
          if (
            raw.startsWith('card-score-lan:') ||
            /(?:^|[?&])(mode=lan(?:&|$)|roomId=lan_)/.test(raw)
          ) {
            uni.showToast({ title: '请扫描服务器房间二维码', icon: 'none' })
            return
          }
          // 兼容小程序码 scene 房号，以及旧版 roomId 二维码。
          const sceneMatch = raw.match(/[?&]scene=([^&]+)/)
          const scene = decodeScene(sceneMatch?.[1] || raw.trim())
          const code = sceneRoomCode(scene)
          const roomIdMatch = raw.match(/(?:^|[?&])roomId=([A-Za-z0-9-]+)(?:&|$)/)
          if (!code && !roomIdMatch) {
            uni.showToast({ title: '未识别到有效房号', icon: 'none' })
            return
          }
          if (!(await ensureAuth())) return
          const r = await joinRoom(code ? { code } : { roomId: roomIdMatch![1] })
          await goRoom(r.roomId)
        } catch {
          // toast 已处理
        }
      },
    })
  }
}
