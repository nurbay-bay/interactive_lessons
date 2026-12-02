/** An interactive on the projector: health exercises get «start for everyone», the others show what the
 * class did — counts, lights, phrases and inventions without names. */
import './interactives.css'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Interactive, Lang, Lesson } from '../lesson/types'
import { iconOf, inventorParts, isGame, isHealth, isReflection, txt } from './catalog'
import { gameQuestions } from './gameModel'
import { WordCloudView } from './WordCloud'
import { healthSteps, totalSeconds } from './healthSteps'
import { InventionCard } from './Special'
import { Icon } from '../ui/Icon'

const LIGHT: Record<string, string> = { green: '🟢', yellow: '🟡', red: '🔴' }
type V = Record<string, unknown>

export function ProjectorInteractive(props: {
  item: Interactive
  lesson: Pick<Lesson, 'interactives'>
  lang: Lang
  values: unknown[]
  onRun?: () => void
  /** where the projector remembers hidden words of a word cloud */
  storeKey?: string
}) {
  const { item, lang, onRun, storeKey } = props
  const { t } = useTranslation()
  const values = props.values.filter((v): v is V => !!v && typeof v === 'object')
  const head = (
    <div className="pj-inter-head">
      <b>
        <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
      </b>
      {item.minutes ? <span className="muted"> · {item.minutes} {t('t.min')}</span> : null}
      <span style={{ flex: 1 }} />
      {!isHealth(item.template) && values.length > 0 && <span className="pill"><Icon e="👥" /> {values.length}</span>}
    </div>
  )

  if (isHealth(item.template)) {
    const steps = healthSteps(item)
    return (
      <section className="pj-task pj-inter">
        {head}
        <ol className="pj-list">
          {steps.map((s, i) => (
            <li key={i}>
              <Icon e={s.icon} /> {txt(s.text, lang)}
            </li>
          ))}
        </ol>
        {onRun && (
          <button className="primary pj-run" onClick={onRun}>
            <Icon e="▶" /> {t('ia.runAll')} · {Math.round(totalSeconds(steps) / 6) / 10} {t('t.min')}
          </button>
        )}
      </section>
    )
  }

  if (isGame(item.template)) {
    const n = gameQuestions(item).length
    return (
      <section className="pj-task pj-inter">
        {head}
        <p className="pj-lead">{t('gm.pjAbout', { n })}</p>
        {onRun && (
          <button className="primary pj-run" onClick={onRun}>
            <Icon e="▶" /> {t('gm.playAll')}
          </button>
        )}
      </section>
    )
  }

  let body: ReactNode = null
  if (item.template === 'word_cloud') {
    body = <WordCloudView values={values} storeKey={storeKey ?? `bilimall:cloud:${item.id}`} />
  } else if (isReflection(item.template)) {
    const counts = { green: 0, yellow: 0, red: 0 } as Record<string, number>
    for (const v of values) if (typeof v.light === 'string' && v.light in counts) counts[v.light]++
    const texts = values.map((v) => String(v.text ?? '').trim()).filter(Boolean).slice(0, 12)
    const scored = values.filter((v) => typeof v.score === 'number')
    body = (
      <>
        {values.some((v) => v.light) && (
          <div className="pj-big pj-lights">
            {Object.entries(counts).map(([k, n]) => (
              <span key={k}>
                <Icon e={LIGHT[k]} /> {n}
              </span>
            ))}
            {scored.length > 0 && item.template !== 'traffic_light' && (
              <span className="muted pj-avg">⌀ {(scored.reduce((s, v) => s + Number(v.score), 0) / scored.length).toFixed(1)}</span>
            )}
          </div>
        )}
        {texts.length > 0 && (
          <ul className="pj-phrases">
            {texts.map((x, i) => (
              <li key={i}>«{x}»</li>
            ))}
          </ul>
        )}
      </>
    )
  } else if (item.template === 'which_first') {
    const scores = values.map((v) => Number(v.best ?? v.score ?? 0))
    const reached = values.filter((v) => v.reached).length
    body = scores.length ? (
      <p className="pj-lead">
        {t('ia.pjPlayed', { n: scores.length })} · ⌀ {(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)} · <Icon e="🏆" /> {Math.max(...scores)}
        {reached ? <> · <Icon e="⭐" /> {reached}</> : ''}
      </p>
    ) : null
  } else if (item.template === 'abacus' || item.template === 'timeline_explorer') {
    const done = values.filter((v) => v.done).length
    body = values.length ? <p className="pj-lead"><Icon e="✅" /> {t('ia.pjDone', { n: done })}</p> : null
  } else if (item.template === 'inventor_lab') {
    const parts = inventorParts(item)
    body = (
      <div className="pj-inventions">
        {values.slice(0, 9).map((v, i) => (
          <InventionCard key={i} parts={parts} value={v as { choices?: number[]; name?: string; text?: string }} lang={lang} />
        ))}
      </div>
    )
  }
  return (
    <section className="pj-task pj-inter">
      {head}
      {body ?? <p className="muted">{t('ia.pjWorking')}</p>}
    </section>
  )
}
