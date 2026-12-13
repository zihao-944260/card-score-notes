export interface OrientationSample {
  alpha: number
  beta: number
  gamma: number
}
export interface Tilt {
  x: number
  y: number
}
type Quaternion = [number, number, number, number]
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
function multiply(a: Quaternion, b: Quaternion): Quaternion {
  const [ax, ay, az, aw] = a,
    [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}
/** Device orientation uses intrinsic Z-X-Y rotations, in radians. */
function orientation({ alpha, beta, gamma }: OrientationSample): Quaternion {
  return multiply(
    multiply(
      [0, 0, Math.sin(alpha / 2), Math.cos(alpha / 2)],
      [Math.sin(beta / 2), 0, 0, Math.cos(beta / 2)],
    ),
    [0, Math.sin(gamma / 2), 0, Math.cos(gamma / 2)],
  )
}
export function createTiltTracker() {
  let origin: Quaternion | null = null
  return {
    reset() {
      origin = null
    },
    sample(sample: OrientationSample): Tilt | null {
      if (![sample.alpha, sample.beta, sample.gamma].every(Number.isFinite)) return null
      const current = orientation(sample)
      if (!origin) origin = current
      const relative = multiply([-origin[0], -origin[1], -origin[2], origin[3]], current)
      const [x, y, z, w] = relative
      // Project the screen normal in the original phone frame. Includes alpha when
      // held upright; subtracting beta/gamma alone loses that movement near 90°.
      const nx = 2 * (x * z + w * y),
        ny = 2 * (y * z - w * x),
        nz = 1 - 2 * (x * x + y * y)
      return { x: clamp(Math.atan2(-ny, nz) / 0.4, 1), y: clamp(Math.atan2(nx, nz) / 0.4, 1) }
    },
  }
}
export function smoothTilt(current: Tilt, target: Tilt, milliseconds: number): Tilt {
  const blend = 1 - Math.exp(-Math.max(0, milliseconds) / 45)
  const result = {
    x: current.x + (target.x - current.x) * blend,
    y: current.y + (target.y - current.y) * blend,
  }
  if (Math.abs(result.x - target.x) + Math.abs(result.y - target.y) < 0.0005) return { ...target }
  return result
}

function createChip(seed: string, id: string, arriving: boolean) {
  let hash = Array.from(JSON.stringify([seed, id])).reduce(
    (n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0,
    1,
  )
  const random = () => {
    hash = (Math.imul(hash, 1664525) + 1013904223) | 0
    return (hash >>> 0) / 4294967296
  }
  return {
    id,
    random,
    elapsed: -random() * 2.8,
    duration: 0.55 + random() * 0.5,
    twist: (random() - 0.5) * 0.17,
    restingYaw: 0,
    axis: random() * Math.PI * 2,
    amplitude: 0.035 + random() * 0.035,
    arrival: arriving ? 1 : 0,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    gainX: 0.65 + random() * 0.6,
    gainZ: 0.65 + random() * 0.6,
    crossX: (random() - 0.5) * 0.7,
    crossZ: (random() - 0.5) * 0.7,
    stiffness: 75 + random() * 65,
    damping: 16 + random() * 6,
  }
}

export function createChipMotion(count: number, seed: string) {
  const chips = Array.from({ length: count }, (_, i) => createChip(seed, String(i), false))
  return {
    chips,
    setMembers(ids: readonly string[]) {
      const wanted = new Set(ids)
      const survivors = chips.filter((chip) => wanted.has(chip.id))
      const known = new Set(survivors.map((chip) => chip.id))
      const additions = ids.filter((id) => !known.has(id))
      const arriving = chips.length > 0
      chips.splice(
        0,
        chips.length,
        ...survivors,
        ...additions.map((id) => createChip(seed, id, arriving)),
      )
    },
    step(tiltX: number, tiltY: number, milliseconds: number) {
      // Small damped motion on the felt; never an unbounded sliding simulation.
      const duration = Math.min(64, Math.max(0, milliseconds)) / 1000
      const steps = Math.max(1, Math.ceil(duration * 120)),
        dt = duration / steps
      for (const chip of chips) {
        const targetX = clamp((tiltY * chip.gainX + tiltX * chip.crossX) * 0.035, 0.18),
          targetZ = clamp((-tiltX * chip.gainZ + tiltY * chip.crossZ) * 0.03, 0.15)
        for (let step = 0; step < steps; step++) {
          chip.vx += ((targetX - chip.x) * chip.stiffness - chip.vx * chip.damping) * dt
          chip.vz += ((targetZ - chip.z) * chip.stiffness - chip.vz * chip.damping) * dt
          chip.x += chip.vx * dt
          chip.z += chip.vz * dt
        }
        if (
          Math.abs(targetX - chip.x) +
            Math.abs(targetZ - chip.z) +
            Math.abs(chip.vx) +
            Math.abs(chip.vz) <=
          0.0005
        ) {
          chip.x = targetX
          chip.z = targetZ
          chip.vx = chip.vz = 0
        }
        chip.elapsed += duration
        if (chip.elapsed >= chip.duration) {
          chip.restingYaw = (chip.restingYaw + chip.twist) % (2 * Math.PI)
          chip.elapsed -= chip.duration + 1.6 + chip.random() * 4.2
          chip.duration = 0.48 + chip.random() * 0.65
          chip.axis = chip.random() * 2 * Math.PI
          // Some contacts mostly twist on the felt, others briefly tip an edge.
          const edgeContact = chip.random()
          chip.amplitude = 0.008 + 0.065 * edgeContact ** 2
          chip.twist = (chip.random() - 0.5) * (0.04 + 0.16 * (1 - edgeContact))
        }
        chip.arrival = Math.max(0, chip.arrival - duration / 0.48)
        const t = Math.max(0, chip.elapsed / chip.duration)
        const settle = t * t * (3 - 2 * t)
        const rock =
          chip.amplitude * 28 * t ** 2 * (1 - t) ** 4 +
          0.06 * chip.arrival * Math.sin(2 * Math.PI * chip.arrival)
        chip.rx = clamp(chip.vz * 0.12 + rock * Math.cos(chip.axis), 0.12)
        chip.rz = clamp(-chip.vx * 0.12 + rock * Math.sin(chip.axis), 0.12)
        chip.ry = chip.restingYaw + chip.twist * settle
      }
      return chips.length > 0
    },
  }
}
