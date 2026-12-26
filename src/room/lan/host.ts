import type { LanRoomState, LanPotHand } from '@/room/contracts'
import { getLanIdentity, createDisplayCode, createLanRoomId, createLanSecret } from './identity'
import { saveLanRoom, type LanRoomRecord } from './storage'
import { createLanTransport, getLocalIp, type LanTransport, type LanEndpoint } from './transport'
import {
  encodeInvite,
  jsonBytes,
  LAN_MAX_MESSAGE_BYTES,
  type LanCommandPayload,
  type LanDiscoveryPayload,
  type LanInvite,
  type LanMessage,
} from './protocol'
import { PROFILE_AVATARS, readLanProfile } from '../../utils/profile'
import { createPageSender } from './snapshotPages'
import { createDelta, type LanDelta } from './delta'
import { writeLanLog } from './debug'

interface Peer extends LanEndpoint {
  delta: boolean
  pages: boolean
}

// 能力随本次握手或心跳更新，旧版未声明时始终使用快照。
function capabilities(message: LanMessage) {
  const payload = message.payload as { deltaVersion?: number; pageVersion?: number }
  return { delta: payload?.deltaVersion === 1, pages: payload?.pageVersion === 1 }
}

export interface LanHost extends LanRoomRecord {
  invite: LanInvite
  transport: LanTransport
  pages: ReturnType<typeof createPageSender>
  peers: Map<string, Peer>
  processedOperations: Set<string>
}

const hosts = new Map<string, LanHost>()
let hostCreationPromise: Promise<LanHost> | null = null

function draftState(state: LanRoomState): LanRoomState {
  const copyPot = (hand: LanPotHand | null) =>
    hand && {
      ...hand,
      participants: hand.participants.map((item) => ({ ...item })),
    }
  return {
    ...state,
    members: state.members.map((m) => ({ ...m })),
    balances: state.balances.map((b) => ({ ...b })),
    claims: state.claims.slice(),
    currentPot: copyPot(state.currentPot),
    lastPot: copyPot(state.lastPot),
  }
}

function stateMessage(
  secret: string,
  state: LanRoomState,
  type: 'snapshot' | 'welcome' | 'settled',
  memberId: string,
  operationId: string,
): LanMessage {
  return {
    protocolVersion: 1,
    type,
    roomId: state.roomId,
    memberId,
    operationId,
    baseVersion: state.stateVersion,
    sentAt: Date.now(),
    auth: secret,
    payload: { state },
  }
}

// v1 的 hello、心跳、广播和结算 ID 均短于 64 个 ASCII 字节，另计请求自带的长 ID。
const reservedId = 'x'.repeat(64)
function assertRoomFits(secret: string, state: LanRoomState, requestId = ''): void {
  // 流水是主要开销，只序列化一次。空数组的两个括号已经计入消息。
  const historyBytes = jsonBytes(state.claims) - 2
  const compact = { ...state, claims: [] }
  const longestMember = state.members.reduce(
    (id, member) => (jsonBytes(member.memberId) > jsonBytes(id) ? member.memberId : id),
    state.ownerMemberId,
  )
  const operationId = jsonBytes(requestId) > jsonBytes(reservedId) ? requestId : reservedId
  // snapshot 是三种消息中最长的类型名，同时覆盖重连 welcome 和结算 settled。
  const check = (candidate: LanRoomState, id: string) => {
    const envelope = stateMessage(secret, candidate, 'snapshot', longestMember, id)
    if (historyBytes + jsonBytes(envelope) > LAN_MAX_MESSAGE_BYTES)
      throw new Error('局域网房间数据过大')
  }
  check(compact, operationId)
  if (state.status === 'active') {
    // 结算只依赖余额、底池和成员。复用退款和转账逻辑，预留下一版本的归档空间。
    const archived = settlementDraft(compact, reservedId)
    archived.stateVersion++
    check(archived, reservedId)
  }
}

