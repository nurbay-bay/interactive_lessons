/** Converter side of a robot task (docs/lesson-format.md §2.4.4): validates config, checks and solution. */
import type { Ctx } from '../../lesson/convert.ts'
import { runChecks, type RobotAnswer, type RobotCheck, type RobotConfig } from './check.ts'
import { PRESETS, resolveBuild, resolveField } from './field.ts'
import { programErrors, STATEMENTS } from './program.ts'

type Obj = Record<string, unknown>

const REQUIRED: Record<RobotCheck['type'], string[]> = {
  zone: ['zone'],
  visit: ['zones'],
  pins: [],
  in_ring: [],
  no_bumps: [],
  distance: [],
  on_line: [],
  red_light: [],
  blocks: [],
  say: ['text'],
  finished: [],
  motor: ['rotations'],
}

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

function checkField(ctx: Ctx, raw: unknown, at: string) {
  if (raw === undefined) return
  if (!isObj(raw)) return ctx.err(`${at}: нужен словарь (preset, start, walls, …)`)
  if (raw.preset !== undefined && !PRESETS.includes(raw.preset as never)) ctx.err(`${at}.preset: «${raw.preset}» — допустимо: ${PRESETS.join(', ')}`)
  const numbers = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x))
  const list = (key: string, ok: (x: unknown) => boolean, example: string) => {
    const v = raw[key]
    if (v !== undefined && !(Array.isArray(v) && v.every(ok))) ctx.err(`${at}.${key}: нужен список вида ${example}`)
  }
  const rect = (x: unknown) => isObj(x) && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite(x[k]))
  list('walls', (x) => numbers(x, 4), '[[x1, y1, x2, y2]]')
  list('pins', (x) => numbers(x, 2), '[[x, y]]')
  list('zones', (x) => rect(x) && typeof (x as Obj).id === 'string', '[{id, x, y, w, h, color}]')
  list('lines', (x) => isObj(x) && Array.isArray(x.points) && x.points.every((p) => numbers(p, 2)), '[{points: [[x, y], …]}]')
  const s = raw.start
  if (s !== undefined && !(isObj(s) && ['x', 'y', 'angle'].every((k) => Number.isFinite(s[k])))) ctx.err(`${at}.start: нужно {x, y, angle}`)
}

export function robotChecks(ctx: Ctx, raw: unknown, taskPoints: number, config: Obj, splitPoints: (ctx: Ctx, out: Obj[], points: number) => void): Obj[] {
  checkField(ctx, config.field, 'config.field')
  const parts = isObj(config.robot) ? config.robot.parts : undefined
  if (parts !== undefined) {
    if (!Array.isArray(parts)) ctx.err('config.robot.parts: нужен список деталей')
    else if (resolveBuild(config.robot).parts.length !== parts.length)
      ctx.err('config.robot.parts: есть лишняя деталь — неизвестный kind (motor, color, distance, force, box), порт не A–F или занят дважды')
  }
  if (config.physics !== undefined) ctx.oneOf(config.physics, 'config.physics', ['real', 'ideal'] as const)
  if (config.program !== undefined) for (const e of programErrors(config.program, 'config.program')) ctx.err(e)
  const list = ctx.list(raw, 'checks') as Obj[]
  if (!list.length) ctx.err('У задания робота нужен список «checks»')
  const out = list.map((c, i) => {
    const r = { ...(c ?? {}) } as Obj
    const at = `checks[${i + 1}]`
    const type = String(r.type ?? '') as RobotCheck['type']
    if (!(type in REQUIRED)) {
      ctx.err(`${at}.type: «${type}» — допустимо: ${Object.keys(REQUIRED).join(', ')}`)
      return r
    }
    for (const f of REQUIRED[type]) if (r[f] === undefined) ctx.err(`${at} (${type}): нет поля «${f}»`)
    checkField(ctx, r.field, `${at}.field`)
    const field = resolveField({ ...(isObj(config.field) ? config.field : {}), ...(isObj(r.field) ? r.field : {}) })
    if (r.zones !== undefined) r.zones = ctx.list(r.zones, `${at}.zones`).map(String)
    for (const z of [...(typeof r.zone === 'string' ? [r.zone] : []), ...((r.zones as string[]) ?? [])])
      if (!field.zones.some((x) => x.id === z)) ctx.err(`${at}: на поле нет зоны «${z}» (есть: ${field.zones.map((x) => x.id).join(', ') || 'нет зон'})`)
    if (type === 'red_light' && !field.light) ctx.err(`${at}: на поле нет светофора (preset: traffic)`)
    if (type === 'in_ring' && !field.ring) ctx.err(`${at}: на поле нет круга (preset: ring)`)
    if (type === 'pins' && !field.pins.length) ctx.err(`${at}: на поле нет кеглей`)
    if (type === 'on_line' && !field.lines.length) ctx.err(`${at}: на поле нет линии (preset: line)`)
    if (type === 'distance' && r.min === undefined && r.max === undefined) ctx.err(`${at} (distance): нужно «min» или «max»`)
    if (type === 'blocks') {
      if (r.must === undefined && r.forbid === undefined && r.max === undefined) ctx.err(`${at} (blocks): нужно «must», «forbid» или «max»`)
      for (const f of ['must', 'forbid']) {
        if (r[f] === undefined) continue
        r[f] = ctx.list(r[f], `${at}.${f}`).map(String)
        for (const op of r[f] as string[])
          if (!(op in STATEMENTS) && !['distance', 'color', 'reflection', 'pressed', 'is_color', 'var'].includes(op)) ctx.err(`${at}.${f}: нет команды «${op}»`)
      }
    }
    if (r.name !== undefined) r.name = ctx.l10n(r.name, `${at}.name`, false)
    return r
  })
  splitPoints(ctx, out, taskPoints)
  return out
}

/** Reference program: the converter drives it, so an impossible task is caught before the lesson. */
export function robotSolution(ctx: Ctx, raw: unknown, checks: RobotCheck[], config: Obj): Obj | undefined {
  if (raw === undefined || raw === null) {
    ctx.warn('Нет «solution» (эталонной программы) — платформа не может проверить, выполнимо ли задание')
    return undefined
  }
  if (!isObj(raw) || !Array.isArray(raw.program)) {
    ctx.err('«solution»: нужен {program: [...]}')
    return undefined
  }
  const errors = programErrors(raw.program, 'solution.program')
  errors.forEach((e) => ctx.err(e))
  if (errors.length || checks.some((c) => !(c.type in REQUIRED))) return raw
  const answer = raw as unknown as RobotAnswer
  // the solution is judged with every check visible, so the message can say what went wrong
  runChecks(answer, checks.map((c) => ({ ...c, hidden: false })), config as RobotConfig).results.forEach((r, i) => {
    if (r.ok) return
    const what = [r.reason, r.expected !== undefined ? `ожидается ${r.expected}, у решения ${r.got ?? '—'}` : ''].filter(Boolean).join('; ')
    ctx.err(`Эталонное решение не проходит checks[${i + 1}] (${checks[i].type}: ${what}) — исправьте поле, checks или solution`)
  })
  return raw
}
