/**
 * Lesson converter: block text (docs/lesson-format.md) -> Lesson JSON + issues.
 * Every problem is reported with the block name and (where possible) the source line,
 * so the teacher can paste the list back to the AI for a fix.
 */
import yaml from 'js-yaml'
import { checkInteractive } from '../interactives/catalog'
import {
  TASK_TYPES,
  type Badge,
  type ConvertResult,
  type Descriptor,
  type Interactive,
  type Issue,
  type L10n,
  type Lesson,
  type Objective,
  type RubricItem,
  type Stage,
  type Task,
} from './types'
import { canonicalFn, expandRange, normAddr, parseAddr, shiftFormula } from '../tools/excel/engine.ts'
import { parseHtml, runChecks as runHtmlChecks, type HtmlCheck } from '../tools/html/check.ts'
import { selectAll } from 'css-select'
import type { RobotCheck } from '../tools/robot/check.ts'
import { robotChecks, robotSolution } from '../tools/robot/lesson.ts'
import { CHART_TYPES, configCells, rawOf, runChecks, type ExcelChart, type ExcelCheck, type ExcelConfig } from '../tools/excel/check.ts'

type RawBlock = { type: string; id?: string; startLine: number; body: string }
type Obj = Record<string, unknown>

// "# type" or "# type id" at column 0. Longer "# ..." lines stay YAML comments.
const HEADER = /^#\s+(\S+)(?:\s+(\S+))?\s*$/
const BLOCK_TYPES = ['lesson', 'descriptor', 'stage', 'task', 'interactive', 'glossary', 'differentiation', 'homework', 'printable']
const NEEDS_ID = ['descriptor', 'stage', 'task', 'interactive', 'printable']
const ID_RE = /^[A-Za-z0-9_-]+$/
const CYRILLIC = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/

export function splitBlocks(src: string): { blocks: RawBlock[]; issues: Issue[] } {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const blocks: RawBlock[] = []
  const issues: Issue[] = []
  let cur: RawBlock | null = null
  let buf: string[] = []
  const flush = () => {
    if (cur) blocks.push({ ...cur, body: buf.join('\n') })
    buf = []
  }
  lines.forEach((line, i) => {
    const m = line.match(HEADER)
    if (m) {
      flush()
      cur = { type: m[1], id: m[2], startLine: i + 1, body: '' }
      return
    }
    // column-0 comments: keep the line slot so YAML line numbers stay right
    buf.push(line.startsWith('//') ? '' : line)
    if (!cur && line.trim() && !line.startsWith('//')) {
      issues.push({ level: 'warning', block: '—', line: i + 1, message: 'Текст вне блока проигнорирован' })
    }
  })
  flush()
  return { blocks, issues }
}

export class Ctx {
  issues: Issue[] = []
  block = ''
  err(message: string, line?: number) {
    this.issues.push({ level: 'error', block: this.block, line, message })
  }
  warn(message: string, line?: number) {
    this.issues.push({ level: 'warning', block: this.block, line, message })
  }

  /** Text field: {ru, kz[, en]} or a plain string used for both languages. */
  l10n(v: unknown, field: string, required = true): L10n | undefined {
    if (v === undefined || v === null || v === '') {
      if (required) this.err(`Нет поля «${field}»`)
      return undefined
    }
    if (typeof v === 'string' || typeof v === 'number') {
      const s = String(v).trim()
      if (CYRILLIC.test(s) && s.length > 40) this.warn(`«${field}»: нет перевода ru/kz (одна строка для обоих языков)`)
      return { ru: s, kz: s }
    }
    if (typeof v === 'object' && !Array.isArray(v)) {
      const o = v as Obj
      const extra = Object.keys(o).filter((k) => !['ru', 'kz', 'en'].includes(k))
      if (extra.length) {
        this.err(`«${field}»: лишние ключи (${extra.join(', ')}). Вероятно, в однострочной записи {ru: …, kz: …} есть запятая — запишите ru и kz на отдельных строках`)
      }
      const ru = o.ru != null ? String(o.ru).trim() : ''
      const kz = o.kz != null ? String(o.kz).trim() : ''
      if (!ru && !kz) {
        this.err(`«${field}»: нужен текст ru и kz`)
        return undefined
      }
      if (!ru) this.warn(`«${field}»: нет текста ru`)
      if (!kz) this.warn(`«${field}»: нет текста kz`)
      const out: L10n = { ru: ru || kz, kz: kz || ru }
      if (o.en != null) out.en = String(o.en).trim()
      return out
    }
    this.err(`«${field}»: ожидается текст или {ru, kz}`)
    return undefined
  }

  num(v: unknown, field: string, required = true): number | undefined {
    if (v === undefined || v === null) {
      if (required) this.err(`Нет поля «${field}»`)
      return undefined
    }
    const n = Number(v)
    if (!Number.isFinite(n)) {
      this.err(`«${field}» должно быть числом`)
      return undefined
    }
    return n
  }

