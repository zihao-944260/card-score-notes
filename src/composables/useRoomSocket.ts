/**
 * 房间 WebSocket 生命周期封装（§8.3）
 *
 * 进房间连 /ws?token=JWT&roomId=xxx
 * 收 room.state / claim.created / member.* / round.settled
 * 心跳 ping（25s），断线指数退避重连 + sinceVersion 对账
 * onHide/onUnload 断开 + 清心跳
 *
 * 驱动 stores/card.ts 的 currentRoom / balances / activeTransferToast
 */
import { isRef, onUnmounted, ref, type Ref } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { useCardStore } from '@/stores/card'
import { getRoomState } from '@/api/card'
import { logger } from '@/utils/logger'

/** 心跳间隔 25s（§6.3） */
const HEARTBEAT_MS = 25_000
/** 重连基础延迟 1s，最大 30s（指数退避） */
const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 30_000

export interface UseRoomSocketOptions {
  /** 是否自动启动（默认 true，传 false 可手动控制） */
  autoConnect?: boolean
}

export function useRoomSocket(roomId: string | Ref<string>, options: UseRoomSocketOptions = {}) {
  const card = useCardStore()
  const connected = ref(false)
  const reconnecting = ref(false)

  /** 允许 roomId 延迟注入（房间页 onLoad 后才拿到） */
  const roomIdRef: Ref<string> = isRef(roomId) ? roomId : ref(roomId)
  const rid = (): string => roomIdRef.value

  let socketTask: UniApp.SocketTask | null = null
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempts = 0
  let disposed = false

  /** 服务端事件类型 */
  interface WsEvent {
    event: string
    payload: Record<string, unknown>
    serverTime?: number
  }

  /** 连接 WS */
  function connect(): void {
    if (disposed) return
    const room = rid()
    if (!room) {
      logger.warn('useRoomSocket', 'roomId 为空，跳过连接')
      return
    }
    if (socketTask) {
      closeSocket()
    }

    const token = card.getToken()
    if (!token) {
      logger.warn('useRoomSocket', '无 token，跳过 WS 连接')
      return
    }

    // 开发期用 http/localhost，生产用 wss/域名
    const wsBase = getWsBase()
    const url = `${wsBase}/ws?token=${encodeURIComponent(token)}&roomId=${encodeURIComponent(room)}`

    logger.debug('useRoomSocket', `连接 ${url}`)

    socketTask = uni.connectSocket({
      url,
      complete: () => {
        // complete 在连接成功或失败时都会触发
      }
    })

    socketTask.onOpen(() => {
      logger.info('useRoomSocket', '连接成功')
      connected.value = true
      reconnecting.value = false
      reconnectAttempts = 0
      startHeartbeat()
      // 清屏亮（进房间时如果开了常亮）
      if (card.settings.keepScreenOn) {
        uni.setKeepScreenOn({ keepScreenOn: true })
      }
    })

    socketTask.onMessage((res) => {
      try {
        const msg = JSON.parse(res.data as string) as WsEvent
        handleEvent(msg)
      } catch {
        logger.warn('useRoomSocket', 'WS 消息解析失败')
      }
    })

    socketTask.onClose((res) => {
      logger.info('useRoomSocket', `连接关闭 code=${res.code}`)
      connected.value = false
      clearHeartbeat()
      scheduleReconnect()
    })

    socketTask.onError((err) => {
      logger.error('useRoomSocket', 'WS 错误', err.errMsg)
      connected.value = false
    })
  }

  /** 处理服务端事件 */
  function handleEvent(msg: WsEvent): void {
    switch (msg.event) {
      case 'room.state':
        handleRoomState(msg.payload)
        break
      case 'claim.created':
        handleClaimCreated(msg.payload)
        break
      case 'member.joined':
      case 'member.left':
        handleMemberChange(msg.payload)
        break
      case 'round.settled':
        handleRoundSettled(msg.payload)
        break
      case 'pong':
        // 心跳应答，不做事
        break
      default:
        logger.debug('useRoomSocket', `未知事件: ${msg.event}`)
    }
  }

  /** 首推全量态（§6.3 room.state） */
  function handleRoomState(payload: Record<string, unknown>): void {
    const state = payload as unknown as import('@/stores/card').RoomState
    card.currentRoom = state
    card.lastKnownVersion = state.stateVersion

    // 离线/断线错过补提示（§8.4）：检查是否有未读的转送
    checkUnreadTransfers()
  }

  /** 流水创建（§6.3 claim.created → 驱动语音播报与净额榜） */
  function handleClaimCreated(payload: Record<string, unknown>): void {
    const { from, to, amountCent, stateVersion } = payload as {
      from: string
      to: string
      amountCent: number
      stateVersion: number
    }

    // 更新 stateVersion
    if (stateVersion) {
      card.lastKnownVersion = stateVersion
    }

    // 拉最新余额刷新（简化：直接重拉 state，避免本地算净额）
    // 实际上 WS 不推全量 balances，客户端应调 REST 刷新或用 sinceVersion 对账
    // 这里简化处理：更新 lastKnownVersion，然后拉一次 state
    syncState()

    // 转送提醒：to == 我（§8.4）
    if (to === card.authOpenId || isMyOpenId(to)) {
      card.unreadTransferCount++
      if (card.settings.transferReminder) {
        card.activeTransferToast = {
          fromName: from,
          amountCent
        }
        // 2s 后清
        setTimeout(() => {
          card.activeTransferToast = null
        }, 2_000)

        // 震动
        if (card.settings.transferVibrate) {
          uni.vibrateShort({ type: 'short' })
        }
        // 语音（v1 音效占位，spike 结论）
        if (card.settings.transferVoice) {
          playTransferSound()
        }
      }
    }

    // 全桌核对语音（§8.4 每笔都播）
    if (card.settings.tableVerifyVoice) {
      playTableVerifySound()
    }
  }

  /** 成员变动（重拉 state） */
  function handleMemberChange(_payload: Record<string, unknown>): void {
    syncState()
  }

  /** 结算事件 */
  function handleRoundSettled(payload: Record<string, unknown>): void {
    const { balances, plan, matrix, round } = payload as {
      balances: Array<{ openId: string; netCent: number }>
      plan: Array<{ from: string; to: string; amountCent: number }>
      matrix: Array<{ from: string; to: string; netCent: number }>
      round: number
    }
    // 更新当前房间
    if (card.currentRoom) {
      card.currentRoom.balances = balances
      card.currentRoom.round = round
    }
    // 存结算快照
    card.settlement = {
      settlementId: String(payload['settlementId'] || ''),
      roomId: rid(),
      round,
      balances,
      plan,
      matrix,
      claimCount: 0,
      createdAt: new Date().toISOString()
    }
  }

  /** REST 对账（断线重连后 / sinceVersion 变化时） */
  async function syncState(): Promise<void> {
    const room = rid()
    if (!room) return
    try {
      const state = await getRoomState(room, card.lastKnownVersion || undefined)
      if ('changed' in state && !state.changed) return // 短路

      const roomState = state as unknown as import('@/stores/card').RoomState
      card.currentRoom = roomState
      card.lastKnownVersion = roomState.stateVersion
    } catch (err) {
      logger.warn('useRoomSocket', 'syncState 失败', err)
    }
  }

  /** 检查未读转送 */
  function checkUnreadTransfers(): void {
    if (card.unreadTransferCount > 0) {
      logger.info('useRoomSocket', `有 ${card.unreadTransferCount} 笔未读转送`)
      // UI 层消费 card.unreadTransferCount（角标）
    }
  }

  /** 判断 to 是否为我（简化：通过 authOpenId 比对） */
  function isMyOpenId(openId: string): boolean {
    return openId === card.authOpenId
  }

  /** v1 音效（spike 结论：无原生 TTS，InnerAudioContext 播预置 ding） */
  let transferAudio: UniApp.InnerAudioContext | null = null
  let verifyAudio: UniApp.InnerAudioContext | null = null

  function ensureAudio(context: UniApp.InnerAudioContext | null, src: string): UniApp.InnerAudioContext {
    if (!context) {
      const a = uni.createInnerAudioContext()
      a.src = src
      return a
    }
    return context
  }

  function playTransferSound(): void {
    try {
      transferAudio = ensureAudio(transferAudio, '/static/audio/ding.wav')
      // 重触发：从头播
      transferAudio.stop()
      transferAudio.play()
    } catch (err) {
      logger.warn('useRoomSocket', '转送音效播放失败', err)
    }
  }

  function playTableVerifySound(): void {
    try {
      verifyAudio = ensureAudio(verifyAudio, '/static/audio/ding.wav')
      verifyAudio.stop()
      verifyAudio.play()
    } catch (err) {
      logger.warn('useRoomSocket', '全桌核对音效播放失败', err)
    }
  }

  function stopAudio(): void {
    for (const a of [transferAudio, verifyAudio]) {
      if (a) {
        try {
          a.stop()
          a.destroy()
        } catch {
          // ignore
        }
      }
    }
    transferAudio = null
    verifyAudio = null
  }

  /** 心跳 */
  function startHeartbeat(): void {
    clearHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (socketTask && connected.value) {
        try {
          socketTask.send({
            data: JSON.stringify({ type: 'ping' }),
            complete: () => {}
          })
        } catch {
          // 发送失败不处理，onClose 会触发重连
        }
      }
    }, HEARTBEAT_MS)
  }

  function clearHeartbeat(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  /** 指数退避重连（§8.3 断线自动重连） */
  function scheduleReconnect(): void {
    if (disposed) return
    reconnecting.value = true

    const delay = Math.min(
      RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts),
      RECONNECT_MAX_MS
    )
    reconnectAttempts++

    logger.info('useRoomSocket', `重连延迟 ${delay}ms（第 ${reconnectAttempts} 次）`)
    reconnectTimer = setTimeout(() => {
      reconnecting.value = false
      connect()
      // 重连后 sinceVersion 对账兜底
      syncState()
    }, delay)
  }

  function closeSocket(): void {
    clearHeartbeat()
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (socketTask) {
      try {
        socketTask.close({})
      } catch {
        // ignore
      }
      socketTask = null
    }
    connected.value = false
    // 离房/后台恢复屏幕常亮
    if (card.settings.keepScreenOn) {
      uni.setKeepScreenOn({ keepScreenOn: false })
    }
  }

  /** 获取 WS 基础地址 */
  function getWsBase(): string {
    // 开发期 localhost，生产期 .env 注入
    // 小程序端无法改 env，用条件编译或配置
    // #ifdef MP-WEIXIN
    const isDev = process.env.NODE_ENV === 'development'
    return isDev ? 'ws://localhost:3000' : 'wss://your-domain.com'
    // #endif
  }

  /** 销毁（onUnmounted 调用） */
  function dispose(): void {
    disposed = true
    stopAudio()
    closeSocket()
  }

  // 生命周期
  if (options.autoConnect !== false) {
    connect()
  }

  // 页面隐藏时断屏亮（不断 WS，保持后台连接）
  onHide(() => {
    if (card.settings.keepScreenOn) {
      uni.setKeepScreenOn({ keepScreenOn: false })
    }
  })

  onShow(() => {
    // 前台恢复：重连 + sinceVersion 对账
    if (!connected.value && !disposed) {
      connect()
      syncState()
    }
    if (card.settings.keepScreenOn) {
      uni.setKeepScreenOn({ keepScreenOn: true })
    }
  })

  onUnmounted(() => {
    dispose()
  })

  return {
    connected,
    reconnecting,
    connect,
    close: closeSocket,
    syncState,
    dispose
  }
}
