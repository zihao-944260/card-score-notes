import { computed, ref } from 'vue'
import { getMyActiveRooms, type MyRoomItem } from '@/api/card'
import { ensureAuth } from '@/composables/useAuth'
import type { RoomMode } from '@/room/contracts'
import { listLanRooms, type LanRoomRecord } from '@/room/lan/storage'
import { localMemberId, localRoomItem } from '@/room/lan/localData'
import { ensureRoomMode } from '@/utils/roomMode'

export type HomeRoom = MyRoomItem & { mode?: RoomMode }

export function useActiveRooms() {
  const roomsLoaded = ref(false)
  const refreshing = ref(false)
  let roomsLoadPromise: Promise<void> | null = null
  const myRooms = ref<HomeRoom[]>([])
  const lanRooms = ref<LanRoomRecord[]>([])
  const serverRoomsAvailable = ref<boolean | null>(null)
  const activeRooms = computed(() => myRooms.value.filter((r) => r.status === 'active'))
  const displayRooms = computed<HomeRoom[]>(() => {
    if (serverRoomsAvailable.value === null) return []
    if (serverRoomsAvailable.value) return activeRooms.value
    return lanRooms.value
      .filter((room) => room.state.status === 'active')
      .map((room) => ({ ...localRoomItem(room), mode: 'lan' as const }))
  })
  const activeRoomCount = computed(() => displayRooms.value.length)

  function refreshLanRooms(): void {
    lanRooms.value = listLanRooms()
  }

  function findHostedRoom(matches?: (record: LanRoomRecord) => boolean) {
    return lanRooms.value.find(
      (record) =>
        (!matches || matches(record)) &&
        record.state.status === 'active' &&
        record.state.ownerMemberId === localMemberId(),
    )
  }

  async function loadMyRooms(): Promise<void> {
    if (roomsLoadPromise) return roomsLoadPromise
    const task = fetchMyRooms()
    roomsLoadPromise = task
    try {
      await task
    } finally {
      if (roomsLoadPromise === task) roomsLoadPromise = null
    }
  }

  async function fetchMyRooms(): Promise<void> {
    const mode = await ensureRoomMode()
    serverRoomsAvailable.value = mode === 'server'
    if (mode === 'lan') {
      refreshLanRooms()
      roomsLoaded.value = true
      return
    }
    if (!(await ensureAuth())) return
    try {
      myRooms.value = (await getMyActiveRooms()).items
      roomsLoaded.value = true
    } catch {
      // ignore
    }
  }

  async function refreshRooms(): Promise<void> {
    if (refreshing.value) return
    refreshing.value = true
    try {
      if (roomsLoadPromise) await roomsLoadPromise
      await loadMyRooms()
    } finally {
      refreshing.value = false
    }
  }

  return {
    roomsLoaded,
    refreshing,
    findHostedRoom,
    refreshLanRooms,
    serverRoomsAvailable,
    activeRooms,
    displayRooms,
    activeRoomCount,
    loadMyRooms,
    refreshRooms,
  }
}

export type ActiveRooms = ReturnType<typeof useActiveRooms>
