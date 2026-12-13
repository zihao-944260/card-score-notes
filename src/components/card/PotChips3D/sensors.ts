import { createTiltTracker, type Tilt, type OrientationSample } from './motion'

/** Serialize start/stop so a late native success cannot restart a hidden canvas. */
export function createMotionInput(onTilt: (tilt: Tilt) => void) {
  const tracker = createTiltTracker()
  let wanted = false
  let preferred: 'orientation' | 'gravity' = 'orientation'
  let running: 'orientation' | 'gravity' | null = null
  let busy = false
  let watchdog: ReturnType<typeof setTimeout> | null = null
  let gravityOrigin: { pitch: number; roll: number } | null = null
  const clearWatchdog = () => {
    if (watchdog) clearTimeout(watchdog)
    watchdog = null
  }
  function onOrientation(sample: OrientationSample) {
    if (!wanted || running !== 'orientation') return
    const tilt = tracker.sample(sample)
    if (!tilt) return
    clearWatchdog()
    onTilt(tilt)
  }
  function onGravity(sample: { x: number; y: number; z: number }) {
    if (!wanted || running !== 'gravity') return
    const length = Math.hypot(sample.x, sample.y, sample.z)
    // Ignore translational jolts instead of treating them as a huge camera turn.
    if (!Number.isFinite(length) || length < 0.75 || length > 1.25) return
    const pitch = Math.atan2(-sample.y, -sample.z)
    const roll = Math.atan2(sample.x, Math.hypot(sample.y, sample.z))
    if (!gravityOrigin) gravityOrigin = { pitch, roll }
    const relative = (angle: number, origin: number) =>
      Math.max(
        -1,
        Math.min(1, Math.atan2(Math.sin(angle - origin), Math.cos(angle - origin)) / 0.4),
      )
    onTilt({ x: relative(pitch, gravityOrigin.pitch), y: relative(roll, gravityOrigin.roll) })
  }
  const offOrientation = () => {
    if (typeof uni.offDeviceMotionChange === 'function') {
      uni.offDeviceMotionChange(
        onOrientation as unknown as Parameters<typeof uni.offDeviceMotionChange>[0],
      )
    }
  }
  function reconcile() {
    if (busy) return
    if (running && (!wanted || running !== preferred)) {
      const stopping = running
      running = null
      busy = true
      clearWatchdog()
      const complete = () => {
        busy = false
        reconcile()
      }
      if (stopping === 'orientation') {
        offOrientation()
        uni.stopDeviceMotionListening({ complete })
      } else {
        uni.offAccelerometerChange(onGravity)
        uni.stopAccelerometer({ complete })
      }
      return
    }
    if (!wanted || running) return
    const starting = preferred
    busy = true
    const success = () => {
      busy = false
      running = starting
      if (wanted && starting === 'orientation') {
        watchdog = setTimeout(() => {
          preferred = 'gravity'
          reconcile()
        }, 1000)
      }
      reconcile()
    }
    const fail = () => {
      busy = false
      if (starting === 'orientation') {
        offOrientation()
        preferred = 'gravity'
      } else {
        uni.offAccelerometerChange(onGravity)
        wanted = false
      }
      reconcile()
    }
    if (starting === 'orientation') {
      if (typeof uni.startDeviceMotionListening !== 'function') {
        fail()
        return
      }
      uni.onDeviceMotionChange(onOrientation)
      uni.startDeviceMotionListening({ interval: 'game', success, fail })
    } else {
      if (typeof uni.startAccelerometer !== 'function') {
        wanted = false
        busy = false
        return
      }
      uni.onAccelerometerChange(onGravity)
      uni.startAccelerometer({ interval: 'game', success, fail })
    }
  }
  return {
    start() {
      if (wanted) return
      tracker.reset()
      gravityOrigin = null
      preferred = 'orientation'
      wanted = true
      reconcile()
    },
    stop() {
      wanted = false
      clearWatchdog()
      tracker.reset()
      gravityOrigin = null
      reconcile()
    },
  }
}
