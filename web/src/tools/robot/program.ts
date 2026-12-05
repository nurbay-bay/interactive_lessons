/**
 * Robot program: the tree the block editor produces and the lesson file may write by hand
 * (`solution`, `config.program`). No DOM here — the server runs it through scripts/tool-check.mjs.
 */
export type Port = 'A' | 'B' | 'C' | 'D' | 'E' | 'F'
/** any port takes a motor or a sensor; the movement commands drive the motors of A and B */
export const PORTS: Port[] = ['A', 'B', 'C', 'D', 'E', 'F']
export const COLORS = ['white', 'black', 'red', 'green', 'blue', 'yellow'] as const
export type Color = (typeof COLORS)[number]

export type Expr = number | boolean | string | { op: string; [k: string]: unknown }
export type Node = { op: string; [k: string]: unknown }

/** fields of a statement: 'e' expression, 'b' nested statements, 's' string from a list */
type Spec = Record<string, 'e' | 'b' | 'e?' | 'b?' | 's' | readonly string[]>

export const STATEMENTS: Record<string, Spec> = {
  move: { dir: ['forward', 'backward'], value: 'e', unit: ['cm', 'rot', 'deg', 's'] },
  turn: { dir: ['left', 'right'], value: 'e' },
  start: { dir: ['forward', 'backward'] },
  steer: { value: 'e' },
  tank: { left: 'e', right: 'e' },
  stop: {},
  speed: { value: 'e' },
  /** the medium motor of an attachment (arm, brush) */
  motor: { dir: ['cw', 'ccw'], value: 'e', unit: ['rot', 'deg', 's'] },
  /** keep turning while the program goes on */
  motor_start: { dir: ['cw', 'ccw'] },
  motor_stop: {},
  wait: { value: 'e' },
  wait_until: { cond: 'e' },
  repeat: { times: 'e', do: 'b' },
  forever: { do: 'b' },
  until: { cond: 'e', do: 'b' },
  if: { cond: 'e', then: 'b', else: 'b?' },
  set: { name: 's', value: 'e' },
  change: { name: 's', value: 'e' },
  say: { value: 'e' },
  light: { color: COLORS },
  beep: {},
  stop_program: {},
}

const BINARY = ['add', 'sub', 'mul', 'div', 'mod', 'lt', 'gt', 'eq', 'and', 'or', 'random']
export const SENSOR_OPS = ['distance', 'color', 'reflection', 'pressed', 'is_color']
export const EXPRESSIONS = [...BINARY, ...SENSOR_OPS, 'not', 'var', 'timer', 'heading']

export const MAX_NODES = 600
const MAX_DEPTH = 24

/** Human-readable problems of a program (empty = valid). Used by the converter and before running. */
export function programErrors(program: unknown, at = 'program'): string[] {
  const out: string[] = []
  let count = 0
  const expr = (e: unknown, where: string, depth: number) => {
    if (typeof e === 'number' || typeof e === 'boolean' || typeof e === 'string') return
    const x = e as Node
    if (!x || typeof x !== 'object' || !EXPRESSIONS.includes(x.op)) return void out.push(`${where}: неизвестное выражение «${x?.op ?? String(e)}»`)
    if (depth > MAX_DEPTH || ++count > MAX_NODES) return void out.push(`${where}: слишком сложное выражение`)
    if (BINARY.includes(x.op)) {
      expr(x.a, `${where}.a`, depth + 1)
      expr(x.b, `${where}.b`, depth + 1)
    } else if (x.op === 'not') expr(x.a, `${where}.a`, depth + 1)
    else if (x.op === 'var' && typeof x.name !== 'string') out.push(`${where}: у «var» нужно name`)
    else if (x.op === 'is_color' && !COLORS.includes(x.color as Color)) out.push(`${where}.color: допустимо ${COLORS.join(', ')}`)
    if (x.port !== undefined && !PORTS.includes(x.port as Port)) out.push(`${where}.port: порты ${PORTS.join(', ')}`)
  }
  const block = (list: unknown, where: string, depth: number) => {
    if (!Array.isArray(list)) return void out.push(`${where}: нужен список команд`)
    list.forEach((raw, i) => {
      const n = raw as Node
      const w = `${where}[${i + 1}]`
      const spec = n && typeof n === 'object' ? STATEMENTS[n.op] : undefined
      if (!spec) return void out.push(`${w}: неизвестная команда «${n?.op ?? String(raw)}» (есть: ${Object.keys(STATEMENTS).join(', ')})`)
      if (depth > MAX_DEPTH || ++count > MAX_NODES) return void out.push(`${w}: слишком большая программа`)
      if (n.op.startsWith('motor') && n.port !== undefined && !PORTS.includes(n.port as Port)) out.push(`${w}.port: порты ${PORTS.join(', ')}`)
      for (const [k, kind] of Object.entries(spec)) {
        const v = n[k]
        const optional = kind === 'e?' || kind === 'b?'
        if (v === undefined || v === null) {
          if (!optional) out.push(`${w} (${n.op}): нет поля «${k}»`)
        } else if (Array.isArray(kind)) {
          if (!kind.includes(v as string)) out.push(`${w}.${k}: допустимо ${kind.join(', ')}`)
        } else if (kind === 's') {
          if (typeof v !== 'string') out.push(`${w}.${k}: нужна строка`)
        } else if (kind === 'e' || kind === 'e?') expr(v, `${w}.${k}`, depth + 1)
        else block(v, `${w}.${k}`, depth + 1)
      }
    })
  }
  block(program, at, 0)
  return out
}

/** Every statement and expression operator used in the program (for the `blocks` check). */
export function usedOps(program: Node[]): { ops: Set<string>; statements: number } {
  const ops = new Set<string>()
  let statements = 0
  const visit = (v: unknown, isStatement: boolean) => {
    if (Array.isArray(v)) return v.forEach((x) => visit(x, true))
    if (!v || typeof v !== 'object') return
    const n = v as Node
    if (typeof n.op === 'string') ops.add(n.op)
    if (isStatement) statements++
    for (const [k, x] of Object.entries(n)) if (k !== 'op') visit(x, false)
  }
  visit(program, false)
  return { ops, statements }
}
