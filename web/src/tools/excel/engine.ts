/**
 * Spreadsheet formula engine (no DOM): parsing, evaluation, fill/copy shifting.
 * Shared by the browser tool and the server check (node --experimental-strip-types),
 * so imports here must keep the .ts extension.
 *
 * Russian and English function names (СУММ / SUM), «;» or «,» between arguments,
 * decimal comma or point. Cyrillic letters that look like Latin ones in cell
 * references (А1, С5 typed in the Russian layout) are accepted.
 */
import { FUNCTIONS, ALIASES, type Arg, type FnCtx } from './functions.ts'

export type ErrCode = 'DIV0' | 'VALUE' | 'NAME' | 'REF' | 'NA' | 'NUM' | 'CYCLE' | 'PARSE'
export type XErr = { err: ErrCode }
export type Val = number | string | boolean | XErr | null
export type RangeVal = { range: Val[][] }

export const isErr = (v: unknown): v is XErr => typeof v === 'object' && v !== null && 'err' in v
export const err = (code: ErrCode): XErr => ({ err: code })

export const ERR_TEXT: Record<ErrCode, string> = {
  DIV0: '#ДЕЛ/0!',
  VALUE: '#ЗНАЧ!',
  NAME: '#ИМЯ?',
  REF: '#ССЫЛКА!',
  NA: '#Н/Д',
  NUM: '#ЧИСЛО!',
  CYCLE: '#ЦИКЛ!',
  PARSE: '#ОШИБКА!',
}
const ERR_BY_TEXT: Record<string, ErrCode> = {
  ...Object.fromEntries(Object.entries(ERR_TEXT).map(([k, v]) => [v, k as ErrCode])),
  '#DIV/0!': 'DIV0', '#VALUE!': 'VALUE', '#NAME?': 'NAME', '#REF!': 'REF', '#N/A': 'NA', '#NUM!': 'NUM',
}

// ---------- addresses ----------

export type Addr = { c: number; r: number } // 0-based
const HOMOGLYPH: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', К: 'K', М: 'M', Р: 'P', Т: 'T', Х: 'X', О: 'O' }
const latin = (s: string) => s.toUpperCase().replace(/[АВСЕНКМРТХО]/g, (ch) => HOMOGLYPH[ch])

