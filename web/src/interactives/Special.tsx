/** Lesson tools and games: abacus, timeline, «what came first?», inventor lab. Not graded: the result is saved
 * for the teacher (projector — without names) and later for badges. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Interactive, Lang, Lesson } from '../lesson/types'
import { iconOf, inventorParts, parseStop, pickPair, txt, whichItems, type Stop } from './catalog'
import { Icon, Rich } from '../ui/Icon'

type Props = { item: Interactive; lang: Lang; saved?: unknown; onSave: (v: unknown) => Promise<unknown> }

function Head({ item, lang, right }: { item: Interactive; lang: Lang; right?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="task-head">
      <h3 style={{ margin: 0, flex: 1 }}>
        <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
        {item.minutes ? <span className="muted" style={{ fontWeight: 400, fontSize: '0.8em' }}> · {item.minutes} {t('t.min')}</span> : null}
      </h3>
      {right}
    </div>
  )
}

// --- abacus ------------------------------------------------------------------------------------------

const PLACES = [
  { ru: 'единицы', kz: 'бірліктер' },
  { ru: 'десятки', kz: 'ондықтар' },
  { ru: 'сотни', kz: 'жүздіктер' },
  { ru: 'тысячи', kz: 'мыңдықтар' },
]

export function Abacus({ item, lang, saved, onSave }: Props) {
  const { t } = useTranslation()
  const p = item.params
  const targets = ((p.targets as unknown[]) ?? (p.target !== undefined ? [p.target] : [])).map(Number)
  const rows = Math.max(2, String(Math.max(0, ...targets)).length + (targets.length ? 0 : 2))
  const [digits, setDigits] = useState<number[]>(() => Array(rows).fill(0))
  const [solved, setSolved] = useState(() => Number((saved as { solved?: number })?.solved ?? 0))
  const value = digits.reduce((s, d, i) => s + d * 10 ** i, 0)
  const goal = targets[solved]
  const hit = goal !== undefined && value === goal
  useEffect(() => {
    if (!hit) return
    const next = solved + 1
    const id = setTimeout(() => {
      setSolved(next)
      if (next < targets.length) setDigits(Array(rows).fill(0)) // the last number stays on the abacus
      onSave({ solved: next, total: targets.length, done: next >= targets.length }).catch(() => {})
    }, 1200)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hit])
  const click = (row: number, bead: number) => setDigits((d) => d.map((v, i) => (i !== row ? v : bead < v ? bead : bead + 1)))
  return (
    <div className="card">
      <Head item={item} lang={lang} right={<button onClick={() => setDigits(Array(rows).fill(0))}>↺ {t('ia.reset')}</button>} />
      {goal !== undefined ? (
        <p>
          {t('ia.abacusGoal')} <b className="ab-goal">{goal}</b>
          {targets.length > 1 && <span className="muted"> · {solved + 1}/{targets.length}</span>}
        </p>
      ) : targets.length ? (
        <p className="ok-note"><Icon e="✅" /> {t('ia.abacusDone')}</p>
      ) : null}
      <div className="abacus" role="group" aria-label={txt(item.title, lang)}>
        {[...digits.keys()].reverse().map((row) => (
          <div key={row} className="ab-row">
            <span className="ab-place">{txt(PLACES[row] ?? `10^${row}`, lang)}</span>
            <span className="ab-wire">
              {Array.from({ length: 10 }, (_, b) => (
                <button
                  key={b}
                  className={`ab-bead ${b < digits[row] ? 'moved' : ''} ${b === 4 || b === 5 ? 'mid' : ''} ${b === digits[row] ? 'gap' : ''}`}
                  aria-label={`${txt(PLACES[row] ?? '', lang)} ${b + 1}`}
                  onClick={() => click(row, b)}
                />
              ))}
            </span>
            <b className="ab-digit">{digits[row]}</b>
          </div>
        ))}
      </div>
      <p className={`ab-value ${hit ? 'ok' : ''}`} role="status">
        {t('ia.abacusValue')}: <b>{value}</b> {hit && <Icon e="✅" />}
      </p>
    </div>
  )
}

// --- timeline -----------------------------------------------------------------------------------------

export function Timeline({ item, lang, saved, onSave }: Props) {
  const { t } = useTranslation()
  const stops: Stop[] = useMemo(() => ((item.params.stops as unknown[]) ?? []).map(parseStop), [item])
  const [cur, setCur] = useState(0)
  const [seen, setSeen] = useState<Set<number>>(() => new Set((saved as { done?: boolean })?.done ? stops.map((_, i) => i) : [0]))
  const reported = useRef(!!(saved as { done?: boolean })?.done)
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current?.children[cur]?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [cur])
  const go = (i: number) => {
    setCur(i)
    setSeen((s) => new Set(s).add(i))
  }
  useEffect(() => {
    if (reported.current || seen.size < stops.length) return
    reported.current = true
    onSave({ visited: seen.size, done: true }).catch(() => {})
  }, [seen, stops.length, onSave])
  const s = stops[cur]
  if (!s) return null
  return (
    <div className="card">
      <Head item={item} lang={lang} right={<span className="pill"><Icon e="👣" /> {seen.size}/{stops.length}</span>} />
      <div className="tl-strip" role="tablist" ref={strip}>
        {stops.map((x, i) => (
          <button key={i} role="tab" aria-selected={i === cur} className={`tl-stop ${i === cur ? 'cur' : ''} ${seen.has(i) ? 'seen' : ''}`} onClick={() => go(i)}>
            <span className="tl-dot">{x.icon ? <Icon e={x.icon} /> : seen.has(i) ? '●' : '○'}</span>
            <span className="tl-year">{x.year ?? '…'}</span>
            <span className="tl-name">{txt(x.title, lang)}</span>
          </button>
        ))}
      </div>
      <div className="tl-card" role="tabpanel">
        <div className="tl-card-year">{s.year ?? ''}</div>
        <h3>{txt(s.title, lang)}</h3>
        {s.text && <p>{txt(s.text, lang)}</p>}
      </div>
      <div className="task-foot">
        <button disabled={cur === 0} onClick={() => go(cur - 1)}>
          <Icon e="◀" /> {t('ia.earlier')}
        </button>
        <span style={{ flex: 1 }} />
        {seen.size >= stops.length && <span className="ok-note"><Icon e="✅" /> {t('ia.timelineDone')}</span>}
        <button className="primary" disabled={cur >= stops.length - 1} onClick={() => go(cur + 1)}>
          {t('ia.later')} <Icon e="▶" />
        </button>
      </div>
    </div>
  )
}

// --- what came first? --------------------------------------------------------------------------------

export function WhichFirst({ item, lesson, lang, saved, onSave }: Props & { lesson: Pick<Lesson, 'interactives'> }) {
  const { t } = useTranslation()
  const items = useMemo(() => whichItems(item, lesson), [item, lesson])
  const seconds = Number(item.params.seconds) || 60
  const goal = Number(item.params.goal) || 0
  const [phase, setPhase] = useState<'ready' | 'play' | 'end'>('ready')
  const [pair, setPair] = useState<[Stop, Stop]>(() => pickPair(items))
  const [score, setScore] = useState(0)
  const [total, setTotal] = useState(0)
  const [flash, setFlash] = useState<'ok' | 'bad' | null>(null)
  const [ends, setEnds] = useState(0)
  const [now, setNow] = useState(0)
  const [best, setBest] = useState(() => Number((saved as { best?: number })?.best ?? 0))
  useEffect(() => {
    if (phase !== 'play') return
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [phase])
  const left = Math.max(0, Math.ceil((ends - now) / 1000))
  useEffect(() => {
    if (phase !== 'play' || now < ends) return
    setPhase('end')
    const b = Math.max(best, score)
    setBest(b)
    onSave({ score, total, best: b, goal, reached: goal > 0 && score >= goal }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now])
  const start = () => {
    setScore(0)
    setTotal(0)
    setPair(pickPair(items))
    setEnds(Date.now() + seconds * 1000)
    setNow(Date.now())
    setPhase('play')
  }
  const answer = (i: 0 | 1) => {
    if (flash) return
    const ok = (pair[i].year ?? 0) <= (pair[1 - i].year ?? 0)
    setFlash(ok ? 'ok' : 'bad')
    setTotal((x) => x + 1)
    if (ok) setScore((x) => x + 1)
    setTimeout(
      () => {
        setFlash(null)
        setPair(pickPair(items))
      },
      ok ? 500 : 1300,
    )
  }
  return (
    <div className="card">
      <Head item={item} lang={lang} right={phase === 'play' ? <span className={`timer-pill ${left <= 10 ? 'soon' : ''}`}><Icon e="⏱" /> {left}</span> : best ? <span className="pill"><Icon e="🏆" /> {best}</span> : null} />
      {phase === 'ready' && (
        <>
          <p>{t('ia.whichRules', { s: seconds })}{goal ? ` ${t('ia.whichGoal', { n: goal })}` : ''}</p>
          <button className="primary" onClick={start}><Icon e="▶" /> {t('ia.play')}</button>
        </>
      )}
      {phase === 'play' && (
        <>
          <p className="muted">{t('ia.whichAsk')}</p>
          <div className={`wf-pair ${flash ?? ''}`}>
            {pair.map((s, i) => (
              <button key={i} className="wf-card" onClick={() => answer(i as 0 | 1)}>
                <span>{txt(s.title, lang)}</span>
                {flash && <span className="wf-year">{s.year}</span>}
              </button>
            ))}
          </div>
          <p role="status">
            <Icon e="✅" /> {score} / {total}
          </p>
        </>
      )}
      {phase === 'end' && (
        <>
          <p className="wf-result" role="status">
            {t('ia.whichResult', { score, total })} {goal > 0 && score >= goal && <><Icon e="⭐" /> {t('ia.goalReached')}</>}
          </p>
          <button onClick={start}>↺ {t('ia.again')}</button>
        </>
      )}
    </div>
  )
}

// --- inventor lab ---------------------------------------------------------------------------------------

export function InventorLab({ item, lang, saved, onSave }: Props) {
  const { t } = useTranslation()
  const parts = inventorParts(item)
  const s = (saved ?? {}) as { choices?: number[]; name?: string; text?: string }
  const [choices, setChoices] = useState<number[]>(s.choices ?? parts.map(() => -1))
  const [name, setName] = useState(s.name ?? '')
  const [text, setText] = useState(s.text ?? '')
  const [done, setDone] = useState(!!saved)
  const ready = choices.every((c) => c >= 0) && name.trim().length > 0
  return (
    <div className="card">
      <Head item={item} lang={lang} />
      {parts.map((part, i) => (
        <div key={i} className="il-part">
          <b>{txt(part.name, lang)}</b>
          <div className="pj-chips rf-chips">
            {part.options.map((o, k) => (
              <button key={k} className={choices[i] === k ? 'primary' : ''} onClick={() => setChoices(choices.map((c, j) => (j === i ? k : c)))}>
                {txt(o, lang)}
              </button>
            ))}
          </div>
        </div>
      ))}
      <label className="il-part">
        <b>{t('ia.inventionName')}</b>
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="il-part">
        {t('ia.inventionText')}
        <textarea className="answer-box small" value={text} maxLength={400} onChange={(e) => setText(e.target.value)} />
      </label>
      {ready && <InventionCard parts={parts} value={{ choices, name, text }} lang={lang} />}
      <div className="task-foot">
        <span style={{ flex: 1 }}>{done && <><Icon e="✅" /> {t('p.saved')}</>}</span>
        <button className="primary" disabled={!ready} onClick={() => onSave({ choices, name: name.trim(), text: text.trim() }).then(() => setDone(true))}>
          {t('p.send')}
        </button>
      </div>
    </div>
  )
}

export function InventionCard({ parts, value, lang }: { parts: { name: unknown; options: unknown[] }[]; value: { choices?: number[]; name?: string; text?: string }; lang: Lang }) {
  return (
    <div className="il-card">
      <b><Icon e="💡" /> {value.name}</b>
      <div className="muted"><Rich>{(value.choices ?? []).map((c, i) => txt(parts[i]?.options[c], lang)).filter(Boolean).join(' · ')}</Rich></div>
      {value.text && <div>{value.text}</div>}
    </div>
  )
}
