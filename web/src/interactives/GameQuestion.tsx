/** One game question to answer: tiles (choice), tap-in-order, tap-pairs, picture guess, crossword.
 * `result` (after the check) highlights the solution. Used alone (GameCard), with the class (GameOverlay) and in preview. */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GameReveal } from '../lesson/control'
import type { L10n, Lang } from '../lesson/types'
import { Markdown } from '../student/Markdown'
import { TILES, wordCells, type CrossGrid, type GQ } from './gameModel'
import { Icon, hasIcon } from '../ui/Icon'

type Props = {
  q: GQ
  lang: Lang
  onAnswer: (answer: unknown) => void
  /** answered (waiting for the result) or time is up */
  disabled?: boolean
  result?: (GameReveal & { ok?: boolean }) | null
  /** 0..1 of the question time passed: the picture gets sharper */
  progress?: number
}

export function GameQuestion(props: Props) {
  const { q, lang } = props
  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  return (
    <div className="gq">
      <div className="gq-text">
        <Markdown text={tx(q.text)} />
      </div>
      {q.type === 'single' || q.type === 'multi' ? (
        <Choice {...props} />
      ) : q.type === 'order' ? (
        <Order {...props} />
      ) : q.type === 'match' ? (
        <Match {...props} />
      ) : q.type === 'text' ? (
        <Guess {...props} />
      ) : (
        <Crossword {...props} />
      )}
      {props.result?.explain && <div className="explain"><Icon e="💡" /> {tx(props.result.explain)}</div>}
    </div>
  )
}

function Choice({ q, lang, onAnswer, disabled, result }: Props) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<number[]>([])
  const multi = q.type === 'multi'
  const correct = Array.isArray(result?.correct) ? (result!.correct as number[]) : null
  const locked = disabled || !!result
  const click = (i: number) => {
    if (locked) return
    if (!multi) {
      setPicked([i])
      onAnswer(i)
    } else setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))
  }
  return (
    <>
      {multi && <p className="muted">{t('gm.chooseN', { n: q.choose })}</p>}
      <div className={`gq-tiles n${q.options?.length ?? 0}`}>
        {q.options?.map((o, i) => (
          <button
            key={i}
            className={`gq-tile ${TILES[i % TILES.length].cls} ${picked.includes(i) ? 'picked' : ''} ${correct ? (correct.includes(i) ? 'right' : 'wrong') : ''}`}
            onClick={() => click(i)}
            disabled={locked && !picked.includes(i) && !correct?.includes(i)}
            aria-pressed={picked.includes(i)}
          >
            <span className="gq-shape" aria-hidden>
              {TILES[i % TILES.length].shape}
            </span>
            <span>{o[lang]}</span>
            {correct?.includes(i) && <span aria-hidden> ✓</span>}
          </button>
        ))}
      </div>
      {multi && !locked && (
        <button className="primary" disabled={!picked.length} onClick={() => onAnswer([...picked].sort((a, b) => a - b))}>
          {t('gm.answer')}
        </button>
      )}
    </>
  )
}

function Order({ q, lang, onAnswer, disabled, result }: Props) {
  const { t } = useTranslation()
  const items = q.items ?? []
  const [seq, setSeq] = useState<string[]>([])
  const locked = disabled || !!result
  const text = (k: string) => items.find((x) => x.key === k)?.text[lang] ?? ''
  return (
    <>
      <p className="muted">{t('gm.orderHint')}</p>
      <ol className="gq-seq">
        {seq.map((k) => (
          <li key={k}>
            <button disabled={locked} onClick={() => setSeq(seq.filter((x) => x !== k))}>
              {text(k)}
            </button>
          </li>
        ))}
      </ol>
      <div className="gq-pool">
        {items
          .filter((x) => !seq.includes(x.key))
          .map((x) => (
            <button key={x.key} disabled={locked} onClick={() => setSeq([...seq, x.key])}>
              {x.text[lang]}
            </button>
          ))}
      </div>
      {!locked && (
        <button className="primary" disabled={seq.length !== items.length} onClick={() => onAnswer(seq)}>
          {t('gm.answer')}
        </button>
      )}
      {Array.isArray(result?.correct) && (
        <div className="gq-solution">
          {result!.ok ? <Icon e="✅" /> : <Icon e="❌" />} {(result!.correct as L10n[]).map((x) => x[lang]).join(' → ')}
        </div>
      )}
    </>
  )
}

