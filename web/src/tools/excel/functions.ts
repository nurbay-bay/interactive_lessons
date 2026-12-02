/**
 * Spreadsheet functions. Key = canonical English name; `ru` = Russian names (Excel RU).
 * Programme of grade 8: СУММ, ABS, КОРЕНЬ, СТЕПЕНЬ, СУММЕСЛИ, ЕСЛИ, И, ИЛИ, НЕ, СРЗНАЧ, МАКС, МИН (+ common extras).
 */
import { compare, err, isErr, parseNumber, toBool, toNum, toStr, type RangeVal, type Val, type XErr } from './engine.ts'

export type Arg = Val | RangeVal
export type FnCtx = { rand: () => number }
type Fn = {
  ru: string[]
  min?: number
  max?: number
  fn?: (a: Arg[], ctx: FnCtx) => Val
  lazy?: (a: (() => Arg)[], ctx: FnCtx) => Val
}

const isRange = (a: Arg): a is RangeVal => a !== null && typeof a === 'object' && 'range' in a
const flat = (a: Arg): Val[] => (isRange(a) ? a.range.flat() : [a])
const one = (a: Arg): Val => (isRange(a) ? (a.range.length === 1 && a.range[0].length === 1 ? a.range[0][0] : err('VALUE')) : a)

/** Numbers for SUM-like functions: from ranges only numbers count; direct arguments are converted. */
function nums(args: Arg[]): number[] | XErr {
  const out: number[] = []
  for (const a of args) {
    if (isRange(a)) {
      for (const v of a.range.flat()) {
        if (isErr(v)) return v
        if (typeof v === 'number') out.push(v)
      }
    } else {
      if (a === null) continue
      const n = toNum(a)
      if (isErr(n)) return n
      out.push(n)
    }
  }
  return out
}
const numFn = (f: (xs: number[]) => Val, needOne = false) => (args: Arg[]) => {
  const xs = nums(args)
  if (isErr(xs)) return xs
  if (needOne && !xs.length) return err('DIV0')
  return f(xs)
}
const num1 = (f: (x: number) => Val) => (args: Arg[]) => {
  const x = toNum(one(args[0]))
  return isErr(x) ? x : f(x)
}
const num2 = (f: (x: number, y: number) => Val, dflt?: number) => (args: Arg[]) => {
  const x = toNum(one(args[0]))
  if (isErr(x)) return x
  const y = args.length > 1 && args[1] !== null ? toNum(one(args[1])) : dflt ?? 0
  return isErr(y) ? y : f(x, y)
}
const str1 = (f: (s: string) => Val) => (args: Arg[]) => {
  const s = toStr(one(args[0]))
  return isErr(s) ? s : f(s)
}

/** Round half away from zero without binary noise (ОКРУГЛ(2,675;2) = 2,68). */
function roundTo(x: number, d: number, mode: 'round' | 'up' | 'down'): number {
  const sign = x < 0 ? -1 : 1
  const shifted = Number(`${Math.abs(x)}e${d}`)
  const fixed = Number(shifted.toPrecision(15))
  const r = mode === 'round' ? Math.round(fixed) : mode === 'up' ? Math.ceil(fixed) : Math.floor(fixed)
  return sign * Number(`${r}e${-d}`)
}

/** Criterion of СЧЁТЕСЛИ / СУММЕСЛИ: 5, ">5", "<>0", "яблоко", "я*". */
export function criterion(c: Val): (v: Val) => boolean {
  if (typeof c === 'number' || typeof c === 'boolean') return (v) => v !== null && compare(v, c) === 0
  const s = c === null || isErr(c) ? '' : String(c)
  const m = s.match(/^(<=|>=|<>|<|>|=)?(.*)$/s)!
  const op = m[1] ?? '='
  const rhsText = m[2]
  const rhsNum = parseNumber(rhsText)
  if (rhsNum !== null) {
    return (v) => {
      if (typeof v !== 'number') {
        if (op === '<>') return true
        const n = typeof v === 'string' ? parseNumber(v) : null
        if (n === null || op !== '=') return false
        return n === rhsNum
      }
      const k = compare(v, rhsNum)
      return { '=': k === 0, '<>': k !== 0, '<': k < 0, '>': k > 0, '<=': k <= 0, '>=': k >= 0 }[op]!
    }
  }
  if (rhsText === '') return op === '<>' ? (v) => v !== null && v !== '' : (v) => v === null || v === ''
  const wild = new RegExp(
    '^' + rhsText.replace(/ё/gi, 'е').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
    'is',
  )
  const eq = (v: Val) => typeof v === 'string' && wild.test(v.replace(/ё/gi, 'е'))
  if (op === '=') return eq
  if (op === '<>') return (v) => !eq(v)
  return (v) => typeof v === 'string' && { '<': compare(v, rhsText) < 0, '>': compare(v, rhsText) > 0, '<=': compare(v, rhsText) <= 0, '>=': compare(v, rhsText) >= 0 }[op]!
}

