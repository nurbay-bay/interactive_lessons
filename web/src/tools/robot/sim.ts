/**
 * Deterministic robot simulator: a top-down two-wheel robot with walls, pins and sensors, driven by
 * a program tree. The whole run is computed at once (the screen only plays the recorded frames), so
 * the student sees exactly what the server grades. `real` physics adds acceleration and a little
 * wheel slip from a fixed seed; `ideal` has neither.
 */
import type { Color, Expr, Node, Port } from './program.ts'
import { inRect, lightColor, TRACKS, WHEELS, type Build, type Field, type Sensor } from './field.ts'

export const DT = 0.01
const FRAME_EVERY = 5 // 20 frames per second of robot time
const ACCEL = 120 // cm/s², real physics
const MOTOR_DEG_S = 1000 // wheel speed at 100 %
const PIN_R = 2.4
const PIN_FRICTION = 40
const MAX_RANGE = 200
export const BODY_RADIUS = { narrow: 7.5, normal: 8.5, wide: 10 } as const
export const SENSOR_FORWARD = 7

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
  /** angle of the attachment motor, degrees */
  arm: number
  /** what the sensors see now — shown under the field */
  ahead: number
  floor: Color
}
export type RunError = { code: 'no_sensor' | 'bad_value'; port?: Port; sensor?: Sensor }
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
  /** how far the attachment motor turned in total (both directions), degrees, and where it ended */
  motorTurned: number
  motorAngle: number
  /** final reading of the forward distance sensor */
  ahead: number
  error?: RunError
}

