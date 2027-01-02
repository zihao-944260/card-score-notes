// 单独保存到本机，绝不放入会被房主同步的 LanRoomState。
function key(memberId: string, roomId: string, settlementId: string) {
  return 'card_private_note_v1:' + JSON.stringify([memberId, roomId, settlementId])
}
export function localNote(memberId: string, roomId: string, settlementId: string): string {
  const note = uni.getStorageSync(key(memberId, roomId, settlementId))
  return typeof note === 'string' ? note : ''
}
export function saveLocalNote(
  memberId: string,
  roomId: string,
  settlementId: string,
  note: string,
) {
  const id = key(memberId, roomId, settlementId)
  if (note) uni.setStorageSync(id, note)
  else uni.removeStorageSync(id)
}
