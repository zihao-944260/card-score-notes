import { createChipMotion } from './motion'
/** Small WebGL scene: beveled cylinders, depth testing and a perspective camera. */
type Vec3 = [number, number, number]
export interface ChipScene {
  draw: (tiltX: number, tiltY: number, milliseconds?: number) => boolean
  dispose: () => void
}

const vertexSource = `
attribute vec3 position;
attribute vec3 normal;
attribute vec3 color;
attribute vec3 local;
attribute float kind;
uniform mat4 viewProjection;
uniform vec3 bodyOffset;
uniform vec3 bodyCenter;
uniform vec3 bodyRock;
vec3 rock(vec3 p) {
  float cx = cos(bodyRock.x), sx = sin(bodyRock.x);
  float cy = cos(bodyRock.y), sy = sin(bodyRock.y);
  float cz = cos(bodyRock.z), sz = sin(bodyRock.z);
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  vec3 q = vec3(p.x, p.y * cx - p.z * sx, p.y * sx + p.z * cx);
  return vec3(q.x * cz - q.y * sz, q.x * sz + q.y * cz, q.z);
}
varying vec3 vNormal;
varying vec3 vColor;
varying vec3 vLocal;
varying vec3 vPosition;
varying float vKind;
void main() {
  vNormal = rock(normal); vColor = color; vLocal = local; vKind = kind;
  vPosition = rock(position - bodyCenter) + bodyCenter + bodyOffset;
  gl_Position = viewProjection * vec4(vPosition, 1.0);
}`
const fragmentSource = `
precision mediump float;
varying vec3 vNormal;
varying vec3 vColor;
varying vec3 vLocal;
varying vec3 vPosition;
varying float vKind;
uniform vec3 eye;
void main() {
  if (vKind > 1.5 && vKind < 2.5) {
    float a = (1.0 - smoothstep(0.20, 1.0, length(vLocal.xz))) * vLocal.y;
    gl_FragColor = vec4(0.015, 0.055, 0.033, a); return;
  }
  vec3 base = vColor;
  float radius = length(vLocal.xz);
  float angle = atan(vLocal.z, vLocal.x);
  float stripe = smoothstep(0.69, 0.85, cos(angle * 8.0));
  if (vKind < 0.5) {
    // Inlaid ivory edge marks continue over the rim and down the cylinder.
    base = mix(base, vec3(0.91, 0.88, 0.77), stripe * step(0.70, radius));
    base *= 1.0 - 0.18 * (1.0 - smoothstep(0.009, 0.025, abs(radius - 0.89)));
    base = mix(base, vec3(0.94, 0.91, 0.81), 1.0 - smoothstep(0.59, 0.61, radius));
    base = mix(base, vColor * 0.67, (1.0 - smoothstep(0.008, 0.018, abs(radius - 0.53))));
  } else if (vKind < 1.5) {
    base = mix(base * 0.72, vec3(0.80, 0.78, 0.67), stripe);
    base *= 0.88 + 0.12 * cos(vLocal.y * 100.0);
  }
  vec3 n = normalize(vNormal);
  vec3 view = normalize(eye - vPosition);
  vec3 key = normalize(vec3(-3.0, 4.5, 2.8) - vPosition);
  vec3 fill = normalize(vec3(4.0, 3.0, -3.0));
  // Warm overhead ambient and cool felt bounce give the top, bevel and side
  // different baseline light even when neither direct lamp hits them.
  float sky = smoothstep(-0.25, 0.85, n.y);
  vec3 ambient = mix(vec3(0.13, 0.22, 0.18), vec3(0.42, 0.44, 0.47), sky);
  ambient += vec3(0.06, 0.08, 0.12) * max(dot(n, normalize(vec3(0.6, 0.25, -0.7))), 0.0);
  float contact = mix(0.68, 1.0, smoothstep(0.0, 0.65, vPosition.y));
  float seam = vKind > 0.5 && vKind < 1.5 ? mix(0.55, 0.95, smoothstep(0.018, 0.11, vLocal.y)) : 1.0;
  vec3 diffuse = ambient * contact * seam
    + vec3(1.0, 0.85, 0.68) * max(dot(n, key), 0.0) * 0.72
    + vec3(0.52, 0.69, 1.0) * max(dot(n, fill), 0.0) * 0.12;
  // Broad softbox reflection and a restrained grazing-angle rim on the bevel.
  vec3 reflection = reflect(-view, n);
  float softbox = pow(max(dot(reflection, normalize(vec3(-0.6, 1.0, 0.7))), 0.0), 18.0);
  float rim = pow(max(dot(reflection, normalize(vec3(0.8, 0.5, -0.8))), 0.0), 28.0);
  float fresnel = 0.035 + 0.25 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
  float highlight = pow(max(dot(n, normalize(key + view)), 0.0), 48.0);
  vec3 lighting = base * diffuse + vec3(1.0, 0.94, 0.83) * (highlight * 0.11 + softbox * fresnel)
    + vec3(0.65, 0.80, 1.0) * rim * fresnel * 0.5;
  gl_FragColor = vec4(lighting, 1.0);
}`

