/**
 * 生成幂等 clientToken（§6.2 claims 去重）
 * 简单时间戳 + 随机串，避免引入 uuid 依赖
 */
export function genClientToken(): string {
  return `ct_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}
