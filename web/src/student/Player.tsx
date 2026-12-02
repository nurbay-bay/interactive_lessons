import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ageMode, api, type AttemptOut, type ResultOut, type StudentSession } from '../api'
import {
  deobfuscate,
  isOfflineError,
  offlineRefusal,
  offlineResult,
  queueItem,
  readQueue,
  readSnapshot,
  writeQueue,
  writeSnapshot,
  type KeyBox,
  type OfflineKey,
  type QueueItem,
  type TaskLike,
} from '../lesson/offline'
import { checkOffline } from './offlineCheck'
import { clockOffset, stageOpen, type Control } from '../lesson/control'
import { AttentionOverlay, TimerPill } from './ClassControl'
import { MyGroupBar } from '../teacher/Groups'
import { InteractiveView } from '../interactives/InteractiveView'
import { HealthOverlay } from '../interactives/Health'
import { GameOverlay, type GameApi } from '../interactives/Games'
import { ResultsExport } from './ResultsExport'
import { makeResultFile } from './resultFile'
import { readStudent } from './session'
import { Bilgek } from '../Bilgek'
import type { L10n, Lang, Lesson } from '../lesson/types'
import { Markdown } from './Markdown'
import { TaskView, type StudentTask } from './TaskView'
import { Icon } from '../ui/Icon'

type StudentLesson = Omit<Lesson, 'tasks'> & { tasks: Record<string, StudentTask> }
const PREVIEW_STUDENT = { id: 0, name: '', grade: 0, class_id: 0, class_name: '' } as unknown as StudentSession
type Panel = 'glossary' | 'notes' | 'criteria' | null

/** Lesson from a ZIP (flash drive / home): no server at all, answers go back as a file or QR. */
export type PackSource = { sid: number; lesson: unknown; key: KeyBox; signKey: string; qrBase: string }

/**
 * The lesson player. `preview`: the teacher sees the lesson exactly as a student does
 * (same answer-free view, same server checks), but nothing is stored anywhere.
 * `pack`: the lesson runs from a ZIP without any server (M4).
 */
