/** One task as the student sees it (answer-free view from the server) + its check result. */
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AttemptOut } from '../api'
import type { L10n, Lang } from '../lesson/types'
import { Markdown } from './Markdown'
import { PythonTool, type CheckOutcome, type PublicCheck } from '../tools/python/PythonTool'
import { ExcelTool, type XlOutcome, type XlPublicCheck } from '../tools/excel/ExcelTool'
import type { ExcelAnswer, ExcelConfig } from '../tools/excel/check'
import { HtmlTool, type HtOutcome, type HtPublicCheck } from '../tools/html/HtmlTool'
import type { HtmlAnswer, HtmlConfig } from '../tools/html/check'
import { Icon, Rich } from '../ui/Icon'
import type { RbOutcome, RbPublicCheck } from '../tools/robot/RobotTool'
import type { RobotAnswer, RobotConfig } from '../tools/robot/check'

// the block editor and 3D are large: loaded only for lessons with a robot
const RobotTool = lazy(() => import('../tools/robot/RobotTool').then((m) => ({ default: m.RobotTool })))

type Keyed = { key: string; text: L10n }
export type StudentTask = {
  id: string
  type: string
  level: 'A' | 'B' | 'C' | 'star'
  graded: boolean
  points: number
  question: L10n
  hints: L10n[]
  options?: { text: L10n }[]
  choose?: number
  statements?: { text: L10n }[]
  items?: Keyed[]
  left?: L10n[]
  right?: Keyed[]
  groups?: { name: L10n }[]
  fields?: L10n[]
  checklist?: { text: L10n; points: number }[]
  url?: string
  tool?: string
  config?: { starter?: string }
  checks?: PublicCheck[]
}

const AUTO = ['single', 'multi', 'truefalse', 'order', 'match', 'categorize', 'text', 'number']
const LEVEL_LABEL = { A: 'A', B: 'B', C: 'C', star: '★' }

