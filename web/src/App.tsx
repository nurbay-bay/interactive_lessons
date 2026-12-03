import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { ageMode, api, type ClassItem, type SessionItem, type StudentItem, type TodoOut } from './api'
import { Bilgek } from './Bilgek'
import { setLang } from './i18n'
import { Player } from './student/Player'
import { HomeworkPage } from './student/HomeworkPage'
import { fmtDate, STATUS_ICON } from './student/homework'
import { PackLogin, PackPlay } from './student/PackPages'
import { ResultsReceivePage } from './teacher/ResultsReceive'
import { PrintView } from './print/PrintView'
import { readStudent } from './student/session'
import { CourseGradeView, CourseOverview } from './teacher/CourseMap'
import { KspProfiles } from './teacher/KspProfiles'
import { LessonImport } from './teacher/LessonImport'
import { LessonPreview } from './teacher/LessonPreview'
import { SessionBoard } from './teacher/SessionBoard'
import { Projector } from './teacher/Projector'
import { Achievements } from './student/Achievements'
import { MobileMarks } from './teacher/MobileMarks'
import { Reports } from './teacher/Reports'
import { TeacherHome } from './teacher/TeacherHome'
import { ArrowLeft } from 'lucide-react'
import { Icon } from './ui/Icon'

type Theme = 'auto' | 'light' | 'dark' | 'projector'

/** Куда ведёт «Назад» с каждой страницы (null — это верхний уровень). */
// eslint-disable-next-line react-refresh/only-export-components
export function parentOf(path: string): string | null {
  const p = path.replace(/\/+$/, '') || '/'
  if (p === '/') return null
  const m = (re: RegExp) => p.match(re)
  let r: RegExpMatchArray | null
  if ((r = m(/^\/teacher\/session\/([^/]+)\/(print|projector)$/))) return '/teacher/session/' + r[1]
  if ((r = m(/^\/teacher\/lessons\/([^/]+)\/preview$/))) return '/teacher/lessons/' + r[1]
  if (p === '/teacher/preview') return '/teacher/import'
  if (/^\/teacher\/course\/[^/]+$/.test(p)) return '/teacher/course'
  if (p === '/teacher') return '/'
  if (p.startsWith('/teacher')) return '/teacher'
  if (p === '/pack/play') return '/pack'
  if (p === '/play/' || p.startsWith('/play/') || p.startsWith('/hw/')) return '/student'
  if (p === '/m' || p.startsWith('/m/')) return null
  return '/'
}

