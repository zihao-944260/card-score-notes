import { ref } from 'vue'
import { joinRoom, createRoom } from '@/api/card'
import { ensureAuth } from '@/composables/useAuth'
import { useCardStore } from '@/stores/card'
import type { RoomMode } from '@/room/contracts'
import type { ActiveRooms, HomeRoom } from './useActiveRooms'
import type { useJoinModal } from './useJoinModal'
import { useRoomScan } from './useRoomScan'
import { createLanHost, inviteText } from '@/room/lan/host'
import { discoverLanRoom, joinLanRoomWithProfile } from '@/room/lan/client'

function goRoom(roomId: string, mode: RoomMode = 'server'): void {
  uni.navigateTo({ url: `/pages/room/index?roomId=${encodeURIComponent(roomId)}&mode=${mode}` })
}

function openRoomCard(room: HomeRoom): void {
  const url =
    room.status === 'active'
      ? `/pages/room/index?roomId=${room.roomId}&mode=${room.mode || 'server'}`
      : `/pages/stats/detail/index?roomId=${room.roomId}&mode=${room.mode || 'server'}`
  uni.navigateTo({ url })
}

export function useRoomEntry(
  rooms: ActiveRooms,
  modal: Pick<ReturnType<typeof useJoinModal>, 'codeInput' | 'closeJoinModal'>,
) {
  const {
    roomsLoaded,
    findHostedRoom,
    refreshLanRooms,
    serverRoomsAvailable,
    activeRooms,
    loadMyRooms,
  } = rooms
  const { codeInput, closeJoinModal } = modal
  const card = useCardStore()
  const busy = ref(false)
  const onScan = useRoomScan(rooms, goRoom)

  async function onCreateRoom(): Promise<void> {
    if (busy.value) return
    busy.value = true
    try {
      if (serverRoomsAvailable.value === null) await loadMyRooms()
      if (serverRoomsAvailable.value) {
        if (!(await ensureAuth())) return
        if (!roomsLoaded.value) await loadMyRooms()
        const ownedActiveRoom = activeRooms.value.find(
          (room) => room.mode !== 'lan' && room.ownerOpenId === card.authOpenId,
        )
        if (ownedActiveRoom) return goRoom(ownedActiveRoom.roomId)
        const res = await createRoom({ memberLimit: 8 })
        card.newRoomSettingsId = res.roomId
        return goRoom(res.roomId)
      }
      refreshLanRooms()
      const ownedActiveLanRoom = findHostedRoom()
      if (ownedActiveLanRoom) return goRoom(ownedActiveLanRoom.state.roomId, 'lan')
      const host = await createLanHost()
      refreshLanRooms()
      uni.setClipboardData({
        data: inviteText(host),
        success: () =>
          uni.showToast({
            title: `局域网房间 ${host.state.displayCode} 已创建，邀请串已复制`,
            icon: 'none',
            duration: 2500,
          }),
      })
      card.newRoomSettingsId = host.state.roomId
      goRoom(host.state.roomId, 'lan')
    } catch (error) {
      uni.showToast({
        title: error instanceof Error ? error.message : '局域网初始化失败，请确认真机与 Wi-Fi',
        icon: 'none',
      })
    } finally {
      busy.value = false
    }
  }

  async function onJoinByCode(): Promise<void> {
    const code = codeInput.value.trim()
    if (code.length !== 4) {
      uni.showToast({ title: '请输入 4 位房号', icon: 'none' })
      return
    }
    if (busy.value) return
    if (serverRoomsAvailable.value === null) await loadMyRooms()
    if (!serverRoomsAvailable.value) {
      const local = findHostedRoom((room) => room.state.displayCode === code)
      if (local) {
        closeJoinModal()
        return goRoom(local.state.roomId, 'lan')
      }
      busy.value = true
      try {
        const invite = await discoverLanRoom(code)
        const joined = await joinLanRoomWithProfile(invite)
        refreshLanRooms()
        closeJoinModal()
        await goRoom(joined.state.roomId, 'lan')
      } catch (error) {
        uni.showToast({
          title: error instanceof Error ? error.message : '当前没有可连接的局域网房间',
          icon: 'none',
        })
      } finally {
        busy.value = false
      }
      return
    }
    if (!(await ensureAuth())) return
    busy.value = true
    try {
      const res = await joinRoom({ code })
      closeJoinModal()
      await goRoom(res.roomId)
    } catch {
      // 房号不存在等 → toast 已处理
    } finally {
      busy.value = false
    }
  }

  async function handleShareEntry(query?: Record<string, string | undefined>): Promise<void> {
    // 分享卡片进入：invCode
    const inv = query?.invCode
    if (inv) {
      await loadMyRooms()
      if (!serverRoomsAvailable.value) {
        uni.showToast({ title: '当前服务端不可用，请使用局域网邀请', icon: 'none' })
        return
      }
      try {
        const room = await joinRoom({ invCode: inv })
        goRoom(room.roomId)
      } catch {
        // toast 已处理
      }
    }
  }

  return { busy, onCreateRoom, onJoinByCode, onScan, handleShareEntry, openRoomCard }
}
