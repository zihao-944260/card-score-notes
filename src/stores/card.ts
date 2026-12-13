import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createSettlementIntroGate } from '@/utils/settlementIntro'
import { usesLocalApi } from '@/utils/runtimeEnvironment'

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
  potEnabled: boolean
  potStakeCent: number
  currentPot: import('@/api/card').PotHand | null
  lastPot: import('@/api/card').PotHand | null
  members: Array<{
    openId: string
    nickName: string
    avatarUrl?: string
    role: 'owner' | 'member' | 'fake'
    seatNo: number
    lastSeenAt?: string
  }>
  balances: Array<{ openId: string; netCent: number }>
  lastClaimSeq: number
  claims?: {
    items: Array<{
      id: string
      type: string
      potHandId?: string | null
      seq: number
      fromOpenId: string
      toOpenId: string
      amountCent: number
      note?: string | null
      status: string
      createdAt: string
    }>
    total: number
  }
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
  conversionRateLocked: false,
}

export const useCardStore = defineStore('card', () => {
  const currentRoom = ref<RoomState | null>(null)
  // 仅用于建房成功后的首次进入，不写入本地存储或分享链接。
  const newRoomSettingsId = ref('')
  const settlement = ref<SettlementItem | null>(null)
  // Session-only grants: revisiting a history URL or reopening the app must not replay.
  const settlementIntroGate = createSettlementIntroGate()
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
          conversionRate:
            Number.isInteger(parsed.conversionRate) && Number(parsed.conversionRate) > 0
              ? Number(parsed.conversionRate)
              : DEFAULT_SETTINGS.conversionRate,
          conversionRateLocked: parsed.conversionRateLocked === true,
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

  function setToken(token: string): void {
    if (!token) {
      clearAuth()
      return
    }
    authToken.value = token
    uni.setStorageSync('card_token', token)
    uni.setStorageSync('card_api_target', usesLocalApi() ? 'local' : 'online')
  }

  function getToken(): string {
    const expectedTarget = usesLocalApi() ? 'local' : 'online'
    if (uni.getStorageSync('card_api_target') !== expectedTarget) {
      clearAuth()
      return ''
    }
    if (!authToken.value) {
      authToken.value = uni.getStorageSync('card_token') || ''
    }
    return authToken.value
  }

  function clearAuth(): void {
    authToken.value = ''
    authOpenId.value = ''
    currentRoom.value = null
    settlement.value = null
    lastKnownVersion.value = 0
    uni.removeStorageSync('card_token')
    uni.removeStorageSync('card_openid')
    uni.removeStorageSync('card_api_target')
  }

  /** 重置未读转送（进房时清） */
  function clearUnreadTransfers(): void {
    unreadTransferCount.value = 0
  }

  function prepareSettlementIntro(roomId: string, settlementId: string): boolean {
    return settlementIntroGate.prepare({ roomId, settlementId, openId: authOpenId.value })
  }

  function consumeSettlementIntro(roomId: string, settlementId: string): boolean {
    return settlementIntroGate.consume({ roomId, settlementId, openId: authOpenId.value })
  }

  return {
    currentRoom,
    newRoomSettingsId,
    settlement,
    prepareSettlementIntro,
    consumeSettlementIntro,
    authOpenId,
    settings,
    lastKnownVersion,
    unreadTransferCount,
    activeTransferToast,
    setToken,
    getToken,
    saveSettings,
    updateSettings,
    clearUnreadTransfers,
  }
})