  oneOf<T extends string>(v: unknown, field: string, allowed: readonly T[], dflt?: T): T {
    if (v === undefined || v === null) {
      if (dflt !== undefined) return dflt
      this.err(`Нет поля «${field}» (${allowed.join(' | ')})`)
      return allowed[0]
    }
    if (!allowed.includes(String(v) as T)) {
      this.err(`«${field}: ${v}» — допустимо: ${allowed.join(' | ')}`)
      return dflt ?? allowed[0]
    }
    return String(v) as T
  }

  list(v: unknown, field: string): unknown[] {
    if (v === undefined || v === null) return []
    if (!Array.isArray(v)) {
      this.err(`«${field}» должно быть списком`)
      return []
    }
    return v
  }

  ids(v: unknown, field: string): string[] {
    return this.list(v, field).map(String)
  }
}

function objectives(ctx: Ctx, v: unknown, field: string): Objective[] {
  return ctx.list(v, field).flatMap((o, i) => {
    const r = (o ?? {}) as Obj
    if (!r.code) {
      ctx.err(`«${field}[${i + 1}]»: нет кода ЦО`)
      return []
    }
    return [{ code: String(r.code), text: ctx.l10n(r.text, `${field}[${i + 1}].text`) ?? { ru: '', kz: '' } }]
  })
}

function rubric(ctx: Ctx, v: unknown, field: string): RubricItem[] {
  return ctx.list(v, field).map((x, i) => {
    const r = (x ?? {}) as Obj
    return {
      text: ctx.l10n(r.text, `${field}[${i + 1}].text`) ?? { ru: '', kz: '' },
      points: ctx.num(r.points, `${field}[${i + 1}].points`) ?? 0,
      expected: ctx.l10n(r.expected, `${field}[${i + 1}].expected`, false),
      descriptor: r.descriptor != null ? String(r.descriptor) : undefined,
    }
  })
}

