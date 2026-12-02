/** КСП export profiles: which parts of the plan a school wants, in what order and under what names. */
import type { Lang } from '../lesson/types'

export type DocLang = Lang | 'both'
export type Txt = { ru?: string; kz?: string }

/** Rows of the header table (label | value). */
export const HEADER_IDS = [
  'school', 'section', 'teacher', 'date', 'class', 'topic', 'objectives', 'goals',
  'criteria', 'language_goals', 'values', 'cross_links', 'prior_knowledge', 'safety',
] as const
/** Parts of the document after the header table. */
export const BODY_IDS = [
  'flow', 'differentiation', 'glossary', 'descriptors', 'scale', 'key', 'printables', 'homework', 'reflection',
] as const
export type HeaderId = (typeof HEADER_IDS)[number]
export type BodyId = (typeof BODY_IDS)[number]

export type Section = {
  id: string // HeaderId | BodyId | "custom_<n>"
  on: boolean
  title?: Txt // teacher's own name for the section; empty = default
  text?: Txt // custom header rows only: fixed text of the row
}

export type KspProfile = {
  id: string
  name: string
  school: string // empty = school name from settings
  teacher: string // empty = teacher name from settings
  lang: DocLang // default language of the file
  flow: 'phase' | 'stage' // «Ход урока»: one row per phase (as in the example) or per stage
  docTitle?: Txt
  header: Section[]
  body: Section[]
}

export const DEFAULT_TITLES: Record<HeaderId | BodyId | 'doc', { ru: string; kz: string }> = {
  doc: { ru: 'Краткосрочный (поурочный) план', kz: 'Қысқа мерзімді (сабақ) жоспар' },
  school: { ru: 'Школа', kz: 'Мектеп' },
  section: { ru: 'Раздел', kz: 'Бөлім' },
  teacher: { ru: 'ФИО педагога', kz: 'Педагогтің аты-жөні' },
  date: { ru: 'Дата', kz: 'Күні' },
  class: { ru: 'Класс', kz: 'Сынып' },
  topic: { ru: 'Тема урока', kz: 'Сабақтың тақырыбы' },
  objectives: { ru: 'Цели обучения в соответствии с учебной программой', kz: 'Оқу бағдарламасына сәйкес оқу мақсаттары' },
  goals: { ru: 'Цели урока', kz: 'Сабақтың мақсаттары' },
  criteria: { ru: 'Критерии оценивания', kz: 'Бағалау критерийлері' },
  language_goals: { ru: 'Языковые цели', kz: 'Тілдік мақсаттар' },
  values: { ru: 'Привитие ценностей', kz: 'Құндылықтарды дарыту' },
  cross_links: { ru: 'Межпредметные связи', kz: 'Пәнаралық байланыс' },
  prior_knowledge: { ru: 'Предварительные знания', kz: 'Алдыңғы білім' },
  safety: { ru: 'Техника безопасности', kz: 'Қауіпсіздік техникасы' },
  flow: { ru: 'Ход урока', kz: 'Сабақтың барысы' },
  differentiation: { ru: 'Дифференциация', kz: 'Саралау' },
  glossary: { ru: 'Глоссарий', kz: 'Глоссарий' },
  descriptors: { ru: 'Дескрипторы и баллы', kz: 'Дескрипторлар және балдар' },
  scale: { ru: 'Перевод в 10-балльную шкалу', kz: '10 балдық шкалаға айналдыру' },
  key: { ru: 'Ключ ответов (для учителя)', kz: 'Жауаптар кілті (мұғалімге)' },
  printables: { ru: 'Приложение', kz: 'Қосымша' },
  homework: { ru: 'Домашнее задание', kz: 'Үй тапсырмасы' },
  reflection: { ru: 'Рефлексия учителя', kz: 'Мұғалімнің рефлексиясы' },
}

// Default form = the teacher's sample КСП (5 кл., «История вычислительной техники»):
// no «Критерии» / «Языковые цели», no school row, appendices with key and scale.
const HEADER_OFF = new Set<string>(['school', 'criteria', 'language_goals', 'safety'])
const BODY_OFF = new Set<string>(['differentiation', 'glossary', 'reflection'])

export function defaultProfile(id = 'default', name = 'Основной'): KspProfile {
  return {
    id,
    name,
    school: '',
    teacher: '',
    lang: 'kz',
    flow: 'phase',
    header: HEADER_IDS.map((x) => ({ id: x, on: !HEADER_OFF.has(x) })),
    body: BODY_IDS.map((x) => ({ id: x, on: !BODY_OFF.has(x) })),
  }
}

export const isCustom = (id: string) => id.startsWith('custom_')

/** Bring a stored profile up to date: add sections that appeared later (switched off), drop unknown ones. */
export function normalizeProfile(raw: Partial<KspProfile> & { id: string }): KspProfile {
  const base = defaultProfile(raw.id, raw.name || 'Профиль')
  const merge = (saved: Section[] | undefined, ids: readonly string[], allowCustom: boolean) => {
    const known = (saved ?? []).filter((s) => s && (ids.includes(s.id) || (allowCustom && isCustom(s.id))))
    const seen = new Set(known.map((s) => s.id))
    const added = ids.filter((x) => !seen.has(x)).map((x) => ({ id: x, on: false }))
    return [...known.map((s) => ({ ...s, on: !!s.on })), ...added]
  }
  return {
    ...base,
    ...raw,
    lang: raw.lang === 'ru' || raw.lang === 'kz' || raw.lang === 'both' ? raw.lang : base.lang,
    flow: raw.flow === 'stage' ? 'stage' : 'phase',
    header: raw.header ? merge(raw.header, HEADER_IDS, true) : base.header,
    body: raw.body ? merge(raw.body, BODY_IDS, false) : base.body,
  }
}

/** Section title in a language: teacher's rename, else the default. */
export function titleOf(s: Pick<Section, 'id' | 'title'>, lang: Lang): string {
  const own = s.title?.[lang]?.trim()
  if (own) return own
  return (DEFAULT_TITLES as Record<string, { ru: string; kz: string }>)[s.id]?.[lang] ?? ''
}

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
