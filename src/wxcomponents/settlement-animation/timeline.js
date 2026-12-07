/** Shared by the native Worklet player and the development verification harness. */
function sampleTrack(track, time, fallback) {
  'worklet'
  if (!track.length) return fallback
  if (time <= track[0].t) return track[0].v
  for (let i = 1; i < track.length; i++) {
    const end = track[i]
    if (time > end.t) continue
    const start = track[i - 1]
    let u = (time - start.t) / (end.t - start.t)
    const e = start.e
    // Invert cubic-bezier x with bounded bisection. y may overshoot for the entry bounce.
    if (e[0] !== e[1] || e[2] !== e[3]) {
      let low = 0
      let high = 1
      for (let j = 0; j < 12; j++) {
        const mid = (low + high) / 2
        const inv = 1 - mid
        const x = 3 * inv * inv * mid * e[0] + 3 * inv * mid * mid * e[2] + mid * mid * mid
        if (x < u) low = mid
        else high = mid
      }
      const t = (low + high) / 2
      const inv = 1 - t
      u = 3 * inv * inv * t * e[1] + 3 * inv * t * t * e[3] + t * t * t
    }
    const values = []
    for (let j = 0; j < start.v.length; j++) values.push(start.v[j] + (end.v[j] - start.v[j]) * u)
    return values
  }
  return track[track.length - 1].v
}

function motionStyle(transformTrack, opacityTrack, time) {
  'worklet'
  const v = sampleTrack(transformTrack, time, [0, 0, 0, 0, 1, 1, 0])
  const opacity = sampleTrack(opacityTrack, time, [1])[0]
  return {
    transform: `translate(${v[0]}px, ${v[1]}px) rotate(${v[2]}deg) rotateY(${v[3]}deg) scale(${v[4]}, ${v[5]}) skewX(${v[6]}deg)`,
    opacity: Math.max(0, Math.min(1, opacity))
  }
}

module.exports = { sampleTrack, motionStyle }