export function colName(c: number): string {
  let s = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
export function colIndex(s: string): number {
  return [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1
}
export const addrName = (a: Addr) => `${colName(a.c)}${a.r + 1}`

const REF_RE = /^(\$?)([A-Z]{1,3})(\$?)(\d{1,6})$/
type RefParts = Addr & { absC: boolean; absR: boolean }
function parseRef(s: string): RefParts | null {
  const m = latin(s).match(REF_RE)
  if (!m || Number(m[4]) < 1) return null
  return { absC: !!m[1], c: colIndex(m[2]), absR: !!m[3], r: Number(m[4]) - 1 }
}
export function parseAddr(s: string): Addr | null {
  const p = parseRef(s.trim())
  return p && { c: p.c, r: p.r }
}
/** Normalised name: «а1» → «A1», «$b$2» → «B2». */
export function normAddr(s: string): string | null {
  const a = parseAddr(s)
  return a && addrName(a)
}

/** «A1:B3» or «A1» → list of cell names, row by row. */
export function expandRange(ref: string): string[] {
  const [a, b] = ref.split(':').map((x) => parseAddr(x))
  if (!a || (ref.includes(':') && !b)) return []
  const end = b ?? a
  const out: string[] = []
  for (let r = Math.min(a.r, end.r); r <= Math.max(a.r, end.r); r++)
    for (let c = Math.min(a.c, end.c); c <= Math.max(a.c, end.c); c++) out.push(addrName({ c, r }))
  return out
}
/** Rows of cell names (for a 2D range). */
export function rangeRows(ref: string): string[][] {
  const [a, b] = ref.split(':').map((x) => parseAddr(x))
  if (!a) return []
  const end = b ?? a
  const rows: string[][] = []
  for (let r = Math.min(a.r, end.r); r <= Math.max(a.r, end.r); r++) {
    const row: string[] = []
    for (let c = Math.min(a.c, end.c); c <= Math.max(a.c, end.c); c++) row.push(addrName({ c, r }))
    rows.push(row)
  }
  return rows
}

// ---------- literals ----------

const NUM_RE = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/
export function parseNumber(s: string): number | null {
  let t = s.trim().replace(/\s/g, '') // \s also removes non-breaking spaces (1 000)
  let pct = false
  if (t.endsWith('%')) {
    pct = true
    t = t.slice(0, -1)
  }
  if (!NUM_RE.test(t)) return null
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) ? (pct ? n / 100 : n) : null
}

const TRUE_WORDS = ['ИСТИНА', 'TRUE', 'АҚИҚАТ']
const FALSE_WORDS = ['ЛОЖЬ', 'FALSE', 'ЖАЛҒАН']

/** Value of a typed (non-formula) cell. */
export function literal(raw: string): Val {
  if (raw === '' || raw == null) return null
  if (raw.startsWith("'")) return raw.slice(1)
  const n = parseNumber(raw)
  if (n !== null) return n
  const up = raw.trim().toUpperCase()
  if (TRUE_WORDS.includes(up)) return true
  if (FALSE_WORDS.includes(up)) return false
  if (up in ERR_BY_TEXT) return err(ERR_BY_TEXT[up])
  return raw
}

export const isFormula = (raw: string | undefined) => !!raw && raw.length > 1 && raw.startsWith('=')

// ---------- display ----------

export function fmtNumber(n: number): string {
  if (!Number.isFinite(n)) return ERR_TEXT.NUM
  if (Object.is(n, -0)) n = 0
  let s: string
  if (Number.isInteger(n) && Math.abs(n) < 1e11) s = String(n)
  else if (Math.abs(n) >= 1e11 || Math.abs(n) < 1e-9) s = n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E')
  else s = String(parseFloat(n.toPrecision(10)))
  return s.replace('.', ',')
}

export function display(v: Val): string {
  if (v === null) return ''
  if (typeof v === 'number') return fmtNumber(v)
  if (typeof v === 'boolean') return v ? 'ИСТИНА' : 'ЛОЖЬ'
  if (isErr(v)) return ERR_TEXT[v.err]
  return v
}

// ---------- tokenizer ----------

type TokType = 'num' | 'str' | 'ref' | 'fn' | 'name' | 'bool' | 'err' | 'op' | '(' | ')' | 'sep' | ':'
export type Tok = { t: TokType; v: string; s: number; e: number }

const OPS = ['<>', '<=', '>=', '+', '-', '*', '/', '^', '&', '=', '<', '>', '%']

/** Decimal comma is used when the formula is «Russian style» (has ; or Cyrillic function names). */
function decimalComma(src: string): boolean {
  return src.includes(';') || /[А-ЯЁӘҒҚҢӨҰҮҺІ]+\s*\(/i.test(src)
}

export function tokenize(src: string): Tok[] {
  const toks: Tok[] = []
  const comma = decimalComma(src)
  let i = 0
  while (i < src.length) {
    const ch = src[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }
    const start = i
    if (ch === '"') {
      let v = ''
      i++
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            v += '"'
            i += 2
            continue
          }
          break
        }
        v += src[i++]
      }
      if (i >= src.length) throw new Error('unclosed_string')
      i++
      toks.push({ t: 'str', v, s: start, e: i })
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = src.slice(i).match(comma ? /^(\d+([.,]\d+)?|[.,]\d+)([eE][+-]?\d+)?/ : /^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?/)![0]
      i += m.length
      toks.push({ t: 'num', v: m.replace(',', '.'), s: start, e: i })
      continue
    }
    if (ch === '#') {
      const m = src.slice(i).match(/^#[^\s;,()]+/)![0]
      i += m.length
      toks.push({ t: 'err', v: m.toUpperCase(), s: start, e: i })
      continue
    }
    if (/[$A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі_]/.test(ch)) {
      const m = src.slice(i).match(/^[$A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі_0-9.]+/)![0]
      i += m.length
      let j = i
      while (j < src.length && /\s/.test(src[j])) j++
      const up = m.toUpperCase()
      if (src[j] === '(') toks.push({ t: 'fn', v: up, s: start, e: i })
      else if (parseRef(m)) toks.push({ t: 'ref', v: m, s: start, e: i })
      else if (TRUE_WORDS.includes(up) || FALSE_WORDS.includes(up)) toks.push({ t: 'bool', v: up, s: start, e: i })
      else toks.push({ t: 'name', v: m, s: start, e: i })
      continue
    }
    if (ch === '(' || ch === ')' || ch === ':') {
      toks.push({ t: ch, v: ch, s: start, e: ++i })
      continue
    }
    if (ch === ';' || ch === ',') {
      toks.push({ t: 'sep', v: ch, s: start, e: ++i })
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (op) {
      i += op.length
      toks.push({ t: 'op', v: op, s: start, e: i })
      continue
    }
    throw new Error(`bad_char:${ch}`)
  }
  return toks
}

// ---------- parser ----------

export type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'err'; v: ErrCode }
  | { k: 'empty' }
  | { k: 'ref'; ref: RefParts }
  | { k: 'range'; a: RefParts; b: RefParts }
  | { k: 'name'; v: string }
  | { k: 'call'; fn: string; raw: string; args: Node[] }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'neg'; e: Node }
  | { k: 'pct'; e: Node }

