/**
 * Playing field and robot build. Units are centimetres; x goes right, y goes down;
 * heading 0 = up, clockwise. The lesson takes a preset and may override any part of it.
 */
import type { Color, Port } from './program.ts'

export type Rect = { x: number; y: number; w: number; h: number }
export type Zone = Rect & { id: string; color: Color }
export type Line = { points: [number, number][]; width?: number; color?: Color }
export type Light = {
  /** floor panel that shows the signal — the colour sensor reads it */
  stop: Rect
  /** crossing: entering it while the signal is red is a violation */
  cross: Rect
  cycle: { color: Color; s: number }[]
}
export type Field = {
  width: number
  height: number
  start: { x: number; y: number; angle: number }
  walls: [number, number, number, number][]
  lines: Line[]
  zones: Zone[]
  pins: [number, number][]
  ring?: { x: number; y: number; r: number }
  light?: Light
}
export const PRESETS = ['empty', 'line', 'maze', 'ring', 'traffic'] as const
export type Preset = (typeof PRESETS)[number]
export type FieldSpec = Partial<Field> & { preset?: Preset }

const base: Field = { width: 200, height: 150, start: { x: 100, y: 125, angle: 0 }, walls: [], lines: [], zones: [], pins: [] }

function oval(): [number, number][] {
  const pts: [number, number][] = [[40, 75]]
  for (let a = 180; a <= 360; a += 15) pts.push([100 + 60 * Math.cos((a * Math.PI) / 180), 70 + 45 * Math.sin((a * Math.PI) / 180)])
  for (let a = 0; a <= 180; a += 15) pts.push([100 + 60 * Math.cos((a * Math.PI) / 180), 80 + 45 * Math.sin((a * Math.PI) / 180)])
  pts.push([40, 75])
  return pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10])
}

const PRESET: Record<Preset, Field> = {
  empty: base,
  line: {
    ...base,
    start: { x: 40, y: 85, angle: 0 },
    lines: [{ points: oval(), width: 3.5, color: 'black' }],
    zones: [{ id: 'finish', x: 150, y: 65, w: 20, h: 20, color: 'red' }],
  },
  maze: {
    ...base,
    width: 150,
    start: { x: 25, y: 125, angle: 0 },
    walls: [[50, 50, 50, 150], [100, 0, 100, 100]],
    zones: [{ id: 'finish', x: 110, y: 10, w: 30, h: 30, color: 'green' }],
  },
  ring: {
    ...base,
    start: { x: 100, y: 75, angle: 0 },
    ring: { x: 100, y: 75, r: 50 },
    pins: [[100, 33], [136, 54], [136, 96], [100, 117], [64, 96], [64, 54]],
  },
  traffic: {
    ...base,
    height: 100,
    start: { x: 20, y: 50, angle: 90 },
    zones: [{ id: 'finish', x: 165, y: 35, w: 30, h: 30, color: 'blue' }],
    light: { stop: { x: 85, y: 30, w: 20, h: 40 }, cross: { x: 118, y: 20, w: 30, h: 60 }, cycle: [{ color: 'red', s: 6 }, { color: 'green', s: 6 }] },
  },
}

export function resolveField(spec?: FieldSpec | null): Field {
  const { preset, ...own } = spec ?? {}
  return { ...(PRESET[preset ?? 'empty'] ?? PRESET.empty), ...own }
}

export function lightColor(light: Light, t: number): Color {
  const total = light.cycle.reduce((s, c) => s + c.s, 0)
  let rest = total > 0 ? t % total : 0
  for (const c of light.cycle) {
    if (rest < c.s) return c.color
    rest -= c.s
  }
  return light.cycle[0]?.color ?? 'white'
}

export const inRect = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h

// --- robot build (garage) ----------------------------------------------------------------------
// Parts are placed freely, without connection points. Robot coordinates: x to the right, y forward,
// z up (cm) from the centre of the body on the floor; yaw 0 = looking forward, clockwise.
export const WHEELS = { small: 4.3, medium: 5.6, large: 8.8 } as const
export const TRACKS = { narrow: 9, normal: 11, wide: 13.5 } as const
export const BODY_RADIUS = { narrow: 7.5, normal: 8.5, wide: 10 } as const
export const SENSOR_FORWARD = 7

export type Sensor = 'color' | 'distance' | 'force'
export type Attach = 'wheel' | 'beam' | 'none'
type Place = { x: number; y: number; z: number; yaw: number }
export type MotorPart = Place & {
  kind: 'motor'
  port: Port
  attach: Attach
  /** wheel diameter or beam length */
  size: number
  /** side: the axle is horizontal (a wheel drives, a beam lifts); up: the axle is vertical (turns flat) */
  axis: 'side' | 'up'
}
export type SensorPart = Place & { kind: Sensor; port: Port }
export type BoxPart = Place & { kind: 'box'; w: number; l: number; h: number; color: string }
export type Part = MotorPart | SensorPart | BoxPart

export type Build = {
  /** size of the body */
  track: keyof typeof TRACKS
  /** body colour, only looks */
  paint: string
  parts: Part[]
}
/** The short form a lesson may write: wheel size and what sits in ports C–F in the usual places. */
export type SimpleBuild = {
  wheel?: keyof typeof WHEELS
  track?: keyof typeof TRACKS
  sensors?: Partial<Record<Port, Sensor | 'motor' | 'none'>>
  paint?: string
}
export type RawBuild = SimpleBuild & { parts?: unknown[] }

