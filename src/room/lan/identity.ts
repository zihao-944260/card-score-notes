const STORAGE_KEY = 'card_lan_identity_v1'

function randomId(prefix: string): string {
  const cryptoApi = typeof crypto !== 'undefined' ? crypto : undefined
  if (cryptoApi?.getRandomValues) {
    const bytes = new Uint8Array(16)
    cryptoApi.getRandomValues(bytes)
    return `${prefix}_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

export interface LanIdentity {
  memberId: string
  createdAt: string
}

export function getLanIdentity(): LanIdentity {
  const stored = uni.getStorageSync(STORAGE_KEY)
  if (stored?.memberId) return stored as LanIdentity
  const identity = { memberId: randomId('m'), createdAt: new Date().toISOString() }
  uni.setStorageSync(STORAGE_KEY, identity)
  return identity
}

export function createLanSecret(): string {
  return randomId('room')
}

export function createLanRoomId(): string {
  return randomId('lan')
}

export function createDisplayCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000))
}