export function Player({ preview, pack }: { preview?: { data: Lesson; key: string }; pack?: PackSource } = {}) {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const tx = (v?: L10n) => v?.[lang] ?? ''
  const nav = useNavigate()
  const params = useParams()
  const sid = pack ? pack.sid : Number(params.sid)
  const student = preview ? PREVIEW_STUDENT : readStudent()
  const [lesson, setLesson] = useState<StudentLesson | null>(null)
  const [attempts, setAttempts] = useState<Record<string, AttemptOut>>({})
  const [closed, setClosed] = useState(false)
  // «Догони урок»: the student missed the lesson and does it alone after it was closed
  const [catchup, setCatchup] = useState(false)
  const [hwGiven, setHwGiven] = useState(false)
  // ?stage=N: a printed QR code opens this stage (print/PrintView.tsx)
  const [stage, setStage] = useState(() => Math.max(0, Number(new URLSearchParams(window.location.search).get('stage')) || 0))
  const [panel, setPanel] = useState<Panel>(null)
  const [result, setResult] = useState<ResultOut | null>(null)
  const [error, setError] = useState('')
  // offline mode (M4): checking key, unsent answers, "server unreachable" flag
  const studentId = preview ? undefined : student?.id
  const [keyBox, setKeyBox] = useState<KeyBox | null>(null)
  const offlineKey = useMemo(() => {
    try {
      return keyBox ? deobfuscate<OfflineKey>(keyBox) : null
    } catch {
      return null
    }
  }, [keyBox])
  const [queue, setQueueState] = useState<QueueItem[]>(() => (studentId ? readQueue(sid, studentId) : []))
  const [netDown, setNetDown] = useState(false)
  const [synced, setSynced] = useState(false)
  const [signKey, setSignKey] = useState(pack?.signKey ?? '')
  const syncing = useRef(false)
  const setQueue = (fn: (q: QueueItem[]) => QueueItem[]) =>
    setQueueState((q) => {
      const next = fn(q)
      if (studentId) writeQueue(sid, studentId, next)
      return next
    })

  useEffect(() => {
    if (!student) return
    document.documentElement.setAttribute('data-age', ageMode(preview ? preview.data.meta.grade : student.grade))
    if (pack) {
      setLesson(pack.lesson as StudentLesson)
      setAttempts(readSnapshot(sid, student.id)?.attempts ?? {})
      setKeyBox(pack.key)
      return
    }
    if (preview) {
      api.previewPlay(preview.data).then((d) => setLesson(d.lesson as StudentLesson)).catch(() => setError(t('serverDown')))
      return
    }
    api
      .play(sid, student.id)
      .then((d) => {
        // answers given offline and not yet sent stay as checked on this computer
        const local = readSnapshot(sid, student.id)?.attempts ?? {}
        const queued = new Set(readQueue(sid, student.id).map((x) => x.task_id))
        const keep = Object.fromEntries(Object.entries(local).filter(([id]) => queued.has(id)))
        setLesson(d.lesson as StudentLesson)
        setStage((s) => Math.min(s, (d.lesson as StudentLesson).stages.length - 1))
        setAttempts({ ...d.attempts, ...keep })
        setClosed(d.closed)
        setCatchup(!!d.catchup)
        setHwGiven(!!d.homework?.given)
        setKeyBox(d.offline_key ?? null)
        setSignKey(d.sign_key ?? '')
      })
      .catch((e) => {
        const snap = isOfflineError(e) ? readSnapshot(sid, student.id) : null
        if (!snap) return setError(t('serverDown'))
        setLesson(snap.lesson as StudentLesson)
        setAttempts(snap.attempts)
        setClosed(snap.closed)
        setKeyBox(snap.key)
        setSignKey(snap.sign ?? '')
        setNetDown(true)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid])

  // snapshot: the lesson keeps working after a reload even if the teacher's server is down
  useEffect(() => {
    if (studentId && lesson) writeSnapshot(sid, studentId, { lesson, key: keyBox, attempts, closed, sign: signKey })
  }, [sid, studentId, lesson, keyBox, attempts, closed, signKey])

  // heartbeat: the teacher's board shows who is online and on which stage
  useEffect(() => {
    if (!studentId || !lesson || pack) return
    const ping = () =>
      api.progress(sid, studentId, stage).then(
        () => setNetDown(false),
        (e) => isOfflineError(e) && setNetDown(true),
      )
    ping()
    const timer = setInterval(ping, 20000)
    return () => clearInterval(timer)
  }, [sid, studentId, stage, lesson, pack])

  // send answers given offline as soon as the server answers again
  const flush = useCallback(async () => {
    if (!studentId || syncing.current) return
    const items = readQueue(sid, studentId)
    if (!items.length) return
    syncing.current = true
    try {
      const r = await api.sync(sid, studentId, items, stage)
      setQueue((q) => q.slice(items.length))
      setAttempts((prev) => {
        const still = new Set(readQueue(sid, studentId).map((x) => x.task_id))
        const keep = Object.fromEntries(Object.entries(prev).filter(([id]) => still.has(id)))
        return { ...prev, ...r.attempts, ...keep }
      })
      setClosed(r.closed)
      setNetDown(false)
      setSynced(true)
    } catch (e) {
      if (isOfflineError(e)) setNetDown(true)
    } finally {
      syncing.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, studentId, stage])
  useEffect(() => {
    if (!queue.length || pack) return
    const timer = setInterval(flush, 10000)
    window.addEventListener('online', flush)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', flush)
    }
  }, [queue.length, flush, pack])

  // M5: the teacher may lead the lesson — open stages one by one, cover screens, run a timer
  const [control, setControl] = useState<Control | null>(null)
  const [offset, setOffset] = useState(0)
  const ready = !!lesson
  const gameOn = !!control?.game
  const followTeacher = !preview && !pack && !!studentId && !catchup
  useEffect(() => {
    if (!followTeacher || !ready) return
    let stop = false
    const poll = () =>
      api.live(sid, studentId).then(
        (c) => {
          if (stop) return
          setOffset(clockOffset(c))
          setControl(c)
          if (c.closed) setClosed(true)
        },
        // no connection: never leave the student stuck behind a lock
        () => !stop && setControl(null),
      )
    poll()
    const timer = setInterval(poll, gameOn ? 1500 : 3000) // a class game needs quicker news
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [followTeacher, ready, sid, studentId, gameOn])
  const ledStage = control?.mode === 'teacher_led' ? control.stage : null
  useEffect(() => {
    if (ledStage === null || !ready) return
    setStage(ledStage) // the teacher opened a stage (or took over the lesson): everyone goes there
    window.scrollTo({ top: 0 })
  }, [ledStage, ready])

  // games: answers are checked by the server (preview: nothing stored; ZIP / no connection: no games)
  const gameApi: GameApi | undefined = pack || netDown
    ? undefined
    : preview
      ? { solo: (id, q, a) => api.previewGame(preview.data, id, q, a) }
      : studentId
        ? {
            solo: (id, q, a) => api.game(sid, studentId, id, q, a, true),
            saveBest: (id, score) => api.game(sid, studentId, id, -1, { score }, true),
            live: catchup ? undefined : (id, q, a) => api.game(sid, studentId, id, q, a),
          }
        : undefined

  const showResult = useCallback(() => {
    if (!student || !lesson) return
    const local = () => setResult(offlineResult(lesson.descriptors, lesson.tasks as unknown as Record<string, TaskLike>, attempts, lesson.homework?.tasks))
    if (preview) api.previewResult(preview.data, attempts).then(setResult)
    else if (pack || queue.length) local()
    else api.result(sid, student.id).then(setResult, local)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, attempts, lesson, queue.length])

  if (!student) return <Navigate to={pack ? '/pack' : `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`} />
  if (error) return <div className="page error">{error}</div>
  if (!lesson) return <div className="page">…</div>

  const stages = lesson.stages
  const locked = closed && !catchup // the lesson is over (a missed lesson stays open for «Догони урок»)
  const onResult = stage === stages.length
  const cur = stages[stage]
  const stageDone = (i: number) =>
    stages[i].items.filter((id) => lesson.tasks[id]).every((id) => attempts[id]) && stages[i].items.some((id) => lesson.tasks[id])

  async function teacherCheck(taskId: string, ticks: boolean[], pin: string) {
    await api.review(sid, student!.id, taskId, ticks, pin)
    const d = await api.play(sid, student!.id)
    setAttempts(d.attempts)
  }

  async function submit(taskId: string, answer: unknown) {
    // while older answers wait to be sent, new ones queue behind them (the server applies them in order)
    if (pack || (!preview && queue.length)) return submitOffline(taskId, answer)
    try {
      const prev = attempts[taskId]
      const a = preview
        ? await api.previewAnswer(preview.data, taskId, answer, prev?.points ?? 0, prev?.tries ?? 0)
        : await api.answer(sid, student!.id, taskId, answer)
      setAttempts((prev) => ({ ...prev, [taskId]: a }))
    } catch (e) {
      if (!preview && isOfflineError(e)) return submitOffline(taskId, answer)
      setError((e as { status?: number }).status === 409 ? t('p.closedOrDone') : t('serverDown'))
    }
  }

  /** No connection: check on this computer with the key, remember the answer, send it later. */
  async function submitOffline(taskId: string, answer: unknown) {
    const task = lesson!.tasks[taskId] as unknown as TaskLike
    const prev = attempts[taskId]
    if (offlineRefusal(task, prev)) return setError(t('p.closedOrDone'))
    try {
      const a = await checkOffline(task, offlineKey?.[taskId], answer, prev)
      setAttempts((p) => ({ ...p, [taskId]: a }))
      setQueue((q) => [...q, queueItem('answer', taskId, answer)])
      if (!pack) setNetDown(true)
      setSynced(false)
    } catch {
      setError(t('serverDown'))
    }
  }
  const go = (i: number) => {
    setStage(i)
    if (i === stages.length) showResult()
    window.scrollTo({ top: 0 })
  }

  const storageKey = (id: string) => (preview ? `bilimall:preview:${preview.key}:${id}` : `bilimall:${sid}:${student.id}:${id}`)
  function resetPreview() {
    if (!preview) return
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith(`bilimall:preview:${preview.key}:`)) localStorage.removeItem(k)
    } catch {
      /* storage unavailable */
    }
    window.location.reload()
  }
  const saveInteractive = (id: string, v: unknown) => {
    if (preview) return Promise.resolve({ ok: true })
    const later = () => {
      setQueue((q) => [...q, queueItem('interactive', id, v)])
      if (!pack) setNetDown(true)
      return { ok: true }
    }
    if (pack || queue.length) return Promise.resolve(later())
    return api.interactive(sid, student.id, id, v).catch((e) => {
      if (isOfflineError(e)) return later()
      throw e
    })
  }

  return (
    <>
    {preview && (
      <div className="preview-bar">
        <span><Icon e="👁" /> {t('pv.banner')}</span>
        <span style={{ flex: 1 }} />
        <button onClick={resetPreview}>↺ {t('pv.reset')}</button>
        <button onClick={() => nav(-1)}>✕ {t('pv.close')}</button>
      </div>
    )}
    <div className="player">
      <aside className="stages">
        <div className="lesson-title">{tx(lesson.meta.topic)}</div>
        {stages.map((s, i) => (
          <button
            key={s.id}
            className={`stage-btn ${i === stage ? 'cur' : ''}`}
            onClick={() => go(i)}
            disabled={!stageOpen(control, i, stages.length)}
            title={stageOpen(control, i, stages.length) ? undefined : t('cl.lockedStage')}
          >
            <span className="num">{!stageOpen(control, i, stages.length) ? <Icon e="🔒" /> : stageDone(i) ? <Icon e="✅" /> : i + 1}</span>
            <span>{tx(s.title)}</span>
          </button>
        ))}
        <button
          className={`stage-btn ${onResult ? 'cur' : ''}`}
          onClick={() => go(stages.length)}
          disabled={!stageOpen(control, stages.length, stages.length)}
        >
          <span className="num"><Icon e="🏁" /></span>
          <span>{t('p.results')}</span>
        </button>
      </aside>

      <main className="stage-main">
        {catchup ? <div className="card catchup-note"><Icon e="🔁" /> {t('hw.catchupBanner')}</div> : closed && <div className="card warn">{t('p.closed')}</div>}
        {control && (control.mode === 'teacher_led' || control.timer) && (
          <div className="led-bar">
            {control.mode === 'teacher_led' && <span className="muted"><Icon e="🧑‍🏫" /> {t('cl.led')}</span>}
            <span style={{ flex: 1 }} />
            <TimerPill timer={control.timer} offset={offset} />
          </div>
        )}
        {control?.group && !!studentId && <MyGroupBar group={control.group} lang={lang} sid={sid} studentId={studentId} />}
        {pack && <div className="card ok-note" role="status"><Icon e="🎒" /> {t('p.packBanner')}</div>}
        {!preview && !pack && (netDown || queue.length > 0) && (
          <div className="card warn" role="status">
            <Icon e="📴" /> {t('p.offlineBanner')}
            {queue.length > 0 && <b> {t('p.offlineQueued', { n: queue.length })}</b>}
            {queue.length > 0 && signKey && <div className="muted">{t('p.offlineHandIn')}</div>}
          </div>
        )}
        {(pack ? onResult : !preview && queue.length > 0 && signKey) && (
          <ResultsExport
            make={() => makeResultFile(sid, student.id, queue, signKey, stage)}
            fileName={`BilimAll ${student.full_name} ${sid}.json`}
            qrBase={pack ? pack.qrBase : window.location.origin}
            count={queue.length}
          />
        )}
        {!preview && synced && !netDown && queue.length === 0 && <div className="card ok-note" role="status"><Icon e="✅" /> {t('p.synced')}</div>}
        {!onResult && cur && (
          <>
            <h2 style={{ marginTop: 0 }}>
              {cur.offline && <><Icon e="✋" />{' '}</>}
              {tx(cur.title)}
            </h2>
            {cur.students && <p className="muted">{tx(cur.students)}</p>}
            {cur.content && (
              <div className="card">
                <Markdown text={tx(cur.content)} />
              </div>
            )}
            {cur.notes && (
              <div className="card notes">
                <Markdown text={tx(cur.notes)} />
              </div>
            )}
            {cur.items.map((id) =>
              lesson.tasks[id] ? (
                <TaskView
                  key={id}
                  task={lesson.tasks[id]}
                  attempt={attempts[id]}
                  lang={lang}
                  disabled={locked}
                  onSubmit={(a) => submit(id, a)}
                  onTeacherCheck={preview || pack ? undefined : (ticks, pin) => teacherCheck(id, ticks, pin)}
                  storageKey={storageKey(id)}
                />
              ) : lesson.interactives[id] ? (
                <InteractiveView key={id} item={lesson.interactives[id]} lesson={lesson} lang={lang} onSave={(v) => saveInteractive(id, v)} saved={attempts[id]?.answer} gameApi={gameApi} />
              ) : null,
            )}
            {stage === stages.length - 1 && lesson.differentiation && lesson.differentiation.star.length > 0 && (
              <StarBlock lesson={lesson} attempts={attempts} lang={lang} closed={locked} submit={submit} storageKey={storageKey} />
            )}
          </>
        )}
        {onResult && (
          <ResultView result={result} lesson={lesson} lang={lang} offline={!!pack || (!preview && queue.length > 0)} hwLink={hwGiven && !preview && !pack ? `/hw/${sid}` : undefined} />
        )}

        <div className="stage-nav">
          <button disabled={stage === 0} onClick={() => go(stage - 1)}>
            <Icon e="◀" /> {t('back')}
          </button>
          <span style={{ flex: 1 }} />
          {!onResult && !stageOpen(control, stage + 1, stages.length) && <span className="muted"><Icon e="🔒" /> {t('cl.waitTeacher')}</span>}
          {!onResult && (
            <button className="primary" disabled={!stageOpen(control, stage + 1, stages.length)} onClick={() => go(stage + 1)}>
              {stage === stages.length - 1 ? t('p.results') : t('p.next')} <Icon e="▶" />
            </button>
          )}
          {onResult && <button onClick={() => (preview ? nav(-1) : nav(pack ? '/pack' : '/student'))}>{preview ? t('pv.close') : t('p.toLessons')}</button>}
        </div>
      </main>

      <aside className={`side ${panel ? 'open' : ''}`}>
        <div className="side-tabs">
          {(['glossary', 'notes', 'criteria'] as const).map((p) => (
            <button key={p} className={panel === p ? 'on' : ''} onClick={() => setPanel(panel === p ? null : p)} title={t(`p.${p}`)}>
              {{ glossary: <Icon e="📖" />, notes: <Icon e="✍️" />, criteria: <Icon e="🎯" /> }[p]}
              <span className="side-label"> {t(`p.${p}`)}</span>
            </button>
          ))}
        </div>
        {panel === 'glossary' && (
          <div className="side-body">
            {lesson.glossary.map((g, i) => (
              <div key={i} className="gloss">
                <b>{tx(g.term)}</b>
                <span className="muted">
                  {' '}
                  · {lang === 'ru' ? g.term.kz : g.term.ru}
                  {g.term.en ? ` · ${g.term.en}` : ''}
                </span>
                <div>{tx(g.def)}</div>
              </div>
            ))}
          </div>
        )}
        {panel === 'notes' && (
          <div className="side-body">
            {stages.filter((s) => s.notes).map((s) => (
              <div key={s.id}>
                <Markdown text={tx(s.notes)} />
              </div>
            ))}
            <button onClick={() => window.print()}><Icon e="🖨️" /> {t('p.print')}</button>
          </div>
        )}
        {panel === 'criteria' && (
          <div className="side-body">
            {lesson.descriptors.map((d) => (
              <div key={d.id} className="gloss">
                <b>{d.points} {t('p.pts')}</b> — {tx(d.text)}
              </div>
            ))}
          </div>
        )}
      </aside>
    </div>
    {control?.game && lesson.interactives[control.game.id] && gameApi?.live ? (
      <GameOverlay item={lesson.interactives[control.game.id]} game={control.game} me={control.me} lang={lang} offset={offset} api={gameApi} />
    ) : control?.run && lesson.interactives[control.run.id] ? (
      <HealthOverlay key={control.run.at} item={lesson.interactives[control.run.id]} lang={lang} at={control.run.at} offset={offset} />
    ) : (
      control?.locked && !closed && <AttentionOverlay />
    )}
    </>
  )
}

function StarBlock(props: {
  lesson: StudentLesson
  attempts: Record<string, AttemptOut>
  lang: Lang
  closed: boolean
  submit: (id: string, a: unknown) => Promise<void>
  storageKey: (id: string) => string
}) {
  const { t } = useTranslation()
  const { lesson, attempts, lang, closed, submit, storageKey } = props
  return (
    <details className="card star-block">
      <summary><Icon e="★" /> {t('p.starTasks')}</summary>
      {lesson.differentiation!.star.map((id) =>
        lesson.tasks[id] ? (
          <TaskView key={id} task={lesson.tasks[id]} attempt={attempts[id]} lang={lang} disabled={closed} onSubmit={(a) => submit(id, a)} storageKey={storageKey(id)} />
        ) : null,
      )}
    </details>
  )
}

function ResultView(props: { result: ResultOut | null; lesson: StudentLesson; lang: Lang; offline?: boolean; hwLink?: string }) {
  const { result, lesson, lang, offline, hwLink } = props
  const { t } = useTranslation()
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  if (!result) return <div className="card">…</div>
  const levelIcon = { high: '🟢', mid: '🟡', low: '🔴' }
  return (
    <>
      <div className="card result-head">
        <Bilgek size={72} />
        <div>
          <div className="big-mark">{result.mark}</div>
          <div>
            {result.points} / {result.max} {t('p.pts')}
            {result.star_points > 0 && <> · <Icon e="★" /> +{result.star_points}</>}
          </div>
          {offline ? <div className="muted"><Icon e="📴" /> {t('p.offlineResult')}</div> : result.preliminary && <div className="muted"><Icon e="⏳" /> {t('p.preliminary')}</div>}
        </div>
      </div>
      {result.descriptors.map((d) => (
        <div key={d.id} className="card">
          <div style={{ display: 'flex', gap: 8 }}>
            <span><Icon e={levelIcon[d.level]} /></span>
            <span style={{ flex: 1 }}>{tx(d.text)}</span>
            <b>
              {d.points}/{d.max}
            </b>
          </div>
          {d.recommendation && <div className="hint-box"><Icon e="💡" /> {tx(d.recommendation)}</div>}
        </div>
      ))}
      {lesson.homework && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}><Icon e="🏠" /> {tx(lesson.homework.title)}</h3>
          <Markdown text={tx(lesson.homework.text)} />
          {hwLink && (
            <Link to={hwLink}>
              <button className="primary"><Icon e="🏠" /> {t('hw.open')}</button>
            </Link>
          )}
        </div>
      )}
    </>
  )
}
