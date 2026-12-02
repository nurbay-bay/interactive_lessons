/**
 * Spreadsheet tool: grid + formula bar + charts + checks.
 * Contract with the lesson player (same as the Python tool): props in, onCheck(answer) out.
 */
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { L10n, Lang } from '../../lesson/types'
import { Sheet, addrName, canonicalFn, colName, display, expandRange, isErr, isFormula, parseAddr, parseNumber, shiftFormula, type Addr, type Cells } from './engine'
import { functionNames } from './functions'
import { CHART_TYPES, configCells, lockedCells, MAX_ROWS, type ChartType, type ExcelAnswer, type ExcelChart, type ExcelConfig } from './check'
import { Chart } from './Chart'
import { Icon } from '../../ui/Icon'

export type XlPublicCheck = { name?: L10n | null; points: number; type: string; cell?: string; uses?: string[]; absolute?: boolean; chart?: string; range?: string; set?: Record<string, unknown> }
export type XlOutcome = {
  checks?: { ok: boolean; points: number; max: number; name?: L10n | null; reason?: string; cell?: string; expected?: string; got?: string; missing?: string[] }[] | null
  points: number
  max: number
  last_points?: number | null
  attempts_left?: number | null
}

type Sel = { ar: number; ac: number; fr: number; fc: number }
type Edit = { r: number; c: number; draft: string; mode: 'enter' | 'edit'; where: 'cell' | 'bar' }
type Point = { start: number; end: number; anchor: Addr }
type Clip = { text: string; top: number; left: number; rows: string[][]; cut: boolean }

