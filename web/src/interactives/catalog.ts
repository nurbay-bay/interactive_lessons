/** Library of lesson interactives (spec: docs/lesson-format.md §2.5). No DOM here: the converter uses it too.
 * Interactives are never graded; what a student did is saved as-is (server: sessions.py /interactive). */
import type { Interactive, L10n, Lang, Lesson } from '../lesson/types'

export type Kind = 'warmup' | 'reflection' | 'health' | 'special'

export const TEMPLATES: Record<string, { kind: Kind; ready: boolean; icon: string }> = {
  // warm-ups and games
  quiz_race: { kind: 'warmup', ready: true, icon: '🏁' },
  true_false_race: { kind: 'warmup', ready: true, icon: '✅' },
  odd_one_out: { kind: 'warmup', ready: true, icon: '🧩' },
  match_race: { kind: 'warmup', ready: true, icon: '🔗' },
  order_race: { kind: 'warmup', ready: true, icon: '🔢' },
  which_first: { kind: 'warmup', ready: true, icon: '⏳' },
  word_cloud: { kind: 'warmup', ready: true, icon: '☁️' },
  guess_picture: { kind: 'warmup', ready: true, icon: '🖼️' },
  crossword: { kind: 'warmup', ready: true, icon: '✏️' },
  // reflection
  traffic_light: { kind: 'reflection', ready: true, icon: '🚦' },
  three_two_one: { kind: 'reflection', ready: true, icon: '3️⃣' },
  success_ladder: { kind: 'reflection', ready: true, icon: '📶' },
  finish_sentence: { kind: 'reflection', ready: true, icon: '💬' },
  emoji_scale: { kind: 'reflection', ready: true, icon: '😊' },
  success_tree: { kind: 'reflection', ready: true, icon: '🌳' },
  target: { kind: 'reflection', ready: true, icon: '🎯' },
  // health
  physminute: { kind: 'health', ready: true, icon: '🤸' },
  eye_gym: { kind: 'health', ready: true, icon: '👁️' },
  neuro_gym: { kind: 'health', ready: true, icon: '🧠' },
  // lesson-specific tools
  abacus: { kind: 'special', ready: true, icon: '🧮' },
  timeline_explorer: { kind: 'special', ready: true, icon: '🕰️' },
  inventor_lab: { kind: 'special', ready: true, icon: '💡' },
}

/** Games the class plays together (server: games.py): the answers stay on the server. */
export const GAMES = ['quiz_race', 'true_false_race', 'odd_one_out', 'order_race', 'match_race', 'guess_picture', 'crossword']
export const isGame = (template: string) => GAMES.includes(template)
export const isHealth = (template: string) => TEMPLATES[template]?.kind === 'health'
export const isReflection = (template: string) => TEMPLATES[template]?.kind === 'reflection'
export const iconOf = (template: string) => TEMPLATES[template]?.icon ?? '🎲'

/** Params may be plain text (same in both languages) or {ru, kz}. */
export type Text = string | L10n
export function txt(v: unknown, lang: Lang): string {
  if (v == null) return ''
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    return String(o[lang] ?? o.ru ?? o.kz ?? '')
  }
  return String(v)
}
const isText = (v: unknown) =>
  typeof v === 'string' || typeof v === 'number' || (!!v && typeof v === 'object' && typeof (v as L10n).ru === 'string')

/** What every reflection saves: the light feeds the 🚦 column, the report and the projector. */
export type ReflectionValue = { light?: 'green' | 'yellow' | 'red'; score?: number; text?: string; [k: string]: unknown }
/** 1..max self-rating → traffic light (top third green, bottom third red). */
export function lightOf(score: number, max: number): 'green' | 'yellow' | 'red' {
  const r = max > 1 ? (score - 1) / (max - 1) : 1
  return r >= 2 / 3 ? 'green' : r > 1 / 3 ? 'yellow' : 'red'
}

// --- timeline / which_first -----------------------------------------------------------------------

export type Stop = { title: Text; year?: number; text?: Text; icon?: string }
/** «Паскалина 1642» → {title: «Паскалина», year: 1642}; objects are taken as they are. */
export function parseStop(v: unknown): Stop {
  if (v && typeof v === 'object' && 'title' in (v as object)) {
    const o = v as Record<string, unknown>
    return { title: o.title as Text, year: o.year != null ? Number(o.year) : undefined, text: o.text as Text | undefined, icon: o.icon as string | undefined }
  }
  const s = typeof v === 'object' ? (v as L10n) : String(v ?? '')
  const ru = typeof s === 'string' ? s : s.ru
  const m = /^(.*?)\s+(\d{3,4})$/.exec(ru.trim())
  if (!m) return { title: s }
  const strip = (x: string) => x.replace(/\s+\d{3,4}$/, '').trim()
  return { title: typeof s === 'string' ? m[1] : { ...s, ru: strip(s.ru), kz: strip(s.kz) }, year: Number(m[2]) }
}

