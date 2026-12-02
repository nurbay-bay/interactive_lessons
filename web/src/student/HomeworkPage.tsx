/** Homework of one lesson (M5): text, online tasks with auto-check, photos/files for the teacher, the teacher's verdict. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ageMode, api, type AttemptOut, type StudentHw } from '../api'
import type { Lang, Lesson } from '../lesson/types'
import { fmtDate, shrinkImage, STATUS_ICON } from './homework'
import { Markdown } from './Markdown'
import { readStudent } from './session'
import { TaskView, type StudentTask } from './TaskView'
import { Icon } from '../ui/Icon'

type StudentLesson = Omit<Lesson, 'tasks'> & { tasks: Record<string, StudentTask> }

const ACCEPT = 'image/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.odp,.ods,.rtf,.txt,.py,.html,.htm,.css,.js,.json,.csv,.md,.sb3,.zip,.mp3,.m4a,.ogg,.wav,.mp4,.webm'
export function HomeworkPage() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const tx = (v?: { ru: string; kz: string } | null) => v?.[lang] ?? ''
  const sid = Number(useParams().sid)
  const student = readStudent()
  const [lesson, setLesson] = useState<StudentLesson | null>(null)
  const [attempts, setAttempts] = useState<Record<string, AttemptOut>>({})
  const [hw, setHw] = useState<StudentHw | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const studentId = student?.id

  const reload = useCallback(async () => {
    if (!studentId) return
    const h = await api.hw(sid, studentId)
    setHw(h)
    setNote((n) => n || h.work.note)
  }, [sid, studentId])

  useEffect(() => {
    if (!student) return
    document.documentElement.setAttribute('data-age', ageMode(student.grade))
    Promise.all([api.play(sid, student.id), api.hw(sid, student.id)])
      .then(([p, h]) => {
        setLesson(p.lesson as StudentLesson)
        setAttempts(p.attempts)
        setHw(h)
        setNote(h.work.note)
      })
      .catch(() => setError(t('serverDown')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid])

  if (!student) return <Navigate to={`/login?next=${encodeURIComponent(window.location.pathname)}`} />
  if (error && !hw) return <div className="page error">{error}</div>
  if (!lesson || !hw) return <div className="page">…</div>
  const home = lesson.homework!
  const frozen = hw.status === 'checked'

  async function answer(taskId: string, a: unknown) {
    try {
      const r = await api.answer(sid, student!.id, taskId, a)
      setAttempts((x) => ({ ...x, [taskId]: r }))
      await reload()
    } catch (e) {
      setError((e as { status?: number }).status === 409 ? t('p.closedOrDone') : t('serverDown'))
    }
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length) return
    setBusy(true)
    setError('')
    try {
      for (const f of Array.from(list)) {
        const { blob, name } = await shrinkImage(f)
        const work = await api.hwUpload(sid, student!.id, blob, name)
        setHw((h) => (h ? { ...h, work } : h))
      }
      await reload()
    } catch (e) {
      const d = (e as { detail?: string; status?: number }).detail
      setError(t(`hw.err.${d ?? ''}`, { defaultValue: t('hw.err.upload') }))
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  async function send() {
    setBusy(true)
    setError('')
    try {
      setHw(await api.hwSubmit(sid, student!.id, note))
    } catch (e) {
      setError((e as { status?: number }).status === 422 ? t('hw.err.nothing_to_send') : t('serverDown'))
    } finally {
      setBusy(false)
    }
  }

  const needsSend = home.upload || home.rubric.length > 0
  return (
    <div className="page hw-page">
      <Link to="/student">
        <button>← {t('back')}</button>
      </Link>
      <h2>
        <Icon e="🏠" /> {tx(home.title)}
        <span className={`pill hw-${hw.status}`} style={{ marginLeft: 10, fontSize: '0.6em', verticalAlign: 'middle' }}>
          <Icon e={STATUS_ICON[hw.status]} /> {t(`hw.status.${hw.status}`)}
        </span>
      </h2>
      <p className="muted">
        {tx(lesson.meta.topic)}
        {hw.due && (
          <>
            {' · '}
            <span className={hw.late ? 'late' : ''}>
              {t('hw.due', { date: fmtDate(hw.due, lang) })}
              {hw.late && ` · ${t('hw.late')}`}
            </span>
          </>
        )}
      </p>
      {!hw.given && <div className="card warn">{t('hw.notGiven')}</div>}

      {frozen && (
        <div className="card ok-note hw-verdict">
          <div className="big-mark">{hw.mark ?? '—'}</div>
          <div>
            <div>
              {t('hw.points', { p: hw.points, m: hw.max })}
            </div>
            {hw.work.comment && (
              <div>
                <Icon e="💬" /> <b>{t('hw.teacherSays')}</b> {hw.work.comment}
              </div>
            )}
          </div>
        </div>
      )}
      {!frozen && hw.work.comment && (
        <div className="card warn">
          <Icon e="🔁" /> <b>{t('hw.redo')}</b> {hw.work.comment}
        </div>
      )}

      <div className="card">
        <Markdown text={tx(home.text)} />
      </div>

      {home.rubric.length > 0 && (
        <div className="card">
          <b><Icon e="🎯" /> {t('hw.rubric')}</b>
          <ul className="hw-rubric">
            {home.rubric.map((r, i) => (
              <li key={i}>
                {frozen ? (hw.work.ticks[i] ? <Icon e="✅" /> : <Icon e="⬜" />) : '•'} {tx(r.text)} <b>({r.points})</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hw.given &&
        home.tasks.map((id) =>
          lesson.tasks[id] ? (
            <TaskView
              key={id}
              task={lesson.tasks[id]}
              attempt={attempts[id]}
              lang={lang}
              disabled={false}
              onSubmit={(a) => answer(id, a)}
              storageKey={`bilimall:hw:${sid}:${student.id}:${id}`}
            />
          ) : null,
        )}

      {hw.given && home.upload && (
        <div className="card hw-upload">
          <b><Icon e="📎" /> {t('hw.files')}</b>
          {!frozen && <p className="muted">{t('hw.filesHint')}</p>}
          <div className="hw-files">
            {hw.work.files.map((f) => (
              <div key={f.id} className="hw-file">
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.type.startsWith('image/') ? <img src={f.url} alt={f.name} /> : <span className="hw-icon"><Icon e="📄" /></span>}
                  <span>{f.name}</span>
                </a>
                {!frozen && (
                  <button
                    className="tiny"
                    title={t('hw.remove')}
                    aria-label={`${t('hw.remove')} ${f.name}`}
                    onClick={() => api.hwDelete(sid, student.id, f.id).then(reload, () => setError(t('serverDown')))}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
          {!frozen && (
            <label className="hw-add">
              <input ref={fileInput} type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => addFiles(e.target.files)} />
              <span className="button">{busy ? '…' : <><Icon e="📷" /> {t('hw.addFiles')}</>}</span>
            </label>
          )}
        </div>
      )}

      {hw.given && needsSend && !frozen && (
        <div className="card">
          <label>
            <b><Icon e="💬" /> {t('hw.note')}</b>
            <textarea value={note} rows={3} onChange={(e) => setNote(e.target.value)} placeholder={t('hw.notePh')} />
          </label>
          <div className="task-foot">
            {hw.status === 'sent' && <span className="ok-note"><Icon e="📨" /> {t('hw.sentAt', { date: fmtDate(hw.work.submitted_at, lang) })}</span>}
            <span style={{ flex: 1 }} />
            <button className="primary" disabled={busy} onClick={send}>
              {hw.status === 'sent' ? t('hw.sendAgain') : t('hw.send')}
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  )
}
