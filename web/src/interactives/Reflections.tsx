/** Reflection interactives. Each saves a ReflectionValue: «light» goes to the 🚦 column of the board, the report
 * and the projector; «text» is what the student wrote (on the projector — without names). */
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Interactive, L10n, Lang } from '../lesson/types'
import { FINISH_STARTERS, TARGET_SECTORS, iconOf, lightOf, txt, type ReflectionValue } from './catalog'
import { Icon } from '../ui/Icon'

type Props = { item: Interactive; lang: Lang; saved?: unknown; onSave: (v: ReflectionValue) => Promise<unknown> }

const L = (ru: string, kz: string): L10n => ({ ru, kz })
const LADDER = [
  L('Пока ничего не понял(а)', 'Әзірге ештеңе түсінбедім'),
  L('Понял(а) немного', 'Аздап түсіндім'),
  L('Понял(а), но нужна помощь', 'Түсіндім, бірақ көмек керек'),
  L('Могу сделать сам(а)', 'Өзім істей аламын'),
  L('Могу объяснить другому', 'Басқаға түсіндіре аламын'),
]
const EMOJI = ['😢', '🙁', '😐', '🙂', '😄']
const EMOJI_LABELS = [
  L('Очень трудно', 'Өте қиын'),
  L('Трудно', 'Қиын'),
  L('Нормально', 'Қалыпты'),
  L('Хорошо', 'Жақсы'),
  L('Отлично!', 'Тамаша!'),
]
const TREE = [
  { light: 'green', icon: '🍎', label: L('Всё получилось', 'Бәрі шықты') },
  { light: 'yellow', icon: '🌸', label: L('Получилось, но есть вопросы', 'Шықты, бірақ сұрақтарым бар') },
  { light: 'red', icon: '🍃', label: L('Пока не получилось', 'Әзірге шықпады') },
] as const
const THREE_TWO_ONE = [
  { n: 3, label: L('Я узнал(а)', 'Мен білдім') },
  { n: 2, label: L('Было интересно', 'Қызықты болды') },
  { n: 1, label: L('Хочу спросить', 'Сұрағым келеді') },
]

/** Card frame + «Send» button shared by all reflections. */
function Frame({ item, lang, ready, value, onSave, saved, children }: Props & { ready: boolean; value: ReflectionValue; children: ReactNode }) {
  const { t } = useTranslation()
  const [done, setDone] = useState(!!saved)
  const [busy, setBusy] = useState(false)
  return (
    <div className="card rf">
      <h3 style={{ marginTop: 0 }}>
        <Icon e={iconOf(item.template)} /> {txt(item.title, lang)}
      </h3>
      {children}
      <div className="task-foot">
        <span style={{ flex: 1 }}>{done && <><Icon e="✅" /> {t('p.saved')}</>}</span>
        <button
          className="primary"
          disabled={!ready || busy}
          onClick={() => {
            setBusy(true)
            onSave(value).then(() => setDone(true)).finally(() => setBusy(false))
          }}
        >
          {t('p.send')}
        </button>
      </div>
    </div>
  )
}

