export type LanLogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LanDebugEntry {
  id: number
  at: string
  level: LanLogLevel
  event: string
  detail?: string
}

const STORAGE_KEY = 'card_lan_debug_logs_v1'
const ENABLED_KEY = 'card_lan_debug_enabled_v1'
const MAX_ENTRIES = 200
let nextId = 1
const listeners = new Set<() => void>()

function enabled(): boolean {
  try {
    const version =
      typeof wx === 'undefined' ? undefined : wx.getAccountInfoSync().miniProgram.envVersion
    const debugRuntime = version ? version !== 'release' : process.env.NODE_ENV !== 'production'
    return debugRuntime && isLanLoggingEnabled()
  } catch {
    return process.env.NODE_ENV !== 'production' && isLanLoggingEnabled()
  }
}

export function isLanLoggingEnabled(): boolean {
  return uni.getStorageSync(ENABLED_KEY) === true
}

export function setLanLoggingEnabled(value: boolean): void {
  uni.setStorageSync(ENABLED_KEY, value)
  listeners.forEach((listener) => listener())
}

function safeDetail(detail: unknown): string | undefined {
  if (detail === undefined) return undefined
  if (typeof detail === 'string') return detail.slice(0, 500)
  try {
    return JSON.stringify(detail).slice(0, 500)
  } catch {
    return String(detail).slice(0, 500)
  }
}

export function readLanDebugLogs(): LanDebugEntry[] {
  if (!enabled()) return []
  return (uni.getStorageSync(STORAGE_KEY) || []) as LanDebugEntry[]
}

export function writeLanLog(level: LanLogLevel, event: string, detail?: unknown): void {
  if (!enabled()) return
  const entries = readLanDebugLogs()
  entries.push({
    id: nextId++,
    at: new Date().toISOString(),
    level,
    event,
    detail: safeDetail(detail),
  })
  uni.setStorageSync(STORAGE_KEY, entries.slice(-MAX_ENTRIES))
  listeners.forEach((listener) => listener())
}

export function clearLanDebugLogs(): void {
  if (!enabled()) return
  uni.removeStorageSync(STORAGE_KEY)
  listeners.forEach((listener) => listener())
}

export function subscribeLanDebugLogs(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
