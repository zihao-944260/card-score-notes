const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
const source = fs.readFileSync('src/components/card/PotChips3D/renderer.ts', 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText
const exportsObject = {}
const motionExports = {}
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/components/card/PotChips3D/motion.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
  { exports: motionExports },
)
vm.runInNewContext(compiled, { exports: exportsObject, Float32Array, require: () => motionExports })
const { createChipScene } = exportsObject

function mockGL(compileOK = true) {
  const state = { geometry: null, matrix: null, draws: [], deleted: [], offsets: [] }
  const gl = new Proxy(
    {
      drawingBufferWidth: 720,
      drawingBufferHeight: 420,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      getShaderParameter: () => compileOK,
      getProgramParameter: () => true,
      getShaderInfoLog: () => 'shader failure',
      getAttribLocation: () => 0,
      bufferData: (_, data) => {
        state.geometry = data
      },
      uniformMatrix4fv: (_, __, matrix) => {
        state.matrix = matrix
      },
      getUniformLocation: (_, name) => name,
      uniform3fv: (location, value) => {
        if (location === 'bodyOffset') state.lastOffset = value
      },
      drawArrays: (_, first, count) => {
        state.draws.push({ first, count })
        state.offsets.push(state.lastOffset)
      },
      deleteShader: () => state.deleted.push('shader'),
      deleteProgram: () => state.deleted.push('program'),
      deleteBuffer: () => state.deleted.push('buffer'),
    },
    { get: (target, key) => (key in target ? target[key] : () => {}) },
  )
  return { gl, state }
}

test('tilting moves individual chips under a steady camera without uploading geometry', () => {
  const { gl, state } = mockGL()
  const scene = createChipScene(gl, 18, 'room-hand', 10)
  const geometry = state.geometry
  assert.ok(geometry.every(Number.isFinite))
  const heights = Array.from(geometry).filter((_, i) => i % 13 === 1)
  assert.ok(Math.max(...heights) > 0.5, 'stack has real height')
  scene.draw(0, 0)
  const resting = state.matrix.slice()
  for (const [x, y] of [
    [-1, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
  ]) {
    scene.draw(x, y)
    assert.ok(state.matrix.every(Number.isFinite))
    assert.deepEqual(state.matrix, resting, 'camera does not move all chips together')
    assert.equal(state.geometry, geometry, 'no mesh upload on tilt')
  }
  assert.equal(state.draws[0].first, 0)
  assert.equal(state.draws[1].first, state.draws[0].count)
  const firstFrame = state.draws.slice(0, 23) // five shadow batches and eighteen chips
  assert.equal(
    firstFrame.reduce((sum, draw) => sum + draw.count, 0),
    geometry.length / 13,
  )
  for (let i = 1; i < firstFrame.length; i++) {
    assert.equal(firstFrame[i].first, firstFrame[i - 1].first + firstFrame[i - 1].count)
  }
  assert.notDeepEqual(
    state.offsets[23 + 5],
    state.offsets[23 + 5 + 5],
    'chips in the same stack receive different motion',
  )
  scene.dispose()
  assert.deepEqual(state.deleted.sort(), ['buffer', 'program', 'shader', 'shader'])
})

test('same hand preserves arrangement; next hand gets a new arrangement', () => {
  const a = mockGL(),
    b = mockGL(),
    c = mockGL()
  createChipScene(a.gl, 6, 'one', 10)
  createChipScene(b.gl, 6, 'one', 10)
  createChipScene(c.gl, 6, 'two', 10)
  assert.deepEqual(a.state.geometry, b.state.geometry)
  assert.notDeepEqual(a.state.geometry, c.state.geometry)
  const shadowCenters = (geometry) =>
    Array.from({ length: 5 }, (_, index) => {
      const first = index * 2 * 64 * 3 * 13
      return [geometry[first], geometry[first + 2]]
    })
  assert.notDeepEqual(shadowCenters(a.state.geometry), shadowCenters(c.state.geometry))
  const first = shadowCenters(a.state.geometry)
  assert.ok(
    first.some(([x, z], index) => {
      const [nextX, nextZ] = shadowCenters(c.state.geometry)[index]
      return Math.hypot(x - nextX, z - nextZ) > 0.5
    }),
    'new hand places at least one pile in a visibly different area',
  )
  for (let i = 0; i < first.length; i++) {
    for (let j = i + 1; j < first.length; j++)
      assert.ok(Math.hypot(first[i][0] - first[j][0], first[i][1] - first[j][1]) > 0.9)
  }
})

test('empty pot draws no chips and shader failure releases allocated resources', () => {
  const { gl, state } = mockGL()
  createChipScene(gl, 0, 'empty', 0).draw(0, 0)
  assert.equal(state.geometry.length, 0)
  assert.ok(state.draws.every((draw) => draw.count === 0))
  const failed = mockGL(false)
  assert.throws(() => createChipScene(failed.gl, 6, 'one', 10), /shader failure/)
  assert.deepEqual(failed.state.deleted.sort(), ['program', 'shader'])
})
