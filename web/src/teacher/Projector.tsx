/** M5: the projector screen. Opened from the board in its own window (drag it to the projector, F = full
 * screen), or on a single screen duplicated to the projector — then the teacher drives it from the keyboard
 * or a wireless presenter (PageDown / PageUp / «B» are what presenters send).
 * Shows only what students may see: the stage without answers, class-wide numbers without names next to results. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { api, type ControlIn, type ProjectorData, type ProjectorLive } from '../api'
import { setLang } from '../i18n'
import { clockOffset, fmtClock, timerLeft, useServerNow, type Control, type Timer } from '../lesson/control'
import type { L10n, Lang, Lesson } from '../lesson/types'
import { Markdown } from '../student/Markdown'
import type { StudentTask } from '../student/TaskView'
import { sendControl } from './controlApi'
import { GroupsBoard } from './Groups'
import { isGame, isHealth } from '../interactives/catalog'
import { ProjectorGame } from '../interactives/ProjectorGame'
import { HealthRun } from '../interactives/Health'
import { ProjectorInteractive } from '../interactives/ProjectorInteractive'
import { Icon } from '../ui/Icon'

type PLesson = Omit<Lesson, 'tasks'> & { tasks: Record<string, StudentTask> }
const POLL_MS = 2000
const LIGHT: Record<string, string> = { green: '🟢', yellow: '🟡', red: '🔴' }

function readFlag(key: string, def: boolean) {
  try {
    const v = localStorage.getItem(key)
    return v === null ? def : v === '1'
  } catch {
    return def
  }
}
function writeFlag(key: string, v: boolean) {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    /* storage unavailable */
  }
}