export function parse(formula: string): Node {
  const src = formula.startsWith('=') ? formula.slice(1) : formula
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const isOp = (...ops: string[]) => peek()?.t === 'op' && ops.includes(peek().v)
  const expect = (t: TokType) => {
    if (peek()?.t !== t) throw new Error(`expected:${t}`)
    return toks[p++]
  }

  const binary = (next: () => Node, ops: string[]) => (): Node => {
    let l = next()
    while (isOp(...ops)) {
      const op = toks[p++].v
      l = { k: 'bin', op, l, r: next() }
    }
    return l
  }
  const primary = (): Node => {
    const tk = toks[p++]
    if (!tk) throw new Error('unexpected_end')
    switch (tk.t) {
      case 'num':
        return { k: 'num', v: Number(tk.v) }
      case 'str':
        return { k: 'str', v: tk.v }
      case 'bool':
        return { k: 'bool', v: TRUE_WORDS.includes(tk.v) }
      case 'err':
        return { k: 'err', v: ERR_BY_TEXT[tk.v] ?? 'PARSE' }
      case 'name':
        return { k: 'name', v: tk.v }
      case 'ref': {
        const a = parseRef(tk.v)!
        if (peek()?.t === ':') {
          p++
          const bt = expect('ref')
          return { k: 'range', a, b: parseRef(bt.v)! }
        }
        return { k: 'ref', ref: a }
      }
      case 'fn': {
        expect('(')
        const args: Node[] = []
        if (peek()?.t === ')') p++
        else {
          for (;;) {
            if (peek()?.t === 'sep' || peek()?.t === ')') args.push({ k: 'empty' })
            else args.push(expr())
            const t = toks[p++]
            if (!t) throw new Error('unclosed_paren')
            if (t.t === ')') break
            if (t.t !== 'sep') throw new Error('expected:sep')
          }
        }
        return { k: 'call', fn: ALIASES[tk.v] ?? tk.v, raw: tk.v, args }
      }
      case '(': {
        const e = expr()
        expect(')')
        return e
      }
      case 'op':
        if (tk.v === '-' || tk.v === '+') {
          const e = unary()
          return tk.v === '-' ? { k: 'neg', e } : e
        }
    }
    throw new Error(`unexpected:${tk.v}`)
  }
  const percent = (): Node => {
    let e = primary()
    while (isOp('%')) {
      p++
      e = { k: 'pct', e }
    }
    return e
  }
  const unary = (): Node => {
    if (isOp('-', '+')) {
      const neg = toks[p++].v === '-'
      const e = unary()
      return neg ? { k: 'neg', e } : e
    }
    return percent()
  }
  const pow = binary(unary, ['^'])
  const mul = binary(pow, ['*', '/'])
  const add = binary(mul, ['+', '-'])
  const concat = binary(add, ['&'])
  const expr = binary(concat, ['=', '<>', '<', '>', '<=', '>='])

  if (!toks.length) throw new Error('empty')
  const root = expr()
  if (p < toks.length) throw new Error(`unexpected:${toks[p].v}`)
  return root
}

