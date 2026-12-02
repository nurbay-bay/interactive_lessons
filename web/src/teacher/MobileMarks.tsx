import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import { api, type MobileData } from '../api'
import type { Lang } from '../lesson/types'
import { Icon } from '../ui/Icon'

/** Teacher's phone (opened by the QR on the lesson board): tick checklist items for unplugged work. */
export function MobileMarks() {
  const { t, i18n } = useTranslation()
  const lang: Lang = i18n.language === 'kz' ? 'kz' : 'ru'
  const sid = Number(useParams().sid)
  const [params] = useSearchParams()
  const [pin, setPin] = useState(params.get('pin') ?? '')
  const [data, setData] = useState<MobileData | null>(null)
  const [error, setError] = useState('')
  const [taskId, setTaskId] = useState('')
  const [who, setWho] = useState<number | null>(null)
  const [ticks, setTicks] = useState<boolean[]>([])
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!pin) return Promise.resolve()
    return api
      .mobile(sid, pin)
      .then((d) => {
        setData(d)
        setError('')
        setTaskId((cur) => cur || d.stages[0]?.tasks[0] || '')
      })
      .catch((e) => setError(e.status === 403 ? t('mk.wrongPin') : t('serverDown')))
  }, [sid, pin, t])
  useEffect(() => {
    document.documentElement.setAttribute('data-age', 'senior')
    load()
    const timer = setInterval(() => who === null && load(), 5000)
    return () => clearInterval(timer)
  }, [load, who])

  if (!data) {
    return (
      <div className="page">
        <h2><Icon e="📱" /> {t('mk.title')}</h2>
        <label>
          PIN <input inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }
  const task = data.tasks[taskId]
  const student = data.students.find((s) => s.id === who)
  const earned = (arr: boolean[] | undefined) => (task && arr ? task.items.reduce((sum, it, i) => sum + (arr[i] ? it.points : 0), 0) : 0)

  async function save() {
    if (!student || !task) return
    setBusy(true)
    try {
      await api.review(sid, student.id, task.id, ticks, pin)
      setWho(null)
      await load()
    } catch {
      setError(t('serverDown'))
    }
    setBusy(false)
  }

  if (student && task) {
    return (
      <div className="page mobile-marks">
        <h3>{student.name}</h3>
        <p className="muted">{task.question?.[lang]}</p>
        {task.items.map((it, i) => (
          <label key={i} className="choice" style={{ fontSize: '1.15em', padding: 12 }}>
            <input type="checkbox" checked={!!ticks[i]} onChange={() => setTicks(ticks.map((x, k) => (k === i ? !x : x)))} />
            <span style={{ flex: 1 }}>{it.text[lang]}</span>
            <b>{it.points}</b>
          </label>
        ))}
        {error && <p className="error">{error}</p>}
        <div className="task-foot">
          <button onClick={() => setTicks(task.items.map(() => true))}><Icon e="✅" /> {t('b.all')}</button>
          <span style={{ flex: 1 }} />
          <button onClick={() => setWho(null)}>{t('b.cancel')}</button>
          <button className="primary" disabled={busy} onClick={save}>
            {t('t.save')} ({earned(ticks)}/{task.points})
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="page mobile-marks">
      <h3 style={{ marginBottom: 4 }}>
        <Icon e="📱" /> {data.session.class_name} · {data.session.topic?.[lang]}
      </h3>
      {data.stages.length === 0 && <div className="card">{t('mk.none')}</div>}
      <select value={taskId} onChange={(e) => setTaskId(e.target.value)} style={{ width: '100%', fontSize: '1.05em', padding: 8 }}>
        {data.stages.map((st) => (
          <optgroup key={st.id} label={`${st.offline ? '• ' : ''}${st.title[lang]}`}>
            {st.tasks.map((id) => (
              <option key={id} value={id}>
                {data.tasks[id].question?.[lang]?.slice(0, 60) ?? id}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {error && <p className="error">{error}</p>}
      <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
        {data.students.map((s) => {
          const arr = s.ticks[taskId]
          return (
            <button
              key={s.id}
              style={{ textAlign: 'left', padding: 14, fontSize: '1.05em', opacity: s.absent ? 0.5 : 1 }}
              onClick={() => {
                setTicks(arr ?? task?.items.map(() => false) ?? [])
                setWho(s.id)
              }}
            >
              {arr ? <Icon e="✅" /> : <Icon e="⬜" />} {s.name}
              {arr && task && <b style={{ float: 'right' }}>{earned(arr)}/{task.points}</b>}
              {s.absent && <span className="muted"> · н</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