export function Projector() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const sid = Number(useParams().sid)
  const [data, setData] = useState<ProjectorData | null>(null)
  const [live, setLive] = useState<ProjectorLive | null>(null)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState('')
  const [contrast, setContrast] = useState(() => readFlag('projector-contrast', true))
  const [bar, setBar] = useState(() => readFlag('projector-bar', true))
  const [pickShown, setPickShown] = useState(false)
  const [note, setNote] = useState('')
  const lastPick = useRef<number | null | undefined>(undefined)

  useEffect(() => {
    document.title = 'BilimAll'
    api.projector(sid).then(setData, () => setError(t('serverDown')))
  }, [sid, t])

  const applyControl = useCallback((c: Control) => {
    setOffset(clockOffset(c))
    setLive((l) => (l ? { ...l, control: c } : l))
  }, [])
  const poll = useCallback(
    () =>
      api.projectorLive(sid).then(
        (l) => {
          setOffset(clockOffset(l.control))
          setLive(l)
          setError('')
        },
        () => setError(t('serverDown')),
      ),
    [sid, t],
  )
  useEffect(() => {
    poll()
    const id = setInterval(poll, POLL_MS)
    return () => clearInterval(id)
  }, [poll])

  // a new random pick: the name big for a few seconds (not the pick that was there before this screen opened)
  const pickN = live?.control.pick?.n ?? null
  const hasLive = !!live
  useEffect(() => {
    if (!hasLive) return
    const prev = lastPick.current
    lastPick.current = pickN
    if (prev === undefined || pickN === null || prev === pickN) return
    setPickShown(true)
    const id = setTimeout(() => setPickShown(false), 8000)
    return () => clearTimeout(id)
  }, [pickN, hasLive])

  // quick key presses go one after another, in the order pressed
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const send = useCallback(
    (body: ControlIn) => {
      queue.current = queue.current.then(async () => {
        const r = await sendControl(sid, body).catch(() => null)
        if (r && r !== 'nobody') applyControl(r)
        setNote(r === 'nobody' ? t('cl.nobody') : r ? '' : t('serverDown'))
      })
    },
    [sid, t, applyControl],
  )

  const lesson = data?.lesson as PLesson | undefined
  const c = live?.control
  const stageCount = lesson?.stages.length ?? 0

  // keys: e.code, so the Russian/Kazakh keyboard layout does not matter
  const healthIds = (lesson?.stages[c?.stage ?? 0]?.items ?? []).filter((id) => isHealth(lesson?.interactives[id]?.template ?? '') || isGame(lesson?.interactives[id]?.template ?? ''))
  const ctl = useRef({ c, stageCount, send, healthIds, lesson })
  ctl.current = { c, stageCount, send, healthIds, lesson }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { c, stageCount, send } = ctl.current
      if (!c || e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement)?.closest?.('input, textarea, select')) return
      const act: Record<string, () => void> = {
        ArrowRight: () => c.stage < stageCount - 1 && send({ move: 1 }),
        PageDown: () => c.stage < stageCount - 1 && send({ move: 1 }),
        ArrowLeft: () => c.stage > 0 && send({ move: -1 }),
        PageUp: () => c.stage > 0 && send({ move: -1 }),
        Space: () => send({ timer: !c.timer ? 'start' : c.timer.ends_at ? 'pause' : 'resume' }),
        KeyB: () => send({ locked: !c.locked }),
        Period: () => send({ locked: !c.locked }),
        KeyR: () => send({ pick: true }),
        Digit1: () => send({ show: 'stage' }),
        Digit2: () => send({ show: 'live' }),
        Digit3: () => send({ show: 'glossary' }),
        KeyF: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
        KeyC: () => setContrast((v) => (writeFlag('projector-contrast', !v), !v)),
        KeyH: () => setBar((v) => (writeFlag('projector-bar', !v), !v)),
        Escape: () => setPickShown(false),
        Enter: () => {
          const g = c.game
          if (g) return send(g.phase === 'question' ? { game_step: 'reveal', q: g.q } : g.phase === 'reveal' ? { game_step: 'next', q: g.q } : { game: '' })
          if (c.run) return send({ run: '' })
          const id = ctl.current.healthIds[0]
          if (id) send(isGame(ctl.current.lesson?.interactives[id]?.template ?? '') ? { game: id } : { run: id })
        },
      }
      const fn = act[e.code]
      if (!fn) return
      e.preventDefault()
      fn()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!data || !live || !lesson || !c) return <div className="projector"><div className="pj-body">{error || '…'}</div></div>
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const stage = lesson.stages[c.stage]
  const running = c.run && lesson.interactives[c.run.id] ? c.run : null
  const game = c.game && lesson.interactives[c.game.id] ? c.game : null

  return (
    <div className={`projector ${contrast ? 'contrast' : ''}`}>
      <header className="pj-head">
        <span className="muted">
          {data.session.class_name} · {tx(data.session.topic)}
        </span>
        <span className="pj-stage">
          {c.stage + 1}/{stageCount} · {stage?.offline ? <><Icon e="✋" />{' '}</> : ''}
          {tx(stage?.title)}
        </span>
        <LessonClock started={data.session.started_at} duration={data.session.duration} offset={offset} />
        <span className="pj-count" title={t('cl.joinedHint')}>
          <Icon e="👥" /> {live.joined}/{live.present}
        </span>
        <BigTimer timer={c.timer} offset={offset} />
      </header>
      {c.locked && <div className="pj-attention-note"><Icon e="👀" /> {t('cl.attentionProj')}</div>}

      <main className="pj-body">
        {game ? (
          <ProjectorGame item={lesson.interactives[game.id]} game={game} stats={live.game} present={live.present} lang={lang} offset={offset} send={send} />
        ) : running ? (
          <HealthRun key={running.at} item={lesson.interactives[running.id]} lang={lang} startedAt={Date.parse(running.at)} offset={offset} big />
        ) : c.show === 'live' ? (
          <LiveView lesson={lesson} live={live} lang={lang} />
        ) : c.show === 'groups' ? (
          <GroupsBoard groups={live.groups} lang={lang} />
        ) : c.show === 'glossary' ? (
          <GlossaryView lesson={lesson} lang={lang} />
        ) : (
          <StageView lesson={lesson} index={c.stage} lang={lang} values={live.interactives ?? {}} onRun={(id) => send(isGame(lesson.interactives[id]?.template ?? '') ? { game: id } : { run: id })} sid={sid} />
        )}
      </main>

      {bar ? (
        <footer className="pj-bar">
          <button disabled={c.stage === 0} onClick={() => send({ move: -1 })} aria-label={t('cl.prev')}>
            <Icon e="◀" />
          </button>
          <button disabled={c.stage >= stageCount - 1} onClick={() => send({ move: 1 })} aria-label={t('cl.next')}>
            <Icon e="▶" />
          </button>
          <span className="lc-sep" />
          {!c.timer && <button onClick={() => send({ timer: 'start' })}><Icon e="⏱" /> {t('cl.timerStart', { m: stage?.minutes || 5 })}</button>}
          {c.timer?.ends_at && <button onClick={() => send({ timer: 'pause' })}><Icon e="⏸" /></button>}
          {c.timer && !c.timer.ends_at && <button onClick={() => send({ timer: 'resume' })}><Icon e="▶" /></button>}
          {c.timer && <button onClick={() => send({ timer: 'add', seconds: 60 })}>+1 {t('cl.min')}</button>}
          {c.timer && <button onClick={() => send({ timer: 'stop' })} aria-label={t('cl.stop')}><Icon e="⏹" /></button>}
          <span className="lc-sep" />
          {running && (
            <button className="primary" onClick={() => send({ run: '' })}>
              ■ {t('ia.stop')}
            </button>
          )}
          <button className={c.locked ? 'primary' : ''} onClick={() => send({ locked: !c.locked })}>
            <Icon e="👀" /> {c.locked ? t('cl.attentionOff') : t('cl.attentionOn')}
          </button>
          <button onClick={() => send({ pick: true })}><Icon e="🎲" /> {t('cl.pick')}</button>
          <div className="seg">
            {(['stage', 'live', 'glossary', 'groups'] as const).map((v) => (
              <button key={v} className={c.show === v ? 'on' : ''} onClick={() => send({ show: v })}>
                {t(`cl.show_${v}`)}
              </button>
            ))}
          </div>
          {note && <span className="error">{note}</span>}
          <span style={{ flex: 1 }} />
          <button onClick={() => setLang(lang === 'ru' ? 'kz' : 'ru')}>{lang === 'ru' ? 'KZ' : 'RU'}</button>
          <button className={contrast ? 'primary' : ''} onClick={() => setContrast((v) => (writeFlag('projector-contrast', !v), !v))} title="C">
            ◐ {t('cl.contrast')}
          </button>
          <button onClick={() => document.documentElement.requestFullscreen().catch(() => {})} title="F">
            <Icon e="⛶" /> {t('cl.fullscreen')}
          </button>
          <button onClick={() => setBar((v) => (writeFlag('projector-bar', !v), !v))} title={t('cl.keys')}>
            ▾ {t('cl.hide')}
          </button>
        </footer>
      ) : (
        <button className="pj-show-bar" onClick={() => setBar((v) => (writeFlag('projector-bar', !v), !v))} aria-label={t('cl.showBar')}>
          ▴
        </button>
      )}

      {pickShown && c.pick && (
        <div className="pj-pick" onClick={() => setPickShown(false)}>
          <div>
            <div className="muted"><Icon e="🎲" /> {t('cl.picked')}</div>
            <b>{c.pick.name}</b>
          </div>
        </div>
      )}
    </div>
  )
}

