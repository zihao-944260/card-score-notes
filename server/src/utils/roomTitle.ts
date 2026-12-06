const ROOM_TITLES = [
  '杀熟局',
  '千手局',
  '大冤种局',
  '人情世故局',
  '互相伤害局',
  '朋友别走局',
  '嘴硬局',
  '不服再来局',
  '牌品见人品局',
  '绝不赖账局',
  '破产体验局',
  '冤家路窄局',
  '只记不赖局',
  '见好就收局',
  '天胡做梦局',
  '谁都别想跑局',
  '这把稳了局',
  '翻盘局',
  '好运借我局',
  '账要算清局',
] as const

export function generateRoomTitle(): string {
  return ROOM_TITLES[Math.floor(Math.random() * ROOM_TITLES.length)]
}
