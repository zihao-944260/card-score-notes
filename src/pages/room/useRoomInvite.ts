import { ref } from 'vue'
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

  // 两种模式都本地生成标准二维码：局域网编码完整邀请，服务器编码 4 位房号。
  // 带一次性随机号，刷新时得到一张不同的二维码；扫码端按固定字段解析，忽略该字段。
  function qrValue(): string | null {
    const nonce = Math.random().toString(36).slice(2, 10)
    if (roomMode.value === 'lan') {
      const local = loadLanRoom(roomId.value)
      if (!local) return null
      return encodeInvite({
        protocolVersion: 1,
        mode: 'lan',
        roomId: roomId.value,
        displayCode: local.state.displayCode,
        hostIp: local.hostIp,
        port: local.port,
        secret: local.secret,
        nonce,
      })
    }
    const code = room.value?.code
    return code ? `code=${code}&nonce=${nonce}` : null
  }

  function generateQr(value: string): void {
    qrLoading.value = true
    qrFailed.value = false
    qrImageUrl.value = ''
    try {
      qrImageUrl.value = createQrImage(value)
    } catch {
      qrFailed.value = true
    } finally {
      qrLoading.value = false
    }
  }

  function openQr(): void {
    if (!roomId.value || isArchived.value) return
    const value = qrValue()
    if (!value) return
    qrVisible.value = true
    generateQr(value)
  }

  // 刷新二维码：删除当前二维码，重新生成一张。
  function refreshQr(): void {
    if (!roomId.value || isArchived.value) return
    const value = qrValue()
    if (!value) {
      qrImageUrl.value = ''
      qrFailed.value = true
      return
    }
    generateQr(value)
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

  return {
    qrVisible,
    qrImageUrl,
    qrLoading,
    qrFailed,
    openQr,
    refreshQr,
    onQrImageError,
    copyRoomCode,
  }
}