function beep() {
  try {
    const ctx = new AudioContext()
    for (const at of [0, 0.35, 0.7]) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 880
      g.gain.setValueAtTime(0.25, ctx.currentTime + at)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.3)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + at)
      o.stop(ctx.currentTime + at + 0.3)
    }
    setTimeout(() => ctx.close(), 1500)
  } catch {
    /* no sound: the browser blocked audio before any click on the page */
  }
}

function BigTimer({ timer, offset }: { timer: Timer; offset: number }) {
  const { t } = useTranslation()
  const now = useServerNow(offset, 250)
  const left = timerLeft(timer, now)
  const prev = useRef<number | null>(null)
  useEffect(() => {
    if (left !== null && left <= 0 && prev.current !== null && prev.current > 0 && timer?.ends_at) beep()
    prev.current = left
  }, [left, timer])
  if (left === null) return null
  const cls = left <= 0 ? 'over' : left <= 60 ? 'soon' : ''
  return (
    <span className={`pj-timer ${cls}`} role="timer">
      {left <= 0 ? <><Icon e="⏰" /> {t('cl.timeUp')}</> : fmtClock(Math.ceil(left))}
      {timer && !timer.ends_at && <>{' '}<Icon e="⏸" /></>}
    </span>
  )
}

function LessonClock({ started, duration, offset }: { started: string; duration: number; offset: number }) {
  const { t } = useTranslation()
  const now = useServerNow(offset, 1000)
  const min = (now - Date.parse(started)) / 60000
  if (min < 0 || min > duration * 3) return null // a lesson started long ago and reopened: the clock means nothing
  return (
    <span className={min > duration ? 'error' : 'muted'} title={t('cl.lessonTime')}>
      <Icon e="🕐" /> {Math.floor(min)}/{duration} {t('cl.min')}
    </span>
  )
}