const UI_COLS = 26
const rectOf = (s: Sel) => ({ top: Math.min(s.ar, s.fr), bottom: Math.max(s.ar, s.fr), left: Math.min(s.ac, s.fc), right: Math.max(s.ac, s.fc) })
const name = (r: number, c: number) => addrName({ r, c })
const POINTABLE = /[=(;,+\-*/^&<>:]\s*$/
const FN_NAMES = functionNames()

function initialState(config: ExcelConfig, saved: ExcelAnswer | undefined, storageKey: string): ExcelAnswer {
  try {
    const s = localStorage.getItem(storageKey)
    if (s) return JSON.parse(s) as ExcelAnswer
  } catch {
    /* storage unavailable or broken */
  }
  if (saved && typeof saved === 'object' && saved.cells) return saved
  return { cells: configCells(config), charts: [], seed: 0 }
}

export function ExcelTool(props: {
  config: ExcelConfig
  saved?: ExcelAnswer
  storageKey: string
  checks: XlPublicCheck[]
  lang: Lang
  outcome?: XlOutcome
  disabled?: boolean
  onCheck?: (answer: ExcelAnswer) => Promise<void>
}) {
  const { config, saved, storageKey, checks, lang, outcome, disabled, onCheck } = props
  const { t } = useTranslation()
  const [init] = useState(() => initialState(config, saved, storageKey))
  const [cells, setCells] = useState<Cells>(init.cells ?? {})
  const [charts, setCharts] = useState<ExcelChart[]>(init.charts ?? [])
  const [seed, setSeed] = useState(init.seed ?? 0)
  const [sel, setSel] = useState<Sel>({ ar: 0, ac: 0, fr: 0, fc: 0 })
  const [edit, setEdit] = useState<Edit | null>(null)
  const [point, setPoint] = useState<Point | null>(null)
  const [fillTo, setFillTo] = useState<Addr | null>(null)
  const [msg, setMsg] = useState('')
  const [chartForm, setChartForm] = useState<{ type: ChartType; range: string; title: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const history = useRef<Cells[]>([])
  const clip = useRef<Clip | null>(null)
  const drag = useRef<null | 'select' | 'point' | 'fill'>(null)
  const grid = useRef<HTMLDivElement>(null)
  const cellInput = useRef<HTMLInputElement>(null)
  const barInput = useRef<HTMLInputElement>(null)

  const locked = useMemo(() => lockedCells(config), [config])
  const given = useMemo(() => configCells(config), [config])
  const sheet = useMemo(() => new Sheet(cells, seed), [cells, seed])
  const readOnly = !!disabled

  // grid size: what the task asks for, but always room after the used cells
  let maxR = 0
  let maxC = 0
  for (const a of Object.keys(cells)) {
    const p = parseAddr(a)
    if (p) {
      maxR = Math.max(maxR, p.r + 1)
      maxC = Math.max(maxC, p.c + 1)
    }
  }
  const nRows = Math.min(MAX_ROWS, Math.max(config.rows ?? 0, maxR + 3, 12))
  const nCols = Math.min(UI_COLS, Math.max(config.cols ?? 0, maxC + 1, 8))

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ cells, charts, seed }))
    } catch {
      /* ignore */
    }
  }, [cells, charts, seed, storageKey])

  useEffect(() => {
    if (!msg) return
    const id = setTimeout(() => setMsg(''), 3500)
    return () => clearTimeout(id)
  }, [msg])

  useEffect(() => {
    const up = () => {
      drag.current = null
      setFillTo(null)
    }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  // keep focus where typing goes
  useEffect(() => {
    if (edit?.where === 'cell') cellInput.current?.focus()
  }, [edit?.where, edit?.r, edit?.c])

  function update(next: Cells) {
    history.current.push(cells)
    if (history.current.length > 100) history.current.shift()
    setCells(next)
  }
  function undo() {
    const prev = history.current.pop()
    if (prev) setCells(prev)
  }
  const isLocked = (a: string) => locked.has(a)
  const lockedMsg = () => setMsg(t('xl.lockedCell'))

  function moveTo(r: number, c: number, extend = false) {
    r = Math.max(0, Math.min(nRows - 1, r))
    c = Math.max(0, Math.min(nCols - 1, c))
    setSel((s) => (extend ? { ...s, fr: r, fc: c } : { ar: r, ac: c, fr: r, fc: c }))
  }

  function startEdit(draft: string, mode: Edit['mode'], where: Edit['where']) {
    if (readOnly) return
    const a = name(sel.ar, sel.ac)
    if (isLocked(a)) return lockedMsg()
    setEdit({ r: sel.ar, c: sel.ac, draft, mode, where })
    setPoint(null)
  }

  function commit(move?: [number, number]) {
    if (!edit) return
    const a = name(edit.r, edit.c)
    let v = edit.draft
    if (isFormula(v)) {
      const open = (v.match(/\(/g) ?? []).length - (v.match(/\)/g) ?? []).length
      if (open > 0) v += ')'.repeat(open) // like Excel: close the brackets
    }
    if (!isLocked(a) && (cells[a] ?? '') !== v) {
      const next = { ...cells }
      if (v === '') delete next[a]
      else next[a] = v
      update(next)
    }
    setEdit(null)
    setPoint(null)
    if (move) moveTo(edit.r + move[0], edit.c + move[1])
    grid.current?.focus()
  }
  function cancel() {
    setEdit(null)
    setPoint(null)
    grid.current?.focus()
  }

  const pointable = !!edit && edit.draft.startsWith('=') && (point !== null || POINTABLE.test(edit.draft))
  function insertRef(a: Addr, b: Addr) {
    if (!edit) return
    const ref = a.r === b.r && a.c === b.c ? addrName(a) : `${addrName({ r: Math.min(a.r, b.r), c: Math.min(a.c, b.c) })}:${addrName({ r: Math.max(a.r, b.r), c: Math.max(a.c, b.c) })}`
    const start = point ? point.start : edit.draft.length
    const end = point ? point.end : edit.draft.length
    const draft = edit.draft.slice(0, start) + ref + edit.draft.slice(end)
    setEdit({ ...edit, draft })
    setPoint({ start, end: start + ref.length, anchor: a })
  }

  // ---------- mouse ----------
  function onCellDown(e: MouseEvent, r: number, c: number) {
    if (e.button !== 0) return
    if (edit && pointable && !(edit.r === r && edit.c === c)) {
      e.preventDefault() // keep the caret in the formula
      insertRef({ r, c }, { r, c })
      drag.current = 'point'
      return
    }
    if (edit) {
      if (edit.r === r && edit.c === c) return
      commit()
    }
    if (e.shiftKey) setSel((s) => ({ ...s, fr: r, fc: c }))
    else setSel({ ar: r, ac: c, fr: r, fc: c })
    drag.current = 'select'
    e.preventDefault()
    grid.current?.focus()
  }
  function onCellEnter(r: number, c: number) {
    if (drag.current === 'select') setSel((s) => ({ ...s, fr: r, fc: c }))
    else if (drag.current === 'point' && point) insertRef(point.anchor, { r, c })
    else if (drag.current === 'fill') setFillTo({ r, c })
  }
  function onCellUp(r: number, c: number) {
    if (drag.current === 'fill') applyFill({ r, c })
    drag.current = null
    setFillTo(null)
  }

  // ---------- fill (drag the small square, Ctrl+D, Ctrl+R) ----------
  function fill(rect: ReturnType<typeof rectOf>, toR: number, toC: number) {
    const next = { ...cells }
    let blocked = false
    const put = (a: string, v: string | undefined) => {
      if (isLocked(a)) {
        blocked = true
        return
      }
      if (v) next[a] = v
      else delete next[a]
    }
    if (toR > rect.bottom) {
      const h = rect.bottom - rect.top + 1
      for (let c = rect.left; c <= rect.right; c++) {
        const src = Array.from({ length: h }, (_, i) => cells[name(rect.top + i, c)] ?? '')
        const nums = src.map((s) => (isFormula(s) ? null : parseNumber(s)))
        const series = h >= 2 && nums.every((x) => x !== null)
        const step = series ? ((nums[h - 1] as number) - (nums[0] as number)) / (h - 1) : 0
        for (let r = rect.bottom + 1; r <= toR; r++) {
          const k = (r - rect.top) % h
          if (series) put(name(r, c), display((nums[0] as number) + step * (r - rect.top)).replace(/\s/g, ''))
          else put(name(r, c), shiftFormula(src[k], r - (rect.top + k), 0))
        }
      }
    } else if (toC > rect.right) {
      const w = rect.right - rect.left + 1
      for (let r = rect.top; r <= rect.bottom; r++) {
        const src = Array.from({ length: w }, (_, i) => cells[name(r, rect.left + i)] ?? '')
        for (let c = rect.right + 1; c <= toC; c++) {
          const k = (c - rect.left) % w
          put(name(r, c), shiftFormula(src[k], 0, c - (rect.left + k)))
        }
      }
    } else return
    if (blocked) lockedMsg()
    update(next)
    setSel({ ar: rect.top, ac: rect.left, fr: Math.max(toR, rect.bottom), fc: Math.max(toC, rect.right) })
  }
  function applyFill(to: Addr) {
    fill(rectOf(sel), to.r, to.c)
  }

  // ---------- clipboard ----------
  function selRows(rect: ReturnType<typeof rectOf>): string[][] {
    const rows: string[][] = []
    for (let r = rect.top; r <= rect.bottom; r++) {
      const row: string[] = []
      for (let c = rect.left; c <= rect.right; c++) row.push(cells[name(r, c)] ?? '')
      rows.push(row)
    }
    return rows
  }
  function onCopy(e: ClipboardEvent, cut = false) {
    if (edit) return
    const rect = rectOf(sel)
    const rows = selRows(rect)
    const text = rows.map((row, i) => row.map((_, j) => display(sheet.get(name(rect.top + i, rect.left + j)))).join('\t')).join('\n')
    clip.current = { text, top: rect.top, left: rect.left, rows, cut }
    e.clipboardData.setData('text/plain', text)
    e.preventDefault()
  }
  function onPaste(e: ClipboardEvent) {
    if (edit || readOnly) return
    e.preventDefault()
    const text = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '')
    const own = clip.current && clip.current.text === text ? clip.current : null
    const rows = own ? own.rows : text.split('\n').map((l) => l.split('\t'))
    const next = { ...cells }
    let blocked = false
    // like Excel: a copied block is repeated over a larger selection that is a multiple of its size
    const target = rectOf(sel)
    const h = rows.length
    const w = Math.max(...rows.map((row) => row.length))
    const th = target.bottom - target.top + 1
    const tw = target.right - target.left + 1
    const H = !own?.cut && th % h === 0 ? th : h
    const W = !own?.cut && tw % w === 0 ? tw : w
    for (let i = 0; i < H; i++)
      for (let j = 0; j < W; j++) {
        const r = target.top + i
        const c = target.left + j
        const v = rows[i % h][j % w] ?? ''
        if (r >= MAX_ROWS || c >= UI_COLS) continue
        const a = name(r, c)
        if (isLocked(a)) {
          blocked = true
          continue
        }
        const val = own && !own.cut ? shiftFormula(v, r - (own.top + (i % h)), c - (own.left + (j % w))) : v
        if (val) next[a] = val
        else delete next[a]
      }
    if (own?.cut)
      own.rows.forEach((row, i) =>
        row.forEach((_, j) => {
          const a = name(own.top + i, own.left + j)
          const inside = own.top + i >= target.top && own.top + i < target.top + h && own.left + j >= target.left && own.left + j < target.left + w
          if (!inside && !isLocked(a)) delete next[a]
        }),
      )
    if (blocked) lockedMsg()
    update(next)
    if (own?.cut) clip.current = null
  }

  // ---------- keyboard ----------
  function onGridKey(e: KeyboardEvent) {
    if (edit) return
    const ctrl = e.ctrlKey || e.metaKey
    const rect = rectOf(sel)
    if (ctrl) {
      if (e.code === 'KeyZ') undo()
      else if (e.code === 'KeyD' && !readOnly) fill({ ...rect, bottom: rect.top }, rect.bottom, rect.left)
      else if (e.code === 'KeyR' && !readOnly) fill({ ...rect, right: rect.left }, rect.top, rect.right)
      else if (e.code === 'KeyA') setSel({ ar: 0, ac: 0, fr: nRows - 1, fc: nCols - 1 })
      else return // copy / paste are handled by the clipboard events
      e.preventDefault()
      return
    }
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (moves[e.key]) {
      const [dr, dc] = moves[e.key]
      if (e.shiftKey) moveTo(sel.fr + dr, sel.fc + dc, true)
      else moveTo(sel.ar + dr, sel.ac + dc)
    } else if (e.key === 'Enter') moveTo(sel.ar + (e.shiftKey ? -1 : 1), sel.ac)
    else if (e.key === 'Tab') moveTo(sel.ar, sel.ac + (e.shiftKey ? -1 : 1))
    else if (e.key === 'F2') startEdit(cells[name(sel.ar, sel.ac)] ?? '', 'edit', 'cell')
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !readOnly) {
      const next = { ...cells }
      let blocked = false
      for (let r = rect.top; r <= rect.bottom; r++)
        for (let c = rect.left; c <= rect.right; c++) {
          const a = name(r, c)
          if (isLocked(a)) blocked = blocked || !!next[a]
          else delete next[a]
        }
      if (blocked) lockedMsg()
      update(next)
    } else if (e.key.length === 1 && !e.altKey) startEdit(e.key, 'enter', 'cell')
    else return
    e.preventDefault()
  }

  const suggestions = useMemo(() => {
    if (!edit || !edit.draft.startsWith('=')) return []
    const m = edit.draft.match(/(?:^=|[=(;,+\-*/^&<>\s])([A-Za-zА-Яа-яЁё]+)$/)
    if (!m) return []
    const typed = m[1].toUpperCase()
    const cyr = /[А-ЯЁ]/.test(typed)
    return FN_NAMES.filter((f) => f.name.startsWith(typed) && /[А-ЯЁ]/.test(f.name) === cyr).slice(0, 6).map((f) => ({ ...f, typed: m[1] }))
  }, [edit])

  function accept(s: { name: string; typed: string }) {
    if (!edit) return
    setEdit({ ...edit, draft: edit.draft.slice(0, -s.typed.length) + s.name + '(' })
    setPoint(null)
    ;(edit.where === 'bar' ? barInput : cellInput).current?.focus()
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (!edit) return
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (e.key === 'Enter') commit([e.shiftKey ? -1 : 1, 0])
    else if (e.key === 'Tab') {
      if (suggestions.length) accept(suggestions[0])
      else commit([0, e.shiftKey ? -1 : 1])
    } else if (e.key === 'Escape') cancel()
    else if (arrows[e.key] && edit.mode === 'enter' && edit.where === 'cell' && !edit.draft.startsWith('=')) commit(arrows[e.key])
    else return
    e.preventDefault()
  }
  const onDraft = (v: string) => {
    if (!edit) return
    setEdit({ ...edit, draft: v })
    setPoint(null)
  }

  // innermost function around the end of the draft → short help line
  const fnHelp = useMemo(() => {
    if (!edit || !edit.draft.startsWith('=')) return ''
    let depth = 0
    for (let i = edit.draft.length - 1; i >= 0; i--) {
      const ch = edit.draft[i]
      if (ch === ')') depth++
      else if (ch === '(') {
        if (depth === 0) {
          const m = edit.draft.slice(0, i).match(/([A-Za-zА-Яа-яЁё.]+)\s*$/)
          const fn = m && canonicalFn(m[1])
          return fn ? t(`xl.fn.${fn}`, { defaultValue: '' }) : ''
        }
        depth--
      }
    }
    return ''
  }, [edit, t])

  // ---------- charts ----------
  function addChart() {
    if (!chartForm) return
    const range = chartForm.range.trim().toUpperCase()
    setCharts([...charts, { type: chartForm.type, range, ...(chartForm.title.trim() ? { title: chartForm.title.trim() } : {}) }])
    setChartForm(null)
  }
  const selRange = () => {
    const r = rectOf(sel)
    return r.top === r.bottom && r.left === r.right ? name(r.top, r.left) : `${name(r.top, r.left)}:${name(r.bottom, r.right)}`
  }

  async function check() {
    if (!onCheck) return
    if (edit) commit()
    setBusy(true)
    try {
      await onCheck({ cells, charts, seed })
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    if (!confirm(t('xl.resetConfirm'))) return
    update({ ...given })
    setCharts([])
  }

  const rect = rectOf(sel)
  const active = name(sel.ar, sel.ac)
  const fillRect = fillTo
    ? fillTo.r > rect.bottom
      ? { ...rect, bottom: fillTo.r }
      : fillTo.c > rect.right
        ? { ...rect, right: fillTo.c }
        : null
    : null
  const hasRandom = Object.values(cells).some((v) => isFormula(v) && /СЛЧИС|СЛУЧМЕЖДУ|RAND/i.test(v))
  const noAttempts = outcome?.attempts_left === 0
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const pointed = new Set(point && edit ? expandRange(edit.draft.slice(point.start, point.end)) : [])

  return (
    <div className="xltool">
      <div className="pytool-bar">
        <button onClick={undo} disabled={readOnly || !history.current.length} title="Ctrl+Z">
          ↶ {t('xl.undo')}
        </button>
        <button disabled={readOnly} onClick={() => setChartForm(chartForm ? null : { type: 'column', range: selRange(), title: '' })}>
          <Icon e="📊" /> {t('xl.chart')}
        </button>
        {hasRandom && <button onClick={() => setSeed((s) => s + 1)}><Icon e="🎲" /> {t('xl.recalc')}</button>}
        {!readOnly && <button onClick={reset}>↺ {t('py.reset')}</button>}
        <span style={{ flex: 1 }} className="muted">
          {busy && <><Icon e="🔍" /> {t('py.checking')}</>}
        </span>
        {onCheck && !readOnly && (
          <button className="primary" disabled={busy || noAttempts} onClick={check}>
            <Icon e="✅" /> {t('p.check')}
            {outcome?.attempts_left != null ? ` (${t('py.left', { n: outcome.attempts_left })})` : ''}
          </button>
        )}
      </div>

      {chartForm && (
        <div className="xl-chart-form">
          <div className="seg">
            {CHART_TYPES.map((ct) => (
              <button key={ct} className={chartForm.type === ct ? 'on' : ''} onClick={() => setChartForm({ ...chartForm, type: ct })}>
                {t(`xl.ct.${ct}`)}
              </button>
            ))}
          </div>
          <label>
            {t('xl.range')} <input value={chartForm.range} onChange={(e) => setChartForm({ ...chartForm, range: e.target.value })} style={{ width: 110 }} />
          </label>
          <button onClick={() => setChartForm({ ...chartForm, range: selRange() })}>⬚ {t('xl.fromSelection')}</button>
          <input placeholder={t('xl.chartTitle')} value={chartForm.title} onChange={(e) => setChartForm({ ...chartForm, title: e.target.value })} />
          <button className="primary" onClick={addChart}>
            <Icon e="➕" /> {t('xl.add')}
          </button>
        </div>
      )}

      <div className="xl-bar">
        <span className="xl-name">{edit ? name(edit.r, edit.c) : selRange()}</span>
        <span className="xl-fx">ƒx</span>
        <input
          ref={barInput}
          className="xl-formula"
          readOnly={readOnly || isLocked(active)}
          value={edit ? edit.draft : (cells[active] ?? '')}
          onFocus={() => {
            if (!edit && !readOnly && !isLocked(active)) setEdit({ r: sel.ar, c: sel.ac, draft: cells[active] ?? '', mode: 'edit', where: 'bar' })
          }}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={onInputKey}
          aria-label={t('xl.formulaBar')}
        />
      </div>
      {(suggestions.length > 0 || fnHelp) && (
        <div className="xl-suggest">
          {suggestions.map((s) => (
            <button key={s.name} onMouseDown={(e) => e.preventDefault()} onClick={() => accept(s)}>
              {s.name}
            </button>
          ))}
          {fnHelp && <span className="muted">{fnHelp}</span>}
        </div>
      )}
      {msg && <div className="xl-msg"><Icon e="🔒" /> {msg}</div>}

      <div className="xl-scroll" ref={grid} tabIndex={0} onKeyDown={onGridKey} onCopy={(e) => onCopy(e)} onCut={(e) => !readOnly && onCopy(e, true)} onPaste={onPaste}>
        <table className="xl-grid">
          <thead>
            <tr>
              <th className="xl-corner" />
              {Array.from({ length: nCols }, (_, c) => (
                <th key={c} style={{ width: config.widths?.[colName(c)] ?? 96 }} className={c >= rect.left && c <= rect.right ? 'on' : ''}>
                  {colName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: nRows }, (_, r) => (
              <tr key={r}>
                <th className={r >= rect.top && r <= rect.bottom ? 'on' : ''}>{r + 1}</th>
                {Array.from({ length: nCols }, (_, c) => {
                  const a = name(r, c)
                  const v = sheet.get(a)
                  const inSel = r >= rect.top && r <= rect.bottom && c >= rect.left && c <= rect.right
                  const inFill = fillRect && r >= fillRect.top && r <= fillRect.bottom && c >= fillRect.left && c <= fillRect.right
                  const isActive = r === sel.ar && c === sel.ac
                  const editing = edit && edit.where === 'cell' && edit.r === r && edit.c === c
                  const cls = [
                    typeof v === 'number' ? 'num' : '',
                    isErr(v) ? 'err' : '',
                    typeof v === 'boolean' ? 'bool' : '',
                    isLocked(a) ? 'locked' : '',
                    inSel ? 'sel' : '',
                    isActive ? 'active' : '',
                    inFill ? 'fill' : '',
                    pointed.has(a) ? 'pointed' : '',
                  ]
                  return (
                    <td
                      key={c}
                      className={cls.filter(Boolean).join(' ')}
                      onMouseDown={(e) => onCellDown(e, r, c)}
                      onMouseEnter={() => onCellEnter(r, c)}
                      onMouseUp={() => onCellUp(r, c)}
                      onDoubleClick={() => startEdit(cells[a] ?? '', 'edit', 'cell')}
                      title={isErr(v) ? t(`xl.err.${v.err}`) : undefined}
                    >
                      {editing ? (
                        <input
                          ref={cellInput}
                          className="xl-cell-input"
                          value={edit.draft}
                          onChange={(e) => onDraft(e.target.value)}
                          onKeyDown={onInputKey}
                          onBlur={(e) => {
                            // clicks on the grid insert references and keep focus; leaving elsewhere commits
                            if (!e.relatedTarget || !grid.current?.contains(e.relatedTarget as Node)) {
                              if (e.relatedTarget !== barInput.current) commit()
                            }
                          }}
                        />
                      ) : (
                        <span className="xl-v">{display(v)}</span>
                      )}
                      {!readOnly && r === rect.bottom && c === rect.right && !edit && (
                        <span
                          className="xl-handle"
                          title={t('xl.fillHint')}
                          onMouseDown={(e) => {
                            e.stopPropagation()
                            e.preventDefault()
                            drag.current = 'fill'
                          }}
                        />
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted xl-tip">{t('xl.tip')}</div>

      {charts.length > 0 && (
        <div className="xl-charts">
          {charts.map((ch, i) => (
            <div key={i} className="xl-chart-box">
              <div className="xl-chart-head">
                <span>
                  {t(`xl.ct.${ch.type}`)} · {ch.range}
                </span>
                {!readOnly && (
                  <button aria-label={t('xl.remove')} onClick={() => setCharts(charts.filter((_, k) => k !== i))}>
                    ✕
                  </button>
                )}
              </div>
              <Chart chart={ch} sheet={sheet} />
            </div>
          ))}
        </div>
      )}

      {checks.length > 0 && (
        <div className="pytool-checks">
          <b>{t('py.tests')}</b>
          {checks.map((c, i) => {
            const r = outcome?.checks?.[i]
            return (
              <div key={i} className={`pycheck ${r ? (r.ok ? 'ok' : 'bad') : ''}`}>
                <span>{r ? (r.ok ? <Icon e="✅" /> : <Icon e="❌" />) : <Icon e="⬜" />}</span>
                <div style={{ flex: 1 }}>
                  {tx(c.name) || checkTitle(c, t)}
                  {c.type === 'whatif' && c.set && (
                    <div className="muted">
                      {t('xl.whatifSet')}: <code>{Object.entries(c.set).map(([k, v]) => `${k} = ${v}`).join('; ')}</code>
                    </div>
                  )}
                  {r && !r.ok && <div className="error">{failText(r, t)}</div>}
                </div>
                <b>
                  {r ? r.points : 0}/{c.points}
                </b>
              </div>
            )
          })}
          {outcome && outcome.checks && (
            <div className="muted" style={{ marginTop: 4 }}>
              {t('py.score', { last: outcome.last_points ?? outcome.points, best: outcome.points, max: outcome.max })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

type T = (k: string, o?: Record<string, unknown>) => string

function checkTitle(c: XlPublicCheck, t: T): string {
  switch (c.type) {
    case 'value':
      return t('xl.chkValue', { cell: c.cell })
    case 'formula':
      return t('xl.chkFormula', { cell: c.cell }) + (c.uses?.length ? ` (${c.uses.join(', ')})` : '') + (c.absolute ? ` · $` : '')
    case 'whatif':
      return t('xl.chkWhatif')
    case 'chart':
      return t('xl.chkChart') + (c.chart ? ` · ${t(`xl.ct.${c.chart}`)}` : '') + (c.range ? ` · ${c.range}` : '')
    default:
      return c.type
  }
}

function failText(r: NonNullable<XlOutcome['checks']>[number], t: T): string {
  const o = { cell: r.cell, e: r.expected, g: r.got || '∅', f: (r.missing ?? []).join(', ') }
  const hidden = r.expected === undefined && ['value', 'whatif'].includes(r.reason ?? '')
  if (hidden) return t('xl.hiddenFail')
  return t(`xl.fail.${r.reason}`, { ...o, defaultValue: t('xl.fail.other') })
}
