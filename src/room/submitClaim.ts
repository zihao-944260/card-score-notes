import { reactive } from 'vue'
import { createClaim, findOwnClaim, type CreateClaimReq } from '@/api/card'
import { ApiError } from '@/api/request'
import { ErrorCode } from '@/constants/error-code'
import { genClientToken } from '@/utils/clientToken'
import { sendLanCommand } from '@/room/lan/client'
import type { RoomMode } from './contracts'

interface Payment extends Omit<CreateClaimReq, 'clientToken'> {
  mode: RoomMode
  roomId: string
  from: string
}

// 关闭再打开面板仍可重试。确认成功后立即释放，允许主动连续记同额。
const pending = reactive(new Map<string, string>())
function keyOf(p: Payment): string {
  return JSON.stringify([p.mode, p.roomId, p.from, p.toOpenId, p.amountCent, p.note || ''])
}
export function isPendingClaim(payment: Payment): boolean {
  return pending.has(keyOf(payment))
}

async function submitServerClaim(
  roomId: string,
  from: string,
  request: CreateClaimReq,
): Promise<number> {
  try {
    return (await createClaim(roomId, request, { silent: true })).seq
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      (error.code !== ErrorCode.SERVER_ERROR && error.code !== ErrorCode.IDEMPOTENT_HIT)
    )
      throw error
    const claim = await findOwnClaim(roomId, request.clientToken)
    if (!claim) {
      if (error.code === ErrorCode.IDEMPOTENT_HIT)
        throw new Error('未能核对原流水，请重试', { cause: error })
      throw error
    }
    if (
      claim.fromOpenId !== from ||
      claim.toOpenId !== request.toOpenId ||
      claim.amountCent !== request.amountCent ||
      (claim.note || '') !== (request.note || '') ||
      claim.type !== 'pay'
    )
      throw new Error('记分内容与原请求不一致', { cause: error })
    return claim.seq
  }
}

export async function submitClaim(payment: Payment): Promise<number> {
  const key = keyOf(payment)
  const clientToken = pending.get(key) ?? genClientToken()
  pending.set(key, clientToken)
  const { roomId, from, toOpenId, amountCent, note } = payment
  let seq = 0
  try {
    if (payment.mode === 'lan') {
      await sendLanCommand(
        roomId,
        { kind: 'claim', toMemberId: toOpenId, amountCent, note },
        clientToken,
      )
    } else {
      seq = await submitServerClaim(roomId, from, { toOpenId, amountCent, note, clientToken })
    }
  } catch (error) {
    if (
      error instanceof ApiError &&
      (error.code === ErrorCode.DUPLICATED ||
        (error.code >= 6001 && error.code !== ErrorCode.IDEMPOTENT_HIT))
    )
      pending.delete(key)
    throw error
  }
  pending.delete(key)
  return seq
}