/** Items for «what came first?»: its own `items`, or the dated stops of a timeline in the same lesson. */
export function whichItems(item: Interactive, lesson: Pick<Lesson, 'interactives'>): Stop[] {
  const own = Array.isArray(item.params.items) ? (item.params.items as unknown[]) : null
  const src = own ?? Object.values(lesson.interactives).filter((x) => x.template === 'timeline_explorer').flatMap((x) => (x.params.stops as unknown[]) ?? [])
  return src.map((x) => {
    if (x && typeof x === 'object' && 'text' in (x as object) && !('title' in (x as object)))
      return { title: (x as { text: Text }).text, year: Number((x as { year: unknown }).year) }
    return parseStop(x)
  }).filter((s) => Number.isFinite(s.year))
}

// --- defaults ------------------------------------------------------------------------------------

export const FINISH_STARTERS: L10n[] = [
  { ru: 'Сегодня я узнал(а)…', kz: 'Бүгін мен білдім…' },
  { ru: 'Было трудно…', kz: 'Қиын болды…' },
  { ru: 'Я понял(а), что…', kz: 'Мен түсіндім…' },
  { ru: 'Теперь я могу…', kz: 'Енді мен істей аламын…' },
  { ru: 'Меня удивило…', kz: 'Мені таң қалдырды…' },
  { ru: 'Мне понравилось…', kz: 'Маған ұнады…' },
]
export const TARGET_SECTORS: L10n[] = [
  { ru: 'Я понял(а) тему', kz: 'Тақырыпты түсіндім' },
  { ru: 'Я работал(а) активно', kz: 'Белсенді жұмыс істедім' },
  { ru: 'Мне было интересно', kz: 'Маған қызық болды' },
  { ru: 'Я справился(ась) с заданиями', kz: 'Тапсырмаларды орындадым' },
]
export const INVENTOR_PARTS: { name: L10n; options: L10n[] }[] = [
  { name: { ru: 'Форма', kz: 'Пішіні' }, options: [
    { ru: '⌚ часы', kz: '⌚ сағат' }, { ru: '👓 очки', kz: '👓 көзілдірік' }, { ru: '💍 кольцо', kz: '💍 жүзік' },
    { ru: '🤖 робот', kz: '🤖 робот' }, { ru: '🎒 рюкзак', kz: '🎒 рюкзак' }, { ru: '🧢 кепка', kz: '🧢 кепка' }] },
  { name: { ru: '«Мозг»', kz: '«Миы»' }, options: [
    { ru: '🧠 искусственный интеллект', kz: '🧠 жасанды интеллект' }, { ru: '⚛️ квантовый процессор', kz: '⚛️ кванттық процессор' },
    { ru: '☁️ облако', kz: '☁️ бұлт' }, { ru: '🧬 биочип', kz: '🧬 биочип' }] },
  { name: { ru: 'Суперспособность', kz: 'Суперқабілеті' }, options: [
    { ru: '🗣️ переводит любой язык', kz: '🗣️ кез келген тілді аударады' }, { ru: '📚 помогает учиться', kz: '📚 оқуға көмектеседі' },
    { ru: '🩺 следит за здоровьем', kz: '🩺 денсаулықты бақылайды' }, { ru: '🌍 показывает 3D-карты', kz: '🌍 3D-карталарды көрсетеді' },
    { ru: '🎨 рисует по мысли', kz: '🎨 ой бойынша сурет салады' }] },
  { name: { ru: 'Питание', kz: 'Қуат көзі' }, options: [
    { ru: '☀️ солнце', kz: '☀️ күн' }, { ru: '🏃 движение', kz: '🏃 қозғалыс' }, { ru: '🔋 вечная батарейка', kz: '🔋 мәңгі батарея' },
    { ru: '💨 ветер', kz: '💨 жел' }] },
]

export const inventorParts = (item: Interactive) =>
  (item.params.parts as { name: unknown; options: unknown[] }[] | undefined) ?? INVENTOR_PARTS

// --- converter checks ----------------------------------------------------------------------------