/** Canonical (English) names of functions used in a formula; unknown names are kept as typed. */
export function functionsUsed(n: Node, out = new Set<string>()): Set<string> {
  if (n.k === 'call') {
    out.add(n.fn)
    n.args.forEach((a) => functionsUsed(a, out))
  } else if (n.k === 'bin') {
    functionsUsed(n.l, out)
    functionsUsed(n.r, out)
  } else if (n.k === 'neg' || n.k === 'pct') functionsUsed(n.e, out)
  return out
}
export function hasAbsoluteRef(n: Node): boolean {
  switch (n.k) {
    case 'ref':
      return n.ref.absC || n.ref.absR
    case 'range':
      return n.a.absC || n.a.absR || n.b.absC || n.b.absR
    case 'call':
      return n.args.some(hasAbsoluteRef)
    case 'bin':
      return hasAbsoluteRef(n.l) || hasAbsoluteRef(n.r)
    case 'neg':
    case 'pct':
      return hasAbsoluteRef(n.e)
    default:
      return false
  }
}

/** Canonical function name for any spelling (СУММ, сумм, SUM → SUM); undefined if unknown. */
export function canonicalFn(name: string): string | undefined {
  const up = name.trim().toUpperCase()
  const c = ALIASES[up] ?? up
  return c in FUNCTIONS ? c : undefined
}

// ---------- fill / copy ----------

/** Formula moved by (dr, dc), relative references shift (as when filling down/right). */
export function shiftFormula(raw: string, dr: number, dc: number): string {
  if (!isFormula(raw) || (dr === 0 && dc === 0)) return raw
  let toks: Tok[]
  try {
    toks = tokenize(raw.slice(1))
  } catch {
    return raw
  }
  let out = raw.slice(1)
  for (const tk of [...toks].reverse()) {
    if (tk.t !== 'ref') continue
    const r = parseRef(tk.v)!
    const c = r.absC ? r.c : r.c + dc
    const row = r.absR ? r.r : r.r + dr
    const txt = c < 0 || row < 0 ? '#ССЫЛКА!' : `${r.absC ? '$' : ''}${colName(c)}${r.absR ? '$' : ''}${row + 1}`
    out = out.slice(0, tk.s) + txt + out.slice(tk.e)
  }
  return '=' + out
}

// ---------- evaluation ----------

export type Cells = Record<string, string>

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const hash = (s: string) => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7)

/** Read-only view of a sheet with memoised evaluation and cycle detection. */
export class Sheet {
  cells: Cells
  seed: number
  private memo = new Map<string, Val>()
  private busy = new Set<string>()
  private asts = new Map<string, Node | Error>()

  constructor(cells: Cells, seed = 0) {
    this.cells = {}
    for (const [k, v] of Object.entries(cells)) {
      const a = normAddr(k)
      if (a && v !== '' && v != null) this.cells[a] = String(v)
    }
    this.seed = seed
  }

  raw(addr: string): string {
    return this.cells[addr] ?? ''
  }

  ast(addr: string): Node | Error | null {
    const raw = this.cells[addr]
    if (!isFormula(raw)) return null
    if (!this.asts.has(addr)) {
      try {
        this.asts.set(addr, parse(raw))
      } catch (e) {
        this.asts.set(addr, e as Error)
      }
    }
    return this.asts.get(addr)!
  }

  get(addr: string): Val {
    if (this.memo.has(addr)) return this.memo.get(addr)!
    const raw = this.cells[addr]
    if (!isFormula(raw)) return literal(raw ?? '')
    if (this.busy.has(addr)) return err('CYCLE')
    this.busy.add(addr)
    let v: Val
    const node = this.ast(addr)
    if (node instanceof Error) v = err('PARSE')
    else {
      v = scalar(this.eval(node!, addr))
      if (typeof v === 'number' && !Number.isFinite(v)) v = err('NUM')
    }
    this.busy.delete(addr)
    this.memo.set(addr, v)
    return v
  }

