import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { convertLesson } from '../lesson/convert'
import { fixPrompt } from '../lesson/fixPrompt'
import { maxPoints, scaleRanges } from '../lesson/grading'
import type { Issue, L10n, Lang, Lesson, Task } from '../lesson/types'
import { CopyButton } from './CopyButton'
import { KspExportButton } from './KspExport'
import { storePreviewDraft } from './previewDraft'
import exampleLesson from '../../../docs/examples/5-q1-history-of-computing.lesson.md?raw'

const TYPE_ICON: Record<string, string> = {
  single: '🔘', multi: '☑️', truefalse: '✔️', order: '🔢', match: '🔗', categorize: '🗂️', text: '⌨️',
  number: '#️⃣', open: '📝', upload: '📎', checklist: '📋', external: '🌐', tool: '🛠️',
}
const PHASE_COLOR = { start: 'var(--accent)', middle: 'var(--brand)', end: '#7a6bd1' }

export function LessonImport() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const nav = useNavigate()
  const { id } = useParams()
  const lessonId = id ? Number(id) : undefined
  const [query] = useSearchParams()
  const planLink = query.get('plan') ? { quarter_plan_id: Number(query.get('plan')), plan_row: Number(query.get('row')) } : undefined
  const [src, setSrc] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState('')
  const deferred = useDeferredValue(src)
  const result = useMemo(() => (deferred.trim() ? convertLesson(deferred) : null), [deferred])

  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    if (lessonId) api.lesson(lessonId).then((l) => setSrc(l.source_md))
  }, [lessonId])

  const errors = result?.issues.filter((i) => i.level === 'error') ?? []
  const warnings = result?.issues.filter((i) => i.level === 'warning') ?? []

  async function save() {
    if (!result?.lesson) return
    setSaving(true)
    try {
      await api.saveLesson(src, result.lesson, lessonId, planLink)
      nav(planLink ? `/teacher/course/${result.lesson.meta.grade}` : '/teacher')
    } catch {
      setMsg(t('serverDown'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page wide">
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <button onClick={() => nav('/teacher')}>← {t('back')}</button>
        <h2 style={{ margin: 0, flex: 1 }}>{lessonId ? t('t.editLesson') : t('t.pasteLesson')}</h2>
        {!src && <button onClick={() => setSrc(exampleLesson)}>{t('t.loadExample')}</button>}
        {result && result.issues.length > 0 && (
          <CopyButton text={() => fixPrompt(src, result.issues)} label={`🤖 ${t('t.copyFixPrompt')}`} />
        )}
        {result?.lesson && <KspExportButton lesson={result.lesson} grade={result.lesson.meta.grade} />}
        {result?.lesson && (
          <button
            title={t('pv.hint')}
            onClick={() => {
              storePreviewDraft(result.lesson!)
              nav('/teacher/preview')
            }}
          >
            👁 {t('pv.open')}
          </button>
        )}
        <button className="primary" disabled={!result?.lesson || saving} onClick={save}>
          💾 {t('t.save')}
        </button>
      </div>
      {msg && <p className="error">{msg}</p>}
      <div className="split">
        <textarea
          className="source"
          spellCheck={false}
          placeholder={t('t.pasteHere')}
          value={src}
          onChange={(e) => setSrc(e.target.value.replace(/^```[a-z]*\n|\n```\s*$/g, ''))}
        />
        <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
          {result && (
            <div className={`card status ${errors.length ? 'bad' : 'good'}`}>
              {errors.length
                ? t('t.hasErrors', { e: errors.length, w: warnings.length })
                : t('t.ready', { w: warnings.length })}
            </div>
          )}
          {result && result.issues.length > 0 && <IssueList issues={result.issues} />}
          {result?.lesson && <Preview lesson={result.lesson} lang={lang} />}
        </div>
      </div>
    </div>
  )
}

function IssueList({ issues }: { issues: Issue[] }) {
  const sorted = [...issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  return (
    <div className="card" style={{ maxHeight: 260, overflow: 'auto' }}>
      {sorted.map((i, k) => (
        <div key={k} className={i.level === 'error' ? 'error' : 'warn'} style={{ fontSize: '0.9em', padding: '2px 0' }}>
          {i.level === 'error' ? '⛔' : '⚠️'} <b>{i.block}</b>
          {i.line ? ` · стр. ${i.line}` : ''} — {i.message}
        </div>
      ))}
    </div>
  )
}

function Preview({ lesson: L, lang }: { lesson: Lesson; lang: Lang }) {
  const { t } = useTranslation()
  const tx = (v?: L10n) => v?.[lang] ?? ''
  const max = maxPoints(L)
  const tasksOf = (d: string) =>
    Object.values(L.tasks).filter((x) => x.graded && (x.descriptor === d || (x.checklist ?? x.rubric ?? []).some((c) => c.descriptor === d)))
  const itemLabel = (itemId: string) => {
    const task: Task | undefined = L.tasks[itemId]
    if (task) return `${TYPE_ICON[task.type] ?? '•'} ${itemId} · ${task.level}${task.graded ? ` · ${task.points} б` : ''}`
    const w = L.interactives[itemId]
    return w ? `🎲 ${tx(w.title)}` : itemId
  }
  return (
    <>
      <div className="card">
        <div style={{ color: 'var(--muted)' }}>
          {L.meta.grade} {t('t.gradeShort')} · {t('t.quarterShort', { q: L.meta.quarter })} · №{L.meta.number} · {L.meta.duration} {t('t.min')} · {L.meta.assessment.toUpperCase()}
        </div>
        <h3 style={{ margin: '4px 0' }}>{tx(L.meta.topic)}</h3>
        <div>{L.meta.objectives.map((o) => <div key={o.code}><b>{o.code}</b> {tx(o.text)}</div>)}</div>
        {L.meta.review_objectives.map((o) => (
          <div key={o.code} style={{ color: 'var(--muted)' }}>↺ <b>{o.code}</b> {tx(o.text)}</div>
        ))}
      </div>

      <div className="card">
        <b>{t('t.timeline')}</b>
        <div className="timebar">
          {L.stages.map((s) => (
            <div key={s.id} title={`${tx(s.title)} — ${s.minutes} ${t('t.min')}`} style={{ flex: s.minutes, background: PHASE_COLOR[s.phase] }}>
              {s.minutes}
            </div>
          ))}
        </div>
        <ol style={{ margin: '8px 0 0', paddingLeft: 20 }}>
          {L.stages.map((s) => (
            <li key={s.id} style={{ marginBottom: 6 }}>
              <b>{tx(s.title)}</b> · {s.minutes} {t('t.min')} {s.offline && '✋'} {s.notes && '✍️'}
              <div style={{ fontSize: '0.88em', color: 'var(--muted)' }}>{s.items.map(itemLabel).join('  ·  ')}</div>
            </li>
          ))}
        </ol>
      </div>

      <div className="card">
        <b>{t('t.descriptors')}</b> — {max} {t('t.points')}
        <table className="tbl">
          <tbody>
            {L.descriptors.map((d) => (
              <tr key={d.id}>
                <td>{d.objective}</td>
                <td>{tx(d.text)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{d.points} б</td>
                <td style={{ fontSize: '0.85em', color: 'var(--muted)' }}>{tasksOf(d.id).map((x) => x.id).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: '0.85em', color: 'var(--muted)', marginTop: 6 }}>
          {t('t.scale')}: {scaleRanges(max).map(([a, b, m]) => `${a === b ? a : `${a}–${b}`}→${m}`).join('; ')}
        </div>
      </div>

      <div className="card" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: '0.92em' }}>
        <span>📖 {t('t.glossary')}: {L.glossary.length}</span>
        <span>★ {L.differentiation?.star.length ?? 0}</span>
        <span>🏅 {L.meta.badges.map((b) => b.icon).join(' ')}</span>
        <span>🏠 {L.homework ? tx(L.homework.title) : '—'}</span>
        <span>🖨️ {L.printables.length}</span>
      </div>
    </>
  )
}
