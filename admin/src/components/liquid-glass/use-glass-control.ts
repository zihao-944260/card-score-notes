import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { mountGlassControl, type ControlKind } from './mount-glass-control'

/** Keep Element Plus behaviour while drawing the LeiBox refraction behind its content. */
export function useGlassControl(
  kind: ControlKind,
  selector?: string,
  options: {
    filled?: () => boolean
    menu?: () => HTMLElement | null
    expanded?: () => boolean
    instant?: () => boolean
  } = {},
) {
  const element = ref<{ $el?: HTMLElement } | HTMLElement | null>(null)
  let cleanup: (() => void) | undefined
  onMounted(async () => {
    await nextTick()
    const root = element.value instanceof HTMLElement ? element.value : element.value?.$el
    const host = selector ? root?.querySelector<HTMLElement>(selector) : root
    if (!host) return
    const canvas = document.createElement('canvas')
    canvas.className = 'glass-control__canvas'
    canvas.setAttribute('aria-hidden', 'true')
    host.prepend(canvas)
    cleanup = mountGlassControl(host, canvas, kind, options)
    const previous = cleanup
    cleanup = () => {
      previous()
      canvas.remove()
    }
  })
  onBeforeUnmount(() => cleanup?.())
  return element
}
