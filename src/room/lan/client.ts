import type { LanRoomState } from '@/room/contracts'
import { getLanIdentity } from './identity'
import { readLanProfile, saveLocalProfile, type LocalProfile } from '../../utils/profile'
import { listLanRooms, loadLanRoom, saveLanRoom, type LanRoomRecord } from './storage'
import { createLanTransport, getLocalIp, type LanEndpoint, type LanTransport } from './transport'
import {
  LAN_DISCOVERY_PORTS,
  type LanCommandPayload,
  type LanDiscoveryPayload,
  type LanDiscoveryResponsePayload,
  type LanInvite,
  type LanMessage,
} from './protocol'
import { createPageReceiver } from './snapshotPages'
import { mergeDelta, type LanDelta } from './delta'
import { writeLanLog } from './debug'
import { applyLanCommand, getLanHost, hasLanClaim } from './host'

interface PendingCommand {
  claim?: Extract<LanCommandPayload, { kind: 'claim' }>
  syncTimer?: ReturnType<typeof setTimeout>
  resolve: () => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

const sessions = new Map<
  string,
  {
    transport: LanTransport
    close: () => void
    endpoint: LanEndpoint
    secret: string
    pending: Map<string, PendingCommand>
  }
>()

export function discoverLanRoom(displayCode: string): Promise<LanInvite> {
  const transport = createLanTransport()
  const operationId = `discover_${Date.now()}_${Math.random().toString(36).slice(2)}`
  return new Promise((resolve, reject) => {
    let retry: ReturnType<typeof setInterval> | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    const finish = (error?: Error, invite?: LanInvite) => {
      clearInterval(retry)
      clearTimeout(timeout)
      transport.close()
      if (error) reject(error)
      else if (invite) resolve(invite)
    }
    transport.onMessage((message, endpoint) => {
      if (message.type !== 'discover-response' || message.operationId !== operationId) return
      const payload = message.payload as LanDiscoveryResponsePayload
      if (payload.displayCode !== displayCode || !payload.secret) return
      finish(undefined, {
        protocolVersion: 1,
        mode: 'lan',
        roomId: message.roomId,
        displayCode,
        hostIp: endpoint.ip,
        port: endpoint.port,
        secret: payload.secret,
      })
    })
    void Promise.all([transport.bind(), getLocalIp().catch(() => '')])
      .then(([, localIp]) => {
        const addresses = new Set(['255.255.255.255'])
        if (localIp.split('.').length === 4) addresses.add(localIp.replace(/\d+$/, '255'))
        const message: LanMessage<LanDiscoveryPayload> = {
          protocolVersion: 1,
          type: 'discover',
          roomId: '',
          memberId: getLanIdentity().memberId,
          operationId,
          baseVersion: 0,
          sentAt: Date.now(),
          auth: '',
          payload: { displayCode },
        }
        const broadcast = () => {
          for (const ip of addresses) {
            for (const port of LAN_DISCOVERY_PORTS) {
              try {
                transport.send({ ip, port }, message, true)
              } catch (error) {
                writeLanLog('warn', 'client.broadcast_failed', String(error))
              }
            }
          }
        }
        retry = setInterval(broadcast, 900)
        timeout = setTimeout(
          () => finish(new Error('未找到房间，请连接同一 Wi-Fi 或扫码加入')),
          2800,
        )
        broadcast()
      })
      .catch((error) => finish(error instanceof Error ? error : new Error('局域网发现失败')))
  })
}

export function joinLanRoomWithProfile(invite: LanInvite): Promise<LanRoomRecord> {
  const profile = readLanProfile(getLanIdentity().memberId)
  return joinLanRoom(invite, profile.nickName, profile.avatarUrl)
}

/** 成员入房的最小握手：服务端/房主确认后才落本地副本。 */
export function joinLanRoom(
  invite: LanInvite,
  nickName: string,
  avatarUrl?: string,
): Promise<LanRoomRecord> {
  writeLanLog('info', 'client.join_started', {
    roomId: invite.roomId,
    hostIp: invite.hostIp,
    port: invite.port,
  })
  const identity = getLanIdentity()
  const transport = createLanTransport()
  const pending = new Map<string, PendingCommand>()
  const pages = createPageReceiver(transport, identity.memberId)
  const close = () => {
    pages.close()
    transport.close()
  }
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let helloRetryTimer: ReturnType<typeof setInterval> | undefined
    const operationId = `hello_${Date.now()}_${Math.random().toString(36).slice(2)}`
    function confirmSettlement(endpoint: LanEndpoint, state: LanRoomState) {
      try {
        if (state.status === 'archived' && state.settlement) {
          transport.send(endpoint, {
            protocolVersion: 1,
            type: 'ack',
            roomId: invite.roomId,
            memberId: identity.memberId,
            operationId: state.settlement.settlementId,
            baseVersion: state.stateVersion,
            sentAt: Date.now(),
            auth: invite.secret,
            payload: {},
          })
        }
      } catch (error) {
        writeLanLog('warn', 'client.ack_failed', String(error))
      }
    }
    function restartTimeout() {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (helloRetryTimer) clearInterval(helloRetryTimer)
        writeLanLog('warn', 'client.join_timeout', {
          roomId: invite.roomId,
          hostIp: invite.hostIp,
          port: invite.port,
        })
        close()
        reject(new Error('局域网房主未响应'))
      }, 8_000)
    }
    transport.onMessage((message, endpoint) => {
      if (
        message.roomId !== invite.roomId ||
        message.auth !== invite.secret ||
        endpoint.ip !== invite.hostIp ||
        endpoint.port !== invite.port
      )
        return
      if (
        message.type === 'snapshot-start' &&
        (message.payload as { type: string })?.type === 'welcome' &&
        (!timer || message.operationId !== operationId)
      )
        return
      const complete = pages.receive(endpoint, message, restartTimeout)
      if (!complete) return
      message = complete
      if (message.type === 'snapshot' || message.type === 'settled' || message.type === 'delta') {
        const previous = loadLanRoom(invite.roomId)?.state
        let state: LanRoomState
        if (message.type === 'delta') {
          if (previous?.status === 'archived') return
          const delta = message.payload as LanDelta
          if (
            !Number.isSafeInteger(delta?.stateVersion) ||
            delta.stateVersion !== message.baseVersion + 1
          )
            return
          // 广播和回执可乱序到达。已落盘的版本只用于确认请求，不再追加流水。
          const merged =
            previous &&
            (delta.stateVersion <= previous.stateVersion
              ? previous
              : mergeDelta(previous, message.baseVersion, delta))
          if (!merged) {
            // welcome 之前也可能收到广播，此时还没有注册 session。
            requestSnapshot(
              transport,
              endpoint,
              invite.roomId,
              invite.secret,
              previous?.stateVersion ?? 0,
            )
            return
          }
          state = merged
        } else {
          state = (message.payload as { state: LanRoomState }).state
          if (state.roomId !== invite.roomId) return
        }
        if (
          !previous ||
          (previous.status === 'active' && state.stateVersion > previous.stateVersion)
        ) {
          saveLanRoom({
            ref: { mode: 'lan', roomId: invite.roomId },
            state,
            secret: invite.secret,
            hostIp: invite.hostIp,
            port: invite.port,
            updatedAt: new Date().toISOString(),
          })
        }
        confirmSettlement(endpoint, state)
        // 操作回执与广播可能只到达一个。只凭本人、操作 ID 和完整内容确认记分。
        for (const [id, command] of pending) {
          if (
            command.claim
              ? !hasLanClaim(state, identity.memberId, id, command.claim)
              : id !== message.operationId
          )
            continue
          clearTimeout(command.timer)
          clearTimeout(command.syncTimer)
          pending.delete(id)
          command.resolve()
        }
        return
      }
      if (message.type === 'error') {
        if (message.operationId === operationId && timer) {
          clearTimeout(timer)
          timer = undefined
          if (helloRetryTimer) clearInterval(helloRetryTimer)
          close()
          reject(new Error((message.payload as { message?: string }).message || '局域网入房失败'))
          return
        }
        const command = pending.get(message.operationId)
        if (command) {
          clearTimeout(command.timer)
          clearTimeout(command.syncTimer)
          pending.delete(message.operationId)
          command.reject(
            new Error((message.payload as { message?: string }).message || '局域网操作失败'),
          )
        }
        return
      }
      if (message.type !== 'welcome' || message.operationId !== operationId || !timer) return
      const incoming = (message.payload as { state: LanRoomState }).state
      if (incoming.roomId !== invite.roomId) return
      // welcome 可能晚于广播到达。更新重连地址，但不能回退本机已确认的账本。
      const previous = loadLanRoom(invite.roomId)?.state
      const state =
        previous &&
        (previous.status === 'archived' || previous.stateVersion >= incoming.stateVersion)
          ? previous
          : incoming
      const record: LanRoomRecord = {
        ref: { mode: 'lan', roomId: invite.roomId },
        state,
        secret: invite.secret,
        hostIp: invite.hostIp,
        port: invite.port,
        updatedAt: new Date().toISOString(),
      }
      try {
        saveLanRoom(record)
      } catch (error) {
        clearTimeout(timer)
        timer = undefined
        if (helloRetryTimer) clearInterval(helloRetryTimer)
        close()
        reject(error)
        return
      }
      confirmSettlement(endpoint, state)
      sessions.get(invite.roomId)?.close()
      sessions.set(invite.roomId, { transport, close, endpoint, secret: invite.secret, pending })
      clearTimeout(timer)
      timer = undefined
      if (helloRetryTimer) clearInterval(helloRetryTimer)
      writeLanLog('info', 'client.welcome_received', {
        roomId: invite.roomId,
        stateVersion: state.stateVersion,
      })
      resolve(record)
      return
    })
    void transport
      .bind()
      .then(() => {
        const hello: LanMessage = {
          protocolVersion: 1,
          type: 'hello',
          roomId: invite.roomId,
          memberId: identity.memberId,
          operationId,
          baseVersion: 0,
          sentAt: Date.now(),
          auth: invite.secret,
          payload: { nickName, avatarUrl, deltaVersion: 1, pageVersion: 1 },
        }
        const sendHello = () => {
          if (pages.downloading(operationId)) return
          try {
            transport.send({ ip: invite.hostIp, port: invite.port }, hello)
            writeLanLog('info', 'client.hello_sent', {
              roomId: invite.roomId,
              hostIp: invite.hostIp,
              port: invite.port,
            })
          } catch (error) {
            writeLanLog('warn', 'client.hello_send_failed', String(error))
          }
        }
        helloRetryTimer = setInterval(sendHello, 700)
        restartTimeout()
        sendHello()
      })
      .catch((error) => {
        if (helloRetryTimer) clearInterval(helloRetryTimer)
        writeLanLog('error', 'client.join_failed', String(error))
        close()
        reject(error)
      })
  })
}