function TopBar() {
  const { t, i18n } = useTranslation()
  const loc = useLocation()
  const parent = parentOf(loc.pathname)
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem('theme') as Theme) || 'auto'
    } catch {
      return 'auto'
    }
  })
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'auto') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('theme', theme)
    } catch {
      /* ignore */
    }
  }, [theme])
  const cycle: Theme[] = ['auto', 'light', 'dark', 'projector']
  const icon = { auto: '🌓', light: '☀️', dark: '🌙', projector: '📽️' }[theme]
  return (
    <header className="topbar">
      {parent && (
        <Link to={parent} className="topback" aria-label={t('back')}>
          <button type="button"><ArrowLeft size="1.1em" className="ico" /> <span className="topback-text">{t('back')}</span></button>
        </Link>
      )}
      <Link to="/" className="logo" style={{ textDecoration: 'none' }}>
        Bilim<span>All</span>
      </Link>
      <div className="spacer" />
      <div className="seg" role="group" aria-label="language">
        {(['ru', 'kz'] as const).map((l) => (
          <button key={l} className={i18n.language === l ? 'on' : ''} onClick={() => setLang(l)}>
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      <button title={t('theme')} onClick={() => setTheme(cycle[(cycle.indexOf(theme) + 1) % cycle.length])}>
        <Icon e={icon} />
      </button>
    </header>
  )
}

function Home() {
  const { t } = useTranslation()
  return (
    <div className="page">
      <div className="bilgek" style={{ marginBottom: 24 }}>
        <Bilgek size={96} />
        <div>
          <h1 style={{ margin: 0 }}>{t('appName')}</h1>
          <p style={{ margin: 0, color: 'var(--muted)' }}>{t('tagline')}</p>
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Link to="/login">
          <button className="primary big-choice" style={{ width: '100%' }}><Icon e="🎒" /> {t('iAmStudent')}</button>
        </Link>
        <Link to="/teacher">
          <button className="big-choice" style={{ width: '100%' }}><Icon e="🧑‍🏫" /> {t('iAmTeacher')}</button>
        </Link>
      </div>
    </div>
  )
}

function StudentLogin() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [classes, setClasses] = useState<ClassItem[] | null>(null)
  const [cls, setCls] = useState<ClassItem | null>(null)
  const [students, setStudents] = useState<StudentItem[]>([])
  const [who, setWho] = useState<StudentItem | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api.classes().then(setClasses).catch(() => setError(t('serverDown')))
  }, [t])
  useEffect(() => {
    if (cls) {
      document.documentElement.setAttribute('data-age', ageMode(cls.grade))
      api.students(cls.id).then(setStudents)
    }
  }, [cls])

  async function doLogin(s: StudentItem, p?: string) {
    try {
      const session = await api.login(s.id, p)
      sessionStorage.setItem('student', JSON.stringify(session))
      // came from a printed QR code (a lesson stage): go back there
      const next = new URLSearchParams(window.location.search).get('next')
      nav(next && /^\/(play|hw)\//.test(next) ? next : '/student')
    } catch (e) {
      setError((e as { status?: number }).status === 401 ? t('wrongPin') : t('serverDown'))
    }
  }

  return (
    <div className="page">
      {error && <p className="error">{error}</p>}
      {!cls && (
        <>
          <h2>{t('chooseClass')}</h2>
          <div className="grid">
            {classes?.map((c) => (
              <button key={c.id} className="big-choice" onClick={() => setCls(c)}>
                {c.name}
              </button>
            ))}
          </div>
        </>
      )}
      {cls && !who && (
        <>
          <button onClick={() => setCls(null)}><ArrowLeft size="1em" className="ico" /> {t('back')}</button>
          <h2>
            {cls.name} · {t('chooseName')}
          </h2>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {students.map((s) => (
              <button key={s.id} onClick={() => (s.has_pin ? setWho(s) : doLogin(s))}>
                {s.full_name} {s.has_pin ? <Icon e="🔒" /> : ''}
              </button>
            ))}
          </div>
        </>
      )}
      {cls && who && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            doLogin(who, pin)
          }}
          style={{ display: 'grid', gap: 12, maxWidth: 320 }}
        >
          <button type="button" onClick={() => { setWho(null); setPin(''); setError('') }}><ArrowLeft size="1em" className="ico" /> {t('back')}</button>
          <h2 style={{ margin: 0 }}>{who.full_name}</h2>
          <label>{t('enterPin')}</label>
          <input inputMode="numeric" maxLength={4} autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
          <button className="primary" type="submit">{t('login')}</button>
        </form>
      )}
    </div>
  )
}

