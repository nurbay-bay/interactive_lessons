/** Physical minutes, eye gymnastics, neuro gymnastics: built-in sets (the lesson may give its own `steps`)
 * and the clock that tells which step is on — the same on the projector and every student screen. */
import type { Interactive, L10n } from '../lesson/types'
import type { Text } from './catalog'

/** anim: CSS animation of the picture (index.css .hx-*); eye exercises move a dot instead. */
export type Step = { text: Text; seconds: number; icon: string; anim?: string }

const S = (ru: string, kz: string, icon: string, anim?: string, seconds?: number) => ({ text: { ru, kz } as L10n, icon, anim, seconds })

const DEFAULTS: Record<string, { seconds: number; steps: ReturnType<typeof S>[] }> = {
  physminute: {
    seconds: 15,
    steps: [
      S('Встаньте. Потянитесь вверх, поднимитесь на носочки.', 'Тұрыңдар. Жоғары созылып, аяқтың ұшына көтеріліңдер.', '🙆', 'up'),
      S('Наклоны влево и вправо — по 4 раза.', 'Солға және оңға еңкею — 4 реттен.', '🤸', 'side'),
      S('Руки на пояс. Повороты корпуса влево и вправо.', 'Қол белде. Денені солға және оңға бұру.', '🔄', 'turn'),
      S('Круги плечами вперёд, потом назад.', 'Иықты алға, сосын артқа айналдыру.', '💪', 'shoulders'),
      S('Шаг на месте, колени выше!', 'Орнымызда адымдаймыз, тізе жоғары!', '🏃', 'march'),
      S('Вдох — руки вверх, выдох — руки вниз. Садитесь.', 'Дем ал — қол жоғары, дем шығар — қол төмен. Отырыңдар.', '🧘', 'breathe'),
    ],
  },
  eye_gym: {
    seconds: 10,
    steps: [
      S('Голова неподвижна. Следи глазами за точкой: влево — вправо.', 'Бас қозғалмайды. Нүктені көзбен бақыла: солға — оңға.', '👀', 'eye-h'),
      S('Вверх — вниз.', 'Жоғары — төмен.', '👀', 'eye-v'),
      S('По кругу.', 'Шеңбер бойымен.', '👀', 'eye-circle'),
      S('По диагонали.', 'Диагональ бойымен.', '👀', 'eye-diag'),
      S('Крепко зажмурься и открой глаза — 5 раз.', 'Көзіңді қатты жұмып, аш — 5 рет.', '😣', 'blink'),
      S('Посмотри вдаль, в окно… теперь на кончик носа.', 'Алысқа, терезеге қара… енді мұрныңның ұшына қара.', '🪟', 'far'),
      S('Закрой глаза и отдохни.', 'Көзіңді жұмып, демал.', '😌', 'breathe'),
    ],
  },
  neuro_gym: {
    seconds: 20,
    steps: [
      S('«Колечко»: по очереди соединяй большой палец с остальными — обеими руками.', '«Сақина»: бас бармақты басқа саусақтармен кезекпен қос — екі қолмен.', '👌', 'pulse'),
      S('«Кулак — ребро — ладонь» на парте. Потом другой рукой.', '«Жұдырық — қыры — алақан» партада. Сосын екінші қолмен.', '✊', 'pulse'),
      S('«Ухо — нос»: левая рука на носу, правая — на левом ухе. Хлопок — поменяй руки!', '«Құлақ — мұрын»: сол қол мұрында, оң қол сол құлақта. Шапалақ — қолды ауыстыр!', '👂', 'side'),
      S('«Зеркальное рисование»: рисуй в воздухе двумя руками одинаковые круги.', '«Айналық сурет»: екі қолмен ауада бірдей шеңбер сал.', '✍️', 'turn'),
      S('«Перекрёстные шаги»: правый локоть к левому колену, потом наоборот.', '«Айқас қадамдар»: оң шынтақ сол тізеге, сосын керісінше.', '🦵', 'march'),
    ],
  },
}

/** The steps of a health interactive: its own params.steps or the built-in set. */
export function healthSteps(item: Pick<Interactive, 'template' | 'params'>): Step[] {
  const d = DEFAULTS[item.template] ?? DEFAULTS.physminute
  const base = Number(item.params?.seconds) || d.seconds
  const own = Array.isArray(item.params?.steps) ? (item.params.steps as unknown[]) : null
  if (!own) return d.steps.map((s) => ({ ...s, seconds: s.seconds ?? base }))
  return own.map((x, i) => {
    const o = x && typeof x === 'object' && 'text' in (x as object) ? (x as { text: Text; seconds?: number; icon?: string; anim?: string }) : { text: x as Text }
    const fallback = d.steps[i % d.steps.length]
    return { text: o.text, seconds: Number(o.seconds) || base, icon: o.icon ?? fallback.icon, anim: o.anim ?? fallback.anim }
  })
}

export const totalSeconds = (steps: Step[]) => steps.reduce((s, x) => s + x.seconds, 0)

/** Which step is on `elapsed` seconds after the start, and how long it still lasts. */
export function runAt(steps: Step[], elapsed: number): { index: number; left: number; done: boolean } {
  let t = Math.max(0, elapsed)
  for (let i = 0; i < steps.length; i++) {
    if (t < steps[i].seconds) return { index: i, left: steps[i].seconds - t, done: false }
    t -= steps[i].seconds
  }
  return { index: steps.length - 1, left: 0, done: true }
}
