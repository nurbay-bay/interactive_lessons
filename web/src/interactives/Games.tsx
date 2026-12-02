/** Warm-up games on the student side: alone on the lesson page (GameCard) or with the class (GameOverlay,
 * the teacher drives it from the board / projector). Answers are checked by the server (games.py). */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bilgek } from '../Bilgek'
import { useServerNow, type Control, type GameState } from '../lesson/control'
import type { Interactive, Lang } from '../lesson/types'
import { iconOf, txt } from './catalog'
import { GameQuestion } from './GameQuestion'
import { gameQuestions, speedPoints, type Check } from './gameModel'
import { Icon } from '../ui/Icon'

/** How the page talks to the server: real lesson, teacher preview, or nothing (ZIP / no connection). */
export type GameApi = {
  solo: (itemId: string, q: number, answer: unknown) => Promise<Check>
  saveBest?: (itemId: string, score: number) => Promise<unknown>
  live?: (itemId: string, q: number, answer: unknown) => Promise<{ words_ok?: boolean[] }>
}

function Countdown({ left }: { left: number }) {
  return <span className={`timer-pill ${left <= 5 ? 'soon' : ''}`}><Icon e="⏱" /> {Math.max(0, Math.ceil(left))}</span>
}

export function GameCard({ item, lang, api, saved, live }: { item: Interactive; lang: Lang; api?: GameApi; saved?: unknown; live?: boolean }) {
  const { t } = useTranslation()
  const qs = gameQuestions(item)
  const goal = Number((item.params as { goal?: number }).goal) || 0
  const [phase, setPhase] = useState<'ready' | 'play' | 'end'>('ready')
  const [i, setI] = useState(0)
  const [result, setResult] = useState<Check | null>(null)
  const [score, setScore] = useState(0)
  const [right, setRight] = useState(0)
  const [best, setBest] = useState(() => Number((saved as { solo_best?: number })?.solo_best ?? 0))
  const [start, setStart] = useState(0)
  const [now, setNow] = useState(0)
  const [err, setErr] = useState('')
  const busy = useRef(false)
  const q = qs[i]
  const cross = q?.type === 'crossword'
  useEffect(() => {
    if (phase !== 'play' || (result && (!cross || result.ok))) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [phase, result, i, cross])
  const elapsed = (now - start) / 1000
  const timeUp = phase === 'play' && !!q && elapsed >= q.seconds
  const answer = async (a: unknown) => {
    if (!api || busy.current) return
    busy.current = true
    try {
      const r = await api.solo(item.id, i, a)
      setResult({ ...r, pts: cross ? r.pts : speedPoints(r.frac, (Date.now() - start) / 1000, q.seconds) })
    } catch {
      setErr(t('gm.noServer'))
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    if (timeUp && !result && !busy.current) answer(null) // time is over: show the solution
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeUp])
  const begin = () => {
    setI(0)
    setScore(0)
    setRight(0)
    setResult(null)
    setStart(Date.now())
    setNow(Date.now())
    setPhase('play')
  }
  const next = () => {
    const total = score + (result?.pts ?? 0)
    setScore(total)
    if (result?.ok) setRight((x) => x + 1)
    if (i + 1 >= qs.length) {
      setPhase('end')
      setBest(Math.max(best, total))
      api?.saveBest?.(item.id, total).catch(() => {})
      return
    }
    setI(i + 1)
    setResult(null)
    setStart(Date.now())
    setNow(Date.now())
  }
  return (
    <div className="card game-card">
      <div className="task-head">
        <h3 style={{ margin: 0, flex: 1 }}>
          <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
        </h3>
        {phase === 'play' && q && !(result && (!cross || result.ok)) && <Countdown left={q.seconds - elapsed} />}
        {phase === 'play' && <span className="pill"><Icon e="⭐" /> {score}</span>}
        {phase !== 'play' && best > 0 && <span className="pill"><Icon e="🏆" /> {best}</span>}
      </div>
      {!api && <p className="muted">{t('gm.noServer')}</p>}
      {api && phase === 'ready' && (
        <>
          <p>
            {t('gm.soloRules', { n: qs.length })} {live && t('gm.withClass')}
          </p>
          <button className="primary" onClick={begin}>
            <Icon e="▶" /> {t('ia.play')}
          </button>
        </>
      )}
      {phase === 'play' && q && (
        <>
          <p className="muted">
            {t('gm.question', { n: i + 1, m: qs.length })}
          </p>
          <GameQuestion key={i} q={q} lang={lang} onAnswer={answer} result={result} progress={Math.min(1, elapsed / q.seconds)} disabled={(!!result && !cross) || timeUp} />
          {result && (
            <div className="task-foot">
              <span className={`gm-verdict ${result.ok ? 'ok' : 'bad'}`}>
                {result.ok ? <><Icon e="✅" /> {t('gm.right')}</> : result.frac > 0 ? <><Icon e="🟡" /> {t('gm.partly')}</> : <><Icon e="❌" /> {t('gm.wrong')}</>} {result.pts > 0 && `+${result.pts}`}
              </span>
              <span style={{ flex: 1 }} />
              <button className="primary" onClick={next}>
                {i + 1 >= qs.length ? t('gm.finish') : t('p.next')} <Icon e="▶" />
              </button>
            </div>
          )}
        </>
      )}
      {phase === 'end' && (
        <div className="gm-end">
          <Bilgek size={72} />
          <div>
            <div className="gm-score"><Icon e="⭐" /> {score}</div>
            <div>{t('gm.rightOf', { n: right, m: qs.length })}</div>
            {goal > 0 && right >= goal && <div><Icon e="🏅" /> {t('ia.goalReached')}</div>}
            <button onClick={begin}>↺ {t('ia.again')}</button>
          </div>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  )
}

/** The class game on a student screen: question → «answer taken» → right/wrong with points → final score. */
export function GameOverlay(props: { item: Interactive; game: GameState; me?: Control['me']; lang: Lang; offset: number; api: GameApi }) {
  const { item, game, me, lang, offset, api } = props
  const { t } = useTranslation()
  const now = useServerNow(offset, 250)
  const q = gameQuestions(item)[game.q]
  const [sent, setSent] = useState<number | null>(null)
  const [words, setWords] = useState<boolean[] | undefined>()
  const [err, setErr] = useState('')
  const elapsed = (now - Date.parse(game.at)) / 1000
  const left = game.seconds - elapsed
  const answered = sent === game.q || !!me?.answered
  const cross = q?.type === 'crossword'
  const send = async (a: unknown) => {
    try {
      const r = await api.live!(item.id, game.q, a)
      setSent(game.q)
      setWords(r.words_ok)
      setErr('')
    } catch (e) {
      setErr((e as { status?: number }).status === 409 ? t('gm.timeUp') : t('gm.noServer'))
    }
  }
  if (!q) return null
  return (
    <div className="attention gm-overlay">
      <div className="gm-top">
        <b>
          <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
        </b>
        <span className="muted">{game.phase !== 'end' && t('gm.question', { n: game.q + 1, m: game.count })}</span>
        <span style={{ flex: 1 }} />
        {game.phase === 'question' && <Countdown left={left} />}
        <span className="pill"><Icon e="⭐" /> {me?.score ?? 0}</span>
      </div>
      {game.phase === 'question' && (!answered || cross) && left > 0 && (
        <GameQuestion key={game.q} q={q} lang={lang} onAnswer={send} progress={Math.min(1, elapsed / game.seconds)} result={cross && words ? { words_ok: words } : null} />
      )}
      {game.phase === 'question' && answered && !cross && <div className="gm-wait"><Icon e="⏳" /> {t('gm.taken')}</div>}
      {game.phase === 'question' && !answered && left <= 0 && <div className="gm-wait"><Icon e="⌛" /> {t('gm.timeUp')}</div>}
      {game.phase === 'reveal' && (
        <div className="gm-wait">
          {me?.last ? (
            <>
              <div className={`gm-verdict big ${me.last.ok ? 'ok' : 'bad'}`}>
                {me.last.ok ? <><Icon e="✅" /> {t('gm.right')}</> : me.last.frac > 0 ? <><Icon e="🟡" /> {t('gm.partly')}</> : <><Icon e="❌" /> {t('gm.wrong')}</>}
              </div>
              {me.last.pts > 0 && <div className="gm-score">+{me.last.pts}</div>}
            </>
          ) : (
            <div>{t('gm.noAnswer')}</div>
          )}
          <p className="muted"><Icon e="👀" /> {t('gm.lookAtBoard')}</p>
        </div>
      )}
      {game.phase === 'end' && (
        <div className="gm-wait">
          <Bilgek size={110} />
          <h2>{t('gm.over')}</h2>
          <div className="gm-score"><Icon e="⭐" /> {me?.score ?? 0}</div>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </div>
  )
}
