/**
 * Deterministic robot simulator: a top-down two-wheel robot with walls, pins and sensors, driven by
 * a program tree. The whole run is computed at once (the screen only plays the recorded frames), so
 * the student sees exactly what the server grades. `real` physics adds acceleration and a little
 * wheel slip from a fixed seed; `ideal` has neither.
 */
import type { Color, Expr, Node, Port } from './program.ts'
import {
  BODY_RADIUS, footprint, inRect, lightColor, motors, sensorsOf, TRACKS, WHEELS,
  type Build, type Field, type MotorPart, type Sensor, type SensorPart,
} from './field.ts'

export const DT = 0.01
const FRAME_EVERY = 5 // 20 frames per second of robot time
const ACCEL = 120 // cm/s², real physics
const MOTOR_DEG_S = 1000 // wheel speed at 100 %
const PIN_R = 2.4
const PIN_FRICTION = 40
const MAX_RANGE = 200
const PIN_H = 8
const LOW = 9 // parts lower than this touch walls and pins
const LATERAL = 0.2 // how strongly a wheel resists sliding sideways, compared with rolling

const REFLECT: Record<Color, number> = { white: 90, black: 6, red: 55, green: 40, blue: 25, yellow: 75 }

export type Physics = 'real' | 'ideal'
export type Frame = {
  t: number
  x: number
  y: number
  angle: number
  pins: [number, number][]
  led: Color | null
  say: string
  beep: boolean
  light: Color | null
  /** angle of every motor of the build, degrees, in the order of the parts */
  motors: number[]
  /** what the sensors see now — shown under the field */
  ahead: number
  floor: Color
}
export type RunError = { code: 'no_sensor' | 'bad_value'; port?: Port; sensor?: Sensor | 'motor' }
export type RunResult = {
  frames: Frame[]
  /** the program reached its end by itself */
  ended: boolean
  time: number
  bumps: number
  redViolation: boolean
  said: string[]
  /** distance travelled by the robot centre, cm */
  travelled: number
  /** pins pushed out of the ring (or moved away, without a ring) */
  pinsOut: number
  leftRing: boolean
  /** how far the `motor` commands turned in total (both directions), degrees, and where they ended */
  motorTurned: number
  motorAngle: number
  /** distance from the front of the body to the obstacle straight ahead, whatever sensors are fitted */
  ahead: number
  error?: RunError
}

type Pin = { x: number; y: number; vx: number; vy: number; x0: number; y0: number }
type Seg = [number, number, number, number]
type Motor = { part: MotorPart; speed: number; target: number; angle: number; slip: number }
type Circle = { x: number; y: number; r: number } // in robot coordinates

/** circles covering the parts that stick out of the round body */
function outline(build: Build, radius: number): Circle[] {
  const out: Circle[] = []
  for (const p of build.parts) {
    const low = p.kind === 'box' ? p.z - p.h / 2 : p.kind === 'motor' ? p.z - 2 : p.z - 1.5
    if (low >= LOW) continue
    const { w, l } = footprint(p)
    const short = Math.min(w, l)
    const long = Math.max(w, l)
    const n = Math.max(1, Math.ceil(long / short))
    const turn = rad(p.yaw + (w > l ? 90 : 0))
    for (let i = 0; i < n; i++) {
      const along = n === 1 ? 0 : -long / 2 + short / 2 + (i * (long - short)) / (n - 1)
      const c = { x: p.x + Math.sin(turn) * along, y: p.y + Math.cos(turn) * along, r: short / 2 }
      if (Math.hypot(c.x, c.y) + c.r > radius + 2) out.push(c)
    }
  }
  return out
}

