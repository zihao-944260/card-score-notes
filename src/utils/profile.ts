export interface LocalProfile {
  nickName: string
  avatarUrl: string
}

export const DEFAULT_PROFILE: LocalProfile = {
  nickName: '穿巴黎世家的迪迦',
  avatarUrl: 'https://img.cdn1.vip/i/6b14cafb51b2b_1796524795.webp',
}

export const PROFILE_AVATARS = [
  'https://img.cdn1.vip/i/6b14cafb51b2b_1796524795.webp',
  'https://img.cdn1.vip/i/6b14cafb73526_1796524795.webp',
  'https://img.cdn1.vip/i/6b14cafc6d77c_1796524796.webp',
  'https://img.cdn1.vip/i/6b14cafcd4717_1796524796.webp',
  'https://img.cdn1.vip/i/6b14cafd2e66f_1796524797.webp',
  'https://img.cdn1.vip/i/6b14cafe47c04_1796524798.webp',
  'https://img.cdn1.vip/i/6b14cafe0dd5b_1796524798.webp',
  'https://img.cdn1.vip/i/6b14cafed2303_1796524798.webp',
]

function profileKey(openId: string, field: keyof LocalProfile): string {
  return `card_profile_${openId}_${field}`
}

export function readLocalProfile(openId: string): LocalProfile {
  if (!openId) return { ...DEFAULT_PROFILE }
  return {
    nickName: uni.getStorageSync(profileKey(openId, 'nickName')) || DEFAULT_PROFILE.nickName,
    avatarUrl: uni.getStorageSync(profileKey(openId, 'avatarUrl')) || DEFAULT_PROFILE.avatarUrl,
  }
}

export function saveLocalProfile(openId: string, profile: LocalProfile): void {
  if (!openId) return
  uni.setStorageSync(profileKey(openId, 'nickName'), profile.nickName)
  uni.setStorageSync(profileKey(openId, 'avatarUrl'), profile.avatarUrl)
}
