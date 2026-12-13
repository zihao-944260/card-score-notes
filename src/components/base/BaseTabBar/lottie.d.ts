declare module 'lottie-miniprogram' {
  export function setup(canvas: WechatMiniprogram.OffscreenCanvas): void
  export function loadAnimation(options: {
    animationData: object
    loop: boolean
    autoplay: boolean
    rendererSettings: { context: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D }
  }): {
    goToAndStop(frame: number, isFrame: boolean): void
    destroy(): void
  }
}