function parseTask(ctx: Ctx, id: string, b: Obj): Task {
  const type = ctx.oneOf(b.type, 'type', TASK_TYPES)
  const level = ctx.oneOf(b.level, 'level', ['A', 'B', 'C', 'star'] as const, 'A')
  const t: Task = {
    id,
    type,
    level,
    graded: level === 'star' ? false : b.graded !== false,
    check: ctx.oneOf(b.check, 'check', ['auto', 'strict', 'teacher'] as const, 'auto'),
    descriptor: b.descriptor != null ? String(b.descriptor) : undefined,
    points: ctx.num(b.points, 'points') ?? 0,
    minutes: ctx.num(b.minutes, 'minutes', false),
    question: ctx.l10n(b.question, 'question') ?? { ru: '', kz: '' },
    hints: ctx.list(b.hints, 'hints').map((h, i) => ctx.l10n(h, `hints[${i + 1}]`)!).filter(Boolean),
    explain: ctx.l10n(b.explain, 'explain', false),
  }
  const need = (cond: boolean, msg: string) => cond || ctx.err(msg)
  switch (type) {
    case 'single':
    case 'multi': {
      t.options = ctx.list(b.options, 'options').map((o, i) => {
        const r = (o ?? {}) as Obj
        return { text: ctx.l10n(r.text, `options[${i + 1}].text`) ?? { ru: '', kz: '' }, correct: r.correct === true }
      })
      const correct = t.options.filter((o) => o.correct).length
      need(t.options.length >= 2, 'Нужно минимум 2 варианта в «options»')
      if (type === 'single') need(correct === 1, `В «single» должен быть ровно один верный вариант (сейчас ${correct})`)
      else need(correct >= 1, 'В «multi» нужен хотя бы один верный вариант')
      break
    }
    case 'truefalse':
      t.statements = ctx.list(b.statements, 'statements').map((s, i) => {
        const r = (s ?? {}) as Obj
        if (typeof r.answer !== 'boolean') ctx.err(`statements[${i + 1}].answer: нужно true или false`)
        return { text: ctx.l10n(r.text, `statements[${i + 1}].text`) ?? { ru: '', kz: '' }, answer: r.answer === true }
      })
      need(t.statements.length >= 1, 'Нет «statements»')
      countCheck(ctx, t, t.statements.length)
      break
    case 'order':
      t.items = ctx.list(b.items, 'items').map((x, i) => ctx.l10n(x, `items[${i + 1}]`) ?? { ru: '', kz: '' })
      need(t.items.length >= 2, 'В «order» нужно минимум 2 элемента')
      countCheck(ctx, t, t.items.length)
      break
    case 'match':
      t.pairs = ctx.list(b.pairs, 'pairs').map((p, i) => {
        const r = (p ?? {}) as Obj
        return {
          left: ctx.l10n(r.left, `pairs[${i + 1}].left`) ?? { ru: '', kz: '' },
          right: ctx.l10n(r.right, `pairs[${i + 1}].right`) ?? { ru: '', kz: '' },
        }
      })
      need(t.pairs.length >= 2, 'В «match» нужно минимум 2 пары')
      countCheck(ctx, t, t.pairs.length)
      break
    case 'categorize':
      t.groups = ctx.list(b.groups, 'groups').map((g, i) => {
        const r = (g ?? {}) as Obj
        return {
          name: ctx.l10n(r.name, `groups[${i + 1}].name`) ?? { ru: '', kz: '' },
          items: ctx.list(r.items, `groups[${i + 1}].items`).map((x, j) => ctx.l10n(x, `groups[${i + 1}].items[${j + 1}]`) ?? { ru: '', kz: '' }),
        }
      })
      need(t.groups.length >= 2, 'В «categorize» нужно минимум 2 группы')
      countCheck(ctx, t, t.groups.reduce((s, g) => s + g.items.length, 0))
      break
    case 'text':
      t.answers = ctx.list(b.answers, 'answers').map(String)
      need(t.answers.length >= 1, 'В «text» нужен список «answers»')
      break
    case 'number':
      t.answer = ctx.num(b.answer, 'answer')
      t.tolerance = ctx.num(b.tolerance, 'tolerance', false) ?? 0
      break
    case 'open':
    case 'upload':
    case 'external':
      t.rubric = rubric(ctx, b.rubric, 'rubric')
      if (type === 'upload') t.accept = ctx.list(b.accept, 'accept').map(String)
      if (type === 'external') {
        t.url = b.url ? String(b.url) : undefined
        need(!!t.url, 'В «external» нужен «url»')
        t.evidence = ctx.oneOf(b.evidence, 'evidence', ['screenshot', 'link', 'file', 'answer'] as const, 'screenshot')
      }
      rubricSum(ctx, t, t.rubric)
      if (t.check !== 'teacher') ctx.warn(`Задание «${type}» проверяет учитель — поставьте check: teacher`)
      break
    case 'checklist':
      t.fields = ctx.list(b.fields, 'fields').map((f, i) => ctx.l10n(f, `fields[${i + 1}]`) ?? { ru: '', kz: '' })
      t.checklist = rubric(ctx, b.items, 'items')
      need(t.checklist.length >= 1, 'В «checklist» нужен список «items»')
      rubricSum(ctx, t, t.checklist)
      break
    case 'tool':
      t.tool = b.tool ? String(b.tool) : undefined
      t.config = (b.config as Obj) ?? {}
      if (t.tool === 'python') t.checks = pythonChecks(ctx, b.checks, t.points)
      else if (t.tool === 'excel') {
        t.checks = excelChecks(ctx, b.checks, t.points, t.config)
        t.solution = excelSolution(ctx, b.solution, t.checks as ExcelCheck[], t.config)
      } else if (t.tool === 'html') {
        t.checks = htmlChecks(ctx, b.checks, t.points)
        t.solution = htmlSolution(ctx, b.solution, t.checks as HtmlCheck[])
      } else if (t.tool === 'robot') {
        t.checks = robotChecks(ctx, b.checks, t.points, t.config, splitPoints)
        t.solution = robotSolution(ctx, b.solution, t.checks as RobotCheck[], t.config)
      } else {
        t.checks = b.checks
        ctx.warn(`Инструмент «${t.tool ?? '?'}» появится на следующих этапах; пока задание только сохраняется`)
      }
      break
  }
  return t
}

const PY_CHECKS: Record<string, string[]> = {
  io: ['output'],
  call: ['expr', 'expect'],
  assert: ['code'],
  code: [],
  turtle: [],
}

/** Python checks (docs/lesson-format.md §2.4.1); missing points are split equally. */
function pythonChecks(ctx: Ctx, raw: unknown, taskPoints: number): Record<string, unknown>[] {
  const list = ctx.list(raw, 'checks') as Obj[]
  if (!list.length) ctx.err('У задания Python нужен список «checks» (тесты)')
  const out = list.map((c, i) => {
    const r = { ...(c ?? {}) } as Obj
    const type = String(r.type ?? '')
    if (!(type in PY_CHECKS)) ctx.err(`checks[${i + 1}].type: «${type}» — допустимо: ${Object.keys(PY_CHECKS).join(', ')}`)
    for (const f of PY_CHECKS[type] ?? []) if (r[f] === undefined) ctx.err(`checks[${i + 1}] (${type}): нет поля «${f}»`)
    if (type === 'code' && !r.must && !r.forbid) ctx.err(`checks[${i + 1}] (code): нужно «must» или «forbid»`)
    if (r.input !== undefined && Array.isArray(r.input)) r.input = (r.input as unknown[]).map(String).join('\n')
    if (r.input !== undefined) r.input = String(r.input)
    if (r.output !== undefined) r.output = String(r.output)
    if (r.name !== undefined) r.name = ctx.l10n(r.name, `checks[${i + 1}].name`, false)
    return r
  })
  splitPoints(ctx, out, taskPoints)
  if (!out.some((c) => c.hidden)) ctx.warn('Нет ни одного скрытого теста (hidden: true) — ученик может подогнать ответ под примеры')
  return out
}

