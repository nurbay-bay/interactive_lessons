import { useEffect, useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { api, type ClassItem, type QuarterReport, type ReportStudent, type StudentReport } from '../api'
import { CopyButton } from './CopyButton'
import { Icon, Rich } from '../ui/Icon'

const LEVEL_CLASS = { high: 'hi', mid: 'mid', low: 'lo' } as const

function currentQuarter(): number {
  const m = new Date().getMonth() + 1
  return m >= 9 && m <= 10 ? 1 : m >= 11 ? 2 : m <= 3 ? 3 : 4
}

/** Plain text of the class report for pasting into an AI chat. */
function aiText(rep: QuarterReport, t: TFunction): string {
  const lines = [`${t('rp.title')}: ${rep.class.name}, ${rep.quarter ? `${rep.quarter} ${t('rp.quarter')}` : t('rp.all')}`]
  lines.push(`${t('rp.classAvg')}: ${rep.class_avg ?? '—'}`)
  for (const o of rep.objectives) lines.push(`${o}: ${t('rp.weak')} — ${rep.weak[o]?.join(', ') || t('rp.nobody')}`)
  lines.push('')
  for (const r of rep.students) {
    const obj = rep.objectives.map((o) => `${o} ${r.objectives[o]?.pct != null ? Math.round(r.objectives[o].pct! * 100) + '%' : '—'}`).join('; ')
    lines.push(`${r.name}: ${t('rp.avg')} ${r.avg ?? '—'}, ${t('rp.forecast')} ${r.forecast ?? '—'}, ${t('rp.absent')} ${r.absent}; ${obj}`)
  }
  return lines.join('\n')
}

export function Reports() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [cid, setCid] = useState<number | null>(null)
  const [quarter, setQuarter] = useState<number | null>(currentQuarter())
  const [rep, setRep] = useState<QuarterReport | null>(null)
  const [one, setOne] = useState<StudentReport | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    api.classes().then((c) => {
      setClasses(c)
      if (c.length) setCid(c[0].id)
    }).catch(() => setError(t('serverDown')))
  }, [t])
  useEffect(() => {
    if (cid == null) return
    setOne(null)
    api.quarterReport(cid, quarter).then(setRep).catch(() => setError(t('serverDown')))
  }, [cid, quarter, t])

  const lessonLabel = useMemo(() => (rep ? new Map(rep.lessons.map((l) => [l.sid, l])) : new Map()), [rep])

  return (
    <div className="page">
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, flex: 1 }}><Icon e="📈" /> {t('rp.title')}</h2>
        <Link to="/teacher"><button>←</button></Link>
        <label>
          {t('rp.cls')}{' '}
          <select value={cid ?? ''} onChange={(e) => setCid(Number(e.target.value))}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>
          {t('rp.quarter')}{' '}
          <select value={quarter ?? 0} onChange={(e) => setQuarter(Number(e.target.value) || null)}>
            {[1, 2, 3, 4].map((q) => <option key={q} value={q}>{q}</option>)}
            <option value={0}>{t('rp.all')}</option>
          </select>
        </label>
        {rep && cid != null && (
          <>
            <a href={`/api/classes/${cid}/quarter-report.csv${quarter ? `?quarter=${quarter}` : ''}`}><button><Icon e="📥" /> {t('rp.csv')}</button></a>
            <CopyButton text={() => aiText(rep, t)} label={<><Icon e="📋" /> {t('rp.copyAi')}</>} />
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {rep && rep.lessons.length === 0 && <div className="card" style={{ marginTop: 12 }}>{t('rp.noLessons')}</div>}
      {rep && rep.lessons.length > 0 && (
        <>
          <p className="muted">
            {t('rp.classAvg')}: <b>{rep.class_avg ?? '—'}</b> · {t('rp.forecastHint')}
          </p>
          <div style={{ overflowX: 'auto' }}>
            <table className="rp-table">
              <thead>
                <tr>
                  <th>{t('rp.student')}</th>
                  {rep.lessons.map((l) => <th key={l.sid} title={l.topic?.[lang]}>{l.date.slice(5)}</th>)}
                  <th>{t('rp.absent')}</th>
                  <th>{t('rp.avg')}</th>
                  <th>{t('rp.forecast')}</th>
                  {rep.objectives.map((o) => <th key={o}>{o}</th>)}
                </tr>
              </thead>
              <tbody>
                {rep.students.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button className="link" onClick={() => api.studentReport(r.id, quarter).then(setOne)}>{r.name}</button>
                    </td>
                    {r.marks.map((m) => <td key={m.sid} className="rp-c">{m.mark ?? '—'}{m.manual ? '*' : ''}</td>)}
                    <td className="rp-c">{r.absent}</td>
                    <td className="rp-c">{r.avg ?? '—'}</td>
                    <td className="rp-c"><b>{r.forecast ?? '—'}</b>{r.preliminary ? '?' : ''}</td>
                    {rep.objectives.map((o) => {
                      const v = r.objectives[o]
                      return (
                        <td key={o} className={`rp-c cell ${v?.level ? LEVEL_CLASS[v.level] : ''}`}>
                          {v?.pct != null ? `${Math.round(v.pct * 100)}%` : '—'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{t('rp.weak')}</h3>
          {rep.objectives.map((o) => (
            <div key={o}><b>{o}:</b> {rep.weak[o]?.length ? rep.weak[o].join(', ') : <span className="muted">{t('rp.nobody')}</span>}</div>
          ))}
        </>
      )}
      {one && <StudentCard rep={one} lessonLabel={lessonLabel} lang={lang} onClose={() => setOne(null)} />}
    </div>
  )
}

function StudentCard({ rep, lessonLabel, lang, onClose }: {
  rep: StudentReport; lessonLabel: Map<number, StudentReport['lessons'][number]>; lang: 'ru' | 'kz'; onClose: () => void
}) {
  const { t } = useTranslation()
  const s: ReportStudent = rep.student
  const [given, setGiven] = useState(false)
  useEffect(() => setGiven(false), [s.id])
  return (
    <div className="card" style={{ marginTop: 16, borderColor: 'var(--brand)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <h3 style={{ margin: 0, flex: 1 }}>{s.name} · {rep.class.name}</h3>
        <button onClick={() => api.giveHelpBadge(s.id).then(() => setGiven(true))} disabled={given}>
          {given ? <><Icon e="✅" /> {t('gf.given')}</> : <Rich>{t('gf.giveHelp')}</Rich>}
        </button>
        <button onClick={() => window.print()}><Icon e="🖨️" /></button>
        <button onClick={onClose}>✕</button>
      </div>
      <p>
        {t('rp.avg')}: <b>{s.avg ?? '—'}</b> · {t('rp.forecast')}: <b>{s.forecast ?? '—'}</b>{s.preliminary && <span className="pill">{t('rp.prelim')}</span>} · {t('rp.absent')}: {s.absent}
      </p>
      <h4>{t('rp.objectives')}</h4>
      {Object.entries(s.objectives).map(([o, v]) => (
        <div key={o} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ width: 120 }}>{o}</span>
          <div className={`cell ${v.level ? LEVEL_CLASS[v.level] : ''}`} style={{ width: `${Math.max(4, Math.round((v.pct ?? 0) * 100))}%`, maxWidth: 300, minWidth: 40, padding: '0 6px' }}>
            {v.pct != null ? `${Math.round(v.pct * 100)}%` : '—'}
          </div>
        </div>
      ))}
      <h4>{t('rp.lessons')}</h4>
      {s.marks.map((m) => {
        const l = lessonLabel.get(m.sid)
        return <div key={m.sid}>{l?.date} · {l?.topic?.[lang]}: <b>{m.mark ?? '—'}</b></div>
      })}
      {s.hw.given > 0 && (
        <>
          <h4>{t('rp.hw')}</h4>
          <div>{t('rp.hwLine', { done: s.hw.done, given: s.hw.given, late: s.hw.late })}{s.hw.avg != null && ` · ${t('rp.hwAvg', { v: s.hw.avg })}`}</div>
        </>
      )}
    </div>
  )
}