export const LIMITS = {
  x: [-15, 15],
  y: [-15, 15],
  z: [0, 15],
  yaw: [-180, 180],
  wheel: [3, 10],
  beam: [4, 20],
  box: [1, 20],
  boxHeight: [0.5, 10],
} as const
export const MAX_PARTS = 24
const PORT_LIST: Port[] = ['A', 'B', 'C', 'D', 'E', 'F']
const DEFAULT_PAINT = '#14a3a1'

const within = (v: unknown, [lo, hi]: readonly [number, number], fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback)

/** Where the short form puts everything. */
export function simpleParts(raw: SimpleBuild): Part[] {
  const track = raw.track && raw.track in TRACKS ? raw.track : 'normal'
  const wheel = WHEELS[raw.wheel && raw.wheel in WHEELS ? raw.wheel : 'medium']
  const half = TRACKS[track] / 2
  const radius = BODY_RADIUS[track]
  const sensors = { C: 'color', D: 'distance', E: 'force', F: 'motor', ...raw.sensors } as Record<string, string>
  const place = (x: number, y: number, z: number): Place => ({ x, y, z, yaw: 0 })
  const parts: Part[] = (['A', 'B'] as const).map((port) => ({
    kind: 'motor', port, attach: 'wheel', size: wheel, axis: 'side', ...place(port === 'A' ? -half : half, 0, wheel / 2),
  }))
  const colorPorts = (['C', 'D', 'E', 'F'] as const).filter((p) => sensors[p] === 'color')
  for (const port of ['C', 'D', 'E', 'F'] as const) {
    const kind = sensors[port]
    if (kind === 'color') {
      const side = colorPorts.length < 2 ? 0 : (colorPorts.indexOf(port) - (colorPorts.length - 1) / 2) * 5
      parts.push({ kind, port, ...place(side, SENSOR_FORWARD, 1) })
    } else if (kind === 'distance') parts.push({ kind, port, ...place(0, radius, wheel / 2 + 2.4) })
    else if (kind === 'force') parts.push({ kind, port, ...place(0, radius - 0.4, 2.6) })
    else if (kind === 'motor') parts.push({ kind, port, attach: 'beam', size: 8, axis: 'side', ...place(half + 0.8, -2, 11) })
  }
  return parts
}

/** Parts from a lesson or a student: wrong kinds and taken ports are dropped, sizes are kept in range. */
function resolveParts(raw: unknown[]): Part[] {
  const out: Part[] = []
  const used = new Set<Port>()
  for (const item of raw) {
    if (out.length >= MAX_PARTS) break
    const p = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const place: Place = { x: within(p.x, LIMITS.x, 0), y: within(p.y, LIMITS.y, 0), z: within(p.z, LIMITS.z, 3), yaw: within(p.yaw, LIMITS.yaw, 0) }
    if (p.kind === 'box') {
      out.push({
        kind: 'box', ...place, color: hex(p.color, '#f2c230'),
        w: within(p.w, LIMITS.box, 4), l: within(p.l, LIMITS.box, 4), h: within(p.h, LIMITS.boxHeight, 2),
      })
      continue
    }
    const port = p.port as Port
    if (!PORT_LIST.includes(port) || used.has(port)) continue
    if (p.kind === 'motor') {
      const attach: Attach = p.attach === 'beam' || p.attach === 'none' ? p.attach : 'wheel'
      const size = attach === 'beam' ? within(p.size, LIMITS.beam, 8) : within(p.size, LIMITS.wheel, WHEELS.medium)
      const axis = p.axis === 'up' ? 'up' : 'side'
      // a driving wheel stands on the floor
      out.push({ kind: 'motor', port, attach, size, axis, ...place, z: attach === 'wheel' && axis === 'side' ? size / 2 : place.z })
    } else if (p.kind === 'color' || p.kind === 'distance' || p.kind === 'force') out.push({ kind: p.kind, port, ...place })
    else continue
    used.add(port)
  }
  return out
}

export function resolveBuild(raw?: unknown): Build {
  const b = (raw && typeof raw === 'object' ? raw : {}) as RawBuild
  const track = b.track && b.track in TRACKS ? b.track : 'normal'
  return { track, paint: hex(b.paint, DEFAULT_PAINT), parts: Array.isArray(b.parts) ? resolveParts(b.parts) : simpleParts(b) }
}

export const DEFAULT_BUILD: Build = resolveBuild()

export const motors = (build: Build) => build.parts.filter((p): p is MotorPart => p.kind === 'motor')
export const sensorsOf = (build: Build, kind: Sensor) =>
  build.parts.filter((p): p is SensorPart => p.kind === kind).sort((a, b) => a.port.localeCompare(b.port))

/** Footprint of a part seen from above, before rotation by its yaw. */
export function footprint(p: Part): { w: number; l: number } {
  if (p.kind === 'box') return { w: p.w, l: p.l }
  if (p.kind === 'motor') {
    if (p.attach === 'wheel') return p.axis === 'side' ? { w: 2, l: p.size } : { w: p.size, l: p.size }
    return { w: 3, l: 4 }
  }
  if (p.kind === 'distance') return { w: 7, l: 2 }
  if (p.kind === 'force') return { w: 11, l: 1.2 }
  return { w: 2.4, l: 2.4 }
}
