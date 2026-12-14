import { ref } from 'vue'
import { getQrcode } from '@/api/card'
import { loadLanRoom } from '@/room/lan/storage'
import { encodeInvite } from '@/room/lan/protocol'
import { createQrImage } from '@/utils/qr'
import type { RoomSession } from './useRoomSession'

export function useRoomInvite({
  roomId,
  roomMode,
  room,
  isArchived,
}: Pick<RoomSession, 'roomId' | 'roomMode' | 'room' | 'isArchived'>) {
  const qrVisible = ref(false)
  const qrImageUrl = ref('')
  const qrLoading = ref(false)
  const qrFailed = ref(false)

  async function openQr(): Promise<void> {
    if (!roomId.value || isArchived.value) return
    if (roomMode.value === 'lan') {
      const local = loadLanRoom(roomId.value)
      if (!local) return
      const invite = encodeInvite({
        protocolVersion: 1,
        mode: 'lan',
        roomId: roomId.value,
        displayCode: local.state.displayCode,
        hostIp: local.hostIp,
        port: local.port,
        secret: local.secret,
      })
      qrVisible.value = true
      qrLoading.value = true
      qrFailed.value = false
      qrImageUrl.value = ''
      try {
        qrImageUrl.value = createQrImage(invite)
      } catch {
        qrFailed.value = true
      } finally {
        qrLoading.value = false
      }
      return
    }
    qrVisible.value = true
    qrLoading.value = true
    qrFailed.value = false
    qrImageUrl.value = ''
    try {
      const qr = await getQrcode(roomId.value)
      qrImageUrl.value = qr.imageUrl
    } catch {
      qrFailed.value = true
    } finally {
      qrLoading.value = false
    }
  }

  function onQrImageError(): void {
    qrImageUrl.value = ''
    qrFailed.value = true
  }

  function copyRoomCode(): void {
    if (!room.value?.code) return
    uni.setClipboardData({
      data: room.value.code,
      success: () => uni.showToast({ title: '房号已复制', icon: 'none' }),
    })
  }

  return { qrVisible, qrImageUrl, qrLoading, qrFailed, openQr, onQrImageError, copyRoomCode }
}
