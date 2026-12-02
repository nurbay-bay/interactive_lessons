/** The class game on the projector: the question with a countdown and how many answered; then the solution
 * with the split of answers; at the end the class result (the top-5 with names only if the teacher turns it on). */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { ControlIn, GameStats } from '../api'
import { useServerNow, type GameState } from '../lesson/control'
import type { Interactive, L10n, Lang } from '../lesson/types'
import { Markdown } from '../student/Markdown'
import { iconOf, txt } from './catalog'
import { Picture } from './GameQuestion'
import { TILES, gameQuestions } from './gameModel'
import { Icon } from '../ui/Icon'

export function ProjectorGame(props: {
  item: Interactive
  game: GameState
  stats: GameStats | null
  present: number
  lang: Lang
  offset: number
  send: (b: ControlIn) => void
}) {
  const { item, game, stats, present, lang, offset, send } = props
  const { t } = useTranslation()
  const now = useServerNow(offset, 250)
  const qs = gameQuestions(item)
  const q = qs[game.q]
  const elapsed = (now - Date.parse(game.at)) / 1000
  const left = game.seconds - elapsed
  const answered = stats?.answered ?? 0
  // time is over or everyone answered: show the answer (both the board and the projector may send it — the server takes one)
  const revealed = useRef(-1)
  useEffect(() => {
    if (game.phase !== 'question' || revealed.current === game.q) return
    if (left <= 0 || (present > 0 && answered >= present && q?.type !== 'crossword')) {
      revealed.current = game.q
      send({ game_step: 'reveal', q: game.q })
    }
  }, [left, answered, present, game.phase, game.q, q?.type, send])
  if (!q) return null
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const sol = stats?.solution
  const correct = Array.isArray(sol?.correct) ? sol!.correct : null
  const dist = stats?.dist ?? []
  const maxDist = Math.max(1, ...dist)

  if (game.phase === 'end') {
    const per = stats?.per_question ?? []
    return (
      <div className="pg pg-end">
        <h1>
          <Icon e="🏁" /> {txt(item.title, lang)} — {t('gm.results')}
        </h1>
        <div className="pg-end-grid">
          <section>
            <div className="pj-big"><Icon e="⭐" /> {stats?.avg_score ?? 0}</div>
            <div className="muted">{t('gm.avgScore', { n: stats?.players ?? 0 })}</div>
            {per.map((p, i) => (
              <div key={i} className="pj-row">
                <span className="pj-label">
                  {i + 1}. {tx(qs[i]?.text).replace(/[#*`_>]/g, '').slice(0, 50)}
                </span>
                <span className="pj-meter">
                  <span style={{ width: `${(p ?? 0) * 100}%` }} />
                </span>
                <b>{p === null ? '—' : `${Math.round(p * 100)}%`}</b>
              </div>
            ))}
          </section>
          <section>
            {stats?.top ? (
              <ol className="pg-top">
                {stats.top.map((x, i) => (
                  <li key={i}>
                    <span>{i < 3 ? <Icon e={['🥇', '🥈', '🥉'][i]} /> : `${i + 1}.`}</span> {x.name} <b>{x.score}</b>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">{t('gm.noRating')}</p>
            )}
          </section>
        </div>
        <div className="pg-actions">
          <button onClick={() => send({ leaderboard: !game.board })}><Icon e="🏆" /> {game.board ? t('gm.hideTop') : t('gm.showTop')}</button>
          <button className="primary" onClick={() => send({ game: '' })}>
            ■ {t('gm.close')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="pg">
      <div className="pg-head">
        <span>
          <Icon e={iconOf(item.template)} /> {txt(item.title, lang)} · {t('gm.question', { n: game.q + 1, m: game.count })}
        </span>
        <span style={{ flex: 1 }} />
        <span className="pg-answered">
          <Icon e="👥" /> {answered}/{present}
        </span>
        {game.phase === 'question' && <span className={`pg-timer ${left <= 5 ? 'soon' : ''}`}>{Math.max(0, Math.ceil(left))}</span>}
      </div>
      <div className="pg-q">
        <Markdown text={tx(q.text)} />
      </div>
      {(q.type === 'single' || q.type === 'multi') && (
        <div className={`gq-tiles n${q.options?.length ?? 0}`}>
          {q.options?.map((o, i) => (
            <div key={i} className={`gq-tile ${TILES[i % TILES.length].cls} ${correct ? ((correct as number[]).includes(i) ? 'right' : 'wrong') : ''}`}>
              <span className="gq-shape">{TILES[i % TILES.length].shape}</span>
              <span>{o[lang]}</span>
              {game.phase === 'reveal' && (
                <span className="pg-count">
                  <span style={{ width: `${(dist[i] / maxDist) * 100}%` }} />
                  <b>{dist[i] ?? 0}</b>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {q.type === 'order' && (
        <ul className="pj-chips">
          {(game.phase === 'reveal' && correct ? (correct as L10n[]) : (q.items ?? []).map((x) => x.text)).map((x, i) => (
            <li key={i}>
              {game.phase === 'reveal' && `${i + 1}. `}
              {x[lang]}
            </li>
          ))}
        </ul>
      )}
      {q.type === 'match' &&
        (game.phase === 'reveal' && correct ? (
          <ul className="pg-pairs">
            {(correct as { left: L10n; right: L10n }[]).map((p, i) => (
              <li key={i}>
                {p.left[lang]} — <b>{p.right[lang]}</b>
              </li>
            ))}
          </ul>
        ) : (
          <div className="pj-match">
            <ol>{q.left?.map((l, i) => <li key={i}>{l[lang]}</li>)}</ol>
            <ol type="a">{q.right?.map((r) => <li key={r.key}>{r.text[lang]}</li>)}</ol>
          </div>
        ))}
      {q.type === 'text' && (
        <>
          <Picture q={q} progress={game.phase === 'reveal' ? 1 : Math.min(1, elapsed / game.seconds)} lang={lang} />
          {game.phase === 'reveal' && typeof sol?.correct === 'string' && <div className="pg-answer">{sol.correct}</div>}
        </>
      )}
      {q.type === 'crossword' && <p className="pj-lead"><Icon e="✏️" /> {t('gm.crossOnPcs', { n: q.grid?.[lang].words.length ?? 0 })}</p>}
      {game.phase === 'reveal' && (
        <p className="pj-lead">
          <Icon e="✅" /> {t('gm.rightCount', { n: stats?.right ?? 0, m: answered })}
          {sol?.explain && <span> · <Icon e="💡" /> {tx(sol.explain)}</span>}
        </p>
      )}
      <div className="pg-actions">
        {game.phase === 'question' ? (
          <button onClick={() => send({ game_step: 'reveal', q: game.q })}><Icon e="👁" /> {t('gm.reveal')}</button>
        ) : (
          <button className="primary" onClick={() => send({ game_step: 'next', q: game.q })}>
            {game.q + 1 >= game.count ? <><Icon e="🏁" /> {t('gm.results')}</> : <>{t('gm.nextQ')} <Icon e="▶" /></>}
          </button>
        )}
        <button onClick={() => send({ game: '' })}>■ {t('ia.stop')}</button>
      </div>
    </div>
  )
}