function commitHost(
  host: LanHost,
  state: LanRoomState,
  operationId?: string,
  joining?: LanMessage,
): void {
  state.stateVersion++
  // 离线成员也必须能重连。房主重启时沿用上次已提交的能力记录。
  const members = state.members.filter((m) => m.memberId !== state.ownerMemberId)
  const pagedMembers = members
    .map((m) => m.memberId)
    .filter((id) => {
      if (joining?.memberId === id) return capabilities(joining).pages
      return host.peers.get(id)?.pages ?? host.pagedMembers?.includes(id)
    })
  if (pagedMembers.length !== members.length)
    assertRoomFits(host.secret, state, joining?.operationId ?? operationId)
  const updatedAt = state.settlement?.createdAt ?? new Date().toISOString()
  saveLanRoom(
    {
      ref: host.ref,
      pagedMembers,
      state,
      secret: host.secret,
      hostIp: host.hostIp,
      port: host.port,
      updatedAt,
    },
    () => {
      // 保留房主和订阅方持有的房间、成员列表引用。
      const members = host.state.members
      members.splice(0, members.length, ...state.members)
      Object.assign(host.state, state, { members })
      host.updatedAt = updatedAt
      host.pagedMembers = pagedMembers
      if (operationId) host.processedOperations.add(operationId)
    },
  )
}

