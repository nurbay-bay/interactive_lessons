/** M5: the teacher leads the lesson from the board — stages, timer, «look at the board», random student,
 * what the projector shows. The projector page (Projector.tsx) has the same controls on keys. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Board, ControlIn } from '../api'
import { sendControl } from './controlApi'
import { clockOffset, useServerNow } from '../lesson/control'
import type { Lang } from '../lesson/types'
import { Markdown } from '../student/Markdown'
import { iconOf } from '../interactives/catalog'
import { TimerText } from '../student/ClassControl'
import { Icon } from '../ui/Icon'

export function LessonControl({ sid, board, lang, onChange }: { sid: number; board: Board; lang: Lang; onChange: () => void }) {
  const { t } = useTranslation()
  const c = board.control
  // board.control arrives every few seconds: the offset is taken right when new data comes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const offset = useMemo(() => clockOffset(c), [c.now])
  const now = useServerNow(offset, 5000)
  const [note, setNote] = useState('')
  const stages = board.stages
  const cur = stages[c.stage]
  const elapsed = (now - Date.parse(c.stage_at)) / 60000
  const over = cur && cur.minutes > 0 && elapsed > cur.minutes
  const send = async (body: ControlIn) => {
    const r = await sendControl(sid, body).catch(() => null)
    setNote(r === 'nobody' ? t('cl.nobody') : r ? '' : t('serverDown'))
    onChange()
  }
  if (board.session.closed) return null
  const led = c.mode === 'teacher_led'
  return (
    <div className="card lesson-control">
      <div className="lc-row">
        <div className="seg" title={t('cl.modeHint')}>
          <button className={!led ? 'on' : ''} onClick={() => send({ mode: 'self' })}>
            <Icon e="🚶" /> {t('cl.modeSelf')}
          </button>
          <button className={led ? 'on' : ''} onClick={() => send({ mode: 'teacher_led' })}>
            <Icon e="🧑‍🏫" /> {t('cl.modeLed')}
          </button>
        </div>
        <button disabled={c.stage === 0} onClick={() => send({ move: -1 })} title={t('cl.prev')} aria-label={t('cl.prev')}>
          <Icon e="◀" />
        </button>
        <b className="lc-stage">
          {t('cl.stageOf', { n: c.stage + 1, m: stages.length })}: {cur?.offline ? <><Icon e="✋" />{' '}</> : ''}
          {cur?.title[lang]}
        </b>
        <button disabled={c.stage >= stages.length - 1} onClick={() => send({ move: 1 })} title={t('cl.next')} aria-label={t('cl.next')}>
          <Icon e="▶" />
        </button>
        <span className={over ? 'error' : 'muted'}>
          {t('cl.going', { m: Math.max(0, Math.floor(elapsed)) })} / {t('cl.plan', { m: cur?.minutes ?? 0 })}
        </span>
      </div>
      <div className="lc-row">
        <span className="lc-timer" role="timer">
          <Icon e="⏱" /> {c.timer ? <TimerText timer={c.timer} offset={offset} /> : '—'}
        </span>
        {!c.timer && <button onClick={() => send({ timer: 'start' })}><Icon e="▶" /> {t('cl.timerStart', { m: cur?.minutes || 5 })}</button>}
        {c.timer?.ends_at && <button onClick={() => send({ timer: 'pause' })}><Icon e="⏸" /> {t('cl.pause')}</button>}
        {c.timer && !c.timer.ends_at && <button onClick={() => send({ timer: 'resume' })}><Icon e="▶" /> {t('cl.resume')}</button>}
        {c.timer && <button onClick={() => send({ timer: 'add', seconds: 60 })}>+1 {t('cl.min')}</button>}
        {c.timer && <button onClick={() => send({ timer: 'stop' })} title={t('cl.stop')} aria-label={t('cl.stop')}><Icon e="⏹" /></button>}
        <span className="lc-sep" />
        <button className={c.locked ? 'primary' : ''} onClick={() => send({ locked: !c.locked })} title={t('cl.attentionHint')}>
          <Icon e="👀" /> {c.locked ? t('cl.attentionOff') : t('cl.attentionOn')}
        </button>
        <button onClick={() => send({ pick: true })}><Icon e="🎲" /> {t('cl.pick')}</button>
        {c.pick && (
          <span className="pill">
            <Icon e="🎯" /> <b>{c.pick.name}</b>{' '}
            <button className="tiny" onClick={() => send({ pick: false })} aria-label={t('b.cancel')}>
              ✕
            </button>
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span className="muted">{t('cl.show')}:</span>
        <div className="seg">
          {(['stage', 'live', 'glossary', 'groups'] as const).map((v) => (
            <button key={v} className={c.show === v ? 'on' : ''} onClick={() => send({ show: v })}>
              {t(`cl.show_${v}`)}
            </button>
          ))}
        </div>
      </div>
      {((cur?.health.length ?? 0) > 0 || c.run) && (
        <div className="lc-row">
          {cur?.health.map((h) =>
            c.run?.id === h.id ? (
              <button key={h.id} className="primary" onClick={() => send({ run: '' })}>
                ■ {t('ia.stop')}: {h.title[lang]}
              </button>
            ) : (
              <button key={h.id} onClick={() => send({ run: h.id })} title={t('ia.runHint')}>
                <Icon e="▶" /> <Icon e={iconOf(h.template)} /> {h.title[lang]}
              </button>
            ),
          )}
          {c.run && !cur?.health.some((h) => h.id === c.run?.id) && (
            <button className="primary" onClick={() => send({ run: '' })}>
              ■ {t('ia.stop')}
            </button>
          )}
        </div>
      )}
      {((cur?.games.length ?? 0) > 0 || c.game) && (
        <div className="lc-row">
          {c.game ? (
            <>
              <b>
                <Icon e="🏁" /> {stages.flatMap((s) => s.games).find((g) => g.id === c.game?.id)?.title[lang]} ·{' '}
                {c.game.phase === 'end' ? t('gm.results') : t('gm.question', { n: c.game.q + 1, m: c.game.count })}
              </b>
              {c.game.phase === 'question' && <button onClick={() => send({ game_step: 'reveal', q: c.game!.q })}><Icon e="👁" /> {t('gm.reveal')}</button>}
              {c.game.phase === 'reveal' && (
                <button className="primary" onClick={() => send({ game_step: 'next', q: c.game!.q })}>
                  {c.game.q + 1 >= c.game.count ? <><Icon e="🏁" /> {t('gm.results')}</> : <>{t('gm.nextQ')} <Icon e="▶" /></>}
                </button>
              )}
              {c.game.phase === 'end' && (
                <button onClick={() => send({ leaderboard: !c.game!.board })}><Icon e="🏆" /> {c.game.board ? t('gm.hideTop') : t('gm.showTop')}</button>
              )}
              <button onClick={() => send({ game: '' })}>■ {t('ia.stop')}</button>
            </>
          ) : (
            cur?.games.map((g) => (
              <button key={g.id} onClick={() => send({ game: g.id })} title={t('gm.playAllHint')}>
                <Icon e="▶" /> <Icon e={iconOf(g.template)} /> {g.title[lang]}
              </button>
            ))
          )}
        </div>
      )}
      {note && <p className="error" style={{ margin: 0 }}>{note}</p>}
      {cur?.teacher?.[lang] && (
        <details className="lc-note">
          <summary>{t('cl.teacherNote')}</summary>
          <Markdown text={cur.teacher[lang]} />
        </details>
      )}
    </div>
  )
}
