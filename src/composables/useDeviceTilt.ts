/**
 * useDeviceTilt —— 读取设备朝向（DeviceMotion），输出平滑后的"相对倾斜"，驱动"卡片随手机晃动"
 *
 * 首选 wx.startDeviceMotionListening / wx.onDeviceMotionListening：直接给 beta/gamma（单位：度）
 * 两个朝向角，语义就是"手机相对平面的倾斜角"，且已滤掉走动/颠簸的加速度噪声。
 *   gamma = 绕 Y 轴（左右歪）→ 映射卡片 rotateY
 *   beta  = 绕 X 轴（前后仰）→ 映射卡片 rotateX
 * 以"首次读到时的朝向"做基准（baseBeta/baseGamma），之后只跟**相对倾斜**动：
 * 不管你怎么拿手机，卡片起点都是平的，动了才晃，手感最自然。
 *
 * 兜底：旧基础库（<2.3.0）没有 DeviceMotion，退回加速度计 uni.startAccelerometer。
 *
 * 实测（Skyline 截图）确认 Skyline 支持 CSS 3D 透视（perspective + rotateX/rotateY），整卡走真 3D。
 * 静态保留轻微俯仰 BASE_X 让卡片不晃时也有悬浮感。
 *
 * 注意：模拟器无传感器 → 只有静态俯仰、不晃；真机才有随手机晃动的效果。
 */
import { computed, onMounted, onUnmounted, ref, type Ref } from 'vue'

const G = 9.8
/** 静态俯仰基线（deg）：即使不晃也保持轻微"卡片向你浮起"的 3D 感 */
const BASE_X = 6
/** 透视距离（px）：数值越小形变越明显 */
const PERSPECTIVE_PX = 900
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

type WxGlobal = {
  startDeviceMotionListening?: (o: {
    interval?: string
    success?: () => void
    fail?: () => void
  }) => void
  onDeviceMotionListening?: (cb: (res: { beta?: number; gamma?: number }) => void) => void
  offDeviceMotionListening?: (cb: (res: { beta?: number; gamma?: number }) => void) => void
  stopDeviceMotionListening?: () => void
}
// 微信小程序运行时 wx 是"裸全局变量"，部分机型（iOS JSCore）没有 globalThis，
// 故用裸 wx + typeof 守卫取值，避免取不到 / 抛错导致整条传感器失效。
declare const wx: unknown
const wxApi: WxGlobal | undefined =
  typeof wx !== 'undefined' ? (wx as WxGlobal) : undefined

export interface UseDeviceTilt {
  /** 左右倾斜（deg），驱动卡片 rotateY */
  rollDeg: Ref<number>
  /** 前后倾斜（deg），驱动卡片 rotateX */
  pitchDeg: Ref<number>
  active: Ref<boolean>
  /** 整卡 3D transform（perspective + rotateX/rotateY + 轻微静态俯仰），Skyline 已实测支持 */
  cardTransform: Ref<string>
  /** 子层反相视差（制造纵深错觉） */
  parallaxFar: Ref<string>
  /** 近层（奖杯等要"浮起"的元素）反向更强视差 */
  parallaxNear: Ref<string>
  /** 实时原始 beta/gamma（度，未做基准/缩放），用于真机验证传感器是否出数 */
  lastBeta: Ref<number | null>
  lastGamma: Ref<number | null>
  /** 当前数据源：motion / accel / demo / none（诊断用） */
  source: Ref<'motion' | 'accel' | 'demo' | 'none'>
  start(): void
  stop(): void
  /** 演示模式：用定时器持续摆 rotateX/rotateY，先确认 3D 效果（不依赖传感器） */
  startDemo(): void
  stopDemo(): void
}