function StudentHome() {
  const { t, i18n } = useTranslation()
  const nav = useNavigate()
  const s = readStudent()
  const [sessions, setSessions] = useState<SessionItem[] | null>(null)
  const [todo, setTodo] = useState<TodoOut | null>(null)
  const lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const sid = s?.id
  const classId = s?.class_id
  const grade = s?.grade
  useEffect(() => {
    if (!sid) return
    document.documentElement.setAttribute('data-age', ageMode(grade!))
    const load = () => {
      api.sessions(classId).then(setSessions).catch(() => setSessions([]))
      api.todo(sid).then(setTodo).catch(() => {})
    }
    load()
    const timer = setInterval(load, 10000) // the teacher may start a lesson any moment
    return () => clearInterval(timer)
  }, [sid, classId, grade])
  if (!s || !s.class_id) return <Navigate to="/login" />
  return (
    <div className="page">
      <div className="card bilgek">
        <Bilgek size={s.grade <= 6 ? 96 : 48} />
        <div>
          <h2 style={{ margin: 0 }}>{t('hello', { name: s.full_name.split(' ')[1] ?? s.full_name })}</h2>
          <p style={{ margin: 0 }}>
            {s.class_name} · <Icon e="⭐" /> {s.xp} XP
          </p>
          <p style={{ margin: '8px 0 0', color: 'var(--muted)' }}>{sessions?.length ? t('p.pickLesson') : t('bilgekHello')}</p>
        </div>
      </div>
      <Achievements studentId={s.id} />
      <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
        {sessions?.map((x) => (
          <Link key={x.id} to={`/play/${x.id}`}>
            <button className="primary big-choice" style={{ width: '100%', textAlign: 'left' }}>
              <Icon e="▶" /> {x.topic?.[lang]}
            </button>
          </Link>
        ))}
      </div>
      {todo && todo.catchup.length > 0 && (
        <section className="todo">
          <h3><Icon e="🔁" /> {t('hw.catchupTitle')}</h3>
          <p className="muted">{t('hw.catchupHint')}</p>
          {todo.catchup.map((c) => (
            <Link key={c.sid} to={`/play/${c.sid}`} className="todo-item">
              <span>{c.done >= c.total ? <Icon e="✅" /> : <Icon e="🔁" />}</span>
              <span style={{ flex: 1 }}>
                <b>{c.topic?.[lang]}</b>
                <span className="muted"> · {fmtDate(c.date, lang)}</span>
              </span>
              <span className="muted">{t('hw.doneOf', { n: c.done, m: c.total })}</span>
            </Link>
          ))}
        </section>
      )}
      {todo && todo.homework.length > 0 && (
        <section className="todo">
          <h3><Icon e="🏠" /> {t('hw.listTitle')}</h3>
          {todo.homework.map((h) => (
            <Link key={h.sid} to={`/hw/${h.sid}`} className={`todo-item hw-${h.status}`}>
              <span><Icon e={STATUS_ICON[h.status]} /></span>
              <span style={{ flex: 1 }}>
                <b>{h.title?.[lang]}</b>
                <span className="muted"> · {h.topic?.[lang]}</span>
              </span>
              {h.status === 'checked' || h.status === 'done' ? (
                <b title={t('hw.markTitle')}>{h.mark ?? '✓'}</b>
              ) : (
                <span className={h.late ? 'late' : 'muted'}>
                  {h.due ? t('hw.due', { date: fmtDate(h.due, lang) }) : t(`hw.status.${h.status}`)}
                </span>
              )}
            </Link>
          ))}
        </section>
      )}
      <p>
        <button onClick={() => { sessionStorage.removeItem('student'); nav('/') }}>{t('logout')}</button>
      </p>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <TopBar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<StudentLogin />} />
        <Route path="/student" element={<StudentHome />} />
        <Route path="/play/:sid" element={<Player />} />
        <Route path="/hw/:sid" element={<HomeworkPage />} />
        <Route path="/pack" element={<PackLogin />} />
        <Route path="/pack/play" element={<PackPlay />} />
        <Route path="/r" element={<ResultsReceivePage />} />
        <Route path="/teacher" element={<TeacherHome />} />
        <Route path="/teacher/import" element={<LessonImport />} />
        <Route path="/teacher/lessons/:id" element={<LessonImport />} />
        <Route path="/teacher/lessons/:id/preview" element={<LessonPreview />} />
        <Route path="/teacher/preview" element={<LessonPreview />} />
        <Route path="/teacher/session/:sid" element={<SessionBoard />} />
        <Route path="/teacher/session/:sid/print" element={<PrintView />} />
        <Route path="/teacher/session/:sid/projector" element={<Projector />} />
        <Route path="/teacher/lessons/:id/print" element={<PrintView />} />
        <Route path="/teacher/reports" element={<Reports />} />
        <Route path="/m/:sid" element={<MobileMarks />} />
        <Route path="/teacher/ksp" element={<KspProfiles />} />
        <Route path="/teacher/course" element={<CourseOverview />} />
        <Route path="/teacher/course/:grade" element={<CourseGradeView />} />
      </Routes>
    </BrowserRouter>
  )
}
