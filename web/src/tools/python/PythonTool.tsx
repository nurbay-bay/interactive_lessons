/**
 * Python tool: editor + run console (with input()) + turtle canvas + checks.
 * Contract with the lesson player: props in, onCheck(code) out. Nothing else is shared,
 * so the tool can be developed and replaced on its own.
 */
import { python } from '@codemirror/lang-python'
import { EditorView, basicSetup } from 'codemirror'
import { indentUnit } from '@codemirror/language'
import { keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { yCollab } from 'y-codemirror.next'
import type * as Y from 'yjs'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { L10n, Lang } from '../../lesson/types'
import { bootPython, runPython, stopPython, type PyError, type RunResult, type TurtleCmd } from './runner'
import { TurtleCanvas } from './TurtleCanvas'
import { explainError } from './errors'
import { Icon } from '../../ui/Icon'

export type PublicCheck = { name?: L10n | null; points: number; type: string; input?: string; output?: string; expr?: string; expect?: unknown }
export type CheckOutcome = {
  checks?: { ok: boolean; points: number; max: number; name?: L10n | null; reason?: string; expected?: string; got?: unknown; error?: PyError }[] | null
  points: number
  max: number
  last_points?: number | null
  attempts_left?: number | null
}

type Line = { kind: 'out' | 'err' | 'info'; text: string }

export function PythonTool(props: {
  starter: string
  saved?: string
  storageKey: string
  checks: PublicCheck[]
  lang: Lang
  outcome?: CheckOutcome
  disabled?: boolean
  onCheck?: (code: string) => Promise<void>
  /** the group's shared program (collab/SharedCode.tsx): the editor works on this text, nothing is kept in localStorage */
  shared?: Y.Text
}) {
  const { starter, saved, storageKey, checks, lang, outcome, disabled, onCheck, shared } = props
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const [console, setConsole] = useState<Line[]>([])
  const [needInput, setNeedInput] = useState(false)
  const [inputs, setInputs] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [turtle, setTurtle] = useState<TurtleCmd[]>([])
  const [runId, setRunId] = useState(0)
  const [state, setState] = useState<'loading' | 'idle' | 'running' | 'checking'>('loading')
  const [errLine, setErrLine] = useState<number | null>(null)

  // editor
  useEffect(() => {
    let initial = saved ?? starter
    try {
      if (!shared) initial = localStorage.getItem(storageKey) ?? initial
    } catch {
      /* storage unavailable */
    }
    const v = new EditorView({
      parent: host.current!,
      doc: shared ? shared.toString() : initial,
      extensions: [
        basicSetup,
        python(),
        indentUnit.of('    '),
        keymap.of([indentWithTab]),
        ...(shared ? [yCollab(shared, null)] : []),
        EditorView.editable.of(!disabled),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return
          setErrLine(null)
          if (shared) return
          try {
            localStorage.setItem(storageKey, u.state.doc.toString())
          } catch {
            /* ignore */
          }
        }),
      ],
    })
    view.current = v
    bootPython().then(
      () => setState('idle'),
      () => setState('idle'),
    )
    return () => v.destroy()
  }, [starter, saved, storageKey, disabled, shared])

  const code = () => view.current?.state.doc.toString() ?? ''

  async function run(withInputs: string[]) {
    setState('running')
    setNeedInput(false)
    try {
      const r: RunResult = await runPython(code(), withInputs)
      const lines: Line[] = r.stdout ? [{ kind: 'out', text: r.stdout }] : []
      if (r.error) {
        lines.push({ kind: 'err', text: explainError(r.error, lang) })
        setErrLine(r.error.line)
      }
      if (!r.need_input && !r.error && !r.stdout && !r.turtle.length) lines.push({ kind: 'info', text: t('py.noOutput') })
      setConsole(lines)
      setNeedInput(r.need_input)
      setTurtle(r.turtle)
      setRunId((x) => x + 1)
    } catch (e) {
      setConsole([{ kind: 'err', text: (e as Error).message === 'timeout' ? t('py.timeout') : t('py.stopped') }])
    } finally {
      setState('idle')
    }
  }

  function submitInput() {
    const next = [...inputs, draft]
    setInputs(next)
    setDraft('')
    run(next) // replay the program with all inputs given so far
  }

  async function check() {
    if (!onCheck) return
    setState('checking')
    try {
      await onCheck(code())
    } finally {
      setState('idle')
    }
  }

  const reset = () => {
    if (!confirm(t('py.resetConfirm'))) return
    view.current?.dispatch({ changes: { from: 0, to: view.current.state.doc.length, insert: starter } })
  }

  // highlight the error line
  useEffect(() => {
    const v = view.current
    if (!v || !errLine || errLine > v.state.doc.lines) return
    const line = v.state.doc.line(errLine)
    v.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true })
  }, [errLine])

  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const noAttempts = outcome?.attempts_left === 0
  return (
    <div className="pytool">
      <div className="pytool-bar">
        <button className="primary" disabled={state !== 'idle'} onClick={() => { setInputs([]); run([]) }}>
          <Icon e="▶" /> {t('py.run')}
        </button>
        <button disabled={state !== 'running'} onClick={() => stopPython()}>
          <Icon e="⏹" /> {t('py.stop')}
        </button>
        {!disabled && !shared && <button onClick={reset}>↺ {t('py.reset')}</button>}
        <span style={{ flex: 1 }} className="muted">
          {state === 'loading' && <><Icon e="⏳" /> {t('py.loading')}</>}
          {state === 'running' && <><Icon e="⚙️" /> {t('py.running')}</>}
          {state === 'checking' && <><Icon e="🔍" /> {t('py.checking')}</>}
        </span>
        {onCheck && !disabled && (
          <button className="primary" disabled={state !== 'idle' || noAttempts} onClick={check}>
            <Icon e="✅" /> {t('p.check')}
            {outcome?.attempts_left != null ? ` (${t('py.left', { n: outcome.attempts_left })})` : ''}
          </button>
        )}
      </div>
      <div className="pytool-main">
        <div ref={host} className="pytool-editor" />
        <div className="pytool-side">
          {turtle.length > 0 && <TurtleCanvas commands={turtle} runId={runId} />}
          <div className="pytool-console" aria-live="polite">
            {console.length === 0 && <span className="muted">{t('py.consoleHint')}</span>}
            {console.map((l, i) => (
              <pre key={i} className={`c-${l.kind}`}>
                {l.text}
              </pre>
            ))}
            {needInput && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submitInput()
                }}
                style={{ display: 'flex', gap: 6 }}
              >
                <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('py.inputPh')} style={{ flex: 1 }} />
                <button className="primary">↵</button>
              </form>
            )}
          </div>
        </div>
      </div>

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
                  {c.input !== undefined && (
                    <div className="muted">
                      {t('py.input')}: <code>{c.input.replace(/\n/g, ' ⏎ ')}</code> → {t('py.output')}: <code>{c.output}</code>
                    </div>
                  )}
                  {c.expr && (
                    <div className="muted">
                      <code>
                        {c.expr} == {JSON.stringify(c.expect)}
                      </code>
                    </div>
                  )}
                  {r && !r.ok && <div className="error">{failText(r, lang, t)}</div>}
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

function checkTitle(c: PublicCheck, t: (k: string) => string): string {
  return { io: t('py.chkIo'), call: t('py.chkCall'), code: t('py.chkCode'), turtle: t('py.chkTurtle'), assert: t('py.chkAssert') }[c.type] ?? c.type
}

function failText(
  r: NonNullable<CheckOutcome['checks']>[number],
  lang: Lang,
  t: (k: string, o?: Record<string, unknown>) => string,
): string {
  if (r.reason === 'error' && r.error) return explainError(r.error, lang)
  if (r.reason === 'timeout') return t('py.timeout')
  if (r.reason === 'need_input') return t('py.needMoreInput')
  if (r.reason === 'forbid' || r.reason === 'must') return t('py.codeRule')
  if (r.expected !== undefined) return t('py.expectedGot', { e: r.expected, g: typeof r.got === 'string' ? r.got || '∅' : JSON.stringify(r.got) })
  if (r.got && typeof r.got === 'object') return JSON.stringify(r.got)
  return t('py.hiddenFail')
}