export function useDeviceTilt(maxDeg = 12, sensitivity = 0.8): UseDeviceTilt {
  const rollDeg = ref(0)
  const pitchDeg = ref(0)
  const active = ref(false)
  const lastBeta = ref<number | null>(null)
  const lastGamma = ref<number | null>(null)
  const source = ref<'motion' | 'accel' | 'none'>('none')

  let running = false
  let mode: 'motion' | 'accel' | 'none' = 'none'
  let sRoll = 0
  let sPitch = 0
  let baseBeta: number | null = null
  let baseGamma: number | null = null
  let logged = false
  let demoTimer: ReturnType<typeof setInterval> | null = null

  /** 演示模式：定时器驱动 rotateX/rotateY 摆动，用于先确认 3D 效果 */
  const DEMO_AMP_Y = 14
  const DEMO_AMP_X = 9
  function startDemo(): void {
    if (demoTimer !== null) return
    source.value = 'demo'
    const t0 = Date.now()
    demoTimer = setInterval((): void => {
      const t = (Date.now() - t0) / 1000
      rollDeg.value = Math.sin(t * 1.1) * DEMO_AMP_Y
      pitchDeg.value = Math.sin(t * 0.75 + 1.1) * DEMO_AMP_X
      active.value = true
    }, 30)
  }
  function stopDemo(): void {
    if (demoTimer !== null) {
      clearInterval(demoTimer)
      demoTimer = null
    }
  }

  /** DeviceMotion 回调：用 beta/gamma（度）相对基准驱动 */
  const motionHandler = (res: { beta?: number; gamma?: number }): void => {
    active.value = true
    source.value = 'motion'
    lastBeta.value = typeof res.beta === 'number' ? res.beta : null
    lastGamma.value = typeof res.gamma === 'number' ? res.gamma : null
    if (!logged) {
      logged = true
      console.log(
        '[useDeviceTilt] mode=motion beta/gamma =',
        res.beta,
        res.gamma,
        '（有数值=传感器已生效，卡片会随手机倾斜）'
      )
    }
    const b = typeof res.beta === 'number' && isFinite(res.beta) ? res.beta : null
    const g = typeof res.gamma === 'number' && isFinite(res.gamma) ? res.gamma : null
    if (b !== null) baseBeta = baseBeta === null ? b : baseBeta
    if (g !== null) baseGamma = baseGamma === null ? g : baseGamma
    const targetRoll =
      g !== null && baseGamma !== null
        ? clamp((g - baseGamma) * sensitivity, -maxDeg, maxDeg)
        : 0
    const targetPitch =
      b !== null && baseBeta !== null
        ? clamp((b - baseBeta) * sensitivity, -maxDeg, maxDeg)
        : 0
    sRoll += (targetRoll - sRoll) * 0.15
    sPitch += (targetPitch - sPitch) * 0.15
    rollDeg.value = sRoll
    pitchDeg.value = sPitch
  }

  /** 加速度计兜底回调 */
  const accelHandler = (res: { x: number; y: number; z: number }): void => {
    active.value = true
    source.value = 'accel'
    const rx = clamp(res.x / G, -1, 1)
    const ry = clamp(res.y / G, -1, 1)
    sRoll += (rx - sRoll) * 0.15
    sPitch += (ry - sPitch) * 0.15
    rollDeg.value = clamp(sRoll * maxDeg, -maxDeg, maxDeg)
    pitchDeg.value = clamp(sPitch * maxDeg, -maxDeg, maxDeg)
  }

  function startAccelerometer(): void {
    mode = 'accel'
    uni.startAccelerometer({
      interval: 'game',
      success: (): void => {
        uni.onAccelerometerChange(accelHandler)
      },
      fail: (): void => {
        running = false
        mode = 'none'
      }
    })
  }

  function start(): void {
    if (running) return
    running = true
    if (wxApi && typeof wxApi.startDeviceMotionListening === 'function') {
      mode = 'motion'
      console.log('[useDeviceTilt] 启动 DeviceMotion（beta/gamma）')
      wxApi.startDeviceMotionListening({
        interval: 'game',
        success: (): void => {
          wxApi.onDeviceMotionListening?.(motionHandler)
        },
        fail: (): void => {
          console.log('[useDeviceTilt] DeviceMotion 启动失败，退回加速度计')
          // 启动失败 → 退回加速度计
          if (mode === 'motion') startAccelerometer()
        }
      })
    } else {
      console.log('[useDeviceTilt] 无 startDeviceMotionListening，用加速度计')
      startAccelerometer()
    }
  }

  function stop(): void {
    stopDemo()
    running = false
    sRoll = 0
    sPitch = 0
    baseBeta = null
    baseGamma = null
    rollDeg.value = 0
    pitchDeg.value = 0
    active.value = false
    lastBeta.value = null
    lastGamma.value = null
    source.value = 'none'
    if (mode === 'motion' && wxApi) {
      try {
        wxApi.offDeviceMotionListening?.(motionHandler)
        wxApi.stopDeviceMotionListening?.()
      } catch {
        /* noop */
      }
    } else if (mode === 'accel') {
      uni.offAccelerometerChange(accelHandler)
      uni.stopAccelerometer()
    }
    mode = 'none'
  }

  onMounted(start)
  onUnmounted(stop)

  const cardTransform = computed(
    () =>
      `perspective(${PERSPECTIVE_PX}px) rotateX(${(BASE_X + pitchDeg.value).toFixed(2)}deg) rotateY(${rollDeg.value.toFixed(2)}deg)`
  )
  const parallaxFar = computed(
    () => `transform: translate(${(-rollDeg.value * 0.9).toFixed(2)}px, ${(-pitchDeg.value * 0.9).toFixed(2)}px);`
  )
  const parallaxNear = computed(
    () => `transform: translate(${(rollDeg.value * 1.8).toFixed(2)}px, ${(pitchDeg.value * 1.8).toFixed(2)}px);`
  )

  return {
    rollDeg,
    pitchDeg,
    active,
    cardTransform,
    parallaxFar,
    parallaxNear,
    lastBeta,
    lastGamma,
    source,
    start,
    stop,
    startDemo,
    stopDemo
  }
}
