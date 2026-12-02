/**
 * Checks of spreadsheet tasks (docs/lesson-format.md §2.4.2). Runs on the server
 * (web/scripts/tool-check.mjs) — the browser only shows the results.
 */
import {
  Sheet,
  addrName,
  canonicalFn,
  display,
  expandRange,
  functionsUsed,
  hasAbsoluteRef,
  isErr,
  isFormula,
  normAddr,
  parse,
  parseAddr,
  parseNumber,
  type Cells,
  type Val,
} from './engine.ts'

export type ChartType = 'column' | 'bar' | 'line' | 'pie'
export const CHART_TYPES: ChartType[] = ['column', 'bar', 'line', 'pie']
export type ExcelChart = { type: ChartType; range: string; title?: string }
export type ExcelAnswer = { cells: Cells; charts?: ExcelChart[]; seed?: number }
export type ExcelConfig = {
  cells?: Record<string, unknown>
  locked?: string[]
  rows?: number
  cols?: number
  widths?: Record<string, number>
  attempts?: number
}
export type ExcelCheck = {
  type: 'value' | 'formula' | 'whatif' | 'chart'
  name?: unknown
  points?: number
  hidden?: boolean
  cell?: string
  expect?: unknown
  tolerance?: number
  uses?: string[]
  absolute?: boolean
  must?: string[]
  forbid?: string[]
  set?: Record<string, unknown>
  chart?: ChartType
  range?: string
}
export type CheckResult = {
  ok: boolean
  points: number
  max: number
  name?: unknown
  reason?: string
  cell?: string
  expected?: string
  got?: string
  missing?: string[]
}

export const MAX_ROWS = 200
export const MAX_COLS = 52

/** Config value (number, text, boolean from YAML) → what a student would type. */
export function rawOf(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'ИСТИНА' : 'ЛОЖЬ'
  return String(v)
}

export function configCells(config: ExcelConfig): Cells {
  const out: Cells = {}
  for (const [k, v] of Object.entries(config.cells ?? {})) {
    const a = normAddr(k)
    if (a && rawOf(v) !== '') out[a] = rawOf(v)
  }
  return out
}

export function lockedCells(config: ExcelConfig): Set<string> {
  return new Set((config.locked ?? []).flatMap((r) => expandRange(String(r))))
}

/** Student cells with the locked (given) cells restored from the task. */
export function mergeAnswer(answer: ExcelAnswer | null | undefined, config: ExcelConfig): Cells {
  const given = configCells(config)
  const locked = lockedCells(config)
  const out: Cells = {}
  const src = answer && typeof answer === 'object' && answer.cells && typeof answer.cells === 'object' ? answer.cells : given
  for (const [k, v] of Object.entries(src)) {
    const p = parseAddr(k)
    if (!p || p.r >= MAX_ROWS || p.c >= MAX_COLS || typeof v !== 'string' || !v || v.length > 2000) continue
    const a = addrName(p)
    if (!locked.has(a)) out[a] = v
  }
  for (const a of locked) if (given[a] !== undefined) out[a] = given[a]
  return out
}

type Outcome = Omit<Partial<CheckResult>, 'ok' | 'points' | 'max'> & { fraction: number }

const normText = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

export function sameValue(got: Val, expect: unknown, tol = 0): boolean {
  if (expect === null || expect === undefined || expect === '') return got === null || got === ''
  if (typeof expect === 'boolean') return got === expect
  const num = typeof expect === 'number' ? expect : parseNumber(String(expect))
  if (num !== null) {
    const g = typeof got === 'number' ? got : typeof got === 'string' ? parseNumber(got) : null
    return g !== null && Math.abs(g - num) <= tol + 1e-9 * Math.max(1, Math.abs(num))
  }
  return normText(display(got)) === normText(String(expect))
}

const showExpect = (v: unknown) =>
  typeof v === 'number' ? display(v) : typeof v === 'boolean' ? display(v) : v === null || v === undefined ? '∅' : String(v)

function flatExpect(e: unknown): unknown[] {
  return Array.isArray(e) ? e.flatMap((x) => (Array.isArray(x) ? x : [x])) : [e]
}

function checkValue(sh: Sheet, c: ExcelCheck): Outcome {
  const cells = expandRange(c.cell ?? '')
  const exp = flatExpect(c.expect)
  let good = 0
  let fail: Partial<CheckResult> | undefined
  cells.forEach((a, i) => {
    const e = Array.isArray(c.expect) ? exp[i] : c.expect
    const v = sh.get(a)
    if (sameValue(v, e, c.tolerance ?? 0)) good++
    else fail ??= { reason: isErr(v) ? 'error' : v === null ? 'empty' : 'value', cell: a, expected: showExpect(e), got: display(v) }
  })
  return { ...fail, fraction: cells.length ? good / cells.length : 0 }
}

