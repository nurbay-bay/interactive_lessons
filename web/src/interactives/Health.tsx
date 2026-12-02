/** Physical minute / eye / neuro gymnastics: a guided sequence with a picture, a text and a countdown.
 * Started by the teacher, it runs at the same moment on the projector and every student screen (start time from the server). */
import './interactives.css'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bilgek } from '../Bilgek'
import { useServerNow } from '../lesson/control'
import type { Interactive, Lang } from '../lesson/types'
import { iconOf, txt } from './catalog'
import { healthSteps, runAt, totalSeconds, type Step } from './healthSteps'
import { Icon } from '../ui/Icon'

const EYE = new Set(['eye-h', 'eye-v', 'eye-circle', 'eye-diag'])

function Picture({ step }: { step: Step }) {
  if (step.anim && EYE.has(step.anim))
    return (
      <div className="hx-eyebox" aria-hidden>
        <span className={`hx-dot ${step.anim}`} />
      </div>
    )
  return (
    <div className={`hx-pic hx-${step.anim ?? 'pulse'}`} aria-hidden>
      <Icon e={step.icon} size="1em" />
    </div>
  )
}

/** The running sequence. `startedAt` — ms of the server clock (or local clock with offset 0). */
export function HealthRun(props: { item: Interactive; lang: Lang; startedAt: number; offset: number; big?: boolean; onStop?: () => void }) {
  const { item, lang, startedAt, offset, big, onStop } = props
  const { t } = useTranslation()
  const now = useServerNow(offset, 250)
  const steps = healthSteps(item)
  const elapsed = (now - startedAt) / 1000
  const { index, left, done } = runAt(steps, elapsed)
  const step = steps[index]
  return (
    <div className={`hx-run ${big ? 'big' : ''}`} role="timer">
      <div className="hx-top">
        <b>
          <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
        </b>
        <span style={{ flex: 1 }} />
        {!done && (
          <span className="muted">
            {index + 1}/{steps.length}
          </span>
        )}
        {onStop && (
          <button onClick={onStop} aria-label={t('ia.stop')}>
            ■ {t('ia.stop')}
          </button>
        )}
      </div>
      {done ? (
        <div className="hx-done">
          <Bilgek size={big ? 160 : 96} />
          <h2>{t('ia.wellDone')}</h2>
        </div>
      ) : (
        <>
          {elapsed < 0 ? <div className="hx-pic"><Icon e="⏳" /></div> : <Picture key={index} step={step} />}
          <p className="hx-text">{txt(step.text, lang)}</p>
          <div className="hx-left">{Math.ceil(left)}</div>
          <div className="hx-dots">
            {steps.map((_, i) => (
              <span key={i} className={i < index ? 'past' : i === index ? 'cur' : ''} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** On the lesson page: what the exercise is; the student may run it on their own (at home, self-paced). */
export function HealthCard({ item, lang }: { item: Interactive; lang: Lang }) {
  const { t } = useTranslation()
  const [start, setStart] = useState<number | null>(null)
  const steps = healthSteps(item)
  if (start !== null)
    return (
      <div className="card">
        <HealthRun item={item} lang={lang} startedAt={start} offset={0} onStop={() => setStart(null)} />
      </div>
    )
  return (
    <div className="card hx-card">
      <div className="hx-card-pic"><Icon e={iconOf(item.template)} /></div>
      <div style={{ flex: 1 }}>
        <b>{txt(item.title, lang)}</b>
        <span className="muted">
          {' '}
          · {Math.round(totalSeconds(steps) / 6) / 10} {t('t.min')}
        </span>
        <ol className="hx-list">
          {steps.map((s, i) => (
            <li key={i}>{txt(s.text, lang)}</li>
          ))}
        </ol>
      </div>
      <button className="primary" onClick={() => setStart(Date.now())}>
        <Icon e="▶" /> {t('ia.start')}
      </button>
    </div>
  )
}

/** Covers the student screen while the teacher's exercise runs; gone a few seconds after the end. */
export function HealthOverlay({ item, lang, at, offset }: { item: Interactive; lang: Lang; at: string; offset: number }) {
  const now = useServerNow(offset, 1000)
  const total = totalSeconds(healthSteps(item))
  if ((now - Date.parse(at)) / 1000 > total + 4) return null
  return (
    <div className="attention hx-overlay">
      <HealthRun item={item} lang={lang} startedAt={Date.parse(at)} offset={offset} big />
    </div>
  )
}
