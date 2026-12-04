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
export const WHEELS = { small: 4.3, medium: 5.6, large: 8.8 } as const
export const TRACKS = { narrow: 9, normal: 11, wide: 13.5 } as const
/** what is plugged into ports C–F; `motor` is the medium motor of an attachment */
export type Sensor = 'color' | 'distance' | 'force' | 'motor' | 'none'
export type Build = {
  wheel: keyof typeof WHEELS
  track: keyof typeof TRACKS
  sensors: Partial<Record<Port, Sensor>>
  /** body colour, only looks */
  paint: string
}
export const DEFAULT_BUILD: Build = {
  wheel: 'medium',
  track: 'normal',
  sensors: { C: 'color', D: 'distance', E: 'force', F: 'motor' },
  paint: '#14a3a1',
}

/** A build from a lesson or from a student: unknown values fall back to the defaults. */
export function resolveBuild(raw?: unknown): Build {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Partial<Build>
  const sensors = { ...DEFAULT_BUILD.sensors }
  for (const p of ['C', 'D', 'E', 'F'] as const) {
    const s = b.sensors?.[p]
    if (s === 'color' || s === 'distance' || s === 'force' || s === 'motor' || s === 'none') sensors[p] = s
  }
  return {
    wheel: b.wheel && b.wheel in WHEELS ? b.wheel : DEFAULT_BUILD.wheel,
    track: b.track && b.track in TRACKS ? b.track : DEFAULT_BUILD.track,
    sensors,
    paint: typeof b.paint === 'string' && /^#[0-9a-f]{6}$/i.test(b.paint) ? b.paint : DEFAULT_BUILD.paint,
  }
}