function Match({ q, lang, onAnswer, disabled, result }: Props) {
  const { t } = useTranslation()
  const left = q.left ?? []
  const right = q.right ?? []
  const [pairs, setPairs] = useState<Record<number, string>>({})
  const [cur, setCur] = useState<number | null>(null)
  const locked = disabled || !!result
  const used = new Set(Object.values(pairs))
  return (
    <>
      <p className="muted">{t('gm.matchHint')}</p>
      <div className="gq-match">
        <div>
          {left.map((l, i) => (
            <button key={i} disabled={locked} className={`gq-left ${cur === i ? 'picked' : ''}`} onClick={() => setCur(i)}>
              {l[lang]} {pairs[i] && <b>→ {right.find((r) => r.key === pairs[i])?.text[lang]}</b>}
            </button>
          ))}
        </div>
        <div>
          {right.map((r) => (
            <button
              key={r.key}
              disabled={locked || cur === null}
              className={used.has(r.key) ? 'used' : ''}
              onClick={() => {
                if (cur === null) return
                const next = Object.fromEntries(Object.entries(pairs).filter(([, k]) => k !== r.key))
                setPairs({ ...next, [cur]: r.key })
                const free = left.findIndex((_, i) => i !== cur && !(i in next))
                setCur(free >= 0 ? free : null)
              }}
            >
              {r.text[lang]}
            </button>
          ))}
        </div>
      </div>
      {!locked && (
        <button className="primary" disabled={Object.keys(pairs).length !== left.length} onClick={() => onAnswer(pairs)}>
          {t('gm.answer')}
        </button>
      )}
      {Array.isArray(result?.correct) && (
        <div className="gq-solution">
          {result!.ok ? <Icon e="✅" /> : <Icon e="❌" />} {(result!.correct as { left: L10n; right: L10n }[]).map((p) => `${p.left[lang]} — ${p.right[lang]}`).join('; ')}
        </div>
      )}
    </>
  )
}

export function Picture({ q, progress = 1, lang }: { q: GQ; progress?: number; lang: Lang }) {
  const blur = Math.round(Math.max(0, 1 - progress) * 16)
  return (
    <div className="gq-pic">
      <div style={{ filter: blur ? `blur(${blur}px)` : undefined }}>{q.image ? <img src={q.image} alt="" /> : <span className="gq-emoji">{q.emoji && hasIcon(q.emoji) ? <Icon e={q.emoji} size="1em" /> : q.emoji}</span>}</div>
      {q.hint && progress >= 0.5 && <div className="muted"><Icon e="💡" /> {q.hint[lang]}</div>}
    </div>
  )
}

function Guess({ q, lang, onAnswer, disabled, result, progress }: Props) {
  const { t } = useTranslation()
  const [v, setV] = useState('')
  const locked = disabled || !!result
  return (
    <>
      <Picture q={q} progress={result ? 1 : progress} lang={lang} />
      <form
        className="gq-guess"
        onSubmit={(e) => {
          e.preventDefault()
          if (v.trim() && !locked) onAnswer(v.trim())
        }}
      >
        <input value={v} disabled={locked} onChange={(e) => setV(e.target.value)} aria-label={t('gm.yourAnswer')} placeholder={t('gm.yourAnswer')} />
        {!locked && (
          <button className="primary" disabled={!v.trim()}>
            {t('gm.answer')}
          </button>
        )}
      </form>
      {typeof result?.correct === 'string' && (
        <div className="gq-solution">
          {result.ok ? <Icon e="✅" /> : <Icon e="❌" />} {result.correct}
        </div>
      )}
    </>
  )
}

