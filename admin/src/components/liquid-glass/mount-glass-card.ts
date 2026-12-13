/** Vue adapter for LeiBox GlassCard (Bilal Abdullah Gürşen, MIT). See ./LICENSE. */
import { drawDom } from './dom-snapshot'
import { getGlassEngine, type GlassLens, type GlassView, type Rgb } from './engine'

type Options = {
  light?: boolean
  live?: boolean
  tint?: number
  backdrop?: Element
  backdropCanvas?: () => HTMLCanvasElement | null
}

export function mountGlassCard(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  options: Options = {},
) {
  const ctx = canvas.getContext('2d')
  const engine = getGlassEngine()
  if (!ctx || !engine) return () => {}

  let visible = true
  let raf = 0
  let lastFrame = 0
  const pad = 8
  const root = options.backdrop ?? document.body
  const light = () => options.light || !document.documentElement.classList.contains('dark')
  const wake = () => {
    view.dirty = true
    engine.wake()
  }

  const view: GlassView = {
    canvas,
    ctx,
    dirty: true,
    visible: true,
    step: () => false,
    lens: (): GlassLens | null => {
      const width = host.offsetWidth
      const height = host.offsetHeight
      if (width < 2 || height < 2) return null
      const rect = host.getBoundingClientRect()
      const pale = light()
      const color: Rgb = pale ? [1, 1, 1] : [40 / 255, 40 / 255, 40 / 255]
      const tint = options.tint ?? 0.62
      const surface: Rgb = pale ? [1, 1, 1] : [0.12, 0.13, 0.15]
      const radius = parseFloat(getComputedStyle(host).borderTopLeftRadius) || 28
      return {
        left: -pad - host.clientLeft,
        top: -pad - host.clientTop,
        width: width + pad * 2,
        height: height + pad * 2,
        unit: height / 120,
        cx: pad + width / 2,
        cy: pad + height / 2,
        hx: width / 2,
        hy: height / 2,
        radius,
        bodyX: 0,
        bevel: 42,
        shadow: 0,
        shadowSoftness: 0,
        shadowOffset: 0,
        strength: 0.0001,
        color,
        surface,
        edgeClear: 0.2,
        border: pale ? undefined : [1, 1, 1],
        borderAlpha: pale ? 0 : 0.45,
        borderWidth: 0.95,
        outline: pale ? undefined : { color: [0, 0, 0], alpha: 0.17, width: 0.1 },
        cursorLight: false,
        pointerLight: false,
        tune: {
          rim: 0,
          fresnel: 0,
          inner: 0,
          reflection: 0,
          caustic: 0,
          mirror: 0,
          saturation: 1.5,
          bendDepth: 0.7,
          bendCurve: 12,
          frostEdge: 1,
        },
        refraction: {
          paint: (back) => {
            back.fillStyle = pale ? '#fff' : '#202226'
            back.fillRect(0, 0, width + pad * 2, height + pad * 2)
            const source = options.backdropCanvas?.()
            if (source?.width && source.height) {
              const scene = source.getBoundingClientRect()
              back.save()
              back.filter = getComputedStyle(source).filter
              back.drawImage(
                source,
                scene.left - rect.left + pad,
                scene.top - rect.top + pad,
                scene.width,
                scene.height,
              )
              back.restore()
            } else {
              drawDom(back, root, {
                origin: { left: rect.left - pad, top: rect.top - pad },
                region: {
                  left: rect.left - pad,
                  top: rect.top - pad,
                  right: rect.right + pad,
                  bottom: rect.bottom + pad,
                },
                skip: (element) => element === host || element.hasAttribute('data-glass-skip'),
                onStale: wake,
              })
            }
          },
          refract: 0,
          magnify: 0,
          dispersion: 0,
          blurCenter: 0.35,
          blurEdge: 2.2,
          frost: tint,
          blur: 3,
          blurMix: 1,
          radial: 0.065,
        },
        screenX: rect.left + rect.width / 2,
        screenY: rect.top + rect.height / 2,
        scale: rect.width / width,
      }
    },
    drawn: () => {
      host.dataset.glassReady = ''
    },
    lost: () => {
      delete host.dataset.glassReady
    },
  }

  const tick = (now: number) => {
    if (!visible) return
    if (now - lastFrame >= 1000 / 30) {
      lastFrame = now
      view.repaint = true
      engine.wake()
    }
    raf = requestAnimationFrame(tick)
  }
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    view.visible = visible
    wake()
    cancelAnimationFrame(raf)
    if (visible && options.live) raf = requestAnimationFrame(tick)
  })
  const resize = new ResizeObserver(wake)
  observer.observe(host)
  resize.observe(host)
  engine.add(view)
  if (options.live) raf = requestAnimationFrame(tick)

  return () => {
    cancelAnimationFrame(raf)
    observer.disconnect()
    resize.disconnect()
    engine.remove(view)
    delete host.dataset.glassReady
  }
}