export function syncLanMember(roomId: string): void {
  const session = sessions.get(roomId)
  if (!session) return
  const state = loadLanRoom(roomId)?.state
  if (state?.status !== 'active') return
  requestSnapshot(session.transport, session.endpoint, roomId, session.secret, state.stateVersion)
}

function requestSnapshot(
  transport: LanTransport,
  endpoint: LanEndpoint,
  roomId: string,
  secret: string,
  baseVersion: number,
): void {
  try {
    transport.send(endpoint, {
      protocolVersion: 1,
      type: 'heartbeat',
      roomId,
      memberId: getLanIdentity().memberId,
      operationId: `sync_${Date.now()}`,
      baseVersion,
      sentAt: Date.now(),
      auth: secret,
      payload: { deltaVersion: 1, pageVersion: 1 },
    })
  } catch (error) {
    writeLanLog('warn', 'client.sync_failed', String(error))
  }
}

export async function reconnectLanMember(record: LanRoomRecord): Promise<void> {
  if (sessions.has(record.state.roomId)) return
  const member = record.state.members.find((item) => item.memberId === getLanIdentity().memberId)
  if (!member) throw new Error('请重新扫码加入房间')
  const { roomId, displayCode } = record.state
  await joinLanRoom(
    {
      protocolVersion: 1,
      mode: 'lan',
      roomId,
      displayCode,
      hostIp: record.hostIp,
      port: record.port,
      secret: record.secret,
    },
    member.nickName,
    member.avatarUrl,
  )
}

