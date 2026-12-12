/** Vue control adapter for Liquid Glass UI by Bilal Abdullah Gürşen (MIT, see LICENSE).
 * Optics and spring values follow glass-layer.tsx / glass-input.tsx upstream.
 */
import { drawAround, drawDom } from './dom-snapshot'
import {
  DESIGN_HEIGHT,
  GOOEY,
  SPRINGS,
  getGlassEngine,
  stepSpring,
  surfaceColorOf,
  type GlassLens,
  type GlassView,
  type Spring,
} from './engine'

export type ControlKind = 'button' | 'input' | 'select'
export function mountGlassControl(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  kind: ControlKind,
  options: {
    filled?: () => boolean
    menu?: () => HTMLElement | null
    expanded?: () => boolean
    instant?: () => boolean
  } = {},
) {
  const engine = getGlassEngine()
  const ctx = canvas.getContext('2d')
  if (!engine || !ctx) return () => {}
  const isButton = kind === 'button'
  const isInput = kind === 'input'
  const tint = isInput ? 0.74 : 0.6
  const blur = isInput ? 3.5 : 0
  const pad = isInput ? 82 : 32
  const hoverX: Spring = { x: 0, v: 0 }
  const hoverY: Spring = { x: 0, v: 0 }
  const press: Spring = { x: 0, v: 0 }
  const scale: Spring = { x: 1, v: 0 }
  const drop: Spring = { x: 0, v: 0 }
  const popup: Spring = { x: 0, v: 0 }
  const bridge: Spring = { x: 0, v: 0 }
  const recoil: Spring = { x: 0, v: 0 }
  let wasJoined = false
  let snapped = false
  let hovered = false
  let pressed = false
  let visible = true
  let lastPaint = 0
  let lastLive = 0
  let raf = 0
  const live = !!host.closest('.login')
  let cached = document.createElement('canvas')
  let cacheCtx = cached.getContext('2d')
  const wake = () => {
    view.dirty = true
    engine.wake()
  }
  const onEnter = () => {
    hovered = true
    wake()
  }
  const onLeave = () => {
    hovered = false
    pressed = false
    wake()
  }
  const onDown = () => {
    pressed = true
    wake()
  }
  const onUp = () => {
    pressed = false
    wake()
  }
  host.addEventListener('pointerenter', onEnter)
  host.addEventListener('pointerleave', onLeave)
  host.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)
  const view: GlassView = {
    canvas,
    ctx,
    visible: true,
    dirty: true,
    button: isButton || kind === 'select',
    pull: isButton || kind === 'select',
    grow: 1,
    step: (dt, reduced) => {
      const expanded = !!options.expanded?.()
      const out = !!options.filled?.()
      const revealItems = () => {
        if (kind !== 'select') return
        const menu = options.menu?.()
        const count = menu?.querySelectorAll('[role="option"]').length ?? 0
        const reveal = expanded
          ? Math.max(0, popup.x - GOOEY.itemsAt) * (1 / Math.max(0.001, 1 - GOOEY.itemsAt))
          : 0
        menu?.style.setProperty(
          '--glass-items',
          String(reveal * (count * GOOEY.itemsGap + GOOEY.itemsFade)),
        )
        menu?.style.setProperty('--glass-gap', String(GOOEY.itemsGap))
        menu?.style.setProperty('--glass-fade', String(GOOEY.itemsFade))
      }
      if (reduced || options.instant?.()) {
        hoverX.x = hoverY.x = press.x = drop.x = 0
        popup.x = expanded ? 1 : 0
        bridge.x = 0
        recoil.x = 0
        scale.x = 1
        view.grow = 1
        revealItems()
        return false
      }
      const moving = [
        stepSpring(hoverX, hovered ? 1 : 0, SPRINGS.hoverX, dt),
        stepSpring(hoverY, hovered ? 1 : 0, SPRINGS.hoverY, dt),
        stepSpring(press, pressed || !!view.held ? 1 : 0, SPRINGS.press, dt),
        stepSpring(
          scale,
          !isInput && (pressed || !!view.held) ? 1.08 : !isInput && hovered ? 1.04 : 1,
          SPRINGS.press,
          dt,
        ),
        stepSpring(drop, out ? 1 : 0, out ? SPRINGS.dropletOut : SPRINGS.dropletIn, dt),
        stepSpring(
          popup,
          expanded ? 1 : 0,
          expanded
            ? { omega: GOOEY.openSpeed, zeta: GOOEY.openDamping }
            : { omega: GOOEY.closeSpeed, zeta: 0.7 },
          dt,
        ),
        stepSpring(
          bridge,
          expanded && popup.x < GOOEY.detachAt ? 1 : expanded ? 0 : popup.x > 0.004 ? 1 : 0,
          expanded && popup.x >= GOOEY.detachAt
            ? { omega: GOOEY.snapSpeed, zeta: 1 }
            : { omega: 28, zeta: 1 },
          dt,
        ),
        stepSpring(
          recoil,
          0,
          { omega: GOOEY.recoilSpeed / Math.sqrt(GOOEY.weight), zeta: 0.999 },
          dt,
        ),
      ].some(Boolean)
      revealItems()
      view.grow = scale.x
      return moving
    },
    lens: (): GlassLens | null => {
      const expanded = !!options.expanded?.()
      const w = host.offsetWidth
      const h = host.offsetHeight
      if (w < 2 || h < 2) return null
      const rect = host.getBoundingClientRect()
      const dark = document.documentElement.classList.contains('dark') && !host.closest('.login')
      const surfaceColor = engine.resolveColor(surfaceColorOf(host.parentElement))
      const surface: [number, number, number] = [surfaceColor[0], surfaceColor[1], surfaceColor[2]]
      const color: [number, number, number] = dark ? [0, 0, 0] : [1, 1, 1]
      const p = Math.max(0, Math.min(1, press.x))
      const unit = h / DESIGN_HEIGHT
      const grow = h * 0.08
      const out = isInput ? Math.max(0, Math.min(1.06, drop.x)) : 0
      const pull = h * 1.25 * out
      const hy = h / 2 + grow * hoverY.x
      const menu = options.menu?.()
      const menuRect = menu?.getBoundingClientRect()
      const menuHeight = menuRect?.height ?? 0
      const menuGap = menuRect ? Math.max(0, menuRect.top - rect.bottom) : 10
      const bottom = isInput ? 140 : Math.max(56, menuHeight + menuGap + pad)
      const body: GlassLens = {
        left: -pad - host.clientLeft,
        top: -pad - host.clientTop,
        width: w + pad * 2 + (isInput ? h * 0.3 : 0),
        height: h + pad + bottom,
        unit,
        cx: pad + w / 2,
        cy: pad + h / 2,
        hx: (w / 2 - pull / 2 + grow * hoverX.x) / Math.max(0.5, scale.x),
        hy: hy / Math.max(0.5, scale.x),
        radius: parseFloat(getComputedStyle(host).borderTopLeftRadius) || 999,
        bodyX: -pull / 2,
        droplet:
          out > 0.001
            ? {
                x: w / 2 - h / 2,
                r: hy,
                k: h * 0.34 * Math.min(1, out * 6) * (1 - Math.max(0, (out - 0.8) * 5)),
              }
            : undefined,
        bevel: 42 + 20 * p,
        shadow: 0.035 * (0.55 + 0.45 * p),
        shadowSoftness: 34 * (0.6 + 0.4 * p) * (isInput ? 1.5 : 1),
        shadowOffset: 22 * (0.5 + 0.5 * p),
        shadowFlush: isInput,
        strength: 1,
        color,
        surface,
        edgeClear: 0.2,
        cursorLight: true,
        pointerLight: true,
        outline: isInput ? { color: [0, 0, 0], alpha: 0.13, width: 0.85 } : undefined,
        tune: isInput
          ? {
              inner: 0.25,
              reflection: 0.25,
              caustic: 0.25,
              rim: 0.75,
              mirror: 0.25,
              saturation: 2,
            }
          : undefined,
        reflection: {
          height: h,
          paint: (around, reach) =>
            drawAround(
              around,
              host.closest('.login') ?? document.body,
              {
                left: rect.left - pad,
                top: rect.top - pad,
                width: w + pad * 2,
                height: h + pad + bottom,
              },
              reach,
              { skip: (el) => el === host || el.hasAttribute('data-glass-skip'), onStale: wake },
            ),
        },
        refraction: {
          paint: (back) => {
            const source = host
              .closest('.login')
              ?.querySelector('[data-motion-surface]')
              ?.shadowRoot?.querySelector<HTMLCanvasElement>('.ao-canvas')
            back.fillStyle = dark ? '#202226' : '#fff'
            back.fillRect(0, 0, w + pad * 2, h + pad + bottom)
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
            } else if (cacheCtx) {
              const now = performance.now()
              if (
                now - lastPaint > 120 ||
                cached.width !== back.canvas.width ||
                cached.height !== back.canvas.height
              ) {
                cached.width = back.canvas.width
                cached.height = back.canvas.height
                cacheCtx = cached.getContext('2d')
                cacheCtx?.clearRect(0, 0, cached.width, cached.height)
                if (cacheCtx)
                  drawDom(cacheCtx, document.body, {
                    origin: { left: rect.left - pad, top: rect.top - pad },
                    region: {
                      left: rect.left - pad,
                      top: rect.top - pad,
                      right: rect.right + pad,
                      bottom: rect.bottom + bottom,
                    },
                    skip: (el) => el === host || el.hasAttribute('data-glass-skip'),
                    onStale: wake,
                  })
                lastPaint = now
              }
              back.drawImage(cached, 0, 0)
            }
          },
          refract: 44 - 7 * p,
          magnify: 0,
          dispersion: 0.12,
          blurCenter: 0.35,
          blurEdge: 2.2,
          frost: tint,
          blur,
        },
        screenX: rect.left + rect.width / 2,
        screenY: rect.top + rect.height / 2,
        scale: rect.width / w,
      }
      if (menuRect && popup.x > 0.001) {
        const t = Math.max(0, Math.min(1, popup.x))
        const smooth = (v: number) => {
          const q = Math.max(0, Math.min(1, v))
          return q * q * (3 - 2 * q)
        }
        const edge = h
        const panelNear = menuRect.top - rect.top
        const panelFar = menuRect.bottom - rect.top
        const near = edge - 6 + (panelNear - GOOEY.neckPull * bridge.x - edge + 6) * smooth(t / 0.3)
        const far = edge - 1 + (panelFar - edge + 1) * popup.x
        const blobHy = Math.max((far - near) / 2, 0.5)
        const joined =
          GOOEY.neckSoftness * bridge.x * smooth((far - edge) / 90) > 2 * Math.max(near - h, 0)
        if (wasJoined && !joined && expanded && !snapped) {
          snapped = true
          recoil.v += GOOEY.kick / GOOEY.weight
        }
        if (!expanded) snapped = false
        wasJoined = joined
        body.blob = {
          x: (menuRect.left - rect.left + menuRect.width / 2 - w / 2) * t,
          y: (near + far) / 2 - h / 2 + recoil.x * GOOEY.panelJolt,
          hx: w * 0.3 + (menuRect.width / 2 - w * 0.3) * t,
          hy: blobHy,
          r: Math.min(24 * (1 + 0.8 * bridge.x), blobHy),
          k: Math.max(0.05, GOOEY.neckSoftness * bridge.x * smooth((far - edge) / 90)),
          neck: { x: 0, w: Math.max(w * (0.2 + 0.4 * Math.min(1, bridge.x)), h * GOOEY.smallNeck) },
          material: {
            frost: 0.6,
            blur: 10.25,
            saturation: 1.5,
            bendCurve: 12,
            bendDepth: 0.7,
            borderAlpha: dark ? 0.79 : 0.08,
            borderWidth: 0.3,
          },
        }
      }
      return body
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
    if (now - lastLive >= 1000 / 30) {
      lastLive = now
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
    if (visible && live) raf = requestAnimationFrame(tick)
  })
  const resize = new ResizeObserver(wake)
  const mutation = new MutationObserver(wake)
  observer.observe(host)
  resize.observe(host)
  mutation.observe(host, { childList: true, attributes: true, attributeFilter: ['data-open'] })
  engine.add(view)
  if (live) raf = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(raf)
    observer.disconnect()
    resize.disconnect()
    mutation.disconnect()
    host.removeEventListener('pointerenter', onEnter)
    host.removeEventListener('pointerleave', onLeave)
    host.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    engine.remove(view)
    delete host.dataset.glassReady
  }
}