/** Missing points of checks are split equally; given points must add up to the task points. */
function splitPoints(ctx: Ctx, out: Obj[], taskPoints: number) {
  const given = out.filter((c) => c.points !== undefined)
  if (given.length === 0 && out.length) out.forEach((c) => (c.points = Math.round((taskPoints / out.length) * 100) / 100))
  const sum = out.reduce((s, c) => s + Number(c.points ?? 0), 0)
  if (given.length && Math.abs(sum - taskPoints) > 0.01) ctx.err(`Сумма баллов тестов (${sum}) ≠ points задания (${taskPoints})`)
}

const XL_CHECKS: Record<string, string[]> = { value: ['cell', 'expect'], formula: ['cell'], whatif: ['set', 'expect'], chart: [] }

/** Spreadsheet checks (docs/lesson-format.md §2.4.2). */
function excelChecks(ctx: Ctx, raw: unknown, taskPoints: number, config: Obj): Obj[] {
  const badRange = (r: unknown) => typeof r !== 'string' || !expandRange(r).length
  for (const k of Object.keys((config.cells as Obj) ?? {})) if (!normAddr(k)) ctx.err(`config.cells: «${k}» — не адрес ячейки (пример: A1)`)
  for (const r of ctx.list(config.locked, 'config.locked')) if (badRange(r)) ctx.err(`config.locked: «${r}» — не диапазон (пример: A1:B5)`)
  const list = ctx.list(raw, 'checks') as Obj[]
  if (!list.length) ctx.err('У задания Excel нужен список «checks»')
  const out = list.map((c, i) => {
    const r = { ...(c ?? {}) } as Obj
    const at = `checks[${i + 1}]`
    const type = String(r.type ?? '')
    if (!(type in XL_CHECKS)) ctx.err(`${at}.type: «${type}» — допустимо: ${Object.keys(XL_CHECKS).join(', ')}`)
    for (const f of XL_CHECKS[type] ?? []) if (r[f] === undefined) ctx.err(`${at} (${type}): нет поля «${f}»`)
    if (r.cell !== undefined && badRange(r.cell)) ctx.err(`${at}.cell: «${r.cell}» — не ячейка и не диапазон`)
    if (type === 'value' && Array.isArray(r.expect) && typeof r.cell === 'string') {
      const n = expandRange(r.cell).length
      const m = (r.expect as unknown[]).flat().length
      if (n !== m) ctx.err(`${at}: в диапазоне ${r.cell} ${n} ячеек, а в expect ${m} значений`)
    }
    if (type === 'whatif') {
      for (const f of ['set', 'expect'])
        if (r[f] !== undefined && (typeof r[f] !== 'object' || Array.isArray(r[f]))) ctx.err(`${at}.${f}: нужен словарь {ячейка: значение}`)
        else for (const k of Object.keys((r[f] as Obj) ?? {})) if (!normAddr(k)) ctx.err(`${at}.${f}: «${k}» — не адрес ячейки`)
    }
    if (r.uses !== undefined) {
      r.uses = ctx.list(r.uses, `${at}.uses`).map(String)
      for (const u of r.uses as string[]) if (!canonicalFn(u)) ctx.err(`${at}.uses: функция «${u}» не поддерживается`)
    }
    for (const f of ['must', 'forbid']) if (r[f] !== undefined) r[f] = ctx.list(r[f], `${at}.${f}`).map(String)
    if (type === 'chart' && r.chart !== undefined) r.chart = ctx.oneOf(r.chart, `${at}.chart`, CHART_TYPES)
    if (r.range !== undefined && badRange(r.range)) ctx.err(`${at}.range: «${r.range}» — не диапазон`)
    if (r.name !== undefined) r.name = ctx.l10n(r.name, `${at}.name`, false)
    return r
  })
  splitPoints(ctx, out, taskPoints)
  if (out.length && !out.some((c) => c.type === 'formula' || c.type === 'whatif'))
    ctx.warn('Нет проверки formula или whatif — ученик может вписать числа вручную вместо формул')
  return out
}

/**
 * Reference solution of a spreadsheet task: {C2: "=A2*B2"} or a filled range {"C2:C6": "=A2*B2"};
 * `charts: [{type, range}]`. The converter runs the checks on it, so wrong expected values in the lesson are caught here.
 */
