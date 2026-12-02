import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import { api, type Board, type BoardStudent, type BoardTask, type Report } from '../api'
import type { Lang } from '../lesson/types'
import { CopyButton } from './CopyButton'
import { GroupsPanel } from './Groups'
import { LessonControl } from './LessonControl'
import { openProjector } from './controlApi'
import { ResultsUpload } from './ResultsReceive'
import { HomeworkTab } from './HomeworkTab'
import qrcode from 'qrcode-generator'
import { Icon, Rich, plain } from '../ui/Icon'

const POLL_MS = 3000
const LIGHT = { green: '🟢', yellow: '🟡', red: '🔴' } as Record<string, string>

export function SessionBoard() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const nav = useNavigate()
  const sid = Number(useParams().sid)
  const [board, setBoard] = useState<Board | null>(null)
  const [tab, setTab] = useState<'live' | 'report' | 'hw'>('live')
  const [review, setReview] = useState<{ student: BoardStudent; task: BoardTask } | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(
    () =>
      api
        .board(sid)
        .then((b) => {
          setBoard(b)
          setError('')
        })
        .catch(() => setError(t('serverDown'))),
    [sid, t],
  )
  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    load()
    const timer = setInterval(load, POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  if (!board) return <div className="page">{error || '…'}</div>
  const graded = board.tasks.filter((x) => x.graded)
  const notJoined = board.students.filter((s) => board.not_joined.includes(s.id))

  return (
    <div className="page wide">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => nav('/teacher')}>← {t('back')}</button>
        <h2 style={{ margin: 0, flex: 1 }}>
          {board.session.class_name} · {board.session.topic[lang]}
        </h2>
        <button onClick={() => openProjector(sid)} title={t('cl.projectorHint')}>
          <Icon e="📽️" /> {t('cl.projector')}
        </button>
        <button onClick={() => nav(`/teacher/session/${sid}/print`)} title={t('pr.hintBoard')}>
          <Icon e="🖨️" /> {t('pr.title')}
        </button>
        <PhoneMarks sid={sid} pin={board.session.pin} />
        <span className="pill" title={t('b.pinHint')}>
          <Icon e="🔑" /> PIN: <b>{board.session.pin}</b>
        </span>
        <div className="seg">
          <button className={tab === 'live' ? 'on' : ''} onClick={() => setTab('live')}>
            {t('b.live')}
          </button>
          <button className={tab === 'report' ? 'on' : ''} onClick={() => setTab('report')}>
            {t('b.report')}
          </button>
          {board.homework.exists && (
            <button className={tab === 'hw' ? 'on' : ''} onClick={() => setTab('hw')}>
              <Icon e="🏠" /> {t('hw.tab')}
              {board.homework.given ? ' ✓' : ''}
            </button>
          )}
        </div>
        {!board.session.closed ? (
          <button onClick={() => window.confirm(t('hw.finishAsk')) && api.closeSession(sid).then(load)}><Icon e="⏹" /> {t('t.finish')}</button>
        ) : (
          <span className="pill">{t('b.closed')}</span>
        )}
      </div>
      {error && <p className="error">{error}</p>}

      {tab === 'live' && (
        <>
          <LessonControl sid={sid} board={board} lang={lang} onChange={load} />
          {!board.session.closed && <GroupsPanel sid={sid} groups={board.groups} lang={lang} onChange={load} />}
          {notJoined.length > 0 && (
            <div className="card warn-card">
              {t('b.notJoined')}: <b>{notJoined.map((s) => s.name).join(', ')}</b>{' '}
              <button onClick={() => api.setAbsent(sid, board.not_joined, true).then(load)}>{t('b.markAbsent')}</button>
            </div>
          )}
          <div className="board-wrap">
            <table className="board">
              <thead>
                <tr>
                  <th>{t('b.student')}</th>
                  <th>{t('b.stage')}</th>
                  {graded.map((task) => (
                    <th key={task.id} title={task.question[lang]}>
                      {task.manual ? <Icon e="✋" /> : ''}
                      {task.id}
                      <div className="muted">{task.points}</div>
                    </th>
                  ))}
                  <th>{t('b.points')}</th>
                  <th>{t('b.journal')}</th>
                  <th><Icon e="🚦" /></th>
                </tr>
              </thead>
              <tbody>
                {board.students.map((s) => (
                  <tr key={s.id} className={s.absent ? 'absent' : ''}>
                    <td>
                      <span className={`dot ${s.online ? 'on' : s.joined ? 'idle' : ''}`} /> {s.name}{' '}
                      <button className="tiny" title={t('b.toggleAbsent')} onClick={() => api.setAbsent(sid, [s.id], !s.absent).then(load)}>
                        {s.absent ? <Icon e="↩" /> : 'н'}
                      </button>
                    </td>
                    <td>{s.stage === null ? '—' : `${s.stage + 1}/${board.stages.length}`}</td>
                    {graded.map((task) => (
                      <td key={task.id}>
                        <Cell student={s} task={task} onReview={() => setReview({ student: s, task })} />
                      </td>
                    ))}
                    <td>
                      {s.absent ? '' : `${s.result.points}/${s.result.max}`}
                      {s.result.preliminary && !s.absent ? <span title={t('p.preliminary')}> <Icon e="⏳" /></span> : ''}
                      {s.catchup && (
                        <span className="catchup-pill" title={t('hw.catchupCell')}>
                          <Icon e="🔁" /> {s.catchup.points}/{s.catchup.max}
                          {s.catchup.preliminary && <>{' '}<Icon e="⏳" /></>}
                        </span>
                      )}
                    </td>
                    <td>
                      <MarkCell student={s} onSet={(m) => api.setMark(sid, s.id, m).then(load)} />
                    </td>
                    <td title={s.reflection?.text ?? ''}>{s.reflection?.light ? <Icon e={LIGHT[s.reflection.light]} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ fontSize: '0.85em' }}><Rich>{t('b.legend')}</Rich></p>
          <OfflineTools sid={sid} onImported={load} />
        </>
      )}

      {tab === 'report' && <ReportView sid={sid} lang={lang} />}
      {tab === 'hw' && <HomeworkTab sid={sid} lang={lang} onChange={load} />}

      {review && (
        <ReviewDialog
          student={review.student}
          task={review.task}
          lang={lang}
          onClose={() => setReview(null)}
          onSave={async (ticks) => {
            await api.review(sid, review.student.id, review.task.id, ticks, board.session.pin)
            setReview(null)
            load()
          }}
        />
      )}
    </div>
  )
}

/** M4: the lesson as a ZIP for PCs without network / homework, and result files coming back. */
function OfflineTools({ sid, onImported }: { sid: number; onImported: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function zip() {
    setBusy(true)
    setErr('')
    try {
      const res = await fetch(`/api/sessions/${sid}/pack.zip?site=${encodeURIComponent(window.location.origin)}`)
      if (!res.ok) throw new Error(String(res.status))
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = `BilimAll-lesson-${sid}.zip`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch {
      setErr(t('b.zipFailed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}><Icon e="📴" /> {t('b.offlineTitle')}</h3>
      <p className="muted">{t('b.zipHint')}</p>
      <div className="task-foot" style={{ justifyContent: 'flex-start' }}>
        <button onClick={zip} disabled={busy}>
          <Icon e="⬇" /> {busy ? t('b.zipBusy') : t('b.zip')}
        </button>
        <ResultsUpload onDone={onImported} />
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  )
}

function Cell({ student, task, onReview }: { student: BoardStudent; task: BoardTask; onReview: () => void }) {
  const { t } = useTranslation()
  if (student.absent) return null
  const a = student.attempts[task.id]
  if (task.manual) {
    if (a?.status === 'teacher')
      return (
        <button className="tiny cell-ok" onClick={onReview}>
          {a.points}
        </button>
      )
    return (
      <button className={`tiny ${a ? 'cell-pending' : ''}`} onClick={onReview}>
        {a ? <Icon e="✋" /> : <Icon e="＋" />}
      </button>
    )
  }
  if (!a) return <span className="muted">·</span>
  const pct = a.max ? a.points / a.max : 0
  return (
    <span className={`cell ${pct >= 0.8 ? 'hi' : pct >= 0.5 ? 'mid' : 'lo'}`} title={a.offline ? t('b.offline') : undefined}>
      {a.points}
      {a.offline && <Icon e="📴" />}
    </span>
  )
}

function MarkCell({ student, onSet }: { student: BoardStudent; onSet: (m: number | null) => void }) {
  const { t } = useTranslation()
  if (student.absent && !student.manual)
    return (
      <span>
        <b>н</b>
        {student.catchup && (
          <button className="tiny" title={t('hw.catchupToJournal')} onClick={() => onSet(student.catchup!.mark)}>
            → {student.catchup.mark}
          </button>
        )}
      </span>
    )
  return (
    <select
      value={student.manual ? String(student.journal) : ''}
      onChange={(e) => onSet(e.target.value === '' ? null : Number(e.target.value))}
      title={plain(t('b.markHint'))}
      className={student.manual ? 'manual' : ''}
    >
      <option value="">{student.absent ? 'н' : `${student.result.mark} (${t('b.auto')})`}</option>
      {Array.from({ length: 11 }, (_, m) => (
        <option key={m} value={m}>
          {m} <Icon e="✎" />
        </option>
      ))}
    </select>
  )
}

function ReviewDialog(props: { student: BoardStudent; task: BoardTask; lang: Lang; onClose: () => void; onSave: (ticks: boolean[]) => Promise<void> }) {
  const { student, task, lang, onClose, onSave } = props
  const { t } = useTranslation()
  const a = student.attempts[task.id]
  const [ticks, setTicks] = useState<boolean[]>(a?.ticks ?? task.items.map(() => false))
  const answers = Array.isArray(a?.answer) ? (a!.answer as string[]) : a?.answer ? [String(a.answer)] : []
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="card modal" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>
          {student.name} · {task.id}
        </h3>
        {answers.length > 0 ? (
          <div className="answers">
            {answers.map((v, i) => (
              <div key={i}>
                <span className="muted">{task.fields[i]?.[lang] ?? ''}</span>
                <div className="answer-text">{v || '—'}</div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">{t('b.noOnlineAnswer')}</p>
        )}
        {task.items.map((it, i) => (
          <label key={i} className="choice">
            <input type="checkbox" checked={ticks[i]} onChange={() => setTicks(ticks.map((x, k) => (k === i ? !x : x)))} />
            <span style={{ flex: 1 }}>
              {it.text[lang]}
              {it.expected && <div className="muted">→ {it.expected[lang]}</div>}
            </span>
            <b>{it.points}</b>
          </label>
        ))}
        <div className="task-foot">
          <button onClick={() => setTicks(task.items.map(() => true))}><Icon e="✅" /> {t('b.all')}</button>
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>{t('b.cancel')}</button>
          <button className="primary" onClick={() => onSave(ticks)}>
            {t('t.save')} ({task.items.reduce((s, it, i) => s + (ticks[i] ? it.points : 0), 0)}/{task.points})
          </button>
        </div>
      </div>
    </div>
  )
}

function ReportView({ sid, lang }: { sid: number; lang: Lang }) {
  const { t } = useTranslation()
  const [r, setR] = useState<Report | null>(null)
  useEffect(() => {
    api.report(sid).then(setR)
  }, [sid])
  if (!r) return <div className="card">…</div>
  const aiText = () =>
    `Проанализируй результаты урока информатики (${r.session.class_name}, тема «${r.session.topic.ru}», ${r.session.date}). ` +
    'Дай учителю: 1) что класс освоил и что нет; 2) вероятные причины ошибок; 3) что повторить в начале следующего урока (конкретные задания на 5–7 минут); 4) кому и какая индивидуальная помощь нужна. Ответ короткий, по пунктам.\n\nДанные (JSON):\n' +
    JSON.stringify({ ...r, journal: r.journal.map(({ name, mark, points, max }) => ({ name, mark, points, max })) }, null, 1)
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <div className="card stat">
          <b>{r.present}</b> {t('b.present')}
        </div>
        <div className="card stat">
          <b>{r.absent}</b> {t('b.absentN')}
        </div>
        <div className="card stat">
          <b>{r.avg_mark ?? '—'}</b> {t('b.avgMark')}
        </div>
        <span style={{ flex: 1 }} />
        <a href={`/api/sessions/${sid}/report.csv`}>
          <button><Icon e="⬇️" /> Excel (CSV)</button>
        </a>
        <CopyButton text={aiText} label={<><Icon e="🤖" /> {t('b.copyForAI')}</>} />
      </div>

      <div className="card">
        <b>{t('t.descriptors')}</b>
        <table className="tbl">
          <tbody>
            {r.descriptors.map((d) => (
              <tr key={d.id}>
                <td>{d.objective}</td>
                <td>{d.text[lang]}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  ⌀ {d.avg}/{d.max}
                </td>
                <td style={{ minWidth: 140 }}>
                  <div className="levels">
                    <span className="hi" style={{ flex: d.high }}>{d.high || ''}</span>
                    <span className="mid" style={{ flex: d.mid }}>{d.mid || ''}</span>
                    <span className="lo" style={{ flex: d.low }}>{d.low || ''}</span>
                  </div>
                </td>
                <td className="muted" style={{ fontSize: '0.85em' }}>{d.low_students.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="split">
        <div className="card">
          <b>{t('b.hardest')}</b>
          {r.hardest_tasks.length === 0 && <p className="muted">—</p>}
          <ol>
            {r.hardest_tasks.map((x) => (
              <li key={x.id}>
                <b>{x.id}</b> — {Math.round(x.avg_pct * 100)}% · <span className="muted">{x.question[lang].slice(0, 90)}</span>
              </li>
            ))}
          </ol>
          <b>{t('b.needHelp')}</b>
          <ul>
            {r.need_help.length === 0 && <li className="muted">—</li>}
            {r.need_help.map((x) => (
              <li key={x.name}>
                {x.name}: <span className="muted">{x.low.join(', ')}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <b>{t('b.reflection')}</b>
          <p>
            {Object.entries(r.reflection.lights).map(([k, v]) => (
              <span key={k} style={{ marginRight: 12 }}>
                <Icon e={LIGHT[k]} /> {v}
              </span>
            ))}
          </p>
          {r.reflection.phrases.map((p, i) => (
            <div key={i} style={{ fontSize: '0.92em' }}>
              <span className="muted">{p.name}:</span> {p.text}
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <b>{t('b.journal')}</b>
        <table className="tbl">
          <tbody>
            {r.journal.map((j) => (
              <tr key={j.name}>
                <td>{j.name}</td>
                <td>
                  <b>{j.mark}</b>
                  {j.manual ? <>{' '}<Icon e="✎" /></> : ''}
                  {j.preliminary && j.mark !== 'н' ? <>{' '}<Icon e="⏳" /></> : ''}
                </td>
                <td className="muted">{j.mark === 'н' ? '' : `${j.points}/${j.max}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** QR for the teacher's phone: the link carries the lesson PIN, so scanning it opens the marking list at once. */
function PhoneMarks({ sid, pin }: { sid: number; pin: string }) {
  const { t } = useTranslation()
  const [qr, setQr] = useState<{ svg: string; url: string } | null>(null)
  async function show() {
    const site = await api.siteUrl(window.location.origin).catch(() => ({ url: window.location.origin }))
    const url = `${site.url}/m/${sid}?pin=${pin}`
    const code = qrcode(0, 'M')
    code.addData(url)
    code.make()
    setQr({ svg: code.createSvgTag({ cellSize: 6, margin: 4, scalable: true }), url })
  }
  return (
    <>
      <button onClick={show}><Icon e="📱" /> {t('mk.open')}</button>
      {qr && (
        <div className="modal-bg" onClick={() => setQr(null)}>
          <div className="card modal" onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <h3 style={{ marginTop: 0 }}><Icon e="📱" /> {t('mk.title')}</h3>
            <div style={{ width: 280, maxWidth: '100%', margin: '0 auto' }} dangerouslySetInnerHTML={{ __html: qr.svg }} />
            <p className="muted">{t('mk.hint')}</p>
            <code style={{ wordBreak: 'break-all' }}>{qr.url}</code>
          </div>
        </div>
      )}
    </>
  )
}
