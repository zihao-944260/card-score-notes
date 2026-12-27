/**
 * 房间 WebSocket 生命周期封装（§8.3）
 *
 * 进房间连 /ws?token=JWT&roomId=xxx
 * 收 room.state / claim.created / member.* / round.settled
 * 心跳 ping（25s），断线指数退避重连 + sinceVersion 对账
 * 页面销毁时断开 + 清心跳
 *
 * 驱动 stores/card.ts 的 currentRoom / balances / activeTransferToast
 */
import { reportPlayback, voiceFile, type VoiceContext } from './transferVoice'
import { watch, isRef, onUnmounted, ref, type Ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { useCardStore } from '@/stores/card'
import { isServerMode } from '@/utils/roomMode'
import { getRoomState } from '@/api/card'
import { ErrorCode } from '@/constants/error-code'
import { logger } from '@/utils/logger'
import { usesLocalApi } from '@/utils/runtimeEnvironment'

/** 心跳间隔 25s（§6.3） */
const HEARTBEAT_MS = 25_000
/** 重连基础延迟 1s，最大 30s（指数退避） */
const RECONNECT_BASE_MS = 1_000
const RECONNECT_MAX_MS = 30_000

export interface UseRoomSocketOptions {
  /** 是否自动启动（默认 true，传 false 可手动控制） */
  autoConnect?: boolean
  /** 收到新流水后由页面刷新自己的流水列表 */
  onClaimCreated?: (claims?: RoomClaimsSnapshot) => void
  /** 房间结算后由页面执行路由跳转 */
  onRoundSettled?: () => void
}

export interface RoomClaimsSnapshot {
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
  /** 连接代际：每次换连接/主动关闭就 +1，旧连接的回调与过期重连计时器据此失效 */
  let gen = 0
  /** 心跳存活探测：距上次心跳检查是否已收到 pong；连续一个周期没收到即判定假死并重连 */
  let heartbeatPong = true
  /** 当前 socket task 是否已触发过 onClose（已关闭的 task 不再显式 close，避免 "task not found"） */
  let socketClosed = false
  /** 房间已失效（不存在/非成员），永久停止重连 */
  let stopped = false
  /** 是否曾经成功连接过（区分"首次连接"与"前台返回重连"，避免 onLoad+onShow 双重连接） */
  let everConnected = false

  /** 服务端事件类型 */
  interface WsEvent {
    event: string
    payload: Record<string, unknown>
    serverTime?: number
  }

  /** 连接 WS（代际 gen 保证旧连接/过期重连不会污染新连接） */
  function connect(): void {
    if (disposed || stopped || !isServerMode()) return
    const room = rid()
    if (!room) {
      logger.warn('useRoomSocket', 'roomId 为空，跳过连接')
      return
    }
    if (!card.isCurrentRoom(room)) return
    const token = card.getToken()
    if (!token) {
      logger.warn('useRoomSocket', '无 token，跳过 WS 连接')
      return
    }

    // 关闭既有连接并抬代际：旧连接的所有回调（onClose/onError）随即失效，不会误触发重连
    teardown()
    const myGen = gen

    // 开发期用 http/localhost，生产用 wss/域名
    const wsBase = getWsBase()
    const url = `${wsBase}/ws?token=${encodeURIComponent(token)}&roomId=${encodeURIComponent(room)}`

    logger.debug('useRoomSocket', `连接 ${url}`)

    socketTask = uni.connectSocket({
      url,
      complete: () => {
        // complete 在连接成功或失败时都会触发
      },
    })
    socketClosed = false // 新 task 尚未关闭

    socketTask.onOpen(() => {
      if (myGen !== gen) return // 已被新连接取代，忽略
      logger.info('useRoomSocket', '连接成功')
      connected.value = true
      everConnected = true
      reconnecting.value = false
      reconnectAttempts = 0
      heartbeatPong = true // 新连接视为健康，下个心跳周期开始探测
      startHeartbeat()
    })

    const active = card.captureRoomSession(room)
    const applyInitial = card.beginRoomRead(room)
    socketTask.onMessage((res) => {
      if (myGen !== gen || rid() !== room || !active()) return
      try {
        const msg = JSON.parse(res.data as string) as WsEvent
        if (msg.event === 'room.state') {
          const state = msg.payload as unknown as import('@/stores/card').RoomState
          if (applyInitial(state)) {
            options.onClaimCreated?.(state.claims)
            checkUnreadTransfers()
          }
        } else handleEvent(msg)
      } catch {
        logger.warn('useRoomSocket', 'WS 消息解析失败')
      }
    })

    socketTask.onClose((res) => {
      if (myGen !== gen) return // 已被新连接取代 / 已主动关闭，忽略
      logger.info('useRoomSocket', `连接关闭 code=${res.code}`)
      connected.value = false
      clearHeartbeat()
      socketClosed = true // 该 task 已关闭，teardown 不再对它显式 close（避免 "task not found"）
      maybeReconnect()
    })

    socketTask.onError((err) => {
      if (myGen !== gen) return
      logger.error('useRoomSocket', 'WS 错误', err.errMsg)
      connected.value = false
    })
  }

  /** 处理服务端事件 */
  function handleEvent(msg: WsEvent): void {
    switch (msg.event) {
      case 'claim.created':
        handleClaimCreated(msg.payload, true)
        break
      case 'room.conversion-rate.updated': {
        const version = Number(msg.payload.stateVersion)
        if (msg.payload.conversionRateLocked === true)
          card.confirmRoomRate(rid(), Number(msg.payload.conversionRate), version)
        if (!Number.isSafeInteger(version) || version > card.lastKnownVersion) void syncState(true)
        break
      }
      case 'room.voice.updated':
        card.beginRoomRead(rid())(msg.payload as unknown as import('@/stores/card').RoomState)
        break
      case 'room.pot.updated':
        if (msg.payload.payout) {
          const item = msg.payload.payout as RoomClaimsSnapshot['items'][number]
          notifyPot(item.id, item.toOpenId, item.amountCent)
        }
        void syncState(true)
        break
      case 'claim.withdrawn':
        handleClaimCreated(msg.payload, false)
        break
      case 'member.joined':
      case 'member.left':
        void syncState(true)
        break
      case 'member.updated':
        handleMemberChange(msg.payload)
        break
      case 'round.settled':
        handleRoundSettled(msg.payload)
        break
      case 'pong':
        // 心跳应答：标记连接存活（供心跳周期探测用）
        heartbeatPong = true
        break
      default:
        logger.debug('useRoomSocket', `未知事件: ${msg.event}`)
    }
  }

  /** 流水创建（§6.3 claim.created → 驱动语音播报与净额榜） */
  function handleClaimCreated(payload: Record<string, unknown>, showTransferToast: boolean): void {
    const { from, fromName, to, amountCent } = payload as {
      from: string
      fromName?: string
      to: string
      amountCent: number
    }

    const roomState = payload.roomState as import('@/stores/card').RoomState | undefined
    const claims = payload.claims as RoomClaimsSnapshot | undefined
    if (roomState?.roomId && roomState.roomId !== rid()) return
    if (roomState && Number.isSafeInteger(roomState.stateVersion) && roomState.roomId) {
      // 同一笔可能已通过 REST 对账，重复快照不能覆盖此后单独更新的成员资料。
      if (!card.currentRoom || roomState.stateVersion > card.lastKnownVersion) {
        if (card.beginRoomRead(rid())(roomState)) options.onClaimCreated?.(claims)
      } else if (roomState.stateVersion === card.lastKnownVersion) {
        options.onClaimCreated?.(claims)
      }
    } else {
      // 旧服务端可能只发送流水事件，不携带快照。
      void syncState(true)
    }

    if (!showTransferToast || !to || from === to || card.currentRoom?.status === 'archived') return
    notifyTransfer(String(payload.claimId || ''), from, amountCent, fromName, to)
  }

  // 房主全房播报和个人收款提醒共用事件去重。
  const notified = new Set<string>()
  let transferTimer: ReturnType<typeof setTimeout> | undefined

  function clearTransferToast(): void {
    if (transferTimer === undefined) return
    clearTimeout(transferTimer)
    transferTimer = undefined
    card.activeTransferToast = null
  }

  function personalVoice() {
    return card.currentRoom?.members?.find((m) => m.openId === card.authOpenId)?.personalVoice
  }

  function notifyPot(id: string, recipient: string, points: number) {
    const state = card.currentRoom
    if (!id || disposed || notified.has(id) || state?.status !== 'active') return
    const all = state.roomVoice === true
    if ((all ? state.ownerOpenId : recipient) !== card.authOpenId) return
    notified.add(id)
    const name = state.members.find((m) => m.openId === recipient)?.nickName || '用户'
    enqueue(id, all ? '底池' : name, points, {
      roomVoice: all,
      pot: true,
      toName: all ? name : undefined,
    })
  }

  function notifyTransfer(
    id: string,
    from: string,
    amountCent: number,
    fromName?: string,
    to = card.authOpenId,
  ): void {
    if (disposed || (id && notified.has(id))) return
    const state = card.currentRoom
    const me = card.authOpenId || uni.getStorageSync('card_openid')
    if (to !== me && !(state?.roomVoice && state.ownerOpenId === me)) return
    if (id) notified.add(id)
    const sender = state?.members.find((m) => m.openId === from)
    if (state?.roomVoice && state.ownerOpenId === me && personalVoice() != null) {
      const receiver = state.members.find((m) => m.openId === to)
      enqueue(id, fromName || sender?.nickName || '用户', amountCent, {
        roomVoice: true,
        toName: receiver?.nickName || '用户',
      })
    }
    if (to !== me) return
    card.unreadTransferCount++
    if (!card.settings.transferReminder) return

    clearTimeout(transferTimer)
    card.activeTransferToast = { fromName: fromName || sender?.nickName || '牌友', amountCent }
    transferTimer = setTimeout(clearTransferToast, 2_000)
    if (card.settings.transferVibrate) {
      try {
        uni.vibrateLong({
          fail: (err) => logger.warn('useRoomSocket', '转送震动调用失败', err),
        })
      } catch (err) {
        logger.warn('useRoomSocket', '当前设备无法长震动', err)
      }
    }
    if (!state?.roomVoice && personalVoice() === true)
      enqueue(id, card.activeTransferToast.fromName, amountCent)
  }

  let epoch = 0
  watch(
    () =>
      [
        card.currentRoom?.roomId,
        card.currentRoom?.roomVoice === true,
        personalVoice(),
        card.currentRoom?.status,
        card.currentRoom?.ownerOpenId,
      ].join('|'),
    () => {
      epoch++
      stopAudio()
      playback = Promise.resolve()
    },
    { flush: 'sync' },
  )

  function enqueue(
    id: string,
    name: string,
    amountCent: number,
    context: VoiceContext = { roomVoice: false },
  ) {
    const { roomVoice } = context
    const room = rid()
    const generation = epoch
    const enabled = () =>
      !disposed &&
      isServerMode() &&
      generation === epoch &&
      rid() === room &&
      card.currentRoom?.status === 'active' &&
      (roomVoice
        ? personalVoice() != null &&
          card.currentRoom.roomVoice &&
          card.currentRoom.ownerOpenId === card.authOpenId
        : !card.currentRoom.roomVoice && card.settings.transferReminder && personalVoice() === true)
    playback = playback
      .then(async () => {
        if (!enabled()) return
        try {
          const { path, source } = await voiceFile(room, id, name, amountCent, context)
          if (enabled()) await play(path, () => reportPlayback(room, id, roomVoice, source))
        } catch {
          if (enabled()) await play('/static/audio/ding.wav')
        }
      })
      .catch(() => logger.warn('useRoomSocket', '语音播放失败'))
  }

  /** 成员资料变动：资料接口不增加 stateVersion，直接应用 WS 里的成员字段。 */
  function handleMemberChange(payload: Record<string, unknown>): void {
    const { openId, nickName, avatarUrl } = payload as {
      openId?: string
      nickName?: string
      avatarUrl?: string
    }
    if (openId && card.updateRoomMember(rid(), openId, nickName, avatarUrl)) return
    void syncState(true)
  }

  /** 结算事件（终态：结算即整场结束，房间归档） */
  function handleRoundSettled(payload: Record<string, unknown>): void {
    if (typeof payload.settlementId !== 'string' || !payload.settlementId) return
    const { balances, plan, matrix, round } = payload as {
      balances: Array<{ openId: string; netCent: number }>
      plan: Array<{ from: string; to: string; amountCent: number }>
      matrix: Array<{ from: string; to: string; netCent: number }>
      round: number
    }
    const accepted = card.archiveRoom({
      settlementId: payload.settlementId,
      roomId: rid(),
      round,
      balances,
      plan,
      matrix,
      claimCount: 0,
      createdAt: new Date().toISOString(),
    })
    if (accepted) options.onRoundSettled?.()
  }

  /** REST 对账（断线重连后 / sinceVersion 变化时） */
  async function syncState(force = false): Promise<void> {
    const room = rid()
    if (disposed || !card.isCurrentRoom(room)) return
    const myGen = gen
    const apply = card.beginRoomRead(room)
    try {
      const state = await getRoomState(room, force ? undefined : card.lastKnownVersion || undefined)
      if (disposed || myGen !== gen || room !== rid() || ('changed' in state && !state.changed))
        return
      if (apply(state)) options.onClaimCreated?.()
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

  let playback = Promise.resolve()
  let stopAudio: () => void = () => {}
  function play(path: string, onStart?: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = uni.createInnerAudioContext()
      let finished = false
      const finish = (failed = false) => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        stopAudio = () => {}
        if (failed) reject(new Error('playback'))
        else resolve()
        audio.destroy()
      }
      const timer = setTimeout(() => finish(true), 15000)
      stopAudio = () => finish()
      if (onStart) {
        let reported = false
        audio.onPlay(() => {
          if (finished || reported) return
          reported = true
          onStart()
        })
      }
      audio.onEnded(() => finish())
      audio.onError(() => finish(true))
      try {
        audio.src = path
        audio.play()
      } catch {
        finish(true)
      }
    })
  }

  /** 心跳：周期发 ping，探测连接是否假死（连续一个周期收不到 pong 即强制重连） */
  function startHeartbeat(): void {
    clearHeartbeat()
    heartbeatTimer = setInterval(() => {
      if (disposed) return
      if (!socketTask || !connected.value) return

      if (heartbeatPong) {
        // 上一周期收到过 pong → 连接健康：发 ping 并等待下一周期应答
        heartbeatPong = false
        try {
          socketTask.send({
            data: JSON.stringify({ type: 'ping' }),
            complete: () => {},
          })
        } catch {
          // 发送失败不处理，onClose 会触发重连
        }
      } else {
        // 连续一个心跳周期都没收到 pong：TCP 可能半开（假死），WS 事件不会再到达。
        // 主动断开并重连，避免 UI 卡在“在线”却收不到任何推送。
        logger.warn('useRoomSocket', '心跳超时（未收到 pong），强制重连')
        forceReconnect()
      }
    }, HEARTBEAT_MS)
  }

  /** 心跳超时触发的强制重连：断开假死连接并立即重建（不走指数退避） */
  function forceReconnect(): void {
    if (disposed || stopped) return
    clearHeartbeat()
    reconnectAttempts = 0
    connect() // connect() 内部会 teardown 旧连接并建立新连接
    syncState() // 重连后 sinceVersion 对账兜底
  }

  /**
   * 连接关闭后的决策：先经 REST 校验房间是否仍有效（我仍是成员）。
   * - 房间不存在/非成员（6001/6003，服务端 4001 拒绝在 WS 层被 WeChat 归并成 1006）→ 永久停止重连。
   * - 其余（网络抖动等瞬时故障）→ 走指数退避重连。
   * 这样避免"房间已失效却无限重连"的死循环。
   */
  async function maybeReconnect(): Promise<void> {
    if (disposed || stopped) return
    const room = rid()
    if (!card.isCurrentRoom(room)) return
    const myGen = gen
    const apply = card.beginRoomRead(room)
    const inRoom = card.captureRoomSession(room)
    const active = () => !disposed && myGen === gen && room === rid() && inRoom()
    try {
      const state = await getRoomState(room, undefined, true)
      if (!active()) return
      if (apply(state)) options.onClaimCreated?.()
    } catch (err) {
      if (!active()) return
      const code = (err as { code?: number }).code
      if (code === ErrorCode.ROOM_NOT_FOUND || code === ErrorCode.NOT_MEMBER) {
        logger.warn('useRoomSocket', `房间已失效(code=${code})，停止重连`)
        stopped = true
        connected.value = false
        return
      }
      // 其他（网络异常等）→ 继续重连
    }
    scheduleReconnect()
  }

  function clearHeartbeat(): void {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
  }

  /** 指数退避重连（§8.3 断线自动重连）；期间若连接已换新/已关闭/房间已失效则放弃本次重连 */
  function scheduleReconnect(): void {
    if (disposed || stopped) return
    const myGen = gen
    reconnecting.value = true

    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts), RECONNECT_MAX_MS)
    reconnectAttempts++

    logger.info('useRoomSocket', `重连延迟 ${delay}ms（第 ${reconnectAttempts} 次）`)
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (disposed || stopped || myGen !== gen) return // 期间已换连接/已关闭/房间失效，不再重连
      reconnecting.value = false
      connect()
      // 重连后 sinceVersion 对账兜底
      syncState()
    }, delay)
  }

  /** 拆掉当前 socket：清心跳/清重连计时器，抬代际令旧连接回调失效 */
  function teardown(): void {
    clearHeartbeat()
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    gen++
    // 仅对"尚未关闭"的 task 显式 close；已触发过 onClose 的 task（如 1006 异常断连）
    // 微信运行时已回收，再 close 会报 "closeSocket:fail task not found"
    if (socketTask && !socketClosed) {
      try {
        socketTask.close({})
      } catch {
        // ignore
      }
    }
    socketTask = null
    socketClosed = false
  }

  /** 主动断开（离房/手动），并抬代际停止重连 */
  function closeSocket(): void {
    teardown()
    connected.value = false
    reconnecting.value = false
  }

  /** 获取 WS 基础地址 */
  function getWsBase(): string {
    // 手机预览时 localhost 指向手机本身；需与 REST 地址使用电脑局域网 IP。
    // #ifdef MP-WEIXIN
    return usesLocalApi() ? 'ws://192.168.1.17:3000' : 'wss://api.card-score-notes.ccwu.cc'
    // #endif
  }

  /**
   * 销毁（onUnmounted / onUnload 调用）：页面销毁时 WeChat 运行时会自动拆掉 socket task，
   * 这里只清 JS 侧状态，不再显式 socketTask.close()——对已被销毁的 task 调 close
   * 会触发 WeChat 的 "closeSocket:fail task not found" 警告。
   */
  function dispose(): void {
    disposed = true
    clearTransferToast()
    stopAudio()
    clearHeartbeat()
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    gen++ // 令在途的旧连接回调 / 过期重连计时器全部失效
    socketTask = null
    connected.value = false
    reconnecting.value = false
  }

  // 生命周期
  if (options.autoConnect !== false) {
    connect()
  }

  // 页面隐藏时保持 WS 连接，回到前台时按需重连。

  onShow(() => {
    // 前台恢复：仅当"曾经连过且现在断了"才重连（避免与首次连接/已失效房间重复触发）
    if (everConnected && !connected.value && !disposed && !stopped) {
      connect()
      syncState()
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
    notifyTransfer,
    clearTransferToast,
    syncState,
    dispose,
  }
}