/** solves a 3×3 system (the normal equations of the wheel constraints) */
function solve3(a: number[][], b: number[]): [number, number, number] {
  const m = a.map((row, i) => [...row, b[i]])
  for (let c = 0; c < 3; c++) {
    let best = c
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r
    ;[m[c], m[best]] = [m[best], m[c]]
    for (let r = 0; r < 3; r++) {
      if (r === c || !m[c][c]) continue
      const k = m[r][c] / m[c][c]
      for (let j = c; j < 4; j++) m[r][j] -= k * m[c][j]
    }
  }
  return [0, 1, 2].map((i) => (m[i][i] ? m[i][3] / m[i][i] : 0)) as [number, number, number]
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const rad = (deg: number) => (deg * Math.PI) / 180

function random(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

function closest([x1, y1, x2, y2]: Seg, x: number, y: number): [number, number] {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = dx * dx + dy * dy
  const k = len ? clamp(((x - x1) * dx + (y - y1) * dy) / len, 0, 1) : 0
  return [x1 + k * dx, y1 + k * dy]
}

class World {
  x: number
  y: number
  angle: number // degrees, not wrapped (the gyro counts full turns)
  readonly motors: Motor[]
  t = 0
  led: Color | null = null
  say = ''
  beepUntil = 0
  arm = 0
  armTurned = 0
  bumps = 0
  travelled = 0
  redViolation = false
  leftRing = false
  said: string[] = []
  pins: Pin[]
  readonly walls: Seg[]
  readonly radius: number
  /** distance between the two driving motors */
  readonly track: number
  /** circumference of the driving wheel — turns centimetres into rotations */
  readonly circumference: number
  private readonly extra: Circle[]
  private touching = false
  /** directions of the current contacts, in robot coordinates */
  private contacts: [number, number][] = []
  private inCross = false
  private readonly rnd: () => number
  readonly field: Field
  readonly build: Build
  readonly physics: Physics

  constructor(field: Field, build: Build, physics: Physics, seed: number) {
    this.field = field
    this.build = build
    this.physics = physics
    this.x = field.start.x
    this.y = field.start.y
    this.angle = field.start.angle
    this.radius = BODY_RADIUS[build.track]
    const all = motors(build)
    const a = all.find((m) => m.port === 'A')
    const b = all.find((m) => m.port === 'B')
    this.track = (a && b && Math.hypot(a.x - b.x, a.y - b.y)) || TRACKS[build.track]
    const wheel = [a, b].find((m) => m?.attach === 'wheel')
    this.circumference = Math.PI * (wheel?.size ?? WHEELS.medium)
    this.extra = outline(build, this.radius)
    const { width: w, height: h } = field
    this.walls = [...field.walls, [0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]
    this.pins = field.pins.map(([x, y]) => ({ x, y, vx: 0, vy: 0, x0: x, y0: y }))
    this.rnd = random(seed)
    // every motor has its own small error, the same on each run
    this.motors = [...all]
      .sort((x, y) => x.port.localeCompare(y.port))
      .map((part) => ({ part, speed: 0, target: 0, angle: 0, slip: physics === 'real' ? (this.rnd() - 0.5) * 0.03 : 0 }))
  }

  /** wheel speed (cm/s) of the driving wheels at the given motor power in percent */
  speedOf(percent: number) {
    return (clamp(percent, -100, 100) / 100) * (MOTOR_DEG_S / 360) * this.circumference
  }

  get accel() {
    return this.physics === 'real' ? ACCEL : Infinity
  }

  motor(port: Port): Motor | undefined {
    return this.motors.find((m) => m.part.port === port)
  }

  /** the movement commands: speeds of motors A and B, as cm/s of the driving wheel */
  drive(left: number, right: number) {
    if (!this.motor('A') && !this.motor('B')) throw new RunStop({ code: 'no_sensor', port: 'A', sensor: 'motor' })
    for (const [port, speed] of [['A', left], ['B', right]] as const) {
      const m = this.motor(port)
      if (m) m.target = (speed / this.circumference) * 360
    }
  }

  halt() {
    for (const port of ['A', 'B'] as const) {
      const m = this.motor(port)
      if (m) m.target = 0
    }
  }

  stopAll() {
    for (const m of this.motors) m.target = 0
  }

  get driving() {
    return ['A', 'B'].some((p) => Math.abs(this.motor(p as Port)?.speed ?? 0) > 0.1)
  }

  /** how far the wheels of A and B have rolled, cm */
  encoder() {
    const used = this.motors.filter((m) => m.part.port === 'A' || m.part.port === 'B')
    return used.reduce((s, m) => s + (m.angle / 360) * this.circumference, 0) / (used.length || 1)
  }

  /**
   * Body velocity (right, forward, clockwise turn) that fits all wheels on the floor best: each wheel
   * wants to roll at its own speed and not to slide sideways.
   */
  private bodyVelocity(): [number, number, number] {
    const a = [[1e-7, 0, 0], [0, 1e-7, 0], [0, 0, 1e-5]]
    const b = [0, 0, 0]
    const add = (row: number[], value: number, weight: number) => {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) a[i][j] += weight * row[i] * row[j]
        b[i] += weight * row[i] * value
      }
    }
    let wheels = 0
    for (const m of this.motors) {
      const p = m.part
      if (p.attach !== 'wheel' || p.axis !== 'side') continue
      wheels++
      const noise = this.physics === 'real' ? (this.rnd() - 0.5) * 0.02 : 0
      const roll = (m.speed / 360) * Math.PI * p.size * (1 + m.slip + noise)
      const dx = Math.sin(rad(p.yaw))
      const dy = Math.cos(rad(p.yaw))
      // velocity of the wheel point: (u + turn·y, f − turn·x)
      add([dx, dy, dx * p.y - dy * p.x], roll, 1)
      add([dy, -dx, dy * p.y + dx * p.x], 0, LATERAL)
    }
    return wheels ? solve3(a, b) : [0, 0, 0]
  }

  step() {
    for (const m of this.motors) {
      const max = ((this.accel * DT) / (m.part.attach === 'wheel' ? Math.PI * m.part.size : Math.PI * WHEELS.medium)) * 360
      m.speed += clamp(m.target - m.speed, -max, max)
      m.angle += m.speed * DT
    }
    const [u, f, turn] = this.bodyVelocity()
    this.angle += (turn * DT * 180) / Math.PI
    const bx = this.x
    const by = this.y
    const sin = Math.sin(rad(this.angle))
    const cos = Math.cos(rad(this.angle))
    this.x += (f * sin + u * cos) * DT
    this.y -= (f * cos - u * sin) * DT
    this.t += DT
    this.collide()
    this.movePins(Math.hypot(u, f))
    this.beams()
    this.travelled += Math.hypot(this.x - bx, this.y - by)
    this.watch()
  }

  /** a point of the robot (x right, y forward) on the field */
  at(x: number, y: number): [number, number] {
    const s = Math.sin(rad(this.angle))
    const c = Math.cos(rad(this.angle))
    return [this.x + s * y + c * x, this.y - c * y + s * x]
  }

  private collide() {
    let hit = false
    this.contacts = []
    const s = Math.sin(rad(this.angle))
    const c = Math.cos(rad(this.angle))
    for (const part of [{ x: 0, y: 0, r: this.radius }, ...this.extra]) {
      for (const wall of this.walls) {
        const [px, py] = part.x || part.y ? this.at(part.x, part.y) : [this.x, this.y]
        const [cx, cy] = closest(wall, px, py)
        const d = Math.hypot(px - cx, py - cy)
        if (d >= part.r + 0.05) continue
        hit = true
        const nx = d ? (px - cx) / d : 0
        const ny = d ? (py - cy) / d : 1
        if (d < part.r) {
          this.x += nx * (part.r - d)
          this.y += ny * (part.r - d)
        }
        // direction towards the wall, seen by the robot: (right, forward)
        this.contacts.push([-(nx * c + ny * s), -(nx * s - ny * c)])
      }
    }
    if (hit && !this.touching) this.bumps++
    this.touching = hit
  }

  /** pushes a pin away from a point until they are `min` apart */
  private shove(p: Pin, x: number, y: number, min: number, speed: number) {
    const dx = p.x - x
    const dy = p.y - y
    const d = Math.hypot(dx, dy)
    if (d >= min || d === 0) return
    p.x = x + (dx / d) * min
    p.y = y + (dy / d) * min
    const push = Math.max(8, speed * (this.physics === 'real' ? 1.2 : 1))
    p.vx = (dx / d) * push
    p.vy = (dy / d) * push
  }

  private movePins(robotSpeed: number) {
    for (const p of this.pins) {
      this.shove(p, this.x, this.y, this.radius + PIN_R, robotSpeed)
      for (const c of this.extra) this.shove(p, ...this.at(c.x, c.y), c.r + PIN_R, robotSpeed)
      const speed = Math.hypot(p.vx, p.vy)
      if (!speed) continue
      p.x = clamp(p.x + p.vx * DT, PIN_R, this.field.width - PIN_R)
      p.y = clamp(p.y + p.vy * DT, PIN_R, this.field.height - PIN_R)
      const k = Math.max(0, speed - PIN_FRICTION * DT) / speed
      p.vx *= k
      p.vy *= k
    }
  }

  /** long blocks on motors sweep the pins away */
  private beams() {
    for (const m of this.motors) {
      const p = m.part
      if (p.attach !== 'beam') continue
      const flat = p.axis === 'up'
      // flat: turns around a vertical axle; side: goes down in front (clockwise) and up behind
      const turn = rad(p.yaw + (flat ? m.angle : 0))
      const tilt = flat ? 0 : rad(m.angle)
      const tip = Math.abs((m.speed * Math.PI) / 180) * p.size
      for (let along = 1; along <= p.size; along += 1) {
        if (p.z - along * Math.sin(tilt) >= PIN_H) continue
        const reach = along * Math.cos(tilt)
        const [x, y] = this.at(p.x + Math.sin(turn) * reach, p.y + Math.cos(turn) * reach)
        for (const pin of this.pins) this.shove(pin, x, y, PIN_R + 0.8, (tip * along) / p.size)
      }
    }
  }

  private watch() {
    const { light, ring } = this.field
    if (light) {
      const inside = inRect(light.cross, this.x, this.y)
      if (inside && !this.inCross && lightColor(light, this.t) === 'red') this.redViolation = true
      this.inCross = inside
    }
    if (ring && Math.hypot(this.x - ring.x, this.y - ring.y) > ring.r) this.leftRing = true
  }

  get moving() {
    return this.motors.some((m) => Math.abs(m.speed) > 0.1) || this.pins.some((p) => Math.hypot(p.vx, p.vy) > 0.5)
  }

  pinsOut(): number {
    const { ring } = this.field
    return this.pins.filter((p) => (ring ? Math.hypot(p.x - ring.x, p.y - ring.y) > ring.r : Math.hypot(p.x - p.x0, p.y - p.y0) > 5)).length
  }

  // --- sensors ---------------------------------------------------------------------------------
  /** the sensor of this kind: on the asked port, or on the first port that has one */
  sensor(kind: Sensor, asked?: Port): SensorPart {
    const found = sensorsOf(this.build, kind).find((p) => !asked || p.port === asked)
    if (!found) throw new RunStop({ code: 'no_sensor', port: asked, sensor: kind })
    return found
  }

  floor(x: number, y: number): Color {
    for (const line of this.field.lines)
      for (let i = 1; i < line.points.length; i++) {
        const [cx, cy] = closest([...line.points[i - 1], ...line.points[i]], x, y)
        if (Math.hypot(x - cx, y - cy) <= (line.width ?? 3) / 2) return line.color ?? 'black'
      }
    const { light } = this.field
    if (light && inRect(light.stop, x, y)) return lightColor(light, this.t)
    for (let i = this.field.zones.length - 1; i >= 0; i--) if (inRect(this.field.zones[i], x, y)) return this.field.zones[i].color
    return 'white'
  }

  color(port?: Port): Color {
    const p = this.sensor('color', port)
    return this.floor(...this.at(p.x, p.y))
  }

  /** 0…100; averaged over a spot so the edge of a line gives values in between */
  reflection(port?: Port): number {
    const p = this.sensor('color', port)
    const [x, y] = this.at(p.x, p.y)
    let sum = REFLECT[this.floor(x, y)]
    for (let i = 0; i < 8; i++) sum += REFLECT[this.floor(x + 0.9 * Math.cos((i * Math.PI) / 4), y + 0.9 * Math.sin((i * Math.PI) / 4))]
    return Math.round(sum / 9)
  }

  /** distance to the nearest wall or pin from a point of the robot (default: its front, looking ahead) */
  range(x = 0, y = this.radius, yaw = 0): number {
    const dx = Math.sin(rad(this.angle + yaw))
    const dy = -Math.cos(rad(this.angle + yaw))
    const [ox, oy] = this.at(x, y)
    let best = MAX_RANGE
    for (const [x1, y1, x2, y2] of this.walls) {
      const ex = x2 - x1
      const ey = y2 - y1
      const den = dx * ey - dy * ex
      if (Math.abs(den) < 1e-9) continue
      const t = ((x1 - ox) * ey - (y1 - oy) * ex) / den
      const u = ((x1 - ox) * dy - (y1 - oy) * dx) / den
      if (t >= -0.5 && u >= 0 && u <= 1) best = Math.min(best, Math.max(0, t))
    }
    for (const p of this.pins) {
      const along = (p.x - ox) * dx + (p.y - oy) * dy
      const across = Math.abs((p.x - ox) * dy - (p.y - oy) * dx)
      if (along >= 0 && across <= PIN_R) best = Math.min(best, along - Math.sqrt(PIN_R * PIN_R - across * across))
    }
    return Math.max(0, Math.round(best * 10) / 10)
  }

  distance(port?: Port): number {
    const p = this.sensor('distance', port)
    return this.range(p.x, p.y, p.yaw)
  }

  /** a force sensor is pressed by a contact on the side it looks at */
  pressed(port?: Port): boolean {
    const p = this.sensor('force', port)
    const dx = Math.sin(rad(p.yaw))
    const dy = Math.cos(rad(p.yaw))
    return this.contacts.some(([x, y]) => x * dx + y * dy > 0.5)
  }

  frame(): Frame {
    const r = (v: number) => Math.round(v * 100) / 100
    return {
      t: r(this.t),
      x: r(this.x),
      y: r(this.y),
      angle: r(this.angle),
      pins: this.pins.map((p) => [r(p.x), r(p.y)]),
      led: this.led,
      say: this.say,
      beep: this.t < this.beepUntil,
      light: this.field.light ? lightColor(this.field.light, this.t) : null,
      motors: this.motors.map((m) => r(m.angle)),
      ahead: sensorsOf(this.build, 'distance').length ? this.distance() : this.range(),
      floor: sensorsOf(this.build, 'color').length ? this.color() : 'white',
    }
  }
}

class RunStop {
  readonly error?: RunError
  constructor(error?: RunError) {
    this.error = error
  }
}

type Value = number | boolean | string
type Gen = Generator<void, void, void>

class Interpreter {
  speed = 50
  private vars = new Map<string, Value>()
  private rnd: () => number
  private world: World

  constructor(world: World, seed: number) {
    this.world = world
    this.rnd = random(seed + 7)
  }

  value(e: Expr): Value {
    if (typeof e !== 'object') return e
    const w = this.world
    const port = e.port as Port | undefined
    const a = () => this.value(e.a as Expr)
    const b = () => this.value(e.b as Expr)
    switch (e.op) {
      case 'distance':
        return w.distance(port)
      case 'color':
        return w.color(port)
      case 'is_color':
        return w.color(port) === e.color
      case 'reflection':
        return w.reflection(port)
      case 'pressed':
        return w.pressed(port)
      case 'timer':
        return Math.round(w.t * 100) / 100
      case 'heading':
        return Math.round(w.angle - w.field.start.angle)
      case 'var':
        return this.vars.get(String(e.name)) ?? 0
      case 'not':
        return !truthy(a())
      case 'and':
        return truthy(a()) && truthy(b())
      case 'or':
        return truthy(a()) || truthy(b())
      case 'eq':
        return String(a()) === String(b())
      case 'lt':
        return num(a()) < num(b())
      case 'gt':
        return num(a()) > num(b())
      case 'add':
        return num(a()) + num(b())
      case 'sub':
        return num(a()) - num(b())
      case 'mul':
        return num(a()) * num(b())
      case 'div': {
        const d = num(b())
        if (!d) throw new RunStop({ code: 'bad_value' })
        return num(a()) / d
      }
      case 'mod': {
        const d = num(b())
        if (!d) throw new RunStop({ code: 'bad_value' })
        return num(a()) % d
      }
      case 'random': {
        const lo = Math.ceil(num(a()))
        const hi = Math.floor(num(b()))
        return lo + Math.floor(this.rnd() * (hi - lo + 1))
      }
      default:
        throw new RunStop({ code: 'bad_value' })
    }
  }

  *run(list: Node[]): Gen {
    for (const n of list) yield* this.statement(n)
  }

  private *statement(n: Node): Gen {
    const w = this.world
    const v = (k: string) => this.value(n[k] as Expr)
    switch (n.op) {
      case 'move':
        return yield* this.move(n.dir === 'backward' ? -1 : 1, num(v('value')), String(n.unit))
      case 'turn':
        return yield* this.turn(n.dir === 'left' ? -1 : 1, num(v('value')))
      case 'start': {
        const s = w.speedOf(this.speed) * (n.dir === 'backward' ? -1 : 1)
        w.drive(s, s)
        return
      }
      case 'motor':
        return yield* this.motor(n.port as Port | undefined, n.dir === 'ccw' ? -1 : 1, num(v('value')), String(n.unit))
      case 'motor_start':
        this.attachment(n.port as Port | undefined).target = (n.dir === 'ccw' ? -1 : 1) * (this.speed / 100) * MOTOR_DEG_S
        return
      case 'motor_stop':
        this.attachment(n.port as Port | undefined).target = 0
        return
      case 'steer': {
        // -100 spin left … 0 straight … 100 spin right
        const k = clamp(num(v('value')), -100, 100) / 50
        const s = w.speedOf(this.speed)
        w.drive(s * Math.min(1, 1 + k), s * Math.min(1, 1 - k))
        return
      }
      case 'tank':
        w.drive(w.speedOf(num(v('left'))), w.speedOf(num(v('right'))))
        return
      case 'stop':
        w.halt()
        return
      case 'speed':
        this.speed = clamp(num(v('value')), 0, 100)
        return
      case 'wait': {
        const end = w.t + Math.max(0, num(v('value')))
        while (w.t < end - 1e-9) yield
        return
      }
      case 'wait_until':
        while (!truthy(v('cond'))) yield
        return
      case 'repeat': {
        const times = Math.max(0, Math.round(num(v('times'))))
        for (let i = 0; i < times; i++) yield* this.loopBody(n.do as Node[])
        return
      }
      case 'forever':
        for (;;) yield* this.loopBody(n.do as Node[])
      case 'until':
        while (!truthy(v('cond'))) yield* this.loopBody(n.do as Node[])
        return
      case 'if':
        return yield* this.run(((truthy(v('cond')) ? n.then : n.else) as Node[] | undefined) ?? [])
      case 'set':
        this.vars.set(String(n.name), v('value'))
        return
      case 'change':
        this.vars.set(String(n.name), num(this.vars.get(String(n.name)) ?? 0) + num(v('value')))
        return
      case 'say': {
        const x = v('value')
        w.say = String(typeof x === 'number' ? Math.round(x * 100) / 100 : x).slice(0, 40)
        if (w.said.length < 100) w.said.push(w.say)
        return
      }
      case 'light':
        w.led = n.color as Color
        return
      case 'beep':
        w.beepUntil = w.t + 0.3
        return
      case 'stop_program':
        throw new RunStop()
      default:
        throw new RunStop({ code: 'bad_value' })
    }
  }

  /** a loop turn always lets time pass, so an empty or sensor-only loop cannot hang the simulator */
  private *loopBody(body: Node[]): Gen {
    const before = this.world.t
    yield* this.run(body)
    if (this.world.t === before) yield
  }

  private *move(sign: number, value: number, unit: string): Gen {
    const w = this.world
    if (value < 0) sign = -sign
    const amount = Math.abs(value)
    const top = w.speedOf(this.speed)
    if (unit === 's') {
      w.drive(top * sign, top * sign)
      const end = w.t + amount
      while (w.t < end - 1e-9) yield
    } else {
      const goal = unit === 'rot' ? amount * w.circumference : unit === 'deg' ? (amount / 360) * w.circumference : amount
      const from = w.encoder()
      yield* this.approach(goal, top, () => Math.abs(w.encoder() - from), (s) => w.drive(s * sign, s * sign))
    }
    w.halt()
    while (w.driving) yield
  }

  /** the motor a `motor` command means: the asked port, or the first motor that is not a driving one */
  private attachment(port?: Port) {
    const w = this.world
    const found = port ? w.motor(port) : w.motors.find((m) => m.part.port > 'B')
    if (!found) throw new RunStop({ code: 'no_sensor', port, sensor: 'motor' })
    return found
  }

  private *motor(port: Port | undefined, sign: number, value: number, unit: string): Gen {
    const w = this.world
    const m = this.attachment(port)
    if (value < 0) sign = -sign
    const perSecond = (this.speed / 100) * MOTOR_DEG_S
    if (perSecond <= 0) return
    const goal = Math.abs(value) * (unit === 'rot' ? 360 : unit === 's' ? perSecond : 1)
    const from = m.angle
    m.target = 0
    m.speed = 0
    // a stepper-like motor: exact angle, no run-up
    for (let done = 0; done < goal - 1e-6; ) {
      const step = Math.min(goal - done, perSecond * DT)
      done += step
      m.speed = m.target = (sign * step) / DT
      w.armTurned += step
      w.arm += sign * step
      yield
    }
    m.target = m.speed = 0
    m.angle = from + sign * goal
  }

  /** turning on the spot, measured by the gyro */
  private *turn(sign: number, value: number): Gen {
    const w = this.world
    if (value < 0) sign = -sign
    const goal = Math.abs(value)
    const from = w.angle
    const arc = (deg: number) => (rad(deg) * w.track) / 2
    const top = w.speedOf(Math.min(this.speed, 40))
    yield* this.approach(arc(goal), top, () => arc(Math.abs(w.angle - from)), (s) => w.drive(s * sign, -s * sign))
    w.halt()
    while (w.driving) yield
  }

  /** drive until `done()` reaches `goal`, slowing down before the end; the last step is exact */
  private *approach(goal: number, top: number, done: () => number, drive: (speed: number) => void): Gen {
    const w = this.world
    if (top <= 0) return
    let stuck = 0
    let last = done()
    while (goal - done() > 0.02) {
      const left = goal - done()
      const brake = w.accel === Infinity ? top : Math.sqrt(2 * w.accel * left)
      drive(Math.min(top, brake, left / DT))
      yield
      const now = done()
      stuck = Math.abs(now - last) < 1e-4 ? stuck + 1 : 0
      last = now
      if (stuck > 100) return // wheels cannot turn
    }
  }
}

const num = (v: Value) => {
  const n = typeof v === 'boolean' ? Number(v) : Number(String(v).replace(',', '.'))
  if (!Number.isFinite(n)) throw new RunStop({ code: 'bad_value' })
  return n
}
const truthy = (v: Value) => (typeof v === 'string' ? v !== '' : Boolean(v))

export type RunOptions = { field: Field; build: Build; physics?: Physics; seed?: number; time?: number }

export function simulate(program: Node[], opts: RunOptions): RunResult {
  const seed = opts.seed ?? 1
  const world = new World(opts.field, opts.build, opts.physics ?? 'real', seed)
  const limit = clamp(opts.time ?? 60, 1, 180)
  const run = new Interpreter(world, seed).run(program)
  const frames: Frame[] = [world.frame()]
  let ended = false
  let error: RunError | undefined
  let tick = 0
  while (world.t < limit) {
    try {
      if (run.next().done) {
        ended = true
        break
      }
    } catch (e) {
      if (!(e instanceof RunStop)) throw e
      error = e.error
      ended = !e.error
      break
    }
    world.step()
    if (++tick % FRAME_EVERY === 0) frames.push(world.frame())
  }
  // the motors stop with the program; let the robot and the pins come to rest
  world.stopAll()
  for (let i = 0; i < 200 && world.moving; i++) {
    world.step()
    if (++tick % FRAME_EVERY === 0) frames.push(world.frame())
  }
  frames.push(world.frame())
  return {
    frames,
    ended,
    time: Math.round(world.t * 100) / 100,
    bumps: world.bumps,
    redViolation: world.redViolation,
    said: world.said,
    travelled: Math.round(world.travelled * 10) / 10,
    pinsOut: world.pinsOut(),
    leftRing: world.leftRing,
    motorTurned: Math.round(world.armTurned),
    motorAngle: Math.round(world.arm),
    ahead: world.range(),
    error,
  }
}