function excelSolution(ctx: Ctx, raw: unknown, checks: ExcelCheck[], config: Obj): Obj | undefined {
  if (raw === undefined || raw === null) {
    ctx.warn('Нет «solution» (эталонного решения) — платформа не может проверить, верны ли ожидаемые значения в checks')
    return undefined
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    ctx.err('«solution»: нужен словарь {ячейка: формула}')
    return undefined
  }
  const cells: Record<string, string> = {}
  let charts: ExcelChart[] = []
  for (const [k, v] of Object.entries(raw as Obj)) {
    if (k === 'charts') {
      charts = ctx.list(v, 'solution.charts') as ExcelChart[]
      continue
    }
    const range = expandRange(k)
    if (!range.length) {
      ctx.err(`solution: «${k}» — не адрес ячейки`)
      continue
    }
    const first = parseAddr(range[0])!
    for (const a of range) {
      const p = parseAddr(a)!
      cells[a] = shiftFormula(rawOf(v), p.r - first.r, p.c - first.c)
    }
  }
  const res = runChecks({ cells: { ...configCells(config as ExcelConfig), ...cells }, charts }, checks, config as ExcelConfig)
  res.results.forEach((r, i) => {
    if (r.ok || (checks[i].type === 'chart' && !charts.length)) return
    const what = r.cell ? ` (ячейка ${r.cell}${r.expected !== undefined ? `: ожидается ${r.expected}, по решению ${r.got}` : ''})` : ''
    ctx.err(`Эталонное решение не проходит checks[${i + 1}] (${checks[i].type})${what} — исправьте checks или solution`)
  })
  return { cells, charts }
}

const HT_CHECKS: Record<string, string[]> = { element: ['selector'], style: ['selector', 'property'], code: [], valid: [] }

/** HTML/CSS checks (docs/lesson-format.md §2.4.3). */
function htmlChecks(ctx: Ctx, raw: unknown, taskPoints: number): Obj[] {
  const list = ctx.list(raw, 'checks') as Obj[]
  if (!list.length) ctx.err('У задания HTML нужен список «checks»')
  const out = list.map((c, i) => {
    const r = { ...(c ?? {}) } as Obj
    const at = `checks[${i + 1}]`
    const type = String(r.type ?? '')
    if (!(type in HT_CHECKS)) ctx.err(`${at}.type: «${type}» — допустимо: ${Object.keys(HT_CHECKS).join(', ')}`)
    for (const f of HT_CHECKS[type] ?? []) if (r[f] === undefined) ctx.err(`${at} (${type}): нет поля «${f}»`)
    if (r.selector !== undefined) {
      r.selector = String(r.selector)
      try {
        selectAll(r.selector as string, parseHtml('').doc)
      } catch {
        ctx.err(`${at}.selector: «${r.selector}» — неверный CSS-селектор`)
      }
    }
    if (type === 'style' && r.value === undefined && r.match === undefined) ctx.err(`${at} (style): нужно «value» или «match»`)
    if (type === 'code' && !r.must && !r.forbid) ctx.err(`${at} (code): нужно «must» или «forbid»`)
    for (const f of ['must', 'forbid']) if (r[f] !== undefined) r[f] = ctx.list(r[f], `${at}.${f}`).map(String)
    const regexes = [r.match, ...Object.values((r.attr as Obj) ?? {}), ...((r.must as unknown[]) ?? []), ...((r.forbid as unknown[]) ?? [])]
    for (const re of regexes.filter((x) => x !== undefined))
      try {
        new RegExp(String(re))
      } catch {
        ctx.err(`${at}: «${re}» — неверное регулярное выражение`)
      }
    if (r.name !== undefined) r.name = ctx.l10n(r.name, `${at}.name`, false)
    return r
  })
  splitPoints(ctx, out, taskPoints)
  return out
}

/** Reference page {html, css}: the converter runs the checks on it, so a wrong check is caught before the lesson. */
function htmlSolution(ctx: Ctx, raw: unknown, checks: HtmlCheck[]): Obj | undefined {
  if (raw === undefined || raw === null) {
    ctx.warn('Нет «solution» (эталонной страницы) — платформа не может проверить, выполнимы ли checks')
    return undefined
  }
  const sol = raw as Obj
  if (typeof raw !== 'object' || typeof sol.html !== 'string') {
    ctx.err('«solution»: нужен {html: |, css: |}')
    return undefined
  }
  const answer = { html: sol.html, css: typeof sol.css === 'string' ? sol.css : '' }
  runHtmlChecks(answer, checks).results.forEach((r, i) => {
    if (r.ok) return
    const what = [r.selector, r.expected !== undefined ? `ожидается ${r.expected}, в решении ${r.got ?? '—'}` : '', (r.missing ?? []).join(', ')]
      .filter(Boolean)
      .join('; ')
    ctx.err(`Эталонное решение не проходит checks[${i + 1}] (${checks[i].type})${what ? ` (${what})` : ''} — исправьте checks или solution`)
  })
  return answer
}

function countCheck(ctx: Ctx, t: Task, n: number) {
  if (t.graded && t.points !== n) ctx.warn(`Элементов ${n}, а баллов ${t.points} — баллы будут масштабированы`)
}
function rubricSum(ctx: Ctx, t: Task, r: RubricItem[]) {
  const s = r.reduce((a, x) => a + x.points, 0)
  if (r.length && s !== t.points) ctx.err(`Сумма баллов пунктов (${s}) ≠ points задания (${t.points})`)
}