function StageView(props: { lesson: PLesson; index: number; lang: Lang; values: Record<string, unknown[]>; onRun: (id: string) => void; sid: number }) {
  const { lesson, index, lang, values, onRun, sid } = props
  const { t } = useTranslation()
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const st = lesson.stages[index]
  if (!st) return null
  const items = st.items.filter((id) => lesson.tasks[id] || lesson.interactives[id])
  const empty = !st.content && !st.notes && !st.students && !items.length
  return (
    <div className="pj-stage-view">
      <h1>
        {st.offline && <><Icon e="✋" />{' '}</>}
        {tx(st.title)}
        {st.minutes ? <span className="muted pj-min"> · {st.minutes} {t('cl.min')}</span> : null}
      </h1>
      {st.offline && <p className="muted"><Icon e="✋" /> {t('cl.offlineStage')}</p>}
      {st.students && <p className="pj-lead">{tx(st.students)}</p>}
      {st.content && <Markdown text={tx(st.content)} />}
      {st.notes && (
        <div className="pj-notes">
          <Markdown text={tx(st.notes)} />
        </div>
      )}
      {items.map((id) =>
        lesson.tasks[id] ? (
          <PTask key={id} task={lesson.tasks[id]} lang={lang} />
        ) : (
          <ProjectorInteractive key={id} item={lesson.interactives[id]} lesson={lesson} lang={lang} values={values[id] ?? []} onRun={() => onRun(id)} storeKey={`bilimall:cloud:${sid}:${id}`} />
        ),
      )}
      {empty && <p className="muted">{t('cl.noContent')}</p>}
    </div>
  )
}

function PTask({ task, lang }: { task: StudentTask; lang: Lang }) {
  const { t } = useTranslation()
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const letters = 'ABCDEFGHIJ'
  return (
    <section className="pj-task">
      <div className="pj-task-head">
        <span className="pill">
          {task.level === 'star' ? <Icon e="★" /> : task.level}
          {task.graded && task.points ? ` · ${task.points} ${t('p.pts')}` : ''}
        </span>
        {task.tool && <span className="pill"><Icon e="💻" /> {task.tool}</span>}
      </div>
      <Markdown text={tx(task.question)} />
      {task.options && (
        <ol className="pj-options" type="A">
          {task.options.map((o, i) => (
            <li key={i}>
              <b>{letters[i]}.</b> {tx(o.text)}
            </li>
          ))}
        </ol>
      )}
      {task.statements && (
        <ol className="pj-list">
          {task.statements.map((s, i) => (
            <li key={i}>{tx(s.text)}</li>
          ))}
        </ol>
      )}
      {task.left && task.right ? (
        <div className="pj-match">
          <ol>{task.left.map((l, i) => <li key={i}>{tx(l)}</li>)}</ol>
          <ol type="a">{task.right.map((r) => <li key={r.key}>{tx(r.text)}</li>)}</ol>
        </div>
      ) : (
        task.items && <ul className="pj-chips">{task.items.map((it) => <li key={it.key}>{tx(it.text)}</li>)}</ul>
      )}
      {task.groups && <p className="muted">→ {task.groups.map((g) => tx(g.name)).join(' · ')}</p>}
    </section>
  )
}

