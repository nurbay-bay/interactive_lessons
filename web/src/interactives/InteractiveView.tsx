/** One interactive on the student's lesson page: picks the component by template (catalog.ts). */
import './interactives.css'
import { useTranslation } from 'react-i18next'
import { Bilgek } from '../Bilgek'
import type { Interactive, Lang, Lesson } from '../lesson/types'
import { TEMPLATES, isGame, isHealth, isReflection, txt } from './catalog'
import { GameCard, type GameApi } from './Games'
import { WordCloudInput } from './WordCloud'
import { HealthCard } from './Health'
import { ReflectionView } from './Reflections'
import { Abacus, InventorLab, Timeline, WhichFirst } from './Special'
import { Icon } from '../ui/Icon'

export function InteractiveView(props: {
  item: Interactive
  lesson: Pick<Lesson, 'interactives'>
  lang: Lang
  saved?: unknown
  onSave: (v: unknown) => Promise<unknown>
  /** games: how answers reach the server (none in a ZIP lesson) */
  gameApi?: GameApi
}) {
  const { item, lesson, lang, saved, onSave, gameApi } = props
  const { t } = useTranslation()
  if (isHealth(item.template)) return <HealthCard item={item} lang={lang} />
  if (isGame(item.template)) return <GameCard item={item} lang={lang} api={gameApi} saved={saved} />
  if (item.template === 'word_cloud') return <WordCloudInput item={item} lang={lang} saved={saved} onSave={onSave} />
  if (isReflection(item.template)) return <ReflectionView item={item} lang={lang} saved={saved} onSave={onSave} />
  switch (item.template) {
    case 'abacus':
      return <Abacus item={item} lang={lang} saved={saved} onSave={onSave} />
    case 'timeline_explorer':
      return <Timeline item={item} lang={lang} saved={saved} onSave={onSave} />
    case 'which_first':
      return <WhichFirst item={item} lesson={lesson} lang={lang} saved={saved} onSave={onSave} />
    case 'inventor_lab':
      return <InventorLab item={item} lang={lang} saved={saved} onSave={onSave} />
  }
  return (
    <div className="card interactive-stub">
      <Bilgek size={48} />
      <div>
        <b>
          <Icon e={TEMPLATES[item.template]?.icon ?? '🎲'} /> {txt(item.title, lang)}
        </b>
        {item.minutes ? <span className="muted"> · {item.minutes} {t('t.min')}</span> : null}
        <div className="muted">{t('p.interactiveSoon', { name: item.template })}</div>
      </div>
    </div>
  )
}
