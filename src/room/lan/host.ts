import type { LanRoomState, LanPotHand } from '@/room/contracts'
import { getLanIdentity, createDisplayCode, createLanRoomId, createLanSecret } from './identity'
import { saveLanRoom, type LanRoomRecord } from './storage'
import { createLanTransport, getLocalIp, type LanTransport } from './transport'
import {
  encodeInvite,
  type LanCommandPayload,
  type LanDiscoveryPayload,
  type LanInvite,
  type LanMessage,
} from './protocol'
import { PROFILE_AVATARS, readLanProfile } from '../../utils/profile'
import { writeLanLog } from './debug'

export interface LanHost extends LanRoomRecord {
  invite: LanInvite
  transport: LanTransport
  peers: Map<string, { ip: string; port: number }>
  processedOperations: Set<string>
}

const hosts = new Map<string, LanHost>()
let hostCreationPromise: Promise<LanHost> | null = null

function persistHost(host: LanHost): void {
  saveLanRoom({
    ref: host.ref,
    state: host.state,
    secret: host.secret,
    hostIp: host.hostIp,
    port: host.port,
    updatedAt: host.updatedAt,
  })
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
    state,
    secret,
    hostIp,
    port,
    updatedAt: new Date().toISOString(),
  }
  saveLanRoom(record)
  const host: LanHost = {
    ...record,
    invite,
    transport,
    peers: new Map(),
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
    if (state.status === 'archived') {
      if (!memberExists(state, message.memberId)) return
      if (message.type === 'ack' && message.operationId === state.settlement?.settlementId) {
        host.peers.delete(message.memberId)
      } else if (message.type === 'heartbeat' || message.type === 'hello') {
        transport.send(endpoint, {
          protocolVersion: 1,
          type: message.type === 'hello' ? 'welcome' : 'settled',
          roomId,
          memberId: state.ownerMemberId,
          operationId: message.operationId,
          baseVersion: state.stateVersion,
          sentAt: Date.now(),
          auth: secret,
          payload: { state },
        })
      }
      return
    }
    if (message.type === 'heartbeat' && memberExists(state, message.memberId)) {
      host.peers.set(message.memberId, endpoint)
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
        const response: LanMessage = {
          protocolVersion: 1,
          type: result.settled ? 'settled' : 'snapshot',
          roomId,
          memberId: message.memberId,
          operationId: message.operationId,
          baseVersion: host.state.stateVersion,
          sentAt: Date.now(),
          auth: secret,
          payload: { state: host.state },
        }
        const endpoint = host.peers.get(message.memberId)
        if (endpoint) transport.send(endpoint, response)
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
    host.peers.set(message.memberId, endpoint)
    writeLanLog('info', 'host.hello_accepted', { memberId: message.memberId, endpoint })
    const payload = message.payload as { nickName?: string; avatarUrl?: string }
    if (!state.members.some((member) => member.memberId === message.memberId)) {
      const member = {
        memberId: message.memberId,
        nickName: payload.nickName || '牌友',
        avatarUrl: payload.avatarUrl,
        seatNo: state.members.length + 1,
        role: 'member' as const,
      }
      state.members.push(member)
      state.balances.push({ memberId: member.memberId, netCent: 0 })
      if (state.potEnabled && state.currentPot?.status === 'open') {
        state.currentPot.participants.push({
          memberId: member.memberId,
          nickName: member.nickName,
          avatarUrl: member.avatarUrl,
        })
        state.currentPot.totalCent += state.potStakeCent
        balance(state, member.memberId).netCent -= state.potStakeCent
      }
      state.stateVersion += 1
      host.updatedAt = new Date().toISOString()
      persistHost(host)
      host.peers.forEach((peer, id) => {
        if (id !== message.memberId) transportSend(host, peer)
      })
      writeLanLog('info', 'host.member_added', { memberId: member.memberId, seatNo: member.seatNo })
    }
    const response: LanMessage = {
      protocolVersion: 1,
      type: 'welcome',
      roomId,
      memberId: message.memberId,
      operationId: message.operationId,
      baseVersion: state.stateVersion,
      sentAt: Date.now(),
      auth: secret,
      payload: { state },
    }
    transport.send(endpoint, response)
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

export function applyLanCommand(
  host: LanHost,
  memberId: string,
  operationId: string,
  command: LanCommandPayload,
): { settled: boolean } {
  if (host.processedOperations.has(operationId))
    return { settled: host.state.status === 'archived' }
  if (!memberExists(host.state, memberId)) throw new Error('成员不存在')
  if (host.state.status !== 'active') throw new Error('房间已结束')
  if (command.kind === 'profile') {
    const nickName = typeof command.nickName === 'string' ? command.nickName.trim() : ''
    if (!nickName || nickName.length > 12 || !PROFILE_AVATARS.includes(command.avatarUrl))
      throw new Error('昵称或头像无效')
    const profile = { nickName, avatarUrl: command.avatarUrl }
    const member = host.state.members.find((item) => item.memberId === memberId)!
    Object.assign(member, profile)
    for (const hand of [host.state.currentPot, host.state.lastPot]) {
      const participant = hand?.participants.find((item) => item.memberId === memberId)
      if (participant) Object.assign(participant, profile)
    }
  } else if (command.kind === 'claim') {
    if (!Number.isInteger(command.amountCent) || command.amountCent <= 0)
      throw new Error('积分必须为正整数')
    if (!memberExists(host.state, command.toMemberId) || command.toMemberId === memberId)
      throw new Error('收款成员无效')
    balance(host.state, memberId).netCent -= command.amountCent
    balance(host.state, command.toMemberId).netCent += command.amountCent
    host.state.claims.push({
      operationId,
      fromMemberId: memberId,
      toMemberId: command.toMemberId,
      amountCent: command.amountCent,
      note: command.note,
      createdAt: new Date().toISOString(),
      status: 'active',
    })
  } else if (command.kind === 'withdraw') {
    const claim = host.state.claims.find((item) => item.operationId === command.claimId)
    if (
      !claim ||
      claim.type === 'pot_out' ||
      claim.status !== 'active' ||
      claim.fromMemberId !== memberId ||
      Date.now() - new Date(claim.createdAt).getTime() > 15_000
    )
      throw new Error('流水已不能撤回')
    claim.status = 'reversed'
    balance(host.state, claim.fromMemberId).netCent += claim.amountCent
    balance(host.state, claim.toMemberId).netCent -= claim.amountCent
  } else if (command.kind === 'conversion-rate') {
    if (host.state.ownerMemberId !== memberId || host.state.conversionRateLocked)
      throw new Error('无权修改换算比例')
    if (!Number.isInteger(command.conversionRate) || command.conversionRate <= 0)
      throw new Error('换算比例无效')
    host.state.conversionRate = command.conversionRate
    host.state.conversionRateLocked = true
  } else if (command.kind === 'pot-settings') {
    if (host.state.ownerMemberId !== memberId || host.state.potEnabled || host.state.currentPot)
      throw new Error('底池设置已锁定')
    if (!Number.isInteger(command.stakeCent) || command.stakeCent < 1 || command.stakeCent > 10000)
      throw new Error('底注无效')
    host.state.potEnabled = command.enabled
    host.state.potStakeCent = command.stakeCent
    host.state.currentPot = command.enabled ? nextPot(host.state) : null
  } else if (command.kind === 'pot-claim') {
    const hand = host.state.currentPot
    if (!hand || hand.status !== 'open' || hand.id !== command.handId)
      throw new Error('底池已领取或不存在')
    hand.status = 'claimed'
    hand.winnerMemberId = memberId
    hand.claimantMemberId = memberId
    hand.claimedAt = new Date().toISOString()
    balance(host.state, memberId).netCent += hand.totalCent
    host.state.claims.push({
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
    host.state.lastPot = hand
    host.state.currentPot = nextPot(host.state)
  } else if (command.kind === 'settle') {
    if (host.state.ownerMemberId !== memberId) throw new Error('仅房主可以结算')
    const hand = host.state.currentPot
    const { expectedPot } = command
    if (
      expectedPot !== undefined &&
      (expectedPot?.handId !== hand?.id || expectedPot?.totalCent !== hand?.totalCent)
    ) {
      throw new Error('底池已变化，请重新确认结算')
    }
    settleLanHost(host)
    host.processedOperations.add(operationId)
    return { settled: true }
  }
  host.state.stateVersion += 1
  host.updatedAt = new Date().toISOString()
  host.processedOperations.add(operationId)
  persistHost(host)
  host.peers.forEach((endpoint) => transportSend(host, endpoint))
  return { settled: false }
}

function transportSend(host: LanHost, endpoint: { ip: string; port: number }): void {
  host.transport.send(endpoint, {
    protocolVersion: 1,
    type: 'snapshot',
    roomId: host.state.roomId,
    memberId: host.state.ownerMemberId,
    operationId: `snapshot_${host.state.stateVersion}`,
    baseVersion: host.state.stateVersion,
    sentAt: Date.now(),
    auth: host.secret,
    payload: { state: host.state },
  })
}

export function inviteText(host: LanHost): string {
  return encodeInvite(host.invite)
}

export function getLanHost(roomId: string): LanHost | null {
  return hosts.get(roomId) || null
}

function buildSettlement(state: LanRoomState): NonNullable<LanRoomState['settlement']> {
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
    settlementId: `lan_settle_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    round: 1,
    balances,
    plan,
    createdAt: new Date().toISOString(),
  }
}

export function settleLanHost(host: LanHost): NonNullable<LanRoomState['settlement']> {
  if (host.state.status === 'archived' && host.state.settlement) return host.state.settlement
  // 下一把自动扣下的底注尚未分配，结算前原路退回。
  const hand = host.state.currentPot
  if (hand?.status === 'open') {
    hand.participants.forEach(({ memberId }) => {
      balance(host.state, memberId).netCent += hand.stakeCent
    })
    host.state.currentPot = null
  }
  const settlement = buildSettlement(host.state)
  host.state.settlement = settlement
  host.state.status = 'archived'
  host.state.stateVersion += 1
  host.updatedAt = settlement.createdAt
  persistHost(host)
  const message: LanMessage = {
    protocolVersion: 1,
    type: 'settled',
    roomId: host.state.roomId,
    memberId: host.state.ownerMemberId,
    operationId: settlement.settlementId,
    baseVersion: host.state.stateVersion,
    sentAt: Date.now(),
    auth: host.secret,
    payload: { state: host.state },
  }
  // 只向尚未确认持久化的成员重发，单个端点异常不影响其他人。
  const deliver = (attempt: number) => {
    host.peers.forEach((endpoint) => {
      try {
        host.transport.send(endpoint, message)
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