export function TaskView(props: {
  task: StudentTask
  attempt?: AttemptOut
  lang: Lang
  onSubmit: (answer: unknown) => Promise<void>
  /** fallback: the teacher confirms right on this PC with the lesson PIN */
  onTeacherCheck?: (ticks: boolean[], pin: string) => Promise<void>
  disabled?: boolean
  /** key for autosaving tool work in this browser */
  storageKey?: string
}) {
  const { task, attempt, lang, onSubmit, onTeacherCheck, disabled, storageKey } = props
  const { t } = useTranslation()
  const tx = (v?: L10n) => v?.[lang] ?? ''
  const auto = AUTO.includes(task.type)
  // final = server revealed the solution (graded tasks: after the single check)
  const final = attempt?.correct !== undefined
  const pending = attempt?.status === 'pending'
  const locked = disabled || final || (!auto && attempt?.status === 'teacher')
  const [answer, setAnswer] = useState<unknown>(() => attempt?.answer ?? initial(task))
  const [hints, setHints] = useState(0)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    try {
      await onSubmit(answer)
    } finally {
      setBusy(false)
    }
  }

  const correct = attempt?.correct as unknown
  return (
    <div className={`card task ${final ? (attempt!.points >= attempt!.max ? 'ok' : 'part') : ''}`}>
      <div className="task-head">
        <span className="pill">{t('p.level')} {LEVEL_LABEL[task.level]}</span>
        {task.graded ? <span className="pill">{task.points} {t('p.pts')}</span> : <span className="pill">{t('p.practice')}</span>}
        <span style={{ flex: 1 }} />
        {attempt && (auto || task.type === 'tool' || attempt.status === 'teacher') && (
          <b>
            {attempt.points} / {attempt.max}
          </b>
        )}
        {pending && <span className="pill"><Icon e="⏳" /> {t('p.waitTeacher')}</span>}
        {attempt?.offline && <span className="pill"><Rich>{t('p.checkedHere')}</Rich></span>}
      </div>
      <Markdown text={tx(task.question)} />

      {task.type === 'single' &&
        task.options!.map((o, i) => (
          <label key={i} className={`choice ${final && (correct as number[]).includes(i) ? 'right' : ''}`}>
            <input type="radio" disabled={locked} checked={answer === i} onChange={() => setAnswer(i)} /> <Markdown inline text={tx(o.text)} />
          </label>
        ))}

      {task.type === 'multi' && (
        <>
          <div className="hint-line">{t('p.chooseN', { n: task.choose })}</div>
          {task.options!.map((o, i) => {
            const set = new Set(answer as number[])
            return (
              <label key={i} className={`choice ${final && (correct as number[]).includes(i) ? 'right' : ''}`}>
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={set.has(i)}
                  onChange={() => {
                    if (set.has(i)) set.delete(i)
                    else set.add(i)
                    setAnswer([...set].sort())
                  }}
                />{' '}
                <Markdown inline text={tx(o.text)} />
              </label>
            )
          })}
        </>
      )}

      {task.type === 'truefalse' &&
        task.statements!.map((s, i) => {
          const arr = answer as (boolean | null)[]
          const set = (v: boolean) => setAnswer(arr.map((x, k) => (k === i ? v : x)))
          return (
            <div key={i} className="tf-row">
              <span style={{ flex: 1 }}>
                <Markdown inline text={tx(s.text)} />
                {final && <b className="right-text"> → {(correct as boolean[])[i] ? t('p.true') : t('p.false')}</b>}
              </span>
              <button disabled={locked} className={arr[i] === true ? 'primary' : ''} onClick={() => set(true)}>
                {t('p.true')}
              </button>
              <button disabled={locked} className={arr[i] === false ? 'primary' : ''} onClick={() => set(false)}>
                {t('p.false')}
              </button>
            </div>
          )
        })}

      {task.type === 'order' && (
        <ol className="order-list">
          {(answer as string[]).map((key, pos, arr) => {
            const item = task.items!.find((x) => x.key === key)!
            const move = (d: number) => {
              const next = [...arr]
              ;[next[pos], next[pos + d]] = [next[pos + d], next[pos]]
              setAnswer(next)
            }
            return (
              <li key={key}>
                <span style={{ flex: 1 }}>{tx(item.text)}</span>
                <button disabled={locked || pos === 0} onClick={() => move(-1)} aria-label="up">▲</button>
                <button disabled={locked || pos === arr.length - 1} onClick={() => move(1)} aria-label="down">▼</button>
              </li>
            )
          })}
        </ol>
      )}

      {task.type === 'match' &&
        task.left!.map((l, i) => {
          const map = answer as Record<string, string>
          return (
            <div key={i} className="tf-row">
              <span style={{ flex: 1 }}>{tx(l)}</span>
              <select disabled={locked} value={map[i] ?? ''} onChange={(e) => setAnswer({ ...map, [i]: e.target.value })}>
                <option value="">—</option>
                {task.right!.map((r) => (
                  <option key={r.key} value={r.key}>
                    {tx(r.text)}
                  </option>
                ))}
              </select>
            </div>
          )
        })}

      {task.type === 'categorize' &&
        task.items!.map((it) => {
          const map = answer as Record<string, number>
          return (
            <div key={it.key} className="tf-row">
              <span style={{ flex: 1 }}>{tx(it.text)}</span>
              <div className="seg">
                {task.groups!.map((g, gi) => (
                  <button key={gi} disabled={locked} className={map[it.key] === gi ? 'on' : ''} onClick={() => setAnswer({ ...map, [it.key]: gi })}>
                    {tx(g.name)}
                  </button>
                ))}
              </div>
            </div>
          )
        })}

      {(task.type === 'text' || task.type === 'number') && (
        <input
          disabled={locked}
          inputMode={task.type === 'number' ? 'decimal' : 'text'}
          value={String(answer ?? '')}
          onChange={(e) => setAnswer(task.type === 'number' ? e.target.value.replace(',', '.') : e.target.value)}
          style={{ width: '100%', maxWidth: 360 }}
        />
      )}

      {task.type === 'open' && (
        <textarea disabled={locked} className="answer-box" value={String(answer ?? '')} onChange={(e) => setAnswer(e.target.value)} />
      )}

      {task.type === 'checklist' && (
        <>
          {task.fields!.map((f, i) => (
            <label key={i} style={{ display: 'block', marginTop: 8 }}>
              {tx(f)}
              <textarea
                disabled={locked}
                className="answer-box small"
                value={(answer as string[])[i] ?? ''}
                onChange={(e) => setAnswer((answer as string[]).map((x, k) => (k === i ? e.target.value : x)))}
              />
            </label>
          ))}
          <details style={{ marginTop: 8 }}>
            <summary>{t('p.whatAssessed')}</summary>
            <ul>
              {task.checklist!.map((c, i) => (
                <li key={i}>
                  {attempt?.ticks ? (attempt.ticks[i] ? <><Icon e="✅" />{' '}</> : <><Icon e="⬜" />{' '}</>) : ''}
                  {tx(c.text)} — {c.points} {t('p.pts')}
                </li>
              ))}
            </ul>
          </details>
          {pending && onTeacherCheck && <PinCheck items={task.checklist!} lang={lang} onConfirm={onTeacherCheck} />}
        </>
      )}

      {task.type === 'tool' && task.tool === 'python' && (
        <PythonTool
          starter={task.config?.starter ?? ''}
          saved={typeof attempt?.answer === 'string' ? attempt.answer : undefined}
          storageKey={storageKey ?? `bilimall:py:${task.id}`}
          checks={task.checks ?? []}
          lang={lang}
          outcome={attempt as CheckOutcome | undefined}
          disabled={disabled}
          onCheck={onSubmit}
        />
      )}
      {task.type === 'tool' && task.tool === 'excel' && (
        <ExcelTool
          config={(task.config ?? {}) as unknown as ExcelConfig}
          saved={attempt?.answer && typeof attempt.answer === 'object' ? (attempt.answer as unknown as ExcelAnswer) : undefined}
          storageKey={storageKey ?? `bilimall:xl:${task.id}`}
          checks={(task.checks ?? []) as unknown as XlPublicCheck[]}
          lang={lang}
          outcome={attempt as unknown as XlOutcome | undefined}
          disabled={disabled}
          onCheck={onSubmit}
        />
      )}
      {task.type === 'tool' && task.tool === 'html' && (
        <HtmlTool
          config={(task.config ?? {}) as unknown as HtmlConfig}
          saved={attempt?.answer && typeof attempt.answer === 'object' ? (attempt.answer as unknown as HtmlAnswer) : undefined}
          storageKey={storageKey ?? `bilimall:ht:${task.id}`}
          checks={(task.checks ?? []) as unknown as HtPublicCheck[]}
          lang={lang}
          outcome={attempt as unknown as HtOutcome | undefined}
          disabled={disabled}
          onCheck={onSubmit}
        />
      )}
      {task.type === 'tool' && task.tool === 'robot' && (
        <Suspense fallback={<p className="muted">…</p>}>
          <RobotTool
            config={(task.config ?? {}) as unknown as RobotConfig}
            saved={attempt?.answer && typeof attempt.answer === 'object' ? (attempt.answer as unknown as RobotAnswer) : undefined}
            storageKey={storageKey ?? `bilimall:rb:${task.id}`}
            checks={(task.checks ?? []) as unknown as RbPublicCheck[]}
            lang={lang}
            outcome={attempt as unknown as RbOutcome | undefined}
            disabled={disabled}
            onCheck={onSubmit}
          />
        </Suspense>
      )}
      {(['upload', 'external'].includes(task.type) || (task.type === 'tool' && !['python', 'excel', 'html', 'robot'].includes(task.tool ?? ''))) && (
        <p className="hint-line"><Icon e="🛠️" /> {t('p.soon')}</p>
      )}

      {/* solution for order / match / categorize / text / number */}
      {final && <Solution type={task.type} correct={correct} lang={lang} />}
      {final && attempt?.explain && (
        <div className="explain">
          <Icon e="💡" /> <Markdown inline text={tx(attempt.explain)} />
        </div>
      )}

      <div className="task-foot">
        {task.hints.length > 0 && !final && (
          <button disabled={hints >= task.hints.length} onClick={() => setHints(hints + 1)}>
            <Icon e="💡" /> {t('p.hint')} ({hints}/{task.hints.length})
          </button>
        )}
        <span style={{ flex: 1 }} />
        {!['upload', 'external', 'tool'].includes(task.type) && !locked && (
          <button className="primary" disabled={busy || !ready(task, answer)} onClick={submit}>
            {auto ? (attempt ? t('p.tryAgain') : t('p.check')) : pending ? t('p.resend') : t('p.send')}
          </button>
        )}
      </div>
      {task.hints.slice(0, hints).map((h, i) => (
        <div key={i} className="hint-box">
          <Icon e="💡" /> <Markdown inline text={tx(h)} />
        </div>
      ))}
      {auto && task.graded && !attempt && <div className="hint-line">{t('p.oneTry')}</div>}
    </div>
  )
}