/** Cells of `sum` aligned with `range` (same shape, from its top-left). */
function aligned(range: Arg, sum: Arg | undefined): [Val[], Val[]] {
  const r = isRange(range) ? range.range : [[range as Val]]
  if (sum === undefined) return [r.flat(), r.flat()]
  const s = isRange(sum) ? sum.range : [[sum as Val]]
  const a: Val[] = []
  const b: Val[] = []
  r.forEach((row, i) => row.forEach((v, j) => {
    a.push(v)
    b.push(s[i]?.[j] ?? null)
  }))
  return [a, b]
}
function ifAgg(args: Arg[], agg: 'sum' | 'avg' | 'count'): Val {
  const crit = one(args[1])
  if (isErr(crit)) return crit
  const test = criterion(crit)
  const [keys, vals] = aligned(args[0], args[2] ?? undefined)
  let sum = 0
  let n = 0
  keys.forEach((k, i) => {
    if (!test(k)) return
    if (agg === 'count') {
      n++
      return
    }
    const v = vals[i]
    if (typeof v === 'number') {
      sum += v
      n++
    }
  })
  if (agg === 'count') return n
  if (agg === 'avg') return n ? sum / n : err('DIV0')
  return sum
}

function logical(args: Arg[], op: 'and' | 'or'): Val {
  let seen = false
  let acc = op === 'and'
  for (const a of args) {
    for (const v of flat(a)) {
      if (isRange(a) && (typeof v === 'string' || v === null)) continue
      const b = toBool(v)
      if (isErr(b)) return b
      seen = true
      acc = op === 'and' ? acc && b : acc || b
    }
  }
  return seen ? acc : err('VALUE')
}

function lookup(args: Arg[]): Val {
  const key = one(args[0])
  if (isErr(key)) return key
  const table = args[1]
  if (!isRange(table)) return err('NA')
  const col = toNum(one(args[2]))
  if (isErr(col)) return col
  if (col < 1 || col > (table.range[0]?.length ?? 0)) return err('REF')
  const approx = args.length > 3 && args[3] !== null ? toBool(one(args[3])) : true
  if (isErr(approx)) return approx
  let hit = -1
  table.range.forEach((row, i) => {
    if (hit >= 0 && !approx) return
    const k = compare(row[0], key)
    if (!approx && k === 0 && hit < 0) hit = i
    if (approx && row[0] !== null && typeof row[0] === typeof key && k <= 0) hit = i
  })
  return hit < 0 ? err('NA') : table.range[hit][col - 1]
}

const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