function Crossword({ q, lang, onAnswer, disabled, result }: Props) {
  const { t } = useTranslation()
  const grid = q.grid?.[lang] as CrossGrid
  const [cells, setCells] = useState<Record<string, string>>({})
  const [sel, setSel] = useState(0)
  const ok = useMemo(() => result?.words_ok ?? [], [result])
  const solvedCells = useMemo(() => {
    const s = new Set<string>()
    grid.words.forEach((w, i) => ok[i] && wordCells(w).forEach(([r, c]) => s.add(`${r}:${c}`)))
    return s
  }, [grid, ok])
  const owner = useMemo(() => {
    const m = new Map<string, number[]>()
    grid.words.forEach((w, i) => wordCells(w).forEach(([r, c]) => m.set(`${r}:${c}`, [...(m.get(`${r}:${c}`) ?? []), i])))
    return m
  }, [grid])
  const starts = new Map(grid.words.map((w) => [`${w.row}:${w.col}`, w.n]))
  const active = new Set(wordCells(grid.words[sel] ?? grid.words[0]).map(([r, c]) => `${r}:${c}`))
  const type = (r: number, c: number, ch: string) => {
    const k = `${r}:${c}`
    setCells((x) => ({ ...x, [k]: ch.slice(-1).toUpperCase() }))
    if (!ch) return
    const w = grid.words[sel]
    const list = w ? wordCells(w) : []
    const at = list.findIndex(([rr, cc]) => rr === r && cc === c)
    const next = list[at + 1]
    if (next) (document.querySelector(`[data-cell="${next[0]}:${next[1]}"]`) as HTMLInputElement | null)?.focus()
  }
  const submit = () =>
    onAnswer({ lang, words: Object.fromEntries(grid.words.map((w, i) => [String(i), wordCells(w).map(([r, c]) => cells[`${r}:${c}`] ?? '').join('')])) })
  const all = grid.words.length > 0 && ok.length === grid.words.length && ok.every(Boolean)
  return (
    <div className="cw">
      <div className="cw-grid" style={{ gridTemplateColumns: `repeat(${grid.cols}, var(--cw))` }}>
        {Array.from({ length: grid.rows * grid.cols }, (_, i) => {
          const r = Math.floor(i / grid.cols)
          const c = i % grid.cols
          const k = `${r}:${c}`
          if (!owner.has(k)) return <span key={k} className="cw-void" />
          return (
            <span key={k} className={`cw-cell ${active.has(k) ? 'act' : ''} ${solvedCells.has(k) ? 'ok' : ''}`}>
              {starts.has(k) && <i>{starts.get(k)}</i>}
              <input
                data-cell={k}
                value={cells[k] ?? ''}
                disabled={disabled || solvedCells.has(k)}
                maxLength={2}
                aria-label={k}
                onFocus={() => {
                  const ws = owner.get(k)!
                  if (!ws.includes(sel)) setSel(ws[0])
                }}
                onChange={(e) => type(r, c, e.target.value)}
              />
            </span>
          )
        })}
      </div>
      <ol className="cw-clues">
        {grid.words
          .map((w, i) => ({ w, i }))
          .sort((a, b) => a.w.n - b.w.n || (a.w.dir === 'across' ? -1 : 1))
          .map(({ w, i }) => (
            <li key={i} className={`${i === sel ? 'cur' : ''} ${ok[i] ? 'ok' : ''}`} onClick={() => setSel(i)}>
              <b>
                {w.n}
                {w.dir === 'across' ? '→' : '↓'}
              </b>{' '}
              {w.clue} {ok[i] && <Icon e="✅" />}
            </li>
          ))}
      </ol>
      {!all && !disabled && (
        <button className="primary" onClick={submit}>
          {t('gm.check')}
        </button>
      )}
      {all && <p className="ok-note"><Icon e="✅" /> {t('gm.crossDone')}</p>}
    </div>
  )
}
