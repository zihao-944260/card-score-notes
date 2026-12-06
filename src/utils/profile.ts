export interface LocalProfile {
  nickName: string
  avatarUrl: string
}

export const DEFAULT_PROFILE: LocalProfile = {
  nickName: '阿滚',
  avatarUrl: '/static/design/avatar-a.png'
}

export const PROFILE_AVATARS = [
  '/static/design/avatar-a.png',
  '/static/design/avatar-b.png',
  '/static/design/avatar-c.png',
  '/static/design/avatar-d.png',
  '/static/design/avatar-e.png',
  '/static/design/avatar-f.png',
  '/static/design/avatar-g.png',
  '/static/design/avatar-h.png'
]

function profileKey(openId: string, field: keyof LocalProfile): string {
  return `card_profile_${openId}_${field}`
}

export function readLocalProfile(openId: string): LocalProfile {
  if (!openId) return { ...DEFAULT_PROFILE }
  return {
    nickName: uni.getStorageSync(profileKey(openId, 'nickName')) || DEFAULT_PROFILE.nickName,
    avatarUrl: uni.getStorageSync(profileKey(openId, 'avatarUrl')) || DEFAULT_PROFILE.avatarUrl
  }
}

export function saveLocalProfile(openId: string, profile: LocalProfile): void {
  if (!openId) return
  uni.setStorageSync(profileKey(openId, 'nickName'), profile.nickName)
  uni.setStorageSync(profileKey(openId, 'avatarUrl'), profile.avatarUrl)
}