export const FUNCTIONS: Record<string, Fn> = {
  SUM: { ru: ['СУММ'], fn: numFn((xs) => xs.reduce((s, x) => s + x, 0)) },
  AVERAGE: { ru: ['СРЗНАЧ'], min: 1, fn: numFn(avg, true) },
  MAX: { ru: ['МАКС'], fn: numFn((xs) => (xs.length ? Math.max(...xs) : 0)) },
  MIN: { ru: ['МИН'], fn: numFn((xs) => (xs.length ? Math.min(...xs) : 0)) },
  MEDIAN: {
    ru: ['МЕДИАНА'],
    min: 1,
    fn: numFn((xs) => {
      const s = [...xs].sort((a, b) => a - b)
      const m = s.length >> 1
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
    }, true),
  },
  PRODUCT: { ru: ['ПРОИЗВЕД'], fn: numFn((xs) => (xs.length ? xs.reduce((p, x) => p * x, 1) : 0)) },
  COUNT: { ru: ['СЧЁТ', 'СЧЕТ'], fn: (a) => a.flatMap(flat).filter((v) => typeof v === 'number').length },
  COUNTA: { ru: ['СЧЁТЗ', 'СЧЕТЗ'], fn: (a) => a.flatMap(flat).filter((v) => v !== null && v !== '').length },
  COUNTBLANK: { ru: ['СЧИТАТЬПУСТОТЫ'], min: 1, max: 1, fn: (a) => flat(a[0]).filter((v) => v === null || v === '').length },
  COUNTIF: { ru: ['СЧЁТЕСЛИ', 'СЧЕТЕСЛИ'], min: 2, max: 2, fn: (a) => ifAgg(a, 'count') },
  SUMIF: { ru: ['СУММЕСЛИ'], min: 2, max: 3, fn: (a) => ifAgg(a, 'sum') },
  AVERAGEIF: { ru: ['СРЗНАЧЕСЛИ'], min: 2, max: 3, fn: (a) => ifAgg(a, 'avg') },
  SUMPRODUCT: {
    ru: ['СУММПРОИЗВ'],
    min: 1,
    fn: (a) => {
      const cols = a.map(flat)
      if (cols.some((c) => c.length !== cols[0].length)) return err('VALUE')
      let s = 0
      for (let i = 0; i < cols[0].length; i++) s += cols.reduce((p, c) => p * (typeof c[i] === 'number' ? (c[i] as number) : 0), 1)
      return s
    },
  },
  IF: {
    ru: ['ЕСЛИ'],
    min: 1,
    max: 3,
    lazy: (a) => {
      const c = toBool(one(a[0]()))
      if (isErr(c)) return c
      if (c) return a.length > 1 ? (one(a[1]()) ?? 0) : true
      return a.length > 2 ? (one(a[2]()) ?? 0) : false
    },
  },
  IFERROR: {
    ru: ['ЕСЛИОШИБКА'],
    min: 2,
    max: 2,
    lazy: (a) => {
      const v = one(a[0]())
      return isErr(v) ? (one(a[1]()) ?? 0) : v
    },
  },
  AND: { ru: ['И'], min: 1, fn: (a) => logical(a, 'and') },
  OR: { ru: ['ИЛИ'], min: 1, fn: (a) => logical(a, 'or') },
  NOT: {
    ru: ['НЕ'],
    min: 1,
    max: 1,
    fn: (a) => {
      const b = toBool(one(a[0]))
      return isErr(b) ? b : !b
    },
  },
  TRUE: { ru: ['ИСТИНА'], max: 0, fn: () => true },
  FALSE: { ru: ['ЛОЖЬ'], max: 0, fn: () => false },
  ABS: { ru: [], min: 1, max: 1, fn: num1(Math.abs) },
  SQRT: { ru: ['КОРЕНЬ'], min: 1, max: 1, fn: num1((x) => (x < 0 ? err('NUM') : Math.sqrt(x))) },
  POWER: {
    ru: ['СТЕПЕНЬ'],
    min: 2,
    max: 2,
    fn: num2((x, y) => {
      const r = Math.pow(x, y)
      return Number.isFinite(r) ? r : err('NUM')
    }),
  },
  ROUND: { ru: ['ОКРУГЛ'], min: 1, max: 2, fn: num2((x, d) => roundTo(x, Math.trunc(d), 'round')) },
  ROUNDUP: { ru: ['ОКРУГЛВВЕРХ'], min: 1, max: 2, fn: num2((x, d) => roundTo(x, Math.trunc(d), 'up')) },
  ROUNDDOWN: { ru: ['ОКРУГЛВНИЗ'], min: 1, max: 2, fn: num2((x, d) => roundTo(x, Math.trunc(d), 'down')) },
  TRUNC: { ru: ['ОТБР'], min: 1, max: 2, fn: num2((x, d) => roundTo(x, Math.trunc(d), 'down')) },
  INT: { ru: ['ЦЕЛОЕ'], min: 1, max: 1, fn: num1(Math.floor) },
  MOD: { ru: ['ОСТАТ'], min: 2, max: 2, fn: num2((x, y) => (y === 0 ? err('DIV0') : x - y * Math.floor(x / y))) },
  SIGN: { ru: ['ЗНАК'], min: 1, max: 1, fn: num1(Math.sign) },
  PI: { ru: ['ПИ'], max: 0, fn: () => Math.PI },
  EXP: { ru: [], min: 1, max: 1, fn: num1(Math.exp) },
  LN: { ru: [], min: 1, max: 1, fn: num1((x) => (x <= 0 ? err('NUM') : Math.log(x))) },
  LOG10: { ru: [], min: 1, max: 1, fn: num1((x) => (x <= 0 ? err('NUM') : Math.log10(x))) },
  LOG: { ru: [], min: 1, max: 2, fn: num2((x, b) => (x <= 0 || b <= 0 || b === 1 ? err('NUM') : Math.log(x) / Math.log(b)), 10) },
  SIN: { ru: [], min: 1, max: 1, fn: num1(Math.sin) },
  COS: { ru: [], min: 1, max: 1, fn: num1(Math.cos) },
  TAN: { ru: [], min: 1, max: 1, fn: num1(Math.tan) },
  RADIANS: { ru: ['РАДИАНЫ'], min: 1, max: 1, fn: num1((x) => (x * Math.PI) / 180) },
  DEGREES: { ru: ['ГРАДУСЫ'], min: 1, max: 1, fn: num1((x) => (x * 180) / Math.PI) },
  RAND: { ru: ['СЛЧИС'], max: 0, fn: (_a, ctx) => ctx.rand() },
  RANDBETWEEN: {
    ru: ['СЛУЧМЕЖДУ'],
    min: 2,
    max: 2,
    fn: (a, ctx) => num2((lo, hi) => (hi < lo ? err('NUM') : Math.ceil(lo) + Math.floor(ctx.rand() * (Math.floor(hi) - Math.ceil(lo) + 1))))(a),
  },
  RANK: {
    ru: ['РАНГ'],
    min: 2,
    max: 3,
    fn: (a) => {
      const x = toNum(one(a[0]))
      if (isErr(x)) return x
      const asc = a.length > 2 && a[2] !== null && toNum(one(a[2])) !== 0
      const xs = flat(a[1]).filter((v): v is number => typeof v === 'number')
      if (!xs.includes(x)) return err('NA')
      return 1 + xs.filter((y) => (asc ? y < x : y > x)).length
    },
  },
  VLOOKUP: { ru: ['ВПР'], min: 3, max: 4, fn: lookup },
  CONCATENATE: {
    ru: ['СЦЕПИТЬ'],
    fn: (a) => {
      let s = ''
      for (const v of a.flatMap(flat)) {
        const t = toStr(v)
        if (isErr(t)) return t
        s += t
      }
      return s
    },
  },
  LEN: { ru: ['ДЛСТР'], min: 1, max: 1, fn: str1((s) => s.length) },
  UPPER: { ru: ['ПРОПИСН'], min: 1, max: 1, fn: str1((s) => s.toUpperCase()) },
  LOWER: { ru: ['СТРОЧН'], min: 1, max: 1, fn: str1((s) => s.toLowerCase()) },
  TRIM: { ru: ['СЖПРОБЕЛЫ'], min: 1, max: 1, fn: str1((s) => s.trim().replace(/ +/g, ' ')) },
  LEFT: { ru: ['ЛЕВСИМВ'], min: 1, max: 2, fn: (a) => strCut(a, (s, n) => s.slice(0, n)) },
  RIGHT: { ru: ['ПРАВСИМВ'], min: 1, max: 2, fn: (a) => strCut(a, (s, n) => (n ? s.slice(-n) : '')) },
  MID: {
    ru: ['ПСТР'],
    min: 3,
    max: 3,
    fn: (a) => {
      const s = toStr(one(a[0]))
      const p = toNum(one(a[1]))
      const n = toNum(one(a[2]))
      if (isErr(s)) return s
      if (isErr(p)) return p
      if (isErr(n)) return n
      return p < 1 || n < 0 ? err('VALUE') : s.substr(p - 1, n)
    },
  },
}
FUNCTIONS.CONCAT = { ...FUNCTIONS.CONCATENATE, ru: ['СЦЕП'] }

function strCut(a: Arg[], f: (s: string, n: number) => string): Val {
  const s = toStr(one(a[0]))
  if (isErr(s)) return s
  const n = a.length > 1 && a[1] !== null ? toNum(one(a[1])) : 1
  if (isErr(n)) return n
  return n < 0 ? err('VALUE') : f(s, Math.floor(n))
}

/** Any spelling (upper case) → canonical name. */
export const ALIASES: Record<string, string> = Object.fromEntries(
  Object.entries(FUNCTIONS).flatMap(([en, f]) => [[en, en] as const, ...f.ru.map((r) => [r, en] as const)]),
)

/** Names offered by autocomplete: Russian first (as in Excel RU), then English. */
export function functionNames(): { name: string; en: string }[] {
  return Object.entries(FUNCTIONS).flatMap(([en, f]) => [...f.ru.map((r) => ({ name: r, en })), { name: en, en }])
}
