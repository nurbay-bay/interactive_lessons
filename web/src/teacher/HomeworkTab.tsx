/** Homework of a lesson on the teacher's board (M5): give it with a due date, see who sent what, check by the rubric. */
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type HwBoard } from '../api'
import { journalMark } from '../lesson/grading'
import type { Lang } from '../lesson/types'
import { fmtDate, STATUS_ICON } from '../student/homework'
import { Markdown } from '../student/Markdown'
import { Icon } from '../ui/Icon'

type Row = HwBoard['students'][number]

function nextWeek(): string {
  const d = new Date(Date.now() + 7 * 864e5)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function HomeworkTab({ sid, lang, onChange }: { sid: number; lang: Lang; onChange: () => void }) {
  const { t } = useTranslation()
  const tx = (v?: { ru: string; kz: string } | null) => v?.[lang] ?? ''
  const [hb, setHb] = useState<HwBoard | null>(null)
  const [due, setDue] = useState(nextWeek)
  const [open, setOpen] = useState<Row | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(
    () =>
      api.hwBoard(sid).then(
        (b) => {
          setHb(b)
          if (b.session.due) setDue(b.session.due)
          setError('')
        },
        () => setError(t('serverDown')),
      ),
    [sid, t],
  )
  useEffect(() => {
    load()
    const timer = setInterval(load, 10000)
    return () => clearInterval(timer)
  }, [load])
  if (!hb) return <div className="card">{error || '…'}</div>
  const h = hb.homework
  const given = !!hb.session.given
  const give = (on: boolean) =>
    api.giveHomework(sid, on, on ? due || null : null).then(() => {
      load()
      onChange()
    })
  const count = (s: string) => hb.students.filter((r) => r.status === s).length

  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <div className="card">
        <h3 style={{ marginTop: 0 }}><Icon e="🏠" /> {tx(h.title)}</h3>
        <details>
          <summary>{t('hw.taskText')}</summary>
          <Markdown text={tx(h.text)} />
        </details>
        <p className="muted">
          {[
            h.tasks.length ? t('hw.hasTasks', { n: h.tasks.length }) : '',
            h.upload ? t('hw.hasUpload') : '',
            h.rubric.length ? t('hw.hasRubric', { n: h.rubric.reduce((s, r) => s + r.points, 0) }) : '',
            h.journal ? t('hw.toJournal') : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <div className="task-foot" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
          <label>
            {t('hw.dueLabel')}{' '}
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          {!given ? (
            <button className="primary" onClick={() => give(true)}>
              <Icon e="🏠" /> {t('hw.give')}
            </button>
          ) : (
            <>
              {due !== (hb.session.due ?? '') && <button onClick={() => give(true)}><Icon e="💾" /> {t('hw.changeDue')}</button>}
              <span className="ok-note">
                <Icon e="✅" /> {t('hw.given', { date: fmtDate(hb.session.given, lang) })}
                {hb.session.due && ` · ${t('hw.due', { date: fmtDate(hb.session.due, lang) })}`}
              </span>
              <span style={{ flex: 1 }} />
              <button onClick={() => window.confirm(t('hw.cancelAsk')) && give(false)}>{t('hw.cancel')}</button>
            </>
          )}
        </div>
        {!given && <p className="muted">{t('hw.giveHint')}</p>}
      </div>

      {given && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['todo', 'started', 'sent', 'checked'] as const).map((s) => (
              <div key={s} className="card stat">
                <b>{count(s) + (s === 'checked' ? count('done') : 0)}</b> <Icon e={STATUS_ICON[s]} /> {t(`hw.status.${s}`)}
              </div>
            ))}
          </div>
          <div className="board-wrap">
            <table className="board">
              <thead>
                <tr>
                  <th>{t('b.student')}</th>
                  <th>{t('hw.statusCol')}</th>
                  {h.tasks.map((x) => (
                    <th key={x.id} title={tx(x.question)}>
                      {x.id}
                      <div className="muted">{x.points}</div>
                    </th>
                  ))}
                  {h.upload && <th><Icon e="📎" /></th>}
                  {h.rubric.length > 0 && <th>{t('hw.rubricCol')}</th>}
                  <th>{t('hw.markCol')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {hb.students.map((r) => (
                  <tr key={r.id} className={r.absent ? 'absent' : ''}>
                    <td>{r.name}</td>
                    <td className={r.late ? 'late' : ''}>
                      <Icon e={STATUS_ICON[r.status]} /> {t(`hw.status.${r.status}`)}
                      {r.late && <>{' '}<Icon e="⏰" /></>}
                    </td>
                    {h.tasks.map((x) => (
                      <td key={x.id}>{r.tasks[x.id] ? r.tasks[x.id].status === 'pending' ? <Icon e="✋" /> : r.tasks[x.id].points : <span className="muted">·</span>}</td>
                    ))}
                    {h.upload && <td>{r.work.files.length || ''}</td>}
                    {h.rubric.length > 0 && <td>{r.work.checked ? `${r.rubric_points}/${r.rubric_max}` : ''}</td>}
                    <td>
                      <b>{r.mark ?? ''}</b>
                      {r.manual_mark && <>{' '}<Icon e="✎" /></>}
                    </td>
                    <td>
                      {(h.upload || h.rubric.length > 0) && r.status !== 'todo' && (
                        <button className={r.status === 'sent' ? 'primary tiny' : 'tiny'} onClick={() => setOpen(r)}>
                          {r.status === 'checked' ? t('hw.reopen') : t('hw.check')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {open && (
        <CheckDialog
          row={open}
          hb={hb}
          lang={lang}
          onClose={() => setOpen(null)}
          onSave={async (body) => {
            await api.hwReview(sid, { student_id: open.id, pin: hb.session.pin, ...body })
            setOpen(null)
            load()
          }}
        />
      )}
    </div>
  )
}

function CheckDialog(props: {
  row: Row
  hb: HwBoard
  lang: Lang
  onClose: () => void
  onSave: (b: { ticks: boolean[]; comment: string; mark: number | null; checked: boolean }) => Promise<void>
}) {
  const { row, hb, lang, onClose, onSave } = props
  const { t } = useTranslation()
  const rubric = hb.homework.rubric
  const [ticks, setTicks] = useState<boolean[]>(row.work.ticks.length === rubric.length ? row.work.ticks : rubric.map(() => false))
  const [comment, setComment] = useState(row.work.comment)
  const [mark, setMark] = useState<string>(row.manual_mark && row.mark !== null ? String(row.mark) : '')
  const rubricPts = rubric.reduce((s, r, i) => s + (ticks[i] ? r.points : 0), 0)
  const total = row.auto_points + rubricPts
  const max = row.auto_max + row.rubric_max
  const auto = journalMark(total, max)
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="card modal hw-check" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginTop: 0 }}>
          {row.name} · <Icon e="🏠" /> {hb.homework.title[lang]}
        </h3>
        {row.work.submitted_at && (
          <p className={row.late ? 'late' : 'muted'}>
            <Icon e="📨" /> {fmtDate(row.work.submitted_at, lang)}
            {row.late && ` · ${t('hw.late')}`}
          </p>
        )}
        {row.work.files.length > 0 && (
          <div className="hw-files">
            {row.work.files.map((f) => (
              <a key={f.id} className="hw-file" href={f.url} target="_blank" rel="noreferrer">
                {f.type.startsWith('image/') ? <img src={f.url} alt={f.name} /> : <span className="hw-icon"><Icon e="📄" /></span>}
                <span>{f.name}</span>
              </a>
            ))}
          </div>
        )}
        {row.work.note && (
          <div className="answer-text">
            <Icon e="💬" /> {row.work.note}
          </div>
        )}
        {hb.homework.tasks.length > 0 && (
          <p className="muted">
            {t('hw.onlinePts', { p: row.auto_points, m: row.auto_max })}
          </p>
        )}
        {rubric.map((it, i) => (
          <label key={i} className="choice">
            <input type="checkbox" checked={ticks[i]} onChange={() => setTicks(ticks.map((x, k) => (k === i ? !x : x)))} />
            <span style={{ flex: 1 }}>{it.text[lang]}</span>
            <b>{it.points}</b>
          </label>
        ))}
        <label>
          {t('hw.comment')}
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('hw.commentPh')} />
        </label>
        <label>
          {t('hw.markCol')}{' '}
          <select value={mark} onChange={(e) => setMark(e.target.value)}>
            <option value="">{`${auto} (${t('b.auto')})`}</option>
            {Array.from({ length: 11 }, (_, m) => (
              <option key={m} value={m}>
                {m} <Icon e="✎" />
              </option>
            ))}
          </select>
        </label>
        <div className="task-foot">
          <button onClick={() => setTicks(rubric.map(() => true))} disabled={!rubric.length}>
            <Icon e="✅" /> {t('b.all')}
          </button>
          <button onClick={() => onSave({ ticks, comment, mark: null, checked: false })} title={t('hw.redoHint')}>
            <Icon e="🔁" /> {t('hw.toRedo')}
          </button>
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>{t('b.cancel')}</button>
          <button className="primary" onClick={() => onSave({ ticks, comment, mark: mark === '' ? null : Number(mark), checked: true })}>
            {t('t.save')} ({total}/{max})
          </button>
        </div>
      </div>
    </div>
  )
}