type Pin = { x: number; y: number; vx: number; vy: number; x0: number; y0: number }
type Seg = [number, number, number, number]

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
  vl = 0
  vr = 0
  targetL = 0
  targetR = 0
  encL = 0
  encR = 0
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
  readonly track: number
  readonly circumference: number
  private touching = false
  private bumper = false
  private inCross = false
  private readonly slip: [number, number]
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
    this.track = TRACKS[build.track]
    this.circumference = Math.PI * WHEELS[build.wheel]
    const { width: w, height: h } = field
    this.walls = [...field.walls, [0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]
    this.pins = field.pins.map(([x, y]) => ({ x, y, vx: 0, vy: 0, x0: x, y0: y }))
    this.rnd = random(seed)
    this.slip = physics === 'real' ? [(this.rnd() - 0.5) * 0.03, (this.rnd() - 0.5) * 0.03] : [0, 0]
  }

  /** wheel speed (cm/s) at the given motor power in percent */
  speedOf(percent: number) {
    return (clamp(percent, -100, 100) / 100) * (MOTOR_DEG_S / 360) * this.circumference
  }

  get accel() {
    return this.physics === 'real' ? ACCEL : Infinity
  }

  halt() {
    this.targetL = this.targetR = 0
  }

  step() {
    const max = this.accel * DT
    this.vl += clamp(this.targetL - this.vl, -max, max)
    this.vr += clamp(this.targetR - this.vr, -max, max)
    this.encL += this.vl * DT
    this.encR += this.vr * DT
    const noise = () => (this.physics === 'real' ? (this.rnd() - 0.5) * 0.02 : 0)
    const gl = this.vl * (1 + this.slip[0] + noise())
    const gr = this.vr * (1 + this.slip[1] + noise())
    const v = (gl + gr) / 2
    this.angle += (((gl - gr) / this.track) * DT * 180) / Math.PI
    const bx = this.x
    const by = this.y
    this.x += v * Math.sin(rad(this.angle)) * DT
    this.y -= v * Math.cos(rad(this.angle)) * DT
    this.t += DT
    this.collide()
    this.movePins(v)
    this.travelled += Math.hypot(this.x - bx, this.y - by)
    this.watch()
  }

  private collide() {
    let hit = false
    let front = false
    for (const wall of this.walls) {
      const [cx, cy] = closest(wall, this.x, this.y)
      const d = Math.hypot(this.x - cx, this.y - cy)
      if (d >= this.radius + 0.05) continue
      hit = true
      const nx = d ? (this.x - cx) / d : 0
      const ny = d ? (this.y - cy) / d : 1
      if (d < this.radius) {
        this.x = cx + nx * this.radius
        this.y = cy + ny * this.radius
      }
      // is the wall in front of the robot (within ±60°)?
      if (-(nx * Math.sin(rad(this.angle)) - ny * Math.cos(rad(this.angle))) > 0.5) front = true
    }
    if (hit && !this.touching) this.bumps++
    this.touching = hit
    this.bumper = front
  }

  private movePins(robotSpeed: number) {
    for (const p of this.pins) {
      const dx = p.x - this.x
      const dy = p.y - this.y
      const d = Math.hypot(dx, dy)
      const min = this.radius + PIN_R
      if (d < min && d > 0) {
        p.x = this.x + (dx / d) * min
        p.y = this.y + (dy / d) * min
        const push = Math.max(8, Math.abs(robotSpeed) * (this.physics === 'real' ? 1.2 : 1))
        p.vx = (dx / d) * push
        p.vy = (dy / d) * push
      }
      const speed = Math.hypot(p.vx, p.vy)
      if (!speed) continue
      p.x = clamp(p.x + p.vx * DT, PIN_R, this.field.width - PIN_R)
      p.y = clamp(p.y + p.vy * DT, PIN_R, this.field.height - PIN_R)
      const k = Math.max(0, speed - PIN_FRICTION * DT) / speed
      p.vx *= k
      p.vy *= k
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
    return Math.abs(this.vl) + Math.abs(this.vr) > 0.01 || this.pins.some((p) => Math.hypot(p.vx, p.vy) > 0.5)
  }

  pinsOut(): number {
    const { ring } = this.field
    return this.pins.filter((p) => (ring ? Math.hypot(p.x - ring.x, p.y - ring.y) > ring.r : Math.hypot(p.x - p.x0, p.y - p.y0) > 5)).length
  }

  // --- sensors ---------------------------------------------------------------------------------
  /** the port of a sensor of this kind: the asked one, or the first fitted */
  port(kind: Sensor, asked?: Port): Port {
    const found = asked ?? (['C', 'D', 'E', 'F'] as Port[]).find((p) => this.build.sensors[p] === kind)
    if (!found || this.build.sensors[found] !== kind) throw new RunStop({ code: 'no_sensor', port: asked, sensor: kind })
    return found
  }

  /** where a colour sensor looks: with two of them they sit left and right */
  sensorPoint(port: Port): [number, number] {
    const all = (['C', 'D', 'E', 'F'] as Port[]).filter((p) => this.build.sensors[p] === 'color')
    const side = all.length < 2 ? 0 : (all.indexOf(port) - (all.length - 1) / 2) * 5
    const s = Math.sin(rad(this.angle))
    const c = Math.cos(rad(this.angle))
    return [this.x + s * SENSOR_FORWARD + c * side, this.y - c * SENSOR_FORWARD + s * side]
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
    const [x, y] = this.sensorPoint(this.port('color', port))
    return this.floor(x, y)
  }

  /** 0…100; averaged over a spot so the edge of a line gives values in between */
  reflection(port?: Port): number {
    const [x, y] = this.sensorPoint(this.port('color', port))
    let sum = REFLECT[this.floor(x, y)]
    for (let i = 0; i < 8; i++) sum += REFLECT[this.floor(x + 0.9 * Math.cos((i * Math.PI) / 4), y + 0.9 * Math.sin((i * Math.PI) / 4))]
    return Math.round(sum / 9)
  }

  /** distance from the front of the robot to the nearest wall or pin straight ahead */
  rangeAhead(): number {
    const dx = Math.sin(rad(this.angle))
    const dy = -Math.cos(rad(this.angle))
    const ox = this.x + dx * this.radius
    const oy = this.y + dy * this.radius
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
    this.port('distance', port)
    return this.rangeAhead()
  }

  pressed(port?: Port): boolean {
    this.port('force', port)
    return this.bumper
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
      arm: r(this.arm),
      ahead: this.rangeAhead(),
      floor: this.floor(...this.sensorPoint((['C', 'D', 'E', 'F'] as Port[]).find((p) => this.build.sensors[p] === 'color') ?? 'C')),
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
        w.targetL = w.targetR = s
        return
      }
      case 'motor':
        return yield* this.motor(n.port as Port | undefined, n.dir === 'ccw' ? -1 : 1, num(v('value')), String(n.unit))
      case 'steer': {
        // -100 spin left … 0 straight … 100 spin right
        const k = clamp(num(v('value')), -100, 100) / 50
        const s = w.speedOf(this.speed)
        w.targetL = s * Math.min(1, 1 + k)
        w.targetR = s * Math.min(1, 1 - k)
        return
      }
      case 'tank':
        w.targetL = w.speedOf(num(v('left')))
        w.targetR = w.speedOf(num(v('right')))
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
      w.targetL = w.targetR = top * sign
      const end = w.t + amount
      while (w.t < end - 1e-9) yield
    } else {
      const goal = unit === 'rot' ? amount * w.circumference : unit === 'deg' ? (amount / 360) * w.circumference : amount
      const from = (w.encL + w.encR) / 2
      yield* this.approach(goal, top, () => Math.abs((w.encL + w.encR) / 2 - from), (s) => {
        w.targetL = w.targetR = s * sign
      })
    }
    w.halt()
    while (Math.abs(w.vl) + Math.abs(w.vr) > 0.01) yield
  }

  private *motor(port: Port | undefined, sign: number, value: number, unit: string): Gen {
    const w = this.world
    w.port('motor', port)
    if (value < 0) sign = -sign
    const perSecond = (this.speed / 100) * MOTOR_DEG_S
    if (perSecond <= 0) return
    let left = Math.abs(value) * (unit === 'rot' ? 360 : unit === 's' ? perSecond : 1)
    while (left > 1e-6) {
      const step = Math.min(left, perSecond * DT)
      w.arm += step * sign
      w.armTurned += step
      left -= step
      yield
    }
  }

  /** turning on the spot, measured by the gyro */
  private *turn(sign: number, value: number): Gen {
    const w = this.world
    if (value < 0) sign = -sign
    const goal = Math.abs(value)
    const from = w.angle
    const arc = (deg: number) => (rad(deg) * w.track) / 2
    const top = w.speedOf(Math.min(this.speed, 40))
    yield* this.approach(arc(goal), top, () => arc(Math.abs(w.angle - from)), (s) => {
      w.targetL = s * sign
      w.targetR = -s * sign
    })
    w.halt()
    while (Math.abs(w.vl) + Math.abs(w.vr) > 0.01) yield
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
  world.halt()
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
    ahead: world.rangeAhead(),
    error,
  }
}
