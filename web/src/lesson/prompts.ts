import lessonPrompt from '../../../docs/prompts/lesson.md?raw'
import planPrompt from '../../../docs/prompts/quarter-plan.md?raw'
import type { KtpLesson, PlanLesson, QuarterPlan } from './plan'

const strip = (s: string) => s.replace(/^<!--[\s\S]*?-->\s*---\s*/, '')

/** Lesson prompt for the AI chat, without the leading note meant for humans. */
export const LESSON_PROMPT = strip(lessonPrompt)
export const PLAN_PROMPT = strip(planPrompt)

export const PLATFORM_TOOLS =
  'тесты и задания платформы (выбор, верно/неверно, порядок, сопоставление, распределение, ввод ответа, чек-лист учителя), ' +
  'интерактивы (разминки, рефлексия, физминутки), python (редактор кода с автотестами), excel (электронная таблица с автопроверкой формул и диаграмм), ' +
  'html (редактор HTML/CSS с живым просмотром и автопроверкой), robot (виртуальный робот: программа из блоков, 3D-поле, датчики, автопроверка); в разработке (не использовать): scratch, raster, vector, 3d, logic, sql'

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in values ? String(values[k]) : m))
}

const objLine = (k: KtpLesson) => k.objectives.map((o) => `${o.code} ${o.text.ru}`).join('; ')
const assess = (a: KtpLesson['assessment']) => (a ? (a.kind === 'sor' ? `СОР №${a.n}` : 'СОЧ') : '')

export function quarterPlanPrompt(p: {
  grade: number
  quarter: number
  variant: 'normal' | 'light'
  ktp: KtpLesson[]
  prev: KtpLesson[]
  notes?: string
}): string {
  const rows = p.ktp
    .map((k) => `${k.n} · ${k.section.ru} · ${k.topic.ru} / ${k.topic.kz} · ${objLine(k)}${k.assessment ? ` · ${assess(k.assessment)}` : ''}`)
    .join('\n')
  const prev = p.prev.length ? p.prev.slice(-3).map((k) => `${k.n} ${k.topic.ru}`).join('; ') : '—'
  return fill(PLAN_PROMPT, {
    grade: p.grade,
    quarter: p.quarter,
    lessons_count: p.ktp.length,
    variant: p.variant,
    tools: PLATFORM_TOOLS,
    prev_quarter: prev,
    teacher_notes: p.notes || '—',
    ktp_rows: rows,
  })
}

export function lessonPromptFromPlan(p: {
  plan: QuarterPlan
  lesson: PlanLesson
  ktp: KtpLesson[]
  number: number
  duration?: number
  notes?: string
}): string {
  const { plan, lesson } = p
  const k = p.ktp.find((x) => x.n === lesson.ktp_n)
  const idx = plan.lessons.indexOf(lesson)
  const neighbour = (l?: PlanLesson) => (l ? `№${l.ktp_n} «${l.topic.ru}»` : '—')
  const text = (code: string) => p.ktp.flatMap((x) => x.objectives).find((o) => o.code === code)?.text.ru ?? ''
  const main = lesson.objectives.filter((o) => o.level !== 'assessment' || lesson.assessment !== 'none')
  return fill(LESSON_PROMPT, {
    grade: plan.grade,
    quarter: plan.quarter,
    number: p.number,
    duration: p.duration ?? 45,
    section: k ? `${k.section.ru} / ${k.section.kz}` : '',
    topic: `${lesson.topic.ru} / ${lesson.topic.kz}`,
    objectives: main.map((o) => `${o.code} ${text(o.code)} (уровень: ${o.level})`).join('; ') || '—',
    review_objectives: '— (если нужно повторение прошлой темы — выбери сам из предыдущих уроков)',
    plan_row: `${lesson.summary?.ru ?? ''}${lesson.homework ? ` ДЗ по плану: ${lesson.homework.ru}` : ''}`,
    prev_lesson: neighbour(plan.lessons[idx - 1]),
    next_lesson: neighbour(plan.lessons[idx + 1]),
    variant: plan.variant,
    assessment: lesson.assessment === 'none' ? 'fo' : lesson.assessment,
    tools: lesson.tools.length ? lesson.tools.join(', ') : PLATFORM_TOOLS,
    teacher_notes: p.notes || '—',
  })
}
