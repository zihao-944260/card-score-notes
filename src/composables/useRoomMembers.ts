import type { Ref } from 'vue'
import type { RoomStateRes } from '@/api/card'

export function useRoomMembers(members: Readonly<Ref<RoomStateRes['members']>>) {
  function avatarFor(openId: string): string {
    const member = members.value.find((item) => item.openId === openId)
    return member?.avatarUrl || ''
  }

  function isFakeMember(openId: string): boolean {
    return members.value.find((member) => member.openId === openId)?.role === 'fake'
  }

  return { avatarFor, isFakeMember }
}
