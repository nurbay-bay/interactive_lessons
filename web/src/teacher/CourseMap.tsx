import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, type CourseGrade, type Deviation, type GradeMap, type LessonListItem, type PlanRow } from '../api'
import { fixPrompt } from '../lesson/fixPrompt'
import { convertPlan, type KtpLesson, type QuarterPlan } from '../lesson/plan'
import { lessonPromptFromPlan, quarterPlanPrompt } from '../lesson/prompts'
import type { Lang } from '../lesson/types'
import { CopyButton } from './CopyButton'
import { Icon, Rich } from '../ui/Icon'

const LEVEL_ICON = { intro: '🌱', practice: '🛠️', consolidation: '🔁', assessment: '📝' }

/** /teacher/course — all grades + import of КТП/КТЖ. */
export function CourseOverview() {
  const { t } = useTranslation()
  const [grades, setGrades] = useState<CourseGrade[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [files, setFiles] = useState<{ ru?: File; kz?: File }>({})
  const load = useCallback(() => api.course().then(setGrades).catch(() => setMsg(t('serverDown'))), [t])
  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    load()
  }, [load])

  async function run(fn: () => Promise<unknown>) {
    setBusy(true)
    setMsg('')
    try {
      await fn()
      await load()
    } catch (e) {
      setMsg(`${t('c.importFailed')}: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <h2>{t('c.title')}</h2>
      <div className="card" style={{ display: 'grid', gap: 8 }}>
        <b>{t('c.import')}</b>
        <div className="muted" style={{ fontSize: '0.9em' }}>{t('c.importHint')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="primary" disabled={busy} onClick={() => run(api.courseImportLocal)}>
            <Icon e="📂" /> {t('c.fromFolder')}
          </button>
          <span className="muted">{t('c.or')}</span>
          <label>
            КТП (RU): <input type="file" accept=".xls,.xlsx" onChange={(e) => setFiles({ ...files, ru: e.target.files?.[0] })} />
          </label>
          <label>
            КТЖ (KZ): <input type="file" accept=".xls,.xlsx" onChange={(e) => setFiles({ ...files, kz: e.target.files?.[0] })} />
          </label>
          <button disabled={busy || !files.ru || !files.kz} onClick={() => run(() => api.courseImport(files.ru!, files.kz!))}>
            <Icon e="⬆️" /> {t('c.upload')}
          </button>
        </div>
        {grades && grades.length > 0 && <div className="warn" style={{ fontSize: '0.85em' }}>{t('c.reimportWarn')}</div>}
        {msg && <div className="error">{msg}</div>}
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', marginTop: 16 }}>
        {grades?.map((g) => (
          <Link key={g.grade} to={`/teacher/course/${g.grade}`} style={{ color: 'inherit', textDecoration: 'none' }}>
            <div className="card">
              <div style={{ fontSize: '1.6em', fontWeight: 800, color: 'var(--brand)' }}>
                {g.grade} {t('t.gradeShort')}
              </div>
              <div className="muted">
                {Object.entries(g.quarters)
                  .map(([q, n]) => `${q}: ${n}`)
                  .join(' · ')}
              </div>
              <div style={{ fontSize: '0.9em', marginTop: 4 }}>
                {t('c.deviations')}: {g.deviations}
                {g.decisions_open > 0 && <span className="warn"> · <Icon e="❓" /> {g.decisions_open}</span>}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}

/** /teacher/course/:grade — quarters, КТП lessons, deviations, quarter plans. */
export function CourseGradeView() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const grade = Number(useParams().grade)
  const [map, setMap] = useState<GradeMap | null>(null)
  const [plans, setPlans] = useState<PlanRow[]>([])
  const [lessons, setLessons] = useState<LessonListItem[]>([])
  const [quarter, setQuarter] = useState<string>('')
  const [tab, setTab] = useState<'plan' | 'ktp' | 'dev'>('plan')

  const load = useCallback(() => {
    api.gradeMap(grade).then((m) => {
      setMap(m)
      setQuarter((q) => q || Object.keys(m.data.quarters).sort()[0])
    })
    api.plans(grade).then(setPlans)
    api.lessons().then(setLessons)
  }, [grade])
  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    load()
  }, [load])

  if (!map) return <div className="page">…</div>
  const quarters = Object.keys(map.data.quarters).sort()
  const ktp = map.data.quarters[quarter] ?? []
  const devs = map.deviations.filter((d) => d.quarter === null || String(d.quarter) === quarter)
  const qPlans = plans.filter((p) => String(p.quarter) === quarter)
  const active = qPlans.find((p) => p.approved)
  const prevQuarter = map.data.quarters[String(Number(quarter) - 1)] ?? []

  return (
    <div className="page wide">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Link to="/teacher/course">
          <button>← {t('back')}</button>
        </Link>
        <h2 style={{ margin: 0, flex: 1 }}>
          {grade} {t('t.gradeShort')} · {t('c.title')}
        </h2>
        <div className="seg">
          {quarters.map((q) => (
            <button key={q} className={q === quarter ? 'on' : ''} onClick={() => setQuarter(q)}>
              {t('t.quarterShort', { q })}
            </button>
          ))}
        </div>
      </div>
      <div className="seg" style={{ marginTop: 12 }}>
        <button className={tab === 'plan' ? 'on' : ''} onClick={() => setTab('plan')}>
          <Icon e="🗺️" /> {t('c.plan')}
        </button>
        <button className={tab === 'ktp' ? 'on' : ''} onClick={() => setTab('ktp')}>
          <Icon e="📄" /> {t('c.ktp')} ({ktp.length})
        </button>
        <button className={tab === 'dev' ? 'on' : ''} onClick={() => setTab('dev')}>
          <Icon e="⚖️" /> {t('c.deviations')} ({devs.length})
        </button>
      </div>

      {tab === 'ktp' && <KtpTable ktp={ktp} lang={lang} />}
      {tab === 'dev' && <DeviationList devs={devs} grade={grade} onChange={load} />}
      {tab === 'plan' && (
        <PlanTab
          grade={grade}
          quarter={Number(quarter)}
          ktp={ktp}
          prev={prevQuarter}
          plans={qPlans}
          active={active}
          lessons={lessons}
          lang={lang}
          onChange={load}
        />
      )}
    </div>
  )
}

function KtpTable({ ktp, lang }: { ktp: KtpLesson[]; lang: Lang }) {
  return (
    <div className="card" style={{ marginTop: 12, overflowX: 'auto' }}>
      <table className="tbl">
        <tbody>
          {ktp.map((k) => (
            <tr key={k.n}>
              <td>{k.n}</td>
              <td className="muted" style={{ fontSize: '0.85em' }}>{k.section[lang]}</td>
              <td>
                <b>{k.topic[lang]}</b>
                {k.assessment && <span className="pill" style={{ marginLeft: 6 }}>{k.assessment.kind === 'sor' ? `СОР №${k.assessment.n}` : 'СОЧ'}</span>}
              </td>
              <td style={{ fontSize: '0.85em' }}>
                {k.objectives.map((o) => (
                  <div key={o.code}>
                    <b>{o.code}</b> {o.text[lang]}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DeviationList({ devs, grade, onChange }: { devs: Deviation[]; grade: number; onChange: () => void }) {
  const { t } = useTranslation()
  const KIND = { fix: '🔧', decision: '❓', note: 'ℹ️' }
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v))
  const sorted = [...devs].sort((a, b) => (a.kind === 'decision' ? -1 : 0) - (b.kind === 'decision' ? -1 : 0))
  return (
    <div className="card" style={{ marginTop: 12, display: 'grid', gap: 6 }}>
      <div className="muted" style={{ fontSize: '0.88em' }}><Rich>{t('c.devHint')}</Rich></div>
      {sorted.length === 0 && <div className="muted">—</div>}
      {sorted.map((d) => (
        <div key={d.id} className={`dev ${d.kind} ${d.accepted ? '' : 'rejected'}`}>
          <span><Icon e={KIND[d.kind]} /></span>
          <div style={{ flex: 1 }}>
            <div>
              {d.n !== null && <b>№{d.n} · </b>}
              {d.reason}
            </div>
            {(d.original !== null || d.corrected !== null) && (
              <div className="muted" style={{ fontSize: '0.85em' }}>
                {t('c.was')}: {show(d.original)} → {t('c.now')}: {show(d.corrected)}
              </div>
            )}
          </div>
          {d.revertible && (
            <div className="seg">
              <button className={d.accepted ? 'on' : ''} onClick={() => api.decide(grade, d.id, true).then(onChange)}>
                <Icon e="✔" /> {d.field.startsWith('missing.') ? t('c.keep') : t('c.accept')}
              </button>
              <button className={!d.accepted ? 'on' : ''} onClick={() => api.decide(grade, d.id, false).then(onChange)}>
                <Icon e="✖" />{' '}
                {d.field.startsWith('missing.') ? t('c.removeLesson') : d.field === 'objectives.code' ? t('c.useKz') : t('c.reject')}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function PlanTab(props: {
  grade: number
  quarter: number
  ktp: KtpLesson[]
  prev: KtpLesson[]
  plans: PlanRow[]
  active?: PlanRow
  lessons: LessonListItem[]
  lang: Lang
  onChange: () => void
}) {
  const { grade, quarter, ktp, prev, plans, active, lessons, lang, onChange } = props
  const { t } = useTranslation()
  const nav = useNavigate()
  const [pasting, setPasting] = useState(false)
  const [notes, setNotes] = useState('')
  const [shown, setShown] = useState<number | null>(null)
  const plan = plans.find((p) => p.id === shown) ?? active

  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <div className="card" style={{ display: 'grid', gap: 8 }}>
        <div className="muted" style={{ fontSize: '0.9em' }}>{t('c.planHow')}</div>
        <input placeholder={t('c.notesPh')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <CopyButton text={() => quarterPlanPrompt({ grade, quarter, variant: 'normal', ktp, prev, notes })} label={<><Icon e="📋" /> {t('c.promptNormal')}</>} />
          <CopyButton text={() => quarterPlanPrompt({ grade, quarter, variant: 'light', ktp, prev, notes })} label={<><Icon e="📋" /> {t('c.promptLight')}</>} />
          <button className="primary" onClick={() => setPasting(!pasting)}>
            <Icon e="➕" /> {t('c.pastePlan')}
          </button>
        </div>
        {plans.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {plans.map((p, i) => (
              <span key={p.id} className="seg">
                <button className={plan?.id === p.id ? 'on' : ''} onClick={() => setShown(p.id)}>
                  {p.approved ? <><Icon e="⭐" />{' '}</> : ''}
                  {t('c.variant')} {i + 1}: {p.variant === 'light' ? t('c.light') : t('c.normal')}
                </button>
                {!p.approved && <button onClick={() => api.approvePlan(p.id).then(onChange)}>{t('c.makeActive')}</button>}
                <button onClick={() => confirm(t('c.confirmDelete')) && api.deletePlan(p.id).then(onChange)}><Icon e="🗑" /></button>
              </span>
            ))}
          </div>
        )}
      </div>

      {pasting && (
        <PlanPaste
          ktp={ktp}
          onSave={async (src, data) => {
            await api.savePlan(grade, quarter, data.variant, src, data)
            setPasting(false)
            onChange()
          }}
        />
      )}

      {!plan && !pasting && <div className="card muted">{t('c.noPlan')}</div>}
      {plan && (
        <div className="card">
          {plan.data.idea && <p style={{ marginTop: 0 }}><Icon e="💡" /> {plan.data.idea[lang]}</p>}
          {plan.data.ktp_changes.length > 0 && (
            <details>
              <summary><Icon e="⚖️" /> {t('c.aiChanges')} ({plan.data.ktp_changes.length})</summary>
              <ul>
                {plan.data.ktp_changes.map((c, i) => (
                  <li key={i}>{c[lang]}</li>
                ))}
              </ul>
            </details>
          )}
          <table className="tbl">
            <tbody>
              {plan.data.lessons.map((l, i) => {
                const done = lessons.find((x) => x.quarter_plan_id === plan.id && x.plan_row === l.ktp_n)
                return (
                  <tr key={l.id}>
                    <td>{l.ktp_n}</td>
                    <td>
                      <b>{l.topic[lang]}</b>
                      {l.assessment !== 'none' && <span className="pill" style={{ marginLeft: 6 }}>{l.assessment === 'sor' ? 'СОР' : 'СОЧ'}</span>}
                      <div className="muted" style={{ fontSize: '0.85em' }}>{l.summary?.[lang]}</div>
                    </td>
                    <td style={{ fontSize: '0.85em', whiteSpace: 'nowrap' }}>
                      {l.objectives.map((o) => (
                        <div key={o.code} title={o.level}>
                          <Icon e={LEVEL_ICON[o.level]} /> {o.code}
                        </div>
                      ))}
                    </td>
                    <td className="muted" style={{ fontSize: '0.85em' }}>{l.tools.join(', ')}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {done ? (
                        <Link to={`/teacher/lessons/${done.id}`}>
                          <button><Icon e="✅" /> {t('c.lessonReady')}</button>
                        </Link>
                      ) : (
                        <span style={{ display: 'inline-flex', gap: 4 }}>
                          <CopyButton
                            className="tiny"
                            text={() => lessonPromptFromPlan({ plan: plan.data, lesson: l, ktp, number: i + 1 })}
                            label={<><Icon e="📋" /> {t('c.lessonPrompt')}</>}
                          />
                          <button className="tiny" onClick={() => nav(`/teacher/import?plan=${plan.id}&row=${l.ktp_n}`)}>
                            <Icon e="➕" />
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="muted" style={{ fontSize: '0.85em', marginTop: 6 }}><Rich>{t('c.levelsLegend')}</Rich></div>
        </div>
      )}
    </div>
  )
}

function PlanPaste({ ktp, onSave }: { ktp: KtpLesson[]; onSave: (src: string, data: QuarterPlan) => Promise<void> }) {
  const { t } = useTranslation()
  const [src, setSrc] = useState('')
  const deferred = useDeferredValue(src)
  const res = useMemo(() => (deferred.trim() ? convertPlan(deferred, ktp) : null), [deferred, ktp])
  const errors = res?.issues.filter((i) => i.level === 'error') ?? []
  return (
    <div className="card" style={{ display: 'grid', gap: 8 }}>
      <textarea
        className="source"
        style={{ minHeight: '40vh' }}
        spellCheck={false}
        placeholder={t('c.pastePlanPh')}
        value={src}
        onChange={(e) => setSrc(e.target.value.replace(/^```[a-z]*\n|\n```\s*$/g, ''))}
      />
      {res && (
        <div className={`card status ${errors.length ? 'bad' : 'good'}`}>
          <Rich>{errors.length ? t('t.hasErrors', { e: errors.length, w: res.issues.length - errors.length }) : t('t.ready', { w: res.issues.length })}</Rich>
          {res.issues.map((i, k) => (
            <div key={k} className={i.level === 'error' ? 'error' : 'warn'} style={{ fontSize: '0.88em' }}>
              {i.level === 'error' ? <Icon e="⛔" /> : <Icon e="⚠️" />} <b>{i.block}</b>
              {i.line ? ` · стр. ${i.line}` : ''} — {i.message}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        {res && res.issues.length > 0 && <CopyButton text={() => fixPrompt(src, res.issues)} label={<><Icon e="🤖" /> {t('t.copyFixPrompt')}</>} />}
        <span style={{ flex: 1 }} />
        <button className="primary" disabled={!res?.plan} onClick={() => onSave(src, res!.plan!)}>
          <Icon e="💾" /> {t('t.save')}
        </button>
      </div>
    </div>
  )
}
