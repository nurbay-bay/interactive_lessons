/** Word cloud: every student sends a few words, the projector shows them sized by how many sent the same word.
 * The teacher can hide a word on the projector with a click (kept in this browser only). */
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Interactive, Lang } from '../lesson/types'
import { iconOf, txt } from './catalog'
import { Icon } from '../ui/Icon'

const maxWords = (item: Interactive) => Math.min(5, Math.max(1, Number((item.params as { words?: number }).words) || 3))
const norm = (w: string) => w.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').slice(0, 30)

export function WordCloudInput({ item, lang, saved, onSave }: { item: Interactive; lang: Lang; saved?: unknown; onSave: (v: unknown) => Promise<unknown> }) {
  const { t } = useTranslation()
  const n = maxWords(item)
  const [words, setWords] = useState<string[]>(() => {
    const w = ((saved as { words?: string[] })?.words ?? []).slice(0, n)
    return [...w, ...Array(n - w.length).fill('')]
  })
  const [done, setDone] = useState(!!saved)
  const filled = words.map((w) => w.trim()).filter(Boolean)
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>
        <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
      </h3>
      <p>{txt(item.params.prompt, lang) || t('gm.cloudPrompt')}</p>
      <div className="wc-inputs">
        {words.map((w, i) => (
          <input key={i} value={w} maxLength={30} aria-label={`${t('gm.word')} ${i + 1}`} onChange={(e) => setWords(words.map((x, k) => (k === i ? e.target.value : x)))} />
        ))}
      </div>
      <div className="task-foot">
        <span style={{ flex: 1 }}>{done && <><Icon e="✅" /> {t('p.saved')}</>}</span>
        <button className="primary" disabled={!filled.length} onClick={() => onSave({ words: filled }).then(() => setDone(true))}>
          {t('p.send')}
        </button>
      </div>
    </div>
  )
}

function readHidden(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]')
  } catch {
    return []
  }
}

export function WordCloudView({ values, storeKey }: { values: unknown[]; storeKey: string }) {
  const { t } = useTranslation()
  const [hidden, setHidden] = useState<string[]>(() => readHidden(storeKey))
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const v of values) {
      const seen = new Set<string>()
      for (const w of (v as { words?: unknown[] })?.words ?? []) {
        const k = norm(String(w))
        if (k && !seen.has(k)) {
          seen.add(k)
          m.set(k, (m.get(k) ?? 0) + 1)
        }
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60)
  }, [values])
  const hide = (w: string) => {
    const next = [...hidden, w]
    setHidden(next)
    try {
      localStorage.setItem(storeKey, JSON.stringify(next))
    } catch {
      /* storage unavailable */
    }
  }
  const shown = counts.filter(([w]) => !hidden.includes(w))
  const top = Math.max(1, ...shown.map(([, n]) => n))
  if (!shown.length) return <p className="muted">{t('gm.cloudEmpty')}</p>
  return (
    <div className="wc-cloud" title={t('gm.cloudHide')}>
      {shown.map(([w, n], i) => (
        <button key={w} className={`wc-word c${i % 5}`} style={{ fontSize: `${0.8 + (1.9 * n) / top}em` }} onClick={() => hide(w)} aria-label={`${w} (${n})`}>
          {w}
          {n > 1 && <sup>{n}</sup>}
        </button>
      ))}
    </div>
  )
}
