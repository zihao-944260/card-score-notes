/**
 * 扑克牌展示常量 —— 房间列表 / 战绩卡片前的装饰扑克牌统一从这里取，
 * 避免各页面各写一套。点数 A-K、花色四种，按行号做确定性伪随机取值，
 * 不同行牌面随机分布，同一行渲染重跑时保持不变。
 */
export const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const
export const CARD_SUITS = ['♠', '♦', '♣', '♥'] as const
export const RED_SUITS: readonly string[] = CARD_SUITS.filter((s) => s === '♦' || s === '♥')

export function cardFaceAt(index: number) {
  // 以行号为种子的确定性伪随机：不同行牌面随机分布，同一行重渲染不闪跳。
  let h = Math.imul(index + 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  const rank = CARD_RANKS[Math.abs(h) % CARD_RANKS.length]
  const suit = CARD_SUITS[(h >>> 8) % CARD_SUITS.length]
  return {
    rank,
    suit,
    red: RED_SUITS.includes(suit),
  }
}