export async function sendLanCommand(
  roomId: string,
  payload: LanCommandPayload,
  operationId = `op_${Date.now()}_${Math.random().toString(36).slice(2)}`,
): Promise<void> {
  const { memberId } = getLanIdentity()
  const localHost = getLanHost(roomId)
  if (localHost?.state.ownerMemberId === memberId) {
    applyLanCommand(localHost, memberId, operationId, payload)
    return
  }
  const claim = payload.kind === 'claim' ? payload : undefined
  const state = loadLanRoom(roomId)?.state
  if (claim && state && hasLanClaim(state, memberId, operationId, claim)) return
  const session = sessions.get(roomId)
  if (!session) throw new Error('局域网连接已失效，请重新加入房间')
  if (session.pending.has(operationId)) throw new Error('操作确认中')
  return new Promise((resolve, reject) => {
    // 丢失回执和广播时，超时前主动补一次快照，不自动发起第二笔写入。
    const syncTimer = claim ? setTimeout(() => syncLanMember(roomId), 6000) : undefined
    const timer = setTimeout(() => {
      session.pending.delete(operationId)
      reject(new Error('局域网房主未确认操作'))
    }, 8000)
    session.pending.set(operationId, { resolve, reject, timer, claim, syncTimer })
    try {
      session.transport.send(session.endpoint, {
        protocolVersion: 1,
        type: 'command',
        roomId,
        memberId,
        operationId,
        baseVersion: state?.stateVersion ?? 0,
        sentAt: Date.now(),
        auth: session.secret,
        payload,
      })
    } catch (error) {
      clearTimeout(timer)
      clearTimeout(syncTimer)
      session.pending.delete(operationId)
      reject(error)
    }
  })
}

export async function syncLanProfile(roomId: string): Promise<void> {
  const state = loadLanRoom(roomId)?.state
  if (state?.status !== 'active') return
  const { memberId } = getLanIdentity()
  const me = state.members.find((member) => member.memberId === memberId)
  if (!me) return
  const profile = readLanProfile(memberId)
  if (me.nickName === profile.nickName && me.avatarUrl === profile.avatarUrl) return
  await sendLanCommand(roomId, { kind: 'profile', ...profile })
}

export async function saveLanProfile(profile: LocalProfile, roomId?: string): Promise<void> {
  // 房间内先等房主确认。「我的」离线也可保存，未连接的房间在下次进入时补同步。
  if (roomId) await sendLanCommand(roomId, { kind: 'profile', ...profile })
  saveLocalProfile(getLanIdentity().memberId, profile)
  for (const { state } of listLanRooms()) {
    const id = state.roomId
    if (id === roomId || (!sessions.has(id) && !getLanHost(id))) continue
    void syncLanProfile(id).catch((error) =>
      writeLanLog('warn', 'profile.sync_failed', String(error)),
    )
  }
}
