/**
 * Checks of a robot task. Used by the browser (offline lessons, the converter's reference solution)
 * and by the server (scripts/tool-check.mjs). A check may override parts of the field (`field`): the
 * same program is then run on that variant, so answers fitted to one distance do not pass.
 */
import type { L10n } from '../../lesson/types.ts'
import { inRect, resolveBuild, resolveField, type Build, type Field, type FieldSpec, type RawBuild, type Rect } from './field.ts'
import { programErrors, usedOps, type Node } from './program.ts'
import { simulate, type Physics, type RunResult } from './sim.ts'

export type RobotConfig = {
  field?: FieldSpec
  physics?: Physics
  /** seconds of robot time before the program is stopped */
  time?: number
  /** starting robot of the lesson */
  robot?: RawBuild
  /** may the student change the robot in the garage (default yes) */
  garage?: boolean
  /** starting program */
  program?: Node[]
  attempts?: number
}
export type RobotAnswer = { program: Node[]; robot?: RawBuild; workspace?: unknown }
export type RobotCheck = {
  type: 'zone' | 'visit' | 'pins' | 'in_ring' | 'no_bumps' | 'distance' | 'on_line' | 'red_light' | 'blocks' | 'say' | 'finished' | 'motor'
  points?: number
  name?: L10n
  hidden?: boolean
  field?: FieldSpec
  zone?: string | Rect
  zones?: string[]
  within?: number
  min?: number
  max?: number
  must?: string[]
  forbid?: string[]
  text?: string
  /** motor: rotations of the attachment motor (positive = clockwise) */
  rotations?: number
}
export type CheckResult = {
  ok: boolean
  points: number
  max: number
  name?: L10n | null
  reason?: string
  expected?: string
  got?: string
}

export const buildFor = (config: RobotConfig, answer?: RobotAnswer | null): Build =>
  resolveBuild(config.garage === false ? config.robot : { ...config.robot, ...answer?.robot })

export function runProgram(program: Node[], config: RobotConfig, build: Build, override?: FieldSpec): { field: Field; run: RunResult } {
  const field = resolveField({ ...config.field, ...override })
  return { field, run: simulate(program, { field, build, physics: config.physics, time: config.time }) }
}

const zoneRect = (field: Field, zone: string | Rect | undefined): Rect | undefined =>
  typeof zone === 'string' ? field.zones.find((z) => z.id === zone) : zone

type Outcome = { ok: boolean; reason?: string; expected?: string; got?: string }
const fail = (reason: string, expected?: unknown, got?: unknown): Outcome => ({
  ok: false,
  reason,
  ...(expected === undefined ? {} : { expected: String(expected) }),
  ...(got === undefined ? {} : { got: String(got) }),
})
const OK: Outcome = { ok: true }
const MOVED = 5 // cm: checks like "no bumps" give nothing to a robot that stood still

function distanceToLine(field: Field, x: number, y: number): number {
  let best = Infinity
  for (const line of field.lines)
    for (let i = 1; i < line.points.length; i++) {
      const [x1, y1] = line.points[i - 1]
      const [x2, y2] = line.points[i]
      const len = (x2 - x1) ** 2 + (y2 - y1) ** 2
      const k = len ? Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / len)) : 0
      best = Math.min(best, Math.hypot(x - x1 - k * (x2 - x1), y - y1 - k * (y2 - y1)))
    }
  return best
}

