import { onMounted, onUnmounted, reactive, watch, type Ref } from 'vue'
import { loadAnimation, setup } from 'lottie-miniprogram'
import { TABBAR_ITEMS, type TabBarKey } from '@/constants/tabbar'
import home from './motion/home.json'
import stats from './motion/stats.json'
import mine from './motion/mine.json'

const animations = { home, stats, mine }
const FPS = 30

// Skyline 的隐藏页面可能取不到屏幕 canvas。三个页面共用离屏渲染结果。
function createRenderer(key: TabBarKey) {
  const data = animations[key]
  const canvas = wx.createOffscreenCanvas({
    type: '2d',
    width: data.w,
    height: data.h,
  }) as WechatMiniprogram.OffscreenCanvas & { toDataURL(): string }
  if (!canvas.toDataURL) throw new Error('当前环境不支持离屏画布导出')
  setup(canvas)
  const player = loadAnimation({
    // Lottie 会原地修改路径，保留原始资源供页面重建。
    animationData: JSON.parse(JSON.stringify(data)),
    loop: false,
    autoplay: false,
    rendererSettings: { context: canvas.getContext('2d') },
  })
  const frames: string[] = []
  function render(frame: number) {
    if (!frames[frame]) {
      player.goToAndStop(frame, true)
      frames[frame] = canvas.toDataURL()
    }
    return frames[frame]
  }
  // 先缓存首尾两帧。播放中断或绘制失败时也能直接显示对应状态。
  try {
    return {
      idle: render(0),
      selected: render(data.op - 1),
      render,
      destroy: () => player.destroy(),
    }
  } catch (error) {
    player.destroy()
    throw error
  }
}

const renderers = new Map<TabBarKey, ReturnType<typeof createRenderer>>()
let mountedBars = 0

export function useTabMotion(key: TabBarKey, active: Ref<TabBarKey>) {
  const icons = reactive<Partial<Record<TabBarKey, string>>>({})
  const data = animations[key]
  const last = data.op - 1
  let timer: ReturnType<typeof setTimeout> | undefined

  function play() {
    clearTimeout(timer)
    const renderer = renderers.get(key)
    if (!renderer) return
    if (active.value !== key) {
      icons[key] = renderer.idle
      return
    }

    const started = Date.now()
    function draw() {
      if (active.value !== key || !renderer) return
      const tick = Math.floor(((Date.now() - started) * FPS) / 1000)
      const frame = Math.min(last, Math.round((tick * data.fr) / FPS))
      try {
        icons[key] = renderer.render(frame)
      } catch (error) {
        console.warn('导航动画绘制失败', error)
        icons[key] = renderer.selected
        return
      }
      if (frame === last) return
      const next = started + Math.ceil(((tick + 1) * 1000) / FPS)
      timer = setTimeout(draw, Math.max(1, next - Date.now()))
    }
    draw()
  }

  watch(active, play)
  onMounted(() => {
    mountedBars++
    for (const item of TABBAR_ITEMS) {
      try {
        const renderer = renderers.get(item.key) ?? createRenderer(item.key)
        icons[item.key] = renderer.idle
        renderers.set(item.key, renderer)
      } catch (error) {
        console.warn('导航图标不可用', item.key, error)
      }
    }
    play()
  })
  onUnmounted(() => {
    clearTimeout(timer)
    if (--mountedBars === 0) {
      renderers.forEach((renderer) => renderer.destroy())
      renderers.clear()
    }
  })
  return icons
}