  private range(a: Addr, b: Addr): RangeVal {
    const rows: Val[][] = []
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
      const row: Val[] = []
      for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) row.push(this.get(addrName({ c, r })))
      rows.push(row)
    }
    return { range: rows }
  }

  eval(n: Node, cur: string): Val | RangeVal {
    switch (n.k) {
      case 'num':
        return n.v
      case 'str':
        return n.v
      case 'bool':
        return n.v
      case 'err':
        return err(n.v)
      case 'empty':
        return null
      case 'name':
        return err('NAME')
      case 'ref':
        return this.get(addrName(n.ref))
      case 'range':
        return this.range(n.a, n.b)
      case 'neg': {
        const v = toNum(scalar(this.eval(n.e, cur)))
        return isErr(v) ? v : -v
      }
      case 'pct': {
        const v = toNum(scalar(this.eval(n.e, cur)))
        return isErr(v) ? v : v / 100
      }
      case 'bin':
        return binop(n.op, scalar(this.eval(n.l, cur)), scalar(this.eval(n.r, cur)))
      case 'call': {
        const fn = FUNCTIONS[n.fn]
        if (!fn) return err('NAME')
        if (fn.min !== undefined && n.args.length < fn.min) return err('NA')
        if (fn.max !== undefined && n.args.length > fn.max) return err('NA')
        // lazy: IF / IFERROR evaluate only the branch they need
        const thunks = n.args.map((a) => () => this.eval(a, cur) as Arg)
        const ctx: FnCtx = { rand: mulberry(hash(cur) ^ this.seed) }
        return fn.lazy ? fn.lazy(thunks, ctx) : fn.fn!(thunks.map((t) => t()), ctx)
      }
    }
  }
}

/** A range used where one value is expected → #ЗНАЧ! (no implicit intersection). */
export function scalar(v: Val | RangeVal): Val {
  if (v !== null && typeof v === 'object' && 'range' in v) {
    const r = v.range
    return r.length === 1 && r[0].length === 1 ? r[0][0] : err('VALUE')
  }
  return v
}

export function toNum(v: Val): number | XErr {
  if (v === null) return 0
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (isErr(v)) return v
  if (v.trim() === '') return 0
  const n = parseNumber(v)
  return n === null ? err('VALUE') : n
}
export function toStr(v: Val): string | XErr {
  if (isErr(v)) return v
  return display(v)
}
export function toBool(v: Val): boolean | XErr {
  if (v === null) return false
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (isErr(v)) return v
  const up = v.trim().toUpperCase()
  if (TRUE_WORDS.includes(up)) return true
  if (FALSE_WORDS.includes(up)) return false
  return err('VALUE')
}

const typeRank = (v: Val) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
/** Excel ordering: numbers < text < booleans; text compares case-insensitively; empty = 0 / "" / ЛОЖЬ. */
export function compare(a: Val, b: Val): number {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  const ta = typeRank(a)
  const tb = typeRank(b)
  if (ta !== tb) return ta - tb
  if (typeof a === 'string') {
    const x = a.toLowerCase().replace(/ё/g, 'е')
    const y = (b as string).toLowerCase().replace(/ё/g, 'е')
    return x < y ? -1 : x > y ? 1 : 0
  }
  const x = Number(a)
  const y = Number(b)
  return Math.abs(x - y) < 1e-12 * Math.max(1, Math.abs(x), Math.abs(y)) ? 0 : x < y ? -1 : 1
}

function binop(op: string, a: Val, b: Val): Val {
  if (isErr(a)) return a
  if (isErr(b)) return b
  if (op === '&') return (toStr(a) as string) + (toStr(b) as string)
  if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
    const c = compare(a, b)
    return { '=': c === 0, '<>': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op]!
  }
  const x = toNum(a)
  const y = toNum(b)
  if (isErr(x)) return x
  if (isErr(y)) return y
  switch (op) {
    case '+':
      return x + y
    case '-':
      return x - y
    case '*':
      return x * y
    case '/':
      return y === 0 ? err('DIV0') : x / y
    case '^': {
      const r = Math.pow(x, y)
      return Number.isFinite(r) ? r : err('NUM')
    }
  }
  return err('VALUE')
}

/** Evaluate every non-empty cell. */
export function evaluateAll(cells: Cells, seed = 0): Record<string, Val> {
  const sh = new Sheet(cells, seed)
  const out: Record<string, Val> = {}
  for (const a of Object.keys(sh.cells)) out[a] = sh.get(a)
  return out
}