function judge(c: RobotCheck, field: Field, run: RunResult, program: Node[]): Outcome {
  if (c.type === 'blocks') {
    const { ops, statements } = usedOps(program)
    const missing = (c.must ?? []).filter((op) => !ops.has(op))
    if (missing.length) return fail('block_missing', missing.join(', '))
    const banned = (c.forbid ?? []).filter((op) => ops.has(op))
    if (banned.length) return fail('block_forbidden', banned.join(', '))
    if (c.max !== undefined && statements > c.max) return fail('too_many_blocks', c.max, statements)
    return statements ? OK : fail('empty')
  }
  if (run.error) return fail(run.error.code, run.error.sensor, run.error.port)
  const last = run.frames[run.frames.length - 1]
  switch (c.type) {
    case 'zone': {
      const r = zoneRect(field, c.zone)
      if (!r) return fail('no_zone')
      if (!inRect(r, last.x, last.y)) return fail('not_in_zone')
      if (c.within !== undefined && run.time > c.within) return fail('too_slow', c.within, run.time)
      return OK
    }
    case 'visit': {
      let next = 0
      const zones = (c.zones ?? []).map((z) => zoneRect(field, z))
      for (const f of run.frames) while (next < zones.length && zones[next] && inRect(zones[next]!, f.x, f.y)) next++
      return next >= zones.length && zones.length ? OK : fail('not_visited', zones.length, next)
    }
    case 'pins': {
      const min = c.min ?? field.pins.length
      return run.pinsOut >= min ? OK : fail('few_pins', min, run.pinsOut)
    }
    case 'in_ring':
      if (run.travelled < MOVED) return fail('did_not_move')
      return run.leftRing ? fail('left_ring') : OK
    case 'no_bumps':
      if (run.travelled < MOVED) return fail('did_not_move')
      return run.bumps ? fail('bumped', 0, run.bumps) : OK
    case 'distance': {
      const min = c.min ?? 0
      const max = c.max ?? Infinity
      if (run.travelled < MOVED) return fail('did_not_move')
      return run.ahead >= min && run.ahead <= max ? OK : fail('wrong_distance', c.max === undefined ? `≥ ${min}` : `${min}…${max}`, run.ahead)
    }
    case 'on_line': {
      if (run.travelled < (c.within ?? 50)) return fail('short_path', c.within ?? 50, run.travelled)
      const near = run.frames.filter((f) => distanceToLine(field, f.x, f.y) <= 9).length / run.frames.length
      const min = c.min ?? 0.85
      return near >= min ? OK : fail('off_line', `${Math.round(min * 100)}%`, `${Math.round(near * 100)}%`)
    }
    case 'red_light':
      if (run.travelled < MOVED) return fail('did_not_move')
      return run.redViolation ? fail('red_light') : OK
    case 'say': {
      const got = run.said[run.said.length - 1]
      return got !== undefined && got.trim().toLowerCase() === String(c.text).trim().toLowerCase() ? OK : fail('wrong_say', c.text, got ?? '—')
    }
    case 'motor': {
      const got = run.motorAngle / 360
      return Math.abs(got - Number(c.rotations)) <= 0.1 ? OK : fail('wrong_rotations', c.rotations, Math.round(got * 100) / 100)
    }
    case 'finished':
      if (run.travelled < MOVED) return fail('did_not_move')
      return run.ended ? OK : fail('not_finished')
    default:
      return fail('unknown_check')
  }
}

export function runChecks(answer: RobotAnswer | null | undefined, checks: RobotCheck[], config: RobotConfig = {}) {
  const program = answer?.program ?? []
  const invalid = programErrors(program).length > 0
  const build = buildFor(config, answer)
  const runs = new Map<string, ReturnType<typeof runProgram>>()
  const results: CheckResult[] = checks.map((c) => {
    const max = Number(c.points ?? 1)
    let outcome: Outcome
    if (invalid) outcome = fail('bad_program')
    else {
      const key = JSON.stringify(c.field ?? null)
      if (!runs.has(key)) runs.set(key, runProgram(program, config, build, c.field))
      const { field, run } = runs.get(key)!
      outcome = judge(c, field, run, program)
    }
    // what a hidden check expected stays hidden
    if (c.hidden) outcome = { ok: outcome.ok, reason: outcome.ok ? undefined : 'hidden_fail' }
    return { ...outcome, name: c.name ?? null, points: outcome.ok ? max : 0, max }
  })
  return { results, points: results.reduce((s, r) => s + r.points, 0), max: results.reduce((s, r) => s + r.max, 0) }
}
