import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface RoomState {
  roomId: string
  code: string
  title: string
  round: number
  stateVersion: number
  status: 'active' | 'archived'
  ownerOpenId: string
  conversionRate: number
  conversionRateLocked: boolean
  members: Array<{
    openId: string
    nickName: string
    avatarUrl?: string
    role: 'owner' | 'member'
    seatNo: number
    lastSeenAt?: string
  }>
  balances: Array<{ openId: string; netCent: number }>
  lastClaimSeq: number
}

export interface ClaimItem {
  id: string
  roomId: string
  round: number
  seq: number
  fromOpenId: string
  toOpenId: string
  amountCent: number
  note?: string
  createdAt: string
}

export interface SettlementItem {
  settlementId: string
  roomId: string
  round: number
  balances: Array<{ openId: string; netCent: number }>
  plan: Array<{ from: string; to: string; amountCent: number }>
  matrix: Array<{ from: string; to: string; netCent: number }>
  claimCount: number
  createdAt: string
}

export interface StatsSummary {
  totalRounds: number
  winRate: number
  totalNetCent: number
  rooms: Array<{
    roomId: string
    title: string
    round: number
    myNetCent: number
    memberCount: number
  }>
}

/** 房间设置（本设备本地偏好，§8.4） */
export interface RoomSettings {
  /** 转送提醒（to==我 时语音+震动）默认开 */
  transferReminder: boolean
  /** 转送提醒-语音子项 */
  transferVoice: boolean
  /** 转送提醒-震动子项 */
  transferVibrate: boolean
  /** 结算展示换算比例；确认后锁定 */
  conversionRate: number
  conversionRateLocked: boolean
}

export const DEFAULT_SETTINGS: RoomSettings = {
  transferReminder: true,
  transferVoice: false,
  transferVibrate: true,
  conversionRate: 1,
  conversionRateLocked: false
}

export const useCardStore = defineStore('card', () => {
  const currentRoom = ref<RoomState | null>(null)
  const claims = ref<ClaimItem[]>([])
  const settlement = ref<SettlementItem | null>(null)
  const myStats = ref<StatsSummary | null>(null)
  // P0 #1：openId 冷启动从 storage 惰性恢复（与 token 同处），保证 to==我 判断在清内存场景仍成立
  const authOpenId = ref(uni.getStorageSync('card_openid') || '')
  const authToken = ref('')

  /** WS 对账用：最后已知的 stateVersion */
  const lastKnownVersion = ref(0)

  /** 未读转送计数（离线/断线错过的） */
  const unreadTransferCount = ref(0)

  /** 当前转送提醒（浮层展示，2s 后消失） */
  const activeTransferToast = ref<{ fromName: string; amountCent: number } | null>(null)

  /** 房间设置 */
  const settings = ref<RoomSettings>(loadSettings())

  function loadSettings(): RoomSettings {
    try {
      const stored = uni.getStorageSync('card_settings')
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<RoomSettings>
        return {
          transferReminder: parsed.transferReminder ?? DEFAULT_SETTINGS.transferReminder,
          transferVoice: false,
          transferVibrate: parsed.transferVibrate ?? DEFAULT_SETTINGS.transferVibrate,
          conversionRate: Number.isInteger(parsed.conversionRate) && Number(parsed.conversionRate) > 0 ? Number(parsed.conversionRate) : DEFAULT_SETTINGS.conversionRate,
          conversionRateLocked: parsed.conversionRateLocked === true
        }
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_SETTINGS }
  }

  function saveSettings(s: RoomSettings): void {
    settings.value = s
    uni.setStorageSync('card_settings', JSON.stringify(s))
  }

  function updateSettings(patch: Partial<RoomSettings>): void {
    saveSettings({ ...settings.value, ...patch })
  }

  function lockConversionRate(rate: number): void {
    if (settings.value.conversionRateLocked || !Number.isInteger(rate) || rate <= 0) return
    saveSettings({ ...settings.value, conversionRate: rate, conversionRateLocked: true })
  }

  function setToken(token: string): void {
    authToken.value = token
    uni.setStorageSync('card_token', token)
  }

  function getToken(): string {
    if (!authToken.value) {
      authToken.value = uni.getStorageSync('card_token') || ''
    }
    return authToken.value
  }

  /** 更新当前房间的 balances（WS claim.created 时调用） */
  function updateBalances(balances: Array<{ openId: string; netCent: number }>): void {
    if (currentRoom.value) {
      currentRoom.value.balances = balances
    }
  }

  /** 重置未读转送（进房时清） */
  function clearUnreadTransfers(): void {
    unreadTransferCount.value = 0
  }

  return {
    currentRoom,
    claims,
    settlement,
    myStats,
    authOpenId,
    settings,
    lastKnownVersion,
    unreadTransferCount,
    activeTransferToast,
    setToken,
    getToken,
    updateBalances,
    saveSettings,
    updateSettings,
    lockConversionRate,
    clearUnreadTransfers
  }
})