export function convertLesson(src: string): ConvertResult {
  const { blocks, issues: splitIssues } = splitBlocks(src)
  const ctx = new Ctx()
  ctx.issues.push(...splitIssues)

  const lesson: Lesson = {
    format: 1,
    meta: undefined as unknown as Lesson['meta'],
    descriptors: [],
    stages: [],
    tasks: {},
    interactives: {},
    glossary: [],
    printables: [],
  }
  const seenIds = new Map<string, string>()
  const blockLine = new Map<string, number>()

  for (const blk of blocks) {
    ctx.block = blk.id ? `${blk.type} ${blk.id}` : blk.type
    blockLine.set(ctx.block, blk.startLine)
    if (!BLOCK_TYPES.includes(blk.type)) {
      ctx.err(`Неизвестный тип блока «${blk.type}». Допустимо: ${BLOCK_TYPES.join(', ')}`, blk.startLine)
      continue
    }
    if (NEEDS_ID.includes(blk.type)) {
      if (!blk.id || !ID_RE.test(blk.id)) {
        ctx.err(`Блоку «${blk.type}» нужен id: # ${blk.type} <id>`, blk.startLine)
        continue
      }
      if (seenIds.has(blk.id)) {
        ctx.err(`id «${blk.id}» уже используется в блоке «${seenIds.get(blk.id)}»`, blk.startLine)
        continue
      }
      seenIds.set(blk.id, ctx.block)
    }
    let data: unknown
    try {
      data = yaml.load(blk.body) ?? {}
    } catch (e) {
      const ye = e as { mark?: { line: number }; reason?: string; message: string }
      const reason = ye.reason ?? ye.message
      const hint = /duplicated mapping key/.test(reason)
        ? ' — повтор ключа; часто это запятая внутри {ru: …, kz: …} в одну строку: запишите ru и kz на отдельных строках'
        : ''
      ctx.err(`Ошибка YAML: ${reason}${hint}`, ye.mark ? blk.startLine + ye.mark.line + 1 : blk.startLine)
      continue
    }
    const b = (data ?? {}) as Obj

    switch (blk.type) {
      case 'lesson': {
        if (lesson.meta) {
          ctx.err('Блок «lesson» должен быть один', blk.startLine)
          break
        }
        const goals = (b.goals ?? {}) as Obj
        lesson.meta = {
          grade: ctx.num(b.grade, 'grade') ?? 0,
          quarter: ctx.num(b.quarter, 'quarter') ?? 0,
          number: ctx.num(b.number, 'number') ?? 0,
          duration: ctx.num(b.duration, 'duration') ?? 45,
          section: ctx.l10n(b.section, 'section') ?? { ru: '', kz: '' },
          topic: ctx.l10n(b.topic, 'topic') ?? { ru: '', kz: '' },
          objectives: objectives(ctx, b.objectives, 'objectives'),
          review_objectives: objectives(ctx, b.review_objectives, 'review_objectives'),
          goals: {
            all: ctx.l10n(goals.all, 'goals.all', false),
            most: ctx.l10n(goals.most, 'goals.most', false),
            some: ctx.l10n(goals.some, 'goals.some', false),
          },
          criteria: ctx.l10n(b.criteria, 'criteria', false),
          language_goals: ctx.l10n(b.language_goals, 'language_goals', false),
          values: ctx.l10n(b.values, 'values', false),
          cross_links: ctx.l10n(b.cross_links, 'cross_links', false),
          prior_knowledge: ctx.l10n(b.prior_knowledge, 'prior_knowledge', false),
          safety: ctx.l10n(b.safety, 'safety', false),
          assessment: ctx.oneOf(b.assessment, 'assessment', ['fo', 'sor', 'soch'] as const, 'fo'),
          scale: ctx.oneOf(b.scale, 'scale', ['round'] as const, 'round'),
          tools: ctx.list(b.tools, 'tools').map(String),
          badges: ctx.list(b.badges, 'badges').map((x, i) => {
            const r = (x ?? {}) as Obj
            return {
              id: String(r.id ?? `badge${i + 1}`),
              icon: String(r.icon ?? '⭐'),
              kind: ctx.oneOf(r.kind, `badges[${i + 1}].kind`, ['mastery', 'persistence', 'help', 'fun'] as const, 'fun'),
              name: ctx.l10n(r.name, `badges[${i + 1}].name`) ?? { ru: '', kz: '' },
              for: ctx.l10n(r.for, `badges[${i + 1}].for`, false),
            } satisfies Badge
          }),
        }
        if (!lesson.meta.objectives.length) ctx.err('Нет ни одной ЦО в «objectives»')
        if (lesson.meta.grade < 1 || lesson.meta.grade > 11) ctx.err('«grade» должен быть от 1 до 11')
        break
      }
      case 'descriptor':
        lesson.descriptors.push({
          id: blk.id!,
          objective: String(b.objective ?? ''),
          text: ctx.l10n(b.text, 'text') ?? { ru: '', kz: '' },
          points: ctx.num(b.points, 'points') ?? 0,
          recommendation: ctx.l10n(b.recommendation, 'recommendation', false),
        } satisfies Descriptor)
        if (!b.objective) ctx.err('Нет поля «objective» (код ЦО)')
        if (!b.recommendation) ctx.warn('Нет «recommendation» — ученик не получит совет, если не достигнет дескриптора')
        break
      case 'stage':
        lesson.stages.push({
          id: blk.id!,
          phase: ctx.oneOf(b.phase, 'phase', ['start', 'middle', 'end'] as const),
          title: ctx.l10n(b.title, 'title') ?? { ru: '', kz: '' },
          minutes: ctx.num(b.minutes, 'minutes') ?? 0,
          teacher: ctx.l10n(b.teacher, 'teacher', false),
          students: ctx.l10n(b.students, 'students', false),
          assessment: ctx.l10n(b.assessment, 'assessment', false),
          resources: ctx.l10n(b.resources, 'resources', false),
          content: ctx.l10n(b.content, 'content', false),
          notes: ctx.l10n(b.notes, 'notes', false),
          offline: b.offline === true,
          items: ctx.ids(b.items, 'items'),
        } satisfies Stage)
        break
      case 'task':
        lesson.tasks[blk.id!] = parseTask(ctx, blk.id!, b)
        break
      case 'interactive':
        lesson.interactives[blk.id!] = {
          id: blk.id!,
          template: String(b.template ?? ''),
          title: ctx.l10n(b.title, 'title') ?? { ru: '', kz: '' },
          minutes: ctx.num(b.minutes, 'minutes', false),
          badge: b.badge != null ? String(b.badge) : undefined,
          params: (b.params as Record<string, unknown>) ?? {},
        } satisfies Interactive
        if (!b.template) ctx.err('Нет поля «template»')
        break
      case 'glossary':
        lesson.glossary = ctx.list(data, 'glossary').map((x, i) => {
          const r = (x ?? {}) as Obj
          return {
            term: ctx.l10n(r.term, `[${i + 1}].term`) ?? { ru: '', kz: '' },
            def: ctx.l10n(r.def, `[${i + 1}].def`) ?? { ru: '', kz: '' },
            image: r.image ? String(r.image) : undefined,
          }
        })
        break
      case 'differentiation':
        lesson.differentiation = { support: ctx.l10n(b.support, 'support', false), star: ctx.ids(b.star, 'star') }
        break
      case 'homework':
        lesson.homework = {
          title: ctx.l10n(b.title, 'title') ?? { ru: '', kz: '' },
          text: ctx.l10n(b.text, 'text') ?? { ru: '', kz: '' },
          tasks: ctx.ids(b.tasks, 'tasks'),
          upload: b.upload === true,
          rubric: rubric(ctx, b.rubric, 'rubric'),
          journal: b.journal === true,
        }
        break
      case 'printable':
        lesson.printables.push({
          id: blk.id!,
          kind: ctx.oneOf(b.kind, 'kind', ['worksheet', 'cards', 'key'] as const, 'worksheet'),
          title: ctx.l10n(b.title, 'title') ?? { ru: '', kz: '' },
          content: ctx.l10n(b.content, 'content') ?? { ru: '', kz: '' },
        })
        break
    }
  }

  ctx.block = 'урок'
  if (!lesson.meta) {
    ctx.err('Нет блока «# lesson» — шапки урока')
    return { lesson: null, issues: ctx.issues }
  }
  validateCross(ctx, lesson, src, blockLine)
  const hasErrors = ctx.issues.some((i) => i.level === 'error')
  return { lesson: hasErrors ? null : lesson, issues: ctx.issues }
}