function checkFormula(sh: Sheet, c: ExcelCheck): Outcome {
  const cells = expandRange(c.cell ?? '')
  const want = (c.uses ?? []).map((u) => ({ as: String(u), fn: canonicalFn(String(u)) ?? String(u).toUpperCase() }))
  let good = 0
  let fail: Partial<CheckResult> | undefined
  for (const a of cells) {
    const raw = sh.raw(a)
    const bad = (reason: string, extra: Partial<CheckResult> = {}) => {
      fail ??= { reason, cell: a, ...extra }
    }
    if (!raw) {
      bad('empty')
      continue
    }
    if (!isFormula(raw)) {
      bad('not_formula', { got: raw })
      continue
    }
    let node
    try {
      node = parse(raw)
    } catch {
      bad('parse', { got: raw })
      continue
    }
    const used = functionsUsed(node)
    const missing = want.filter((w) => !used.has(w.fn)).map((w) => w.as)
    const text = raw.replace(/\s+/g, '')
    const v = sh.get(a)
    if (missing.length) bad('uses', { missing })
    else if (c.absolute && !hasAbsoluteRef(node)) bad('absolute')
    else if ((c.must ?? []).some((re) => !new RegExp(re, 'iu').test(text))) bad('must')
    else if ((c.forbid ?? []).some((re) => new RegExp(re, 'iu').test(text))) bad('forbid')
    else if (isErr(v)) bad('error', { got: display(v) })
    else good++
  }
  return { ...fail, fraction: cells.length ? good / cells.length : 0 }
}

function checkWhatIf(cells: Cells, seed: number, c: ExcelCheck): Outcome {
  const changed = { ...cells }
  for (const [k, v] of Object.entries(c.set ?? {})) {
    const a = normAddr(k)
    if (a) changed[a] = rawOf(v)
  }
  const sh = new Sheet(changed, seed)
  const entries = Object.entries((c.expect as Record<string, unknown>) ?? {})
  let good = 0
  let fail: Partial<CheckResult> | undefined
  for (const [k, e] of entries) {
    const a = normAddr(k) ?? k
    const v = sh.get(a)
    if (sameValue(v, e, c.tolerance ?? 0)) good++
    else fail ??= { reason: 'whatif', cell: a, expected: showExpect(e), got: display(v) }
  }
  return { ...fail, fraction: entries.length && good === entries.length ? 1 : 0 }
}

const normRange = (r: string) =>
  r
    .split(':')
    .map((x) => normAddr(x) ?? x.toUpperCase())
    .join(':')

function checkChart(answer: ExcelAnswer, c: ExcelCheck): Outcome {
  const charts = Array.isArray(answer?.charts) ? answer.charts : []
  const want = c.range ? new Set(expandRange(normRange(c.range))) : null
  const ok = charts.some((ch) => {
    if (c.chart && ch.type !== c.chart) return false
    if (!want) return true
    const has = new Set(expandRange(normRange(String(ch.range ?? ''))))
    return [...want].every((a) => has.has(a))
  })
  return ok ? { fraction: 1 } : ({ reason: charts.length ? 'chart_wrong' : 'chart_missing', fraction: 0 })
}

/** Entry point used by the server checker. */
export function runChecks(answer: ExcelAnswer, checks: ExcelCheck[], config: ExcelConfig = {}) {
  const cells = mergeAnswer(answer, config)
  const seed = Number(answer?.seed) || 0
  const sh = new Sheet(cells, seed)
  const results: CheckResult[] = checks.map((c) => {
    const max = Number(c.points ?? 1)
    let r: Outcome
    try {
      r =
        c.type === 'value'
          ? checkValue(sh, c)
          : c.type === 'formula'
            ? checkFormula(sh, c)
            : c.type === 'whatif'
              ? checkWhatIf(cells, seed, c)
              : c.type === 'chart'
                ? checkChart(answer, c)
                : { reason: 'unknown_check', fraction: 0 }
    } catch {
      r = { reason: 'checker_error', fraction: 0 }
    }
    const { fraction, ...rest } = r
    const out: CheckResult = { ok: fraction >= 1, points: Math.round(fraction * max * 100) / 100, max, name: c.name ?? null, ...rest }
    if (out.ok) for (const k of ['reason', 'cell', 'expected', 'got', 'missing'] as const) delete out[k]
    if (c.hidden) {
      delete out.expected
      delete out.got
    }
    return out
  })
  return { results, points: results.reduce((s, r) => s + r.points, 0), max: results.reduce((s, r) => s + r.max, 0) }
}