async function createLanHostInternal(title: string, saved?: LanRoomRecord): Promise<LanHost> {
  writeLanLog('info', 'host.create_started', { title })
  const identity = getLanIdentity()
  const roomId = saved?.state.roomId ?? createLanRoomId()
  const secret = saved?.secret ?? createLanSecret()
  const transport = createLanTransport()
  let port: number
  let hostIp: string
  try {
    hostIp = await getLocalIp()
    // 先确认能获取局域网地址，再创建 UDP，避免 IP 获取失败留下半初始化 socket。
    port = await transport.bind()
  } catch (error) {
    transport.close()
    throw error
  }
  writeLanLog('info', 'host.network_ready', { hostIp, port, roomId })
  const state: LanRoomState = saved?.state ?? {
    schemaVersion: 1,
    mode: 'lan',
    roomId,
    displayCode: createDisplayCode(),
    title,
    stateVersion: 1,
    status: 'active',
    ownerMemberId: identity.memberId,
    members: [
      {
        memberId: identity.memberId,
        ...readLanProfile(identity.memberId),
        seatNo: 1,
        role: 'owner',
      },
    ],
    balances: [{ memberId: identity.memberId, netCent: 0 }],
    conversionRate: 1,
    conversionRateLocked: false,
    potEnabled: false,
    potStakeCent: 1,
    currentPot: null,
    lastPot: null,
    claims: [],
  }
  const invite = {
    protocolVersion: 1 as const,
    mode: 'lan' as const,
    roomId,
    displayCode: state.displayCode,
    hostIp,
    port,
    secret,
  }
  const record = {
    ref: { mode: 'lan' as const, roomId },
    pagedMembers: saved?.pagedMembers ?? [],
    state,
    secret,
    hostIp,
    port,
    updatedAt: new Date().toISOString(),
  }
  try {
    if (!saved) assertRoomFits(secret, state)
    saveLanRoom(record)
  } catch (error) {
    transport.close()
    throw error
  }
  const host: LanHost = {
    ...record,
    invite,
    transport,
    peers: new Map(),
    pages: createPageSender(transport),
    // 已撤回的记分也已处理，恢复后重放原请求不能再次入账。
    processedOperations: new Set(state.claims.map((claim) => claim.operationId)),
  }
  hosts.set(roomId, host)
  transport.onMessage((message, endpoint) => {
    if (message.type === 'discover') {
      if (state.status !== 'active') return
      const discovery = message.payload as LanDiscoveryPayload
      if (discovery.displayCode === state.displayCode) {
        transport.send(endpoint, {
          protocolVersion: 1,
          type: 'discover-response',
          roomId: state.roomId,
          memberId: state.ownerMemberId,
          operationId: message.operationId,
          baseVersion: state.stateVersion,
          sentAt: Date.now(),
          auth: secret,
          payload: { displayCode: state.displayCode, title: state.title, hostIp, port, secret },
        })
      }
      return
    }
    if (message.roomId !== roomId || message.auth !== secret) return
    if (message.type === 'snapshot-request') {
      if (memberExists(state, message.memberId)) host.pages.respond(endpoint, message)
      return
    }
    if (
      (message.type === 'hello' || message.type === 'heartbeat') &&
      !capabilities(message).pages &&
      memberExists(state, message.memberId)
    ) {
      try {
        assertRoomFits(secret, state, message.operationId)
      } catch {
        transport.send(endpoint, {
          ...message,
          type: 'error',
          payload: { message: '请更新小程序后加入长局房间' },
        })
        return
      }
    }
    if (state.status === 'archived') {
      if (!memberExists(state, message.memberId)) return
      if (message.type === 'ack' && message.operationId === state.settlement?.settlementId) {
        host.peers.delete(message.memberId)
      } else if (message.type === 'heartbeat' || message.type === 'hello') {
        host.pages.send(
          endpoint,
          stateMessage(
            secret,
            state,
            message.type === 'hello' ? 'welcome' : 'settled',
            state.ownerMemberId,
            message.operationId,
          ),
        )
      }
      return
    }
    if (message.type === 'heartbeat' && memberExists(state, message.memberId)) {
      host.peers.set(message.memberId, { ...endpoint, ...capabilities(message) })
      if (message.baseVersion < state.stateVersion) transportSend(host, endpoint)
      return
    }
    if (message.type === 'command') {
      try {
        const result = applyLanCommand(
          host,
          message.memberId,
          message.operationId,
          message.payload as LanCommandPayload,
        )
        const peer = host.peers.get(message.memberId)
        if (peer) {
          // 已提交的操作不能因回执发送失败而向成员报告写入失败。
          try {
            // 发起人落后时直接随回执对账，保持原有操作 ID 确认机制。
            const delta =
              peer.delta && message.baseVersion === state.stateVersion - 1
                ? result.delta
                : undefined
            host.pages.send(peer, updateMessage(host, message.memberId, message.operationId, delta))
          } catch (error) {
            writeLanLog('warn', 'host.response_send_failed', String(error))
          }
        }
      } catch (error) {
        const endpoint = host.peers.get(message.memberId)
        if (endpoint)
          transport.send(endpoint, {
            protocolVersion: 1,
            type: 'error',
            roomId,
            memberId: message.memberId,
            operationId: message.operationId,
            baseVersion: host.state.stateVersion,
            sentAt: Date.now(),
            auth: secret,
            payload: { message: error instanceof Error ? error.message : '局域网操作失败' },
          })
      }
      return
    }
    if (message.type !== 'hello') return
    const payload = message.payload as { nickName?: string; avatarUrl?: string }
    if (!memberExists(state, message.memberId)) {
      try {
        if (state.members.length >= 8) throw new Error('房间已满员')
        const draft = draftState(state)
        const member = {
          memberId: message.memberId,
          nickName: payload.nickName || '牌友',
          avatarUrl: payload.avatarUrl,
          seatNo: draft.members.length + 1,
          role: 'member' as const,
        }
        draft.members.push(member)
        draft.balances.push({ memberId: member.memberId, netCent: 0 })
        if (draft.potEnabled && draft.currentPot?.status === 'open') {
          draft.currentPot.participants.push({
            memberId: member.memberId,
            nickName: member.nickName,
            avatarUrl: member.avatarUrl,
          })
          draft.currentPot.totalCent += draft.potStakeCent
          balance(draft, member.memberId).netCent -= draft.potStakeCent
        }
        commitHost(host, draft, undefined, message)
      } catch (error) {
        transport.send(endpoint, {
          protocolVersion: 1,
          type: 'error',
          roomId,
          memberId: message.memberId,
          operationId: message.operationId,
          baseVersion: state.stateVersion,
          sentAt: Date.now(),
          auth: secret,
          payload: { message: error instanceof Error ? error.message : '局域网入房失败' },
        })
        return
      }
      host.peers.forEach((peer, id) => {
        if (id !== message.memberId) transportSend(host, peer)
      })
      writeLanLog('info', 'host.member_added', {
        memberId: message.memberId,
        seatNo: state.members.length,
      })
    }
    host.peers.set(message.memberId, { ...endpoint, ...capabilities(message) })
    const response = stateMessage(secret, state, 'welcome', message.memberId, message.operationId)
    host.pages.send(endpoint, response)
    writeLanLog('info', 'host.welcome_sent', {
      memberId: message.memberId,
      stateVersion: state.stateVersion,
    })
  })
  return host
}

