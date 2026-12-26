export interface LocalProfile {
  nickName: string
  avatarUrl: string
}

export const DEFAULT_PROFILE: LocalProfile = {
  nickName: ['赌神', '牌王', '牌皇', '高手', '大师', '宗师', '传奇', '神话', '巨星'][
    Math.floor(Math.random() * 9)
  ],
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
  let nickName = uni.getStorageSync(profileKey(openId, 'nickName'))
  let avatarUrl = uni.getStorageSync(profileKey(openId, 'avatarUrl'))
  if (!nickName || !avatarUrl) {
    nickName = nickName || DEFAULT_PROFILE.nickName
    avatarUrl = avatarUrl || DEFAULT_PROFILE.avatarUrl
    saveLocalProfile(openId, { nickName, avatarUrl })
  }
  return { nickName, avatarUrl }
}

export function saveLocalProfile(openId: string, profile: LocalProfile): void {
  if (!openId) return
  uni.setStorageSync(profileKey(openId, 'nickName'), profile.nickName)
  uni.setStorageSync(profileKey(openId, 'avatarUrl'), profile.avatarUrl)
}

// 局域网按本机成员 ID 独立保存，首次生成后跨房间复用。
export function readLanProfile(memberId: string): LocalProfile {
  const nickName = uni.getStorageSync(profileKey(memberId, 'nickName'))
  const avatarUrl = uni.getStorageSync(profileKey(memberId, 'avatarUrl'))
  if (nickName && avatarUrl) return { nickName, avatarUrl }
  const profile = {
    nickName: nickName || `牌友${Math.floor(10 + Math.random() * 90)}`,
    avatarUrl: avatarUrl || PROFILE_AVATARS[Math.floor(Math.random() * PROFILE_AVATARS.length)],
  }
  saveLocalProfile(memberId, profile)
  return profile
}