/** Rules that look across blocks (spec §3). */
function validateCross(ctx: Ctx, L: Lesson, src: string, blockLine: Map<string, number>) {
  const at = (block: string) => {
    ctx.block = block
    return blockLine.get(block)
  }
  const tasks = Object.values(L.tasks)
  const badgeIds = new Set(L.meta.badges.map((b) => b.id))
  const descIds = new Set(L.descriptors.map((d) => d.id))
  const objCodes = new Set(L.meta.objectives.map((o) => o.code))
  const reviewCodes = new Set(L.meta.review_objectives.map((o) => o.code))

  // 3: references
  const placed = new Set<string>()
  for (const s of L.stages) {
    const line = at(`stage ${s.id}`)
    for (const it of s.items) {
      if (!L.tasks[it] && !L.interactives[it]) ctx.err(`items: нет задания или интерактива «${it}»`, line)
      if (placed.has(it)) ctx.warn(`«${it}» включён в несколько этапов`, line)
      placed.add(it)
    }
  }
  const hwTasks = new Set(L.homework?.tasks ?? [])
  for (const t of tasks) {
    const line = at(`task ${t.id}`)
    const refs = [t.descriptor, ...(t.checklist ?? []).map((c) => c.descriptor), ...(t.rubric ?? []).map((c) => c.descriptor)]
    for (const d of refs) if (d && !descIds.has(d)) ctx.err(`Нет дескриптора «${d}»`, line)
    const perItem = (t.checklist ?? t.rubric ?? []).some((c) => c.descriptor)
    if (hwTasks.has(t.id)) {
      if (t.descriptor || perItem) ctx.warn('Задание ДЗ оценивается отдельно и не входит в баллы дескрипторов урока', line)
    } else if (t.graded && !t.descriptor && !perItem) ctx.warn('Оцениваемое задание не привязано к дескриптору', line)
  }
  for (const i of Object.values(L.interactives)) {
    const line = at(`interactive ${i.id}`)
    if (i.badge && !badgeIds.has(i.badge)) ctx.err(`Нет значка «${i.badge}» в lesson.badges`, line)
    if (i.template) {
      const r = checkInteractive(i, L)
      for (const e of r.errors) ctx.err(e, line)
      for (const w of r.warnings) ctx.warn(w, line)
    }
  }
  if (L.differentiation) {
    at('differentiation')
    for (const id of L.differentiation.star) {
      if (!L.tasks[id]) ctx.err(`star: нет задания «${id}»`)
      else placed.add(id)
    }
    if (!L.differentiation.support) ctx.warn('Нет «support» — поддержки для тех, кому трудно')
  }
  if (L.homework) {
    at('homework')
    for (const id of L.homework.tasks) {
      if (!L.tasks[id]) ctx.err(`tasks: нет задания «${id}»`)
      else placed.add(id)
    }
  }
  for (const t of tasks) if (!placed.has(t.id)) ctx.warn(`Задание «${t.id}» не включено ни в один этап`, at(`task ${t.id}`))

  // 4: timing
  at('lesson')
  const minutes = L.stages.reduce((s, x) => s + x.minutes, 0)
  if (!L.stages.length) ctx.err('Нет ни одного этапа «# stage»')
  else if (minutes !== L.meta.duration) ctx.err(`Сумма минут этапов = ${minutes}, а duration = ${L.meta.duration}`)
  const phases = new Set(L.stages.map((s) => s.phase))
  for (const p of ['start', 'middle', 'end'] as const) if (L.stages.length && !phases.has(p)) ctx.warn(`Нет этапа phase: ${p}`)

  // 5: descriptor points = sum of graded task points
  const perDesc = new Map<string, number>()
  for (const t of tasks) {
    if (!t.graded || hwTasks.has(t.id)) continue
    const items = t.checklist ?? t.rubric ?? []
    if (items.some((c) => c.descriptor)) {
      for (const c of items) {
        const d = c.descriptor ?? t.descriptor
        if (d) perDesc.set(d, (perDesc.get(d) ?? 0) + c.points)
      }
    } else if (t.descriptor) perDesc.set(t.descriptor, (perDesc.get(t.descriptor) ?? 0) + t.points)
  }
  for (const d of L.descriptors) {
    const line = at(`descriptor ${d.id}`)
    const sum = perDesc.get(d.id) ?? 0
    if (sum !== d.points) ctx.err(`points = ${d.points}, а сумма баллов его заданий = ${sum}`, line)
    // 6: objective exists
    if (d.objective && !objCodes.has(d.objective) && !reviewCodes.has(d.objective))
      ctx.err(`ЦО «${d.objective}» нет в objectives / review_objectives`, line)
  }
  // 7: every lesson objective covered
  at('lesson')
  for (const o of L.meta.objectives)
    if (!L.descriptors.some((d) => d.objective === o.code)) ctx.err(`ЦО ${o.code} не покрыта ни одним дескриптором`)
  const total = L.descriptors.reduce((s, d) => s + d.points, 0)
  const review = L.descriptors.filter((d) => reviewCodes.has(d.objective)).reduce((s, d) => s + d.points, 0)
  if (total && review / total > 0.25)
    ctx.warn(`ЦО повторения занимают ${Math.round((review / total) * 100)} % баллов (больше 25 %)`)
  if (!L.descriptors.length) ctx.err('Нет ни одного дескриптора')

  // 9: passwords
  ctx.block = 'урок'
  src.split(/\r?\n/).forEach((line, i) => {
    if (/(пароль|құпиясөз|құпия сөз|password)\s*[:：-]\s*\S+/i.test(line))
      ctx.err('В тексте урока указан пароль — уберите его', i + 1)
  })

  // soft completeness
  if (!L.glossary.length) ctx.warn('Нет глоссария')
  if (!L.stages.some((s) => s.notes)) ctx.warn('Нет ни одного блока ✍️ «notes» (конспект)')
  if (!L.differentiation) ctx.warn('Нет блока «differentiation»')
}