const subtract = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const normalize = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v)
  return v.map((n) => n / length) as Vec3
}
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
function cameraMatrix(eye: Vec3, aspect: number): Float32Array {
  const z = normalize(subtract(eye, [0, 0.18, 0]))
  const x = normalize(cross([0, 1, 0], z))
  const y = cross(z, x)
  const view = [
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ]
  const f = 1 / Math.tan((32 * Math.PI) / 360)
  const projection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, -31 / 29, -1, 0, 0, -60 / 29, 0]
  const result = new Float32Array(16)
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 4; k++)
        result[column * 4 + row] += projection[k * 4 + row] * view[column * 4 + k]
    }
  }
  return result
}

export function createChipScene(
  gl: WebGLRenderingContext,
  count: number,
  seed: string,
  stake: number,
  motion = createChipMotion(count, seed),
): ChipScene {
  const shaders: WebGLShader[] = []
  let program: WebGLProgram | null = null
  let buffer: WebGLBuffer | null = null
  const dispose = () => {
    if (buffer) gl.deleteBuffer(buffer)
    if (program) gl.deleteProgram(program)
    shaders.forEach((shader) => gl.deleteShader(shader))
  }
  try {
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('Cannot allocate chip shader')
      shaders.push(shader)
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) || 'Chip shader failed')
      return shader
    }
    program = gl.createProgram()
    if (!program) throw new Error('Cannot allocate chip program')
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) || 'Chip program failed')
    gl.useProgram(program)
    const vertices: number[] = []
    const palette: Vec3[] = [
      [0.76, 0.22, 0.18],
      [0.16, 0.4, 0.65],
      [0.81, 0.6, 0.22],
    ]
    let hash = Array.from(seed).reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) | 0, 1)
    const random = () => {
      hash = (Math.imul(hash, 1664525) + 1013904223) | 0
      return (hash >>> 0) / 4294967296
    }
    const slots = [
      [-2.45, -0.65],
      [-2.45, 0.7],
      [-1.25, 0],
      [-0.1, -0.85],
      [0.1, 0.85],
      [1.2, 0],
      [2.45, -0.7],
      [2.45, 0.7],
    ]
    // A new pot hand has a new id, so each claim shuffles the pile positions.
    // The seeded layout stays stable while the same hand is displayed.
    for (let i = slots.length - 1; i > 0; i--) {
      const other = Math.floor(random() * (i + 1))
      ;[slots[i], slots[other]] = [slots[other], slots[i]]
    }
    const centers = slots
      .slice(0, 5)
      .map(([x, z]) => [x + (random() - 0.5) * 0.32, z + (random() - 0.5) * 0.32])
    const radius = 0.59
    const segments = 64
    const emit = (position: Vec3, normal: Vec3, color: Vec3, local: Vec3, kind: number) => {
      vertices.push(...position, ...normal, ...color, ...local, kind)
    }
    const shadowRanges: { first: number; count: number; pile: number }[] = []
    const chipRanges: { first: number; count: number; chip: number; center: Vec3 }[] = []
    // A tight contact shadow plus a wider shadow cast away from the key light.
    for (let i = 0; i < Math.min(count, centers.length); i++) {
      const [cx, cz] = centers[i]
      const first = vertices.length / 13
      const height = Math.ceil((count - i) / centers.length) * 0.145
      for (const [size, dx, dz, opacity] of [
        [0.73, 0, 0, 0.56],
        [0.78 + height * 0.35, (height * 3) / 4.5, (-height * 2.8) / 4.5, 0.36],
      ]) {
        for (let j = 0; j < segments; j++) {
          const a = (j * Math.PI * 2) / segments,
            b = ((j + 1) * Math.PI * 2) / segments
          emit([cx + dx, 0, cz + dz], [0, 1, 0], [0, 0, 0], [0, opacity, 0], 2)
          for (const angle of [a, b])
            emit(
              [cx + dx + Math.cos(angle) * size, 0, cz + dz + Math.sin(angle) * size],
              [0, 1, 0],
              [0, 0, 0],
              [Math.cos(angle), opacity, Math.sin(angle)],
              2,
            )
        }
      }
      shadowRanges.push({ first, count: vertices.length / 13 - first, pile: i })
    }
    for (let i = 0; i < count; i++) {
      const first = vertices.length / 13
      const pile = i % centers.length,
        level = Math.floor(i / centers.length)
      const [cx, cz] = centers[pile]
      const ox = cx + (random() - 0.5) * 0.13,
        oz = cz + (random() - 0.5) * 0.13
      const rotation = random() * Math.PI * 2
      const baseY = 0.025 + level * 0.145
      const color = palette[pile % 3]
      const point = (r: number, h: number, a: number): Vec3 => [
        ox + Math.cos(a + rotation) * r * radius,
        baseY + h,
        oz + Math.sin(a + rotation) * r * radius,
      ]
      const ringVertex = (r: number, h: number, a: number, n: Vec3, kind: number) =>
        emit(point(r, h, a), n, color, [Math.cos(a) * r, h, Math.sin(a) * r], kind)
      for (let j = 0; j < segments; j++) {
        const a = (j * Math.PI * 2) / segments,
          b = ((j + 1) * Math.PI * 2) / segments
        emit(point(0, 0.145, 0), [0, 1, 0], color, [0, 0.145, 0], 0)
        ringVertex(0.94, 0.145, a, [0, 1, 0], 0)
        ringVertex(0.94, 0.145, b, [0, 1, 0], 0)
        // Rounded rim, textured sidewall, bottom bevel.
        for (const [r1, h1, r2, h2, ny, kind] of [
          [0.94, 0.145, 1, 0.115, 0.7, 0],
          [1, 0.115, 1, 0.025, 0, 1],
          [1, 0.025, 0.94, 0, -0.7, 1],
        ]) {
          for (const [r, h, angle] of [
            [r1, h1, a],
            [r2, h2, a],
            [r2, h2, b],
            [r1, h1, a],
            [r2, h2, b],
            [r1, h1, b],
          ]) {
            const horizontal = Math.sqrt(1 - ny * ny)
            ringVertex(
              r,
              h,
              angle,
              [
                Math.cos(angle + rotation) * horizontal,
                ny,
                Math.sin(angle + rotation) * horizontal,
              ],
              kind,
            )
          }
        }
      }
      // Engraved denomination is geometry on the face, so it shares its perspective.
      const digits = String(Math.abs(stake)).slice(0, 7)
      const glyphs: Record<string, string[]> = {
        '0': ['111', '101', '101', '101', '111'],
        '1': ['010', '110', '010', '010', '111'],
        '2': ['111', '001', '111', '100', '111'],
        '3': ['111', '001', '111', '001', '111'],
        '4': ['101', '101', '111', '001', '001'],
        '5': ['111', '100', '111', '001', '111'],
        '6': ['111', '100', '111', '101', '111'],
        '7': ['111', '001', '010', '010', '010'],
        '8': ['111', '101', '111', '101', '111'],
        '9': ['111', '101', '111', '001', '111'],
      }
      const unit = Math.min(0.068, 0.48 / (digits.length * 4 - 1))
      digits.split('').forEach((digit, index) => {
        glyphs[digit]?.forEach((row, z) =>
          row.split('').forEach((pixel, x) => {
            if (pixel !== '1') return
            const left = (index * 4 + x - (digits.length * 4 - 1) / 2) * unit
            const top = (z - 2.5) * unit
            for (const [dx, dz] of [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 0],
              [1, 1],
              [0, 1],
            ]) {
              // Text faces the camera at rest; a small rotation follows each chip.
              const angle = rotation * 0.12
              const px = left + dx * unit,
                pz = top + dz * unit
              emit(
                [
                  ox + px * Math.cos(angle) - pz * Math.sin(angle),
                  // Keep lettering clear of the face in a 16-bit depth buffer.
                  baseY + 0.153,
                  oz + px * Math.sin(angle) + pz * Math.cos(angle),
                ],
                [0, 1, 0],
                color.map((c) => c * 0.4) as Vec3,
                [0, 0, 0],
                3,
              )
            }
          }),
        )
      })
      chipRanges.push({
        first,
        count: vertices.length / 13 - first,
        chip: i,
        center: [ox, baseY, oz],
      })
    }
    buffer = gl.createBuffer()
    if (!buffer) throw new Error('Cannot allocate chip geometry')
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW)
    const attributes = [
      ['position', 3, 0],
      ['normal', 3, 3],
      ['color', 3, 6],
      ['local', 3, 9],
      ['kind', 1, 12],
    ] as const
    for (const [name, size, offset] of attributes) {
      const location = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 52, offset * 4)
    }
    const matrixLocation = gl.getUniformLocation(program, 'viewProjection')
    const eyeLocation = gl.getUniformLocation(program, 'eye')
    const offsetLocation = gl.getUniformLocation(program, 'bodyOffset')
    const centerLocation = gl.getUniformLocation(program, 'bodyCenter')
    const rockLocation = gl.getUniformLocation(program, 'bodyRock')
    gl.enable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    return {
      draw(tiltX, tiltY, milliseconds = 16.67) {
        const moving = motion.step(tiltX, tiltY, milliseconds)
        // Keep the camera steady so the individual chip motion remains visible.
        const yaw = 0,
          elevation = 0.73
        const distance = 8.8
        const eye: Vec3 = [
          Math.sin(yaw) * Math.cos(elevation) * distance,
          0.18 + Math.sin(elevation) * distance,
          Math.cos(yaw) * Math.cos(elevation) * distance,
        ]
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
        gl.uniformMatrix4fv(
          matrixLocation,
          false,
          cameraMatrix(eye, gl.drawingBufferWidth / gl.drawingBufferHeight),
        )
        gl.uniform3fv(eyeLocation, eye)
        gl.depthMask(false)
        gl.uniform3fv(centerLocation, [0, 0, 0])
        gl.uniform3fv(rockLocation, [0, 0, 0])
        for (const range of shadowRanges) {
          const pileChips = motion.chips.filter((_, index) => index % centers.length === range.pile)
          const x = pileChips.reduce((sum, chip) => sum + chip.x, 0) / pileChips.length
          const z = pileChips.reduce((sum, chip) => sum + chip.z, 0) / pileChips.length
          gl.uniform3fv(offsetLocation, [x, 0, z])
          gl.drawArrays(gl.TRIANGLES, range.first, range.count)
        }
        gl.depthMask(true)
        for (const range of chipRanges) {
          const chip = motion.chips[range.chip]
          // A supported chip can turn in place. Only the exposed top edge can lift.
          const exposed = range.chip + centers.length >= count
          const rx = exposed ? chip.rx : 0
          const rz = exposed ? chip.rz : 0
          gl.uniform3fv(centerLocation, range.center)
          gl.uniform3fv(offsetLocation, [
            chip.x,
            Math.hypot(rx, rz) * radius + 0.28 * chip.arrival ** 2,
            chip.z,
          ])
          gl.uniform3fv(rockLocation, [rx, chip.ry, rz])
          gl.drawArrays(gl.TRIANGLES, range.first, range.count)
        }
        return moving
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