function Comment({ label, value, onChange }: { label?: string; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  return (
    <label style={{ display: 'block', marginTop: 10 }}>
      {label || t('ia.comment')}
      <textarea className="answer-box small" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

export function ReflectionView(props: Props) {
  const { item, lang, saved } = props
  const p = item.params as Record<string, unknown>
  const s = (saved ?? {}) as ReflectionValue & Record<string, unknown>
  const [v, setV] = useState<ReflectionValue & Record<string, unknown>>(s)
  const set = (patch: Record<string, unknown>) => setV((x) => ({ ...x, ...patch }))
  const comment = (label?: unknown) => <Comment label={txt(label, lang)} value={String(v.text ?? '')} onChange={(text) => set({ text })} />

  switch (item.template) {
    case 'traffic_light': {
      const lights = [
        ['green', '🟢', p.green ?? L('Всё понятно', 'Бәрі түсінікті')],
        ['yellow', '🟡', p.yellow ?? L('Есть вопросы', 'Сұрақтарым бар')],
        ['red', '🔴', p.red ?? L('Нужна помощь', 'Көмек керек')],
      ] as const
      return (
        <Frame {...props} ready={!!v.light} value={v}>
          <div className="rf-col">
            {lights.map(([k, icon, label]) => (
              <button key={k} className={v.light === k ? 'primary' : ''} onClick={() => set({ light: k })} style={{ textAlign: 'left' }}>
                <Icon e={icon} /> {txt(label, lang)}
              </button>
            ))}
          </div>
          {p.finish_sentence ? comment(p.finish_sentence) : null}
        </Frame>
      )
    }
    case 'emoji_scale': {
      const labels = (p.labels as unknown[]) ?? EMOJI_LABELS
      const n = labels.length
      return (
        <Frame {...props} ready={!!v.score} value={v}>
          <div className="rf-emoji" role="radiogroup">
            {labels.map((label, i) => (
              <button
                key={i}
                role="radio"
                aria-checked={v.score === i + 1}
                className={v.score === i + 1 ? 'on' : ''}
                onClick={() => set({ score: i + 1, light: lightOf(i + 1, n) })}
              >
                <span className="rf-big"><Icon e={EMOJI[Math.round((i * (EMOJI.length - 1)) / Math.max(1, n - 1))]} size="1.6em" /></span>
                <span>{txt(label, lang)}</span>
              </button>
            ))}
          </div>
          {comment(p.finish_sentence)}
        </Frame>
      )
    }
    case 'success_ladder': {
      const labels = (p.labels as unknown[]) ?? LADDER
      const n = labels.length
      return (
        <Frame {...props} ready={!!v.score} value={v}>
          <div className="rf-ladder" role="radiogroup">
            {labels
              .map((label, i) => (
                <button
                  key={i}
                  role="radio"
                  aria-checked={v.score === i + 1}
                  className={v.score === i + 1 ? 'on' : ''}
                  style={{ marginLeft: `${i * 6}%` }}
                  onClick={() => set({ score: i + 1, light: lightOf(i + 1, n) })}
                >
                  <b>{i + 1}</b> {txt(label, lang)} {v.score === i + 1 && <Icon e="🧗" />}
                </button>
              ))
              .reverse()}
          </div>
          {comment(p.finish_sentence)}
        </Frame>
      )
    }
    case 'success_tree':
      return (
        <Frame {...props} ready={!!v.light} value={v}>
          <div className="rf-tree">
            <div className="rf-tree-pic" aria-hidden>
              <Icon e="🌳" />{(() => { const ic = TREE.find((x) => x.light === v.light)?.icon; return ic ? <Icon e={ic} /> : null })()}
            </div>
            <div className="rf-col">
              {TREE.map((x) => (
                <button key={x.light} className={v.light === x.light ? 'primary' : ''} onClick={() => set({ light: x.light })} style={{ textAlign: 'left' }}>
                  <Icon e={x.icon} /> {txt(x.label, lang)}
                </button>
              ))}
            </div>
          </div>
          {comment(p.finish_sentence)}
        </Frame>
      )
    case 'target': {
      const sectors = (p.sectors as unknown[]) ?? TARGET_SECTORS
      const scores = (v.scores as number[] | undefined) ?? sectors.map(() => 0)
      const setScore = (i: number, sc: number) => {
        const next = scores.map((x, k) => (k === i ? sc : x))
        const filled = next.filter(Boolean)
        const avg = filled.length ? filled.reduce((a, b) => a + b, 0) / filled.length : 0
        set({ scores: next, score: Math.round(avg * 10) / 10, light: lightOf(avg, 4) })
      }
      return (
        <Frame {...props} ready={scores.every(Boolean)} value={v}>
          <Target sectors={sectors.map((x) => txt(x, lang))} scores={scores} onPick={setScore} />
          {comment(p.finish_sentence)}
        </Frame>
      )
    }
    case 'three_two_one': {
      const prompts = (p.prompts as unknown[]) ?? THREE_TWO_ONE.map((x) => x.label)
      const lists = [(v.three as string[]) ?? ['', '', ''], (v.two as string[]) ?? ['', ''], (v.one as string[]) ?? ['']]
      const setLine = (g: number, i: number, val: string) => {
        const next = lists.map((l, k) => (k === g ? l.map((x, j) => (j === i ? val : x)) : l))
        const text = next.map((l, k) => `${3 - k}) ${l.filter((x) => x.trim()).join('; ')}`).filter((x) => x.length > 3).join(' | ')
        set({ three: next[0], two: next[1], one: next[2], text })
      }
      return (
        <Frame {...props} ready={lists.every((l) => l.some((x) => x.trim()))} value={v}>
          {lists.map((l, g) => (
            <fieldset key={g} className="rf-321">
              <legend>
                <b>{3 - g}</b> · {txt(prompts[g], lang)}
              </legend>
              {l.map((x, i) => (
                <input key={i} value={x} onChange={(e) => setLine(g, i, e.target.value)} aria-label={`${txt(prompts[g], lang)} ${i + 1}`} />
              ))}
            </fieldset>
          ))}
        </Frame>
      )
    }
    case 'finish_sentence': {
      const starters = (p.starters as unknown[]) ?? FINISH_STARTERS
      const st = typeof v.starter === 'number' ? v.starter : -1
      const answer = String(v.answer ?? '')
      const compose = (i: number, a: string) => set({ starter: i, answer: a, text: i >= 0 ? `${txt(starters[i], lang).replace(/…$/, '')} ${a}`.trim() : a })
      return (
        <Frame {...props} ready={st >= 0 && !!answer.trim()} value={v}>
          <div className="pj-chips rf-chips">
            {starters.map((x, i) => (
              <button key={i} className={st === i ? 'primary' : ''} onClick={() => compose(i, answer)}>
                {txt(x, lang)}
              </button>
            ))}
          </div>
          {st >= 0 && <textarea className="answer-box small" value={answer} onChange={(e) => compose(st, e.target.value)} placeholder={txt(starters[st], lang)} />}
        </Frame>
      )
    }
  }
  return null
}

/** A target: rings 4 (center, «fully») … 1 (edge); one sector per criterion. */
function Target({ sectors, scores, onPick }: { sectors: string[]; scores: number[]; onPick: (i: number, s: number) => void }) {
  const n = sectors.length
  const R = 100
  const ring = (k: number) => (R * (5 - k)) / 4 // score k: outer radius
  const pt = (r: number, a: number) => `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`
  const arc = (i: number, k: number) => {
    const a0 = (2 * Math.PI * i) / n - Math.PI / 2
    const a1 = (2 * Math.PI * (i + 1)) / n - Math.PI / 2
    const r1 = ring(k)
    const r0 = k === 4 ? 0 : ring(k + 1)
    const big = a1 - a0 > Math.PI ? 1 : 0
    return `M ${pt(r0, a0)} L ${pt(r1, a0)} A ${r1} ${r1} 0 ${big} 1 ${pt(r1, a1)} L ${pt(r0, a1)} ${r0 ? `A ${r0} ${r0} 0 ${big} 0 ${pt(r0, a0)}` : ''} Z`
  }
  return (
    <div className="rf-target">
      <svg viewBox="-104 -104 208 208" role="group">
        {sectors.map((name, i) =>
          [1, 2, 3, 4].map((k) => (
            <path
              key={`${i}-${k}`}
              d={arc(i, k)}
              className={`rf-t r${k} ${scores[i] === k ? 'on' : ''}`}
              onClick={() => onPick(i, k)}
              role="button"
              aria-label={`${name}: ${k}`}
            />
          )),
        )}
        {sectors.map((_, i) => {
          const a = (2 * Math.PI * (i + 0.5)) / n - Math.PI / 2
          return (
            <text key={i} x={(R * 0.87 * Math.cos(a)).toFixed(1)} y={(R * 0.87 * Math.sin(a)).toFixed(1)} className="rf-t-num">
              {i + 1}
            </text>
          )
        })}
      </svg>
      <ol className="rf-target-legend">
        {sectors.map((name, i) => (
          <li key={i}>
            {name} {scores[i] ? <b>· {scores[i]}/4</b> : <span className="muted">· ?</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}
