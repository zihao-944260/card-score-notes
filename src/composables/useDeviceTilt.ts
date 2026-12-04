/**
 * useDeviceTilt —— 读取设备朝向（DeviceMotion），输出平滑后的"相对倾斜"，驱动"卡片随手机晃动"
 *
 * uni.startDeviceMotionListening + uni.onDeviceMotionChange（微信同名 wx API 的 uni 封装）：
 * 回调直接给 beta/gamma（单位：度），语义就是"手机相对平面的倾斜角"，已滤掉走动/颠簸的加速度噪声。
 *   gamma = 绕 Y 轴（左右歪）→ 映射卡片 rotateY
 *   beta  = 绕 X 轴（前后仰）→ 映射卡片 rotateX
 * 以"首次读到时的朝向"做基准（baseBeta/baseGamma），之后只跟**相对倾斜**动：
 * 不管你怎么拿手机，卡片起点都是平的，动了才晃，手感最自然。
 *
 * interval 用 'ui'（约 60ms/次）：驱动 UI 足够顺滑，又比 'game'（20ms）省一半以上的 setData。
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
/** 静态俯仰基线（deg）：即使不晃也保持"卡片向你浮起"的 3D 感（静止即可见梯形透视） */
const BASE_X = 0
/** 透视距离（px）：数值越小形变越明显 */
const PERSPECTIVE_PX = 900

/**
 * Skyline 的 transform 不支持 perspective() 函数：直接写
 * `perspective(...) rotateX(...) rotateY(...)` 会退化成无透视的仿射压缩（视觉上几乎不动）。
 * 这里在 JS 侧把 P·Rx·Ry 乘好、透视 bake 进 matrix3d（Skyline 支持 matrix3d），
 * 整卡在所有渲染器下都是真透视 3D。返回 column-major 16 元数组。
 */
function tiltMatrix(pitchDeg: number, rollDeg: number): number[] {
  const a = (pitchDeg * Math.PI) / 180
  const b = (rollDeg * Math.PI) / 180
  const ca = Math.cos(a)
  const sa = Math.sin(a)
  const cb = Math.cos(b)
  const sb = Math.sin(b)
  const p = -1 / PERSPECTIVE_PX
  // M = P · Rx · Ry，column-major 序列化（与 CSS matrix3d 参数顺序一致）
  return [
    cb, sa * sb, -ca * sb, -p * ca * sb,
    0, ca, sa, p * sa,
    sb, -sa * cb, ca * cb, p * ca * cb,
    0, 0, 0, 1
  ]
}
const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v))

interface MotionRes {
  alpha?: number | null
  beta?: number | null
  gamma?: number | null
}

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
  const source = ref<'motion' | 'accel' | 'demo' | 'none'>('none')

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
  const motionHandler = (res: MotionRes): void => {
    active.value = true
    source.value = 'motion'
    const b = typeof res.beta === 'number' && isFinite(res.beta) ? res.beta : null
    const g = typeof res.gamma === 'number' && isFinite(res.gamma) ? res.gamma : null
    lastBeta.value = b
    lastGamma.value = g
    if (!logged) {
      logged = true
      console.log(
        '[useDeviceTilt] mode=motion beta/gamma =',
        b,
        g,
        '（有数值=传感器已生效，卡片会随手机倾斜）'
      )
    }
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
    // 基础库 >=2.3.0 才有 DeviceMotion；uni 在 mp-weixin 端直接代理 wx 同名 API
    if (
      typeof uni.startDeviceMotionListening === 'function' &&
      typeof uni.onDeviceMotionChange === 'function'
    ) {
      mode = 'motion'
      console.log('[useDeviceTilt] 启动 DeviceMotion（beta/gamma）')
      uni.startDeviceMotionListening({
        interval: 'ui',
        success: (): void => {
          uni.onDeviceMotionChange(motionHandler)
        },
        fail: (err): void => {
          console.log('[useDeviceTilt] DeviceMotion 启动失败，退回加速度计', err)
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
    if (mode === 'motion') {
      try {
        // 类型包把 off 的回调误标成 GeneralCallbackResult，实际就是注册时的监听函数
        uni.offDeviceMotionChange(
          motionHandler as unknown as UniNamespace.OffDeviceMotionChangeCallback
        )
        uni.stopDeviceMotionListening({ fail: (): void => {} })
      } catch {
        /* noop */
      }
    } else if (mode === 'accel') {
      uni.offAccelerometerChange(accelHandler)
      uni.stopAccelerometer({ fail: (): void => {} })
    }
    mode = 'none'
  }

  onMounted(start)
  onUnmounted(stop)

  // 整卡真 3D：透视已 bake 进 matrix3d（Skyline 不支持 perspective() 函数，直接写会退化成
  // 无透视的仿射压缩、肉眼几乎不动）。旋转各 *0.5 降一档幅度，静态不仰角（BASE_X=0）。
  const cardTransform = computed(
    () => `transform: matrix3d(${tiltMatrix((BASE_X + pitchDeg.value) * 0.5, rollDeg.value * 0.5).map((n) => n.toFixed(6)).join(',')});`
  )
  const parallaxFar = computed(
    () => `transform: translate(${(-rollDeg.value * 0.9).toFixed(2)}px, ${(-pitchDeg.value * 0.9).toFixed(2)}px);`
  )
  const parallaxNear = computed(
    () => `transform: translate(${(rollDeg.value * 0.4).toFixed(2)}px, ${(pitchDeg.value *0.4).toFixed(2)}px);`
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