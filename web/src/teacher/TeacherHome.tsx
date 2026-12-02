import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { api, type ClassItem, type LessonListItem, type SessionItem } from '../api'
import { LESSON_PROMPT } from '../lesson/prompts'
import { CopyButton } from './CopyButton'
import { KspExportButton } from './KspExport'
import { Icon } from '../ui/Icon'

export function TeacherHome() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const nav = useNavigate()
  const [lessons, setLessons] = useState<LessonListItem[] | null>(null)
  const [classes, setClasses] = useState<ClassItem[]>([])
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [error, setError] = useState('')

  const loadSessions = useCallback(() => api.sessions().then(setSessions), [])
  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    api.lessons().then(setLessons).catch(() => setError(t('serverDown')))
    api.classes().then(setClasses).catch(() => {})
    loadSessions().catch(() => {})
  }, [t, loadSessions])

  async function start(lesson: LessonListItem, classId: number) {
    const s = await api.startSession(lesson.id, classId)
    nav(`/teacher/session/${s.id}`)
  }

  return (
    <div className="page">
      {sessions.length > 0 && (
        <div className="card" style={{ marginBottom: 16, borderColor: 'var(--brand)' }}>
          <b><Icon e="▶" /> {t('t.running')}</b>
          {sessions.map((s) => (
            <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8 }}>
              <span className="pill">{s.class_name}</span>
              <span style={{ flex: 1 }}>{s.topic?.[lang]}</span>
              <Link to={`/teacher/session/${s.id}`}>
                <button className="primary"><Icon e="📊" /> {t('t.openBoard')}</button>
              </Link>
              <button onClick={() => api.closeSession(s.id).then(loadSessions)}><Icon e="⏹" /> {t('t.finish')}</button>
            </div>
          ))}
          <div className="muted" style={{ fontSize: '0.85em', marginTop: 6 }}>{t('t.runningHint')}</div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, flex: 1 }}>{t('t.myLessons')}</h2>
        <Link to="/teacher/course">
          <button><Icon e="🗺️" /> {t('c.title')}</button>
        </Link>
        <Link to="/teacher/reports">
          <button><Icon e="📈" /> {t('rp.open')}</button>
        </Link>
        <Link to="/teacher/ksp">
          <button><Icon e="⚙️" /> {t('k.profiles')}</button>
        </Link>
        <CopyButton text={LESSON_PROMPT} label={<><Icon e="📋" /> {t('t.copyPrompt')}</>} />
        <Link to="/teacher/import">
          <button className="primary"><Icon e="➕" /> {t('t.pasteLesson')}</button>
        </Link>
      </div>
      <p className="muted">{t('t.howTo')}</p>
      {error && <p className="error">{error}</p>}
      {lessons && lessons.length === 0 && <div className="card">{t('t.noLessons')}</div>}
      <div style={{ display: 'grid', gap: 8 }}>
        {lessons?.map((l) => (
          <div key={l.id} className="card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="pill">
              {l.grade} {t('t.gradeShort')}
            </span>
            <span className="pill">
              {t('t.quarterShort', { q: l.quarter })} · №{l.number}
            </span>
            <Link to={`/teacher/lessons/${l.id}`} style={{ flex: 1, color: 'inherit', fontWeight: 600 }}>
              {l.topic?.[lang] ?? l.title}
            </Link>
            <Link to={`/teacher/lessons/${l.id}/preview`} title={t('pv.hint')}>
              <button><Icon e="👁" /> {t('pv.open')}</button>
            </Link>
            <Link to={`/teacher/lessons/${l.id}/print`}>
              <button><Icon e="🖨️" /> {t('pr.title')}</button>
            </Link>
            <KspExportButton lessonId={l.id} grade={l.grade} />
            <StartButton classes={classes.filter((c) => c.grade === l.grade)} onStart={(cid) => start(l, cid)} />
          </div>
        ))}
      </div>
    </div>
  )
}

function StartButton({ classes, onStart }: { classes: ClassItem[]; onStart: (classId: number) => Promise<void> }) {
  const { t } = useTranslation()
  const [cid, setCid] = useState<number | ''>('')
  if (!classes.length) return <span className="muted" style={{ fontSize: '0.85em' }}>{t('t.noClassForGrade')}</span>
  const chosen = cid || classes[0].id
  return (
    <span style={{ display: 'inline-flex', gap: 6 }}>
      {classes.length > 1 && (
        <select value={chosen} onChange={(e) => setCid(Number(e.target.value))}>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <button className="primary" onClick={() => onStart(chosen)}>
        <Icon e="▶" /> {t('t.start')} {classes.length === 1 ? classes[0].name : ''}
      </button>
    </span>
  )
}
