export function decodeScene(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

// 首页扫码和小程序码中转页共用房号格式，保留各入口自己的解码、去空格顺序。
export function sceneRoomCode(scene: string): string | undefined {
  return scene.match(/(?:^|&)code=(\d{4})(?:&|$)/)?.[1] || scene.match(/^\d{4}$/)?.[0]
}