function LiveView({ lesson, live, lang }: { lesson: PLesson; live: ProjectorLive; lang: Lang }) {
  const { t } = useTranslation()
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const max = Math.max(1, ...live.on_stage)
  const tasks = useMemo(() => Object.values(lesson.tasks).filter((x) => live.tasks[x.id]), [lesson, live.tasks])
  const lights = Object.entries(live.lights)
  return (
    <div className="pj-live">
      <section>
        <div className="pj-big">
          {live.joined}
          <span className="muted">/{live.present}</span>
        </div>
        <div className="muted">{t('cl.joinedHint')}</div>
        {live.not_joined.length > 0 && (
          <p>
            <b>{t('cl.notJoined')}:</b> {live.not_joined.join(', ')}
          </p>
        )}
        <h2>{t('cl.onStage')}</h2>
        {lesson.stages.map((s, i) => (
          <div key={s.id} className="pj-row">
            <span className="pj-label">
              {i + 1}. {tx(s.title)}
            </span>
            <span className="pj-meter">
              <span style={{ width: `${(live.on_stage[i] / max) * 100}%` }} />
            </span>
            <b>{live.on_stage[i] || ''}</b>
          </div>
        ))}
        {lights.length > 0 && (
          <>
            <h2>{t('b.reflection')}</h2>
            <div className="pj-big">
              {lights.map(([k, v]) => (
                <span key={k} style={{ marginRight: '0.6em' }}>
                  <Icon e={LIGHT[k]} /> {v}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
      <section>
        <h2>{t('cl.tasksDone')}</h2>
        {tasks.map((task) => {
          const s = live.tasks[task.id]
          const pct = s.avg_pct
          return (
            <div key={task.id} className="pj-row">
              <span className="pj-label" title={tx(task.question)}>
                <b>{task.id}</b> {tx(task.question).replace(/[#*`_>]/g, '').slice(0, 60)}
              </span>
              <span className="pj-meter">
                <span style={{ width: `${(s.done / Math.max(1, live.present)) * 100}%` }} />
              </span>
              <b>
                {s.done}/{live.present}
              </b>
              <span className={`pj-pct ${pct === null ? '' : pct >= 0.8 ? 'hi' : pct >= 0.5 ? 'mid' : 'lo'}`}>
                {pct === null ? '' : `${Math.round(pct * 100)}%`}
              </span>
            </div>
          )
        })}
        <p className="muted">{t('cl.pctHint')}</p>
      </section>
    </div>
  )
}

function GlossaryView({ lesson, lang }: { lesson: PLesson; lang: Lang }) {
  const { t } = useTranslation()
  const other: Lang = lang === 'ru' ? 'kz' : 'ru'
  return (
    <div>
      <h1><Icon e="📖" /> {t('p.glossary')}</h1>
      <table className="pj-gloss">
        <tbody>
          {lesson.glossary.map((g, i) => (
            <tr key={i}>
              <td>
                <b>{g.term[lang]}</b>
                <div className="muted">
                  {g.term[other]}
                  {g.term.en ? ` · ${g.term.en}` : ''}
                </div>
              </td>
              <td>{g.def[lang]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