function PinCheck(props: { items: { text: L10n; points: number }[]; lang: Lang; onConfirm: (ticks: boolean[], pin: string) => Promise<void> }) {
  const { items, lang, onConfirm } = props
  const { t } = useTranslation()
  const [ticks, setTicks] = useState(items.map(() => false))
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  return (
    <details className="pin-check">
      <summary><Icon e="🔑" /> {t('p.teacherHere')}</summary>
      {items.map((it, i) => (
        <label key={i} className="choice">
          <input type="checkbox" checked={ticks[i]} onChange={() => setTicks(ticks.map((x, k) => (k === i ? !x : x)))} />
          <span style={{ flex: 1 }}>{it.text[lang]}</span>
          <b>{it.points}</b>
        </label>
      ))}
      <div className="task-foot">
        <input type="password" inputMode="numeric" maxLength={4} placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} style={{ width: 100 }} />
        <button
          className="primary"
          disabled={pin.length !== 4}
          onClick={() => onConfirm(ticks, pin).catch(() => setErr(t('wrongPin')))}
        >
          {t('p.confirm')}
        </button>
        {err && <span className="error">{err}</span>}
      </div>
    </details>
  )
}

function Solution({ type, correct, lang }: { type: string; correct: unknown; lang: Lang }) {
  const { t } = useTranslation()
  const tx = (v: L10n | string) => (typeof v === 'string' ? v : v[lang])
  if (type === 'order')
    return <div className="explain"><Icon e="✔" /> {(correct as (L10n | string)[]).map(tx).join(' → ')}</div>
  if (type === 'match')
    return (
      <div className="explain">
        <Icon e="✔" /> {(correct as { left: L10n; right: L10n }[]).map((p) => `${tx(p.left)} — ${tx(p.right)}`).join('; ')}
      </div>
    )
  if (type === 'categorize')
    return (
      <div className="explain">
        {(correct as { name: L10n; items: L10n[] }[]).map((g, i) => (
          <div key={i}>
            <Icon e="✔" /> <b>{tx(g.name)}:</b> {g.items.map(tx).join(', ')}
          </div>
        ))}
      </div>
    )
  if (type === 'text' || type === 'number')
    return (
      <div className="explain">
        <Icon e="✔" /> {t('p.rightAnswer')}: <b>{String(correct)}</b>
      </div>
    )
  return null
}

function initial(task: StudentTask): unknown {
  switch (task.type) {
    case 'multi':
      return []
    case 'truefalse':
      return task.statements!.map(() => null)
    case 'order':
      return task.items!.map((x) => x.key)
    case 'match':
    case 'categorize':
      return {}
    case 'checklist':
      return task.fields!.map(() => '')
    default:
      return null
  }
}

function ready(task: StudentTask, a: unknown): boolean {
  switch (task.type) {
    case 'single':
      return typeof a === 'number'
    case 'multi':
      return (a as number[]).length > 0
    case 'truefalse':
      return (a as unknown[]).every((x) => x !== null)
    case 'match':
      return Object.values(a as object).filter(Boolean).length === task.left!.length
    case 'categorize':
      return Object.keys(a as object).length === task.items!.length
    case 'text':
    case 'open':
      return !!String(a ?? '').trim()
    case 'number':
      return a !== null && a !== '' && Number.isFinite(Number(a))
    case 'checklist':
      return (a as string[]).some((x) => x.trim())
    default:
      return true
  }
}
