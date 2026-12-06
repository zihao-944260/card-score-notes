/**
 * 错误码（§6.5 6xxx 段）
 */
export const ErrorCode = {
  OK: 0,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  DUPLICATED: 409,
  SERVER_ERROR: 500,
  /** 房号不存在/二维码过期 */
  ROOM_NOT_FOUND: 6001,
  /** 房间满员 */
  ROOM_FULL: 6002,
  /** 非成员 */
  NOT_MEMBER: 6003,
  /** 仅房主可结算 */
  NOT_OWNER: 6004,
  /** 金额非整数/非法 */
  INVALID_AMOUNT: 6005,
  /** 非本人支出(creator≠from) */
  NOT_SELF_PAY: 6006,
  /** 幂等命中(重复提交) */
  IDEMPOTENT_HIT: 6007,
  /** 房间已归档 */
  ROOM_ARCHIVED: 6008,
  /** 单笔超上限 */
  AMOUNT_EXCEEDED: 6009,
} as const

export type ErrorCodeT = (typeof ErrorCode)[keyof typeof ErrorCode]