/** Problems with an interactive's template and params: errors stop saving the lesson. */
export function checkInteractive(item: Interactive, lesson: Pick<Lesson, 'interactives'>): { errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  const p = item.params ?? {}
  const meta = TEMPLATES[item.template]
  if (!meta) {
    errors.push(`Неизвестный шаблон «${item.template}». Есть: ${Object.keys(TEMPLATES).join(', ')}`)
    return { errors, warnings }
  }
  if (!meta.ready) warnings.push(`Шаблон «${item.template}» пока показывается ученику карточкой с названием (игра появится позже)`)
  const list = (k: string) => {
    const v = p[k]
    if (v === undefined) return null
    if (!Array.isArray(v) || !v.length) {
      errors.push(`params.${k}: нужен непустой список`)
      return null
    }
    return v as unknown[]
  }
  switch (item.template) {
    case 'physminute':
    case 'eye_gym':
    case 'neuro_gym': {
      const steps = list('steps')
      steps?.forEach((s, i) => {
        const text = s && typeof s === 'object' && 'text' in (s as object) ? (s as { text: unknown }).text : s
        if (!isText(text)) errors.push(`params.steps[${i + 1}]: нужен текст {ru, kz} или {text: {ru, kz}, seconds: 15}`)
        const sec = (s as { seconds?: unknown })?.seconds
        if (sec !== undefined && !(Number(sec) >= 3 && Number(sec) <= 120)) errors.push(`params.steps[${i + 1}].seconds: от 3 до 120`)
      })
      if (p.seconds !== undefined && !(Number(p.seconds) >= 3 && Number(p.seconds) <= 120)) errors.push('params.seconds: от 3 до 120')
      break
    }
    case 'abacus': {
      const targets = p.targets ?? (p.target !== undefined ? [p.target] : [])
      if (!Array.isArray(targets) || targets.some((x) => !Number.isInteger(Number(x)) || Number(x) < 0 || Number(x) > 9999))
        errors.push('params.target / targets: целые числа от 0 до 9999')
      break
    }
    case 'timeline_explorer': {
      const stops = list('stops')
      if (!stops) errors.push('params.stops: нужен список остановок, например [абак, Паскалина 1642]')
      stops?.forEach((s, i) => {
        if (s && typeof s === 'object' && 'title' in (s as object) ? !isText((s as Stop).title) : !isText(s))
          errors.push(`params.stops[${i + 1}]: нужен текст или {title, year, text}`)
      })
      break
    }
    case 'which_first': {
      list('items')
      const n = whichItems(item, lesson).length
      if (n < 3) errors.push('Нужно 3+ событий с годом: params.items: [{text: {ru, kz}, year: 1642}] или лента времени (timeline_explorer) с годами в уроке')
      else if (new Set(whichItems(item, lesson).map((s) => s.year)).size < 2) errors.push('params.items: годы должны различаться')
      if (p.seconds !== undefined && !(Number(p.seconds) >= 15 && Number(p.seconds) <= 600)) errors.push('params.seconds: от 15 до 600')
      break
    }
    case 'traffic_light':
      for (const k of ['green', 'yellow', 'red', 'finish_sentence']) if (p[k] !== undefined && !isText(p[k])) errors.push(`params.${k}: нужен текст {ru, kz}`)
      break
    case 'finish_sentence':
      list('starters')?.forEach((s, i) => !isText(s) && errors.push(`params.starters[${i + 1}]: нужен текст {ru, kz}`))
      break
    case 'target': {
      const sectors = list('sectors')
      if (sectors && sectors.length > 6) errors.push('params.sectors: не больше 6 секторов')
      sectors?.forEach((s, i) => !isText(s) && errors.push(`params.sectors[${i + 1}]: нужен текст {ru, kz}`))
      break
    }
    case 'success_ladder':
    case 'emoji_scale':
      list('labels')?.forEach((s, i) => !isText(s) && errors.push(`params.labels[${i + 1}]: нужен текст {ru, kz}`))
      break
    case 'inventor_lab':
      list('parts')?.forEach((part, i) => {
        const o = (part ?? {}) as { name?: unknown; options?: unknown }
        if (!isText(o.name) || !Array.isArray(o.options) || o.options.length < 2) errors.push(`params.parts[${i + 1}]: нужны name и options (2+ варианта)`)
      })
      break
    case 'quiz_race': {
      const qs = list('questions')
      if (!qs) errors.push('params.questions: нужен список вопросов [{text, options: [...], correct: 0}]')
      qs?.forEach((x, i) => {
        const o = (x ?? {}) as { text?: unknown; options?: unknown[]; correct?: unknown }
        const n = Array.isArray(o.options) ? o.options.length : 0
        const right = Array.isArray(o.correct) ? o.correct : [o.correct ?? 0]
        if (!isText(o.text)) errors.push(`params.questions[${i + 1}].text: нужен текст вопроса`)
        if (n < 2 || n > 6) errors.push(`params.questions[${i + 1}].options: от 2 до 6 вариантов`)
        else if (!right.length || right.some((c) => !Number.isInteger(Number(c)) || Number(c) < 0 || Number(c) >= n))
          errors.push(`params.questions[${i + 1}].correct: номер верного варианта от 0 до ${n - 1} (или список номеров)`)
      })
      break
    }
    case 'true_false_race': {
      const st = list('statements')
      if (!st) errors.push('params.statements: нужен список [{text: {ru, kz}, answer: true}]')
      st?.forEach((x, i) => {
        const o = (x ?? {}) as { text?: unknown; answer?: unknown }
        if (!isText(o.text) || typeof o.answer !== 'boolean') errors.push(`params.statements[${i + 1}]: нужны text и answer: true/false`)
      })
      break
    }
    case 'odd_one_out': {
      const r = list('rounds')
      if (!r) errors.push('params.rounds: нужен список [{items: [4 варианта], odd: 2, why: {ru, kz}}]')
      r?.forEach((x, i) => {
        const o = (x ?? {}) as { items?: unknown[]; odd?: unknown }
        const n = Array.isArray(o.items) ? o.items.length : 0
        if (n < 3 || n > 6) errors.push(`params.rounds[${i + 1}].items: от 3 до 6 вариантов`)
        else if (!Number.isInteger(Number(o.odd)) || Number(o.odd) < 0 || Number(o.odd) >= n) errors.push(`params.rounds[${i + 1}].odd: номер лишнего от 0 до ${n - 1}`)
      })
      break
    }
    case 'order_race': {
      const r = list('rounds')
      if (!r) errors.push('params.rounds: нужен список [{text, items: [в правильном порядке]}]')
      r?.forEach((x, i) => {
        const n = Array.isArray((x as { items?: unknown[] })?.items) ? (x as { items: unknown[] }).items.length : 0
        if (n < 3 || n > 8) errors.push(`params.rounds[${i + 1}].items: от 3 до 8 элементов в правильном порядке`)
      })
      break
    }
    case 'match_race': {
      const r = list('rounds')
      if (!r) errors.push('params.rounds: нужен список [{text, pairs: [{left, right}]}]')
      r?.forEach((x, i) => {
        const pairs = (x as { pairs?: { left?: unknown; right?: unknown }[] })?.pairs
        if (!Array.isArray(pairs) || pairs.length < 2 || pairs.length > 8 || pairs.some((pr) => !isText(pr?.left) || !isText(pr?.right)))
          errors.push(`params.rounds[${i + 1}].pairs: от 2 до 8 пар {left, right}`)
      })
      break
    }
    case 'guess_picture': {
      const r = list('rounds')
      if (!r) errors.push('params.rounds: нужен список [{emoji: "🖥️" или image: https://…, hint: {ru, kz}, answers: {ru: [...], kz: [...]}}]')
      r?.forEach((x, i) => {
        const o = (x ?? {}) as { emoji?: unknown; image?: unknown; answers?: unknown; answer?: unknown }
        if (!o.emoji && !o.image) errors.push(`params.rounds[${i + 1}]: нужен emoji или image`)
        if (!o.answers && !o.answer) errors.push(`params.rounds[${i + 1}].answers: нужны верные ответы`)
        if (typeof o.image === 'string' && /^https?:/.test(o.image)) warnings.push(`params.rounds[${i + 1}].image: картинка из интернета не покажется без сети`)
      })
      break
    }
    case 'crossword': {
      const w = list('words')
      if (!w) errors.push('params.words: нужен список [{answer: {ru, kz}, clue: {ru, kz}}]')
      else if (w.length < 3 || w.length > 15) errors.push('params.words: от 3 до 15 слов')
      w?.forEach((x, i) => {
        const o = (x ?? {}) as { answer?: unknown; clue?: unknown }
        if (!isText(o.answer) || !isText(o.clue)) errors.push(`params.words[${i + 1}]: нужны answer и clue`)
        else for (const lang of ['ru', 'kz'] as const) {
          const a = txt(o.answer, lang).replace(/[^0-9A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/g, '')
          if (a.length < 2 || a.length > 15) errors.push(`params.words[${i + 1}].answer (${lang}): слово от 2 до 15 букв`)
        }
      })
      break
    }
    case 'word_cloud':
      if (p.prompt !== undefined && !isText(p.prompt)) errors.push('params.prompt: нужен текст {ru, kz}')
      if (p.words !== undefined && !(Number(p.words) >= 1 && Number(p.words) <= 5)) errors.push('params.words: от 1 до 5 слов на ученика')
      break
  }
  return { errors, warnings }
}

/** Two events with different years for one round of «what came first?» (`rnd` like Math.random). */
export function pickPair(items: Stop[], rnd: () => number = Math.random): [Stop, Stop] {
  const a = items[Math.floor(rnd() * items.length)]
  const others = items.filter((x) => x.year !== a.year)
  return [a, others[Math.floor(rnd() * others.length)]]
}