export async function resumeLanHost(record: LanRoomRecord): Promise<LanHost> {
  const existing = hosts.get(record.state.roomId)
  if (existing) return existing
  if (
    record.state.ownerMemberId !== getLanIdentity().memberId ||
    record.state.status !== 'active'
  ) {
    throw new Error('无法恢复局域网房间')
  }
  return createLanHostInternal(record.state.title, record)
}

export function createLanHost(title = '局域网房间'): Promise<LanHost> {
  if (hostCreationPromise) return hostCreationPromise
  hostCreationPromise = createLanHostInternal(title).finally(() => {
    hostCreationPromise = null
  })
  return hostCreationPromise
}

function memberExists(state: LanRoomState, memberId: string): boolean {
  return state.members.some((member) => member.memberId === memberId)
}

function balance(state: LanRoomState, memberId: string): { memberId: string; netCent: number } {
  const item = state.balances.find((entry) => entry.memberId === memberId)
  if (!item) throw new Error('成员不存在')
  return item
}

function nextPot(state: LanRoomState): LanPotHand {
  const participants = state.members.map((member) => ({
    memberId: member.memberId,
    nickName: member.nickName,
    avatarUrl: member.avatarUrl,
  }))
  participants.forEach((member) => {
    balance(state, member.memberId).netCent -= state.potStakeCent
  })
  return {
    id: `lan_pot_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    roomId: state.roomId,
    roomRound: 1,
    handNo: (state.lastPot?.handNo ?? 0) + 1,
    stakeCent: state.potStakeCent,
    totalCent: state.potStakeCent * participants.length,
    participants,
    status: 'open',
    createdAt: new Date().toISOString(),
  }
}

export function hasLanClaim(
  state: LanRoomState,
  memberId: string,
  operationId: string,
  command: Extract<LanCommandPayload, { kind: 'claim' }>,
): boolean {
  const claim = state.claims.find((item) => item.operationId === operationId)
  return (
    !!claim &&
    claim.type !== 'pot_out' &&
    claim.fromMemberId === memberId &&
    claim.toMemberId === command.toMemberId &&
    claim.amountCent === command.amountCent &&
    (claim.note || '') === (command.note || '')
  )
}

export function applyLanCommand(
  host: LanHost,
  memberId: string,
  operationId: string,
  command: LanCommandPayload,
): { settled: boolean; delta?: LanDelta } {
  if (host.processedOperations.has(operationId)) {
    if (command.kind === 'claim' && !hasLanClaim(host.state, memberId, operationId, command))
      throw new Error('记分内容与原请求不一致')
    return { settled: host.state.status === 'archived' }
  }
  if (!memberExists(host.state, memberId)) throw new Error('成员不存在')
  if (host.state.status !== 'active') throw new Error('房间已结束')
  if (command.kind === 'settle') {
    if (host.state.ownerMemberId !== memberId) throw new Error('仅房主可以结算')
    const hand = host.state.currentPot
    const { expectedPot } = command
    if (
      expectedPot !== undefined &&
      (expectedPot?.handId !== hand?.id || expectedPot?.totalCent !== hand?.totalCent)
    ) {
      throw new Error('底池已变化，请重新确认结算')
    }
    settleLanHost(host, operationId)
    return { settled: true }
  }
  const state = draftState(host.state)
  if (command.kind === 'profile') {
    const nickName = typeof command.nickName === 'string' ? command.nickName.trim() : ''
    if (!nickName || nickName.length > 4 || !PROFILE_AVATARS.includes(command.avatarUrl))
      throw new Error('昵称或头像无效')
    const profile = { nickName, avatarUrl: command.avatarUrl }
    const member = state.members.find((item) => item.memberId === memberId)!
    Object.assign(member, profile)
    for (const hand of [state.currentPot, state.lastPot]) {
      const participant = hand?.participants.find((item) => item.memberId === memberId)
      if (participant) Object.assign(participant, profile)
    }
  } else if (command.kind === 'claim') {
    if (!Number.isInteger(command.amountCent) || command.amountCent <= 0)
      throw new Error('积分必须为正整数')
    if (!memberExists(state, command.toMemberId) || command.toMemberId === memberId)
      throw new Error('收款成员无效')
    balance(state, memberId).netCent -= command.amountCent
    balance(state, command.toMemberId).netCent += command.amountCent
    state.claims.push({
      operationId,
      fromMemberId: memberId,
      toMemberId: command.toMemberId,
      amountCent: command.amountCent,
      note: command.note,
      createdAt: new Date().toISOString(),
      status: 'active',
    })
  } else if (command.kind === 'withdraw') {
    const index = state.claims.findIndex((item) => item.operationId === command.claimId)
    const claim = state.claims[index]
    if (
      !claim ||
      claim.type === 'pot_out' ||
      claim.status !== 'active' ||
      claim.fromMemberId !== memberId ||
      Date.now() - new Date(claim.createdAt).getTime() > 15_000
    )
      throw new Error('流水已不能撤回')
    state.claims[index] = { ...claim, status: 'reversed' }
    balance(state, claim.fromMemberId).netCent += claim.amountCent
    balance(state, claim.toMemberId).netCent -= claim.amountCent
  } else if (command.kind === 'room-voice') {
    throw new Error('局域网模式暂不支持语音播报')
  } else if (command.kind === 'conversion-rate') {
    if (state.ownerMemberId !== memberId || state.conversionRateLocked)
      throw new Error('无权修改换算比例')
    if (!Number.isInteger(command.conversionRate) || command.conversionRate <= 0)
      throw new Error('换算比例无效')
    state.conversionRate = command.conversionRate
    state.conversionRateLocked = true
  } else if (command.kind === 'pot-settings') {
    if (state.ownerMemberId !== memberId || state.potEnabled || state.currentPot)
      throw new Error('底池设置已锁定')
    if (!Number.isInteger(command.stakeCent) || command.stakeCent < 1 || command.stakeCent > 10000)
      throw new Error('底注无效')
    state.potEnabled = command.enabled
    state.potStakeCent = command.stakeCent
    state.currentPot = command.enabled ? nextPot(state) : null
  } else if (command.kind === 'pot-claim') {
    const hand = state.currentPot
    if (!hand || hand.status !== 'open' || hand.id !== command.handId)
      throw new Error('底池已领取或不存在')
    hand.status = 'claimed'
    hand.winnerMemberId = memberId
    hand.claimantMemberId = memberId
    hand.claimedAt = new Date().toISOString()
    balance(state, memberId).netCent += hand.totalCent
    state.claims.push({
      operationId,
      type: 'pot_out',
      potHandId: hand.id,
      fromMemberId: `pot:${hand.id}`,
      toMemberId: memberId,
      amountCent: hand.totalCent,
      note: `第${hand.handNo}把底池`,
      createdAt: hand.claimedAt,
      status: 'active',
    })
    state.lastPot = hand
    state.currentPot = nextPot(state)
  }
  commitHost(host, state, operationId)
  const delta = createDelta(state, command)
  host.peers.forEach((peer) => transportSend(host, peer, peer.delta ? delta : undefined))
  return { settled: false, delta }
}

function updateMessage(
  host: LanHost,
  memberId: string,
  operationId: string,
  delta?: LanDelta,
): LanMessage {
  const { secret, state } = host
  if (!delta)
    return stateMessage(
      secret,
      state,
      state.status === 'archived' ? 'settled' : 'snapshot',
      memberId,
      operationId,
    )
  return {
    protocolVersion: 1,
    type: 'delta',
    roomId: state.roomId,
    memberId,
    operationId,
    baseVersion: delta.stateVersion - 1,
    sentAt: Date.now(),
    auth: secret,
    payload: delta,
  }
}

function transportSend(host: LanHost, endpoint: LanEndpoint, delta?: LanDelta): void {
  try {
    host.pages.send(
      endpoint,
      updateMessage(host, host.state.ownerMemberId, `snapshot_${host.state.stateVersion}`, delta),
    )
  } catch (error) {
    writeLanLog('warn', 'host.snapshot_send_failed', String(error))
  }
}

export function inviteText(host: LanHost): string {
  return encodeInvite(host.invite)
}

export function getLanHost(roomId: string): LanHost | null {
  return hosts.get(roomId) || null
}

function buildSettlement(
  state: LanRoomState,
  settlementId: string,
): NonNullable<LanRoomState['settlement']> {
  const balances = state.balances.map((item) => ({ ...item }))
  const debtors = balances
    .filter((item) => item.netCent < 0)
    .map((item) => ({ ...item, netCent: -item.netCent }))
  const creditors = balances.filter((item) => item.netCent > 0).map((item) => ({ ...item }))
  const plan: Array<{ from: string; to: string; amountCent: number }> = []
  let debtor = 0
  let creditor = 0
  while (debtor < debtors.length && creditor < creditors.length) {
    const amountCent = Math.min(debtors[debtor].netCent, creditors[creditor].netCent)
    if (amountCent > 0)
      plan.push({ from: debtors[debtor].memberId, to: creditors[creditor].memberId, amountCent })
    debtors[debtor].netCent -= amountCent
    creditors[creditor].netCent -= amountCent
    if (debtors[debtor].netCent === 0) debtor += 1
    if (creditors[creditor].netCent === 0) creditor += 1
  }
  return {
    settlementId,
    round: 1,
    balances,
    plan,
    createdAt: new Date().toISOString(),
  }
}

function settlementDraft(source: LanRoomState, settlementId: string) {
  const state = draftState(source)
  // 下一把自动扣下的底注尚未分配，结算前原路退回。
  const hand = state.currentPot
  if (hand?.status === 'open') {
    hand.participants.forEach(({ memberId }) => {
      balance(state, memberId).netCent += hand.stakeCent
    })
    state.currentPot = null
  }
  return { ...state, settlement: buildSettlement(state, settlementId), status: 'archived' as const }
}

export function settleLanHost(
  host: LanHost,
  operationId?: string,
): NonNullable<LanRoomState['settlement']> {
  if (host.state.status === 'archived' && host.state.settlement) return host.state.settlement
  const state = settlementDraft(
    host.state,
    `lan_settle_${Date.now()}_${Math.random().toString(36).slice(2)}`,
  )
  const { settlement } = state
  commitHost(host, state, operationId)
  const message = stateMessage(
    host.secret,
    host.state,
    'settled',
    host.state.ownerMemberId,
    settlement.settlementId,
  )
  // 只向尚未确认持久化的成员重发，单个端点异常不影响其他人。
  const deliver = (attempt: number) => {
    host.peers.forEach((endpoint) => {
      try {
        host.pages.send(endpoint, message)
      } catch (error) {
        writeLanLog('warn', 'host.settlement_send_failed', String(error))
      }
    })
    if (host.peers.size && attempt < 4) setTimeout(() => deliver(attempt + 1), 400 * 2 ** attempt)
  }
  deliver(0)
  writeLanLog('info', 'host.settlement_broadcast', {
    roomId: host.state.roomId,
    stateVersion: host.state.stateVersion,
    peerCount: host.peers.size,
  })
  return settlement
}
