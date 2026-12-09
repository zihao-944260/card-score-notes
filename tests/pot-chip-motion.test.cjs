const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
function load(name, globals = {}) {
  const exports = {}
  const compiled = ts.transpileModule(
    fs.readFileSync(`src/components/card/PotChips3D/${name}.ts`, 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    },
  ).outputText
  vm.runInNewContext(compiled, { exports, ...globals })
  return exports
}
const motion = load('motion')
const near = (a, b, tolerance = 0.001) => assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`)

test('upright phone detects horizontal turning through alpha, without Euler jumps', () => {
  const tracker = motion.createTiltTracker()
  tracker.sample({ alpha: 0, beta: Math.PI / 2, gamma: 0 })
  const right = tracker.sample({ alpha: 0.12, beta: Math.PI / 2, gamma: 0 })
  near(Math.abs(right.y), 0.3)
  near(right.x, 0)
  tracker.reset()
  tracker.sample({ alpha: 2 * Math.PI - 0.01, beta: Math.PI / 2, gamma: 0 })
  const wrapped = tracker.sample({ alpha: 0.01, beta: Math.PI / 2, gamma: 0 })
  near(Math.abs(wrapped.y), 0.05)
  assert.equal(tracker.sample({ alpha: NaN, beta: 0, gamma: 0 }), null)
})

test('relative tilt calibrates to grip, rejects roll-only motion and returns to center', () => {
  const tracker = motion.createTiltTracker()
  near(tracker.sample({ alpha: 0, beta: 0.8, gamma: 0.1 }).x, 0)
  near(tracker.sample({ alpha: 0, beta: 0.8, gamma: 0.1 }).y, 0)
  const pitched = tracker.sample({ alpha: 0, beta: 0.92, gamma: 0.1 })
  near(pitched.x, 0.3, 0.005)
  near(tracker.sample({ alpha: 0, beta: 0.8, gamma: 0.1 }).x, 0)
  tracker.reset()
  tracker.sample({ alpha: 0, beta: 0, gamma: 0 })
  const roll = tracker.sample({ alpha: 0.8, beta: 0, gamma: 0 })
  near(roll.x, 0)
  near(roll.y, 0)
})

test('follow response is frame-rate independent and individual chips settle after reversal', () => {
  const target = { x: 0.8, y: -0.6 }
  let a = { x: 0, y: 0 },
    b = { x: 0, y: 0 }
  for (let i = 0; i < 6; i++) a = motion.smoothTilt(a, target, 100 / 6)
  for (let i = 0; i < 3; i++) b = motion.smoothTilt(b, target, 100 / 3)
  near(a.x, b.x)
  near(a.y, b.y)
  assert.ok(a.x > 0.7, 'less than 100ms to reach most of the target')
  const simulation = motion.createChipMotion(10, 'room-hand')
  simulation.step(1, 1, 16.67)
  assert.ok(
    simulation.chips[0].x > 0 && simulation.chips[0].x < 0.18,
    'inertia rather than instant relocation',
  )
  assert.notEqual(
    simulation.chips[0].x,
    simulation.chips[5].x,
    'chips in the same stack move independently',
  )
  for (let i = 0; i < 240; i++) {
    simulation.step(i < 60 ? 1 : 0, i < 60 ? 1 : 0, 16.67)
    for (const chip of simulation.chips) {
      assert.ok(Math.abs(chip.x) < 0.25 && Math.abs(chip.z) < 0.2)
      assert.ok(Math.abs(chip.rx) <= 0.12 && Math.abs(chip.rz) <= 0.12)
    }
  }
  assert.equal(simulation.step(0, 0, 16.67), true)
  near(simulation.chips[0].x, 0)
})

test('sensor startup is serialized across hide/show and orientation failure falls back', () => {
  const requests = [],
    listeners = new Set(),
    timers = new Map()
  let nextTimer = 0,
    orientationStops = 0,
    gravityStops = 0
  const uni = {
    onDeviceMotionChange: (f) => listeners.add(f),
    offDeviceMotionChange: (f) => listeners.delete(f),
    startDeviceMotionListening: (options) => requests.push({ type: 'orientation', options }),
    stopDeviceMotionListening: (options) => {
      orientationStops++
      options.complete()
    },
    onAccelerometerChange: (f) => listeners.add(f),
    offAccelerometerChange: (f) => listeners.delete(f),
    startAccelerometer: (options) => requests.push({ type: 'gravity', options }),
    stopAccelerometer: (options) => {
      gravityStops++
      options.complete()
    },
  }
  const { createMotionInput } = load('sensors', {
    uni,
    require: () => motion,
    setTimeout: (f) => {
      timers.set(++nextTimer, f)
      return nextTimer
    },
    clearTimeout: (id) => timers.delete(id),
  })
  const input = createMotionInput(() => {})
  input.start()
  input.stop()
  input.start()
  assert.equal(requests.length, 1)
  requests[0].options.success()
  input.stop()
  assert.equal(orientationStops, 1)
  assert.equal(listeners.size, 0)
  assert.equal(timers.size, 0)
  input.start()
  requests[1].options.fail()
  assert.equal(requests[2].type, 'gravity')
  requests[2].options.success()
  input.stop()
  assert.equal(gravityStops, 1)
  assert.equal(listeners.size, 0)
  input.start()
  input.stop()
  requests[3].options.success()
  assert.equal(listeners.size, 0)
  assert.equal(timers.size, 0)
})

test('members retain independent idle motion across room updates and only newcomers enter', () => {
  const simulation = motion.createChipMotion(0, 'hand')
  simulation.setMembers(['a', 'b'])
  const [a, b] = simulation.chips
  const poses = []
  for (let frame = 0; frame < 600; frame++) {
    simulation.step(0, 0, 16)
    poses.push([a.rx, b.rx])
  }
  assert.ok(poses.some(([x, y]) => Math.abs(x) > 0.005 && y === 0))
  assert.ok(poses.some(([x, y]) => x === 0 && Math.abs(y) > 0.005))
  const elapsed = a.elapsed
  simulation.setMembers(['c', 'b', 'a'])
  assert.equal(simulation.chips.length, 3)
  assert.equal(simulation.chips[0], a)
  assert.equal(simulation.chips[1], b)
  assert.equal(a.elapsed, elapsed)
  assert.equal(simulation.chips[2].arrival, 1)
  simulation.setMembers(['c', 'a'])
  assert.deepEqual(
    Array.from(simulation.chips, (chip) => chip.id),
    ['a', 'c'],
  )
})

test('each chip resamples its own pause, contact direction and settling time', () => {
  const simulation = motion.createChipMotion(2, 'recording')
  const contacts = [[], []]
  for (let frame = 0; frame < 1800; frame++) {
    const elapsed = simulation.chips.map((chip) => chip.elapsed)
    simulation.step(0, 0, 16)
    simulation.chips.forEach((chip, i) => {
      if (chip.elapsed < elapsed[i]) contacts[i].push([frame, chip.axis, chip.duration])
    })
  }
  for (const events of contacts) {
    assert.ok(events.length >= 3)
    assert.equal(new Set(events.map((e) => e[1])).size, events.length)
    assert.equal(new Set(events.map((e) => e[2])).size, events.length)
  }
  assert.notDeepEqual(
    contacts[0].map((e) => e[0]),
    contacts[1].map((e) => e[0]),
  )
})
