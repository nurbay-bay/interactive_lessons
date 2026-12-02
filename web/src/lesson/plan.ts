/** Quarter plan converter + validator against the course map (docs/quarter-plan-format.md). */
import yaml from 'js-yaml'
import { Ctx, splitBlocks } from './convert'
import type { Issue, L10n } from './types'

export type PlanLevel = 'intro' | 'practice' | 'consolidation' | 'assessment'
export type PlanLesson = {
  id: string
  ktp_n: number
  topic: L10n
  objectives: { code: string; level: PlanLevel }[]
  assessment: 'none' | 'sor' | 'soch'
  tools: string[]
  summary?: L10n
  homework?: L10n
}
export type QuarterPlan = {
  format: 1
  grade: number
  quarter: number
  variant: 'normal' | 'light'
  idea?: L10n
  ktp_changes: L10n[]
  lessons: PlanLesson[]
}

/** One КТП lesson as the course map API returns it. */
export type KtpLesson = {
  n: number
  quarter: number
  section: L10n
  topic: L10n
  objectives: { code: string; text: L10n }[]
  hours: number
  assessment: { kind: 'sor' | 'soch'; n: number } | null
}

const LEVELS = ['intro', 'practice', 'consolidation', 'assessment'] as const
type Obj = Record<string, unknown>

export function convertPlan(src: string, ktp: KtpLesson[]): { plan: QuarterPlan | null; issues: Issue[] } {
  const { blocks, issues: splitIssues } = splitBlocks(src)
  const ctx = new Ctx()
  ctx.issues.push(...splitIssues)
  let head: QuarterPlan | null = null
  const lessons: PlanLesson[] = []
  const line = new Map<string, number>()

  for (const blk of blocks) {
    ctx.block = blk.id ? `${blk.type} ${blk.id}` : blk.type
    line.set(ctx.block, blk.startLine)
    let b: Obj
    try {
      b = ((yaml.load(blk.body) ?? {}) as Obj) || {}
    } catch (e) {
      const ye = e as { mark?: { line: number }; reason?: string; message: string }
      ctx.err(`Ошибка YAML: ${ye.reason ?? ye.message}`, ye.mark ? blk.startLine + ye.mark.line + 1 : blk.startLine)
      continue
    }
    if (blk.type === 'quarter_plan') {
      head = {
        format: 1,
        grade: ctx.num(b.grade, 'grade') ?? 0,
        quarter: ctx.num(b.quarter, 'quarter') ?? 0,
        variant: ctx.oneOf(b.variant, 'variant', ['normal', 'light'] as const, 'normal'),
        idea: ctx.l10n(b.idea, 'idea', false),
        ktp_changes: ctx.list(b.ktp_changes, 'ktp_changes').map((x, i) => ctx.l10n(x, `ktp_changes[${i + 1}]`) ?? { ru: '', kz: '' }),
        lessons: [],
      }
    } else if (blk.type === 'plan_lesson') {
      if (!blk.id) ctx.err('Нужен id: # plan_lesson p<номер>', blk.startLine)
      lessons.push({
        id: blk.id ?? `p${lessons.length + 1}`,
        ktp_n: ctx.num(b.ktp_n, 'ktp_n') ?? 0,
        topic: ctx.l10n(b.topic, 'topic') ?? { ru: '', kz: '' },
        objectives: ctx.list(b.objectives, 'objectives').map((o, i) => {
          const r = (o ?? {}) as Obj
          if (!r.code) ctx.err(`objectives[${i + 1}]: нет кода`)
          return { code: String(r.code ?? ''), level: ctx.oneOf(r.level, `objectives[${i + 1}].level`, LEVELS, 'practice') }
        }),
        assessment: ctx.oneOf(b.assessment, 'assessment', ['none', 'sor', 'soch'] as const, 'none'),
        tools: ctx.list(b.tools, 'tools').map(String),
        summary: ctx.l10n(b.summary, 'summary', false),
        homework: ctx.l10n(b.homework, 'homework', false),
      })
    } else {
      ctx.err(`Неизвестный тип блока «${blk.type}». Допустимо: quarter_plan, plan_lesson`, blk.startLine)
    }
  }

  ctx.block = 'план'
  if (!head) {
    ctx.err('Нет блока «# quarter_plan»')
    return { plan: null, issues: ctx.issues }
  }
  // against the КТП
  if (lessons.length !== ktp.length) ctx.err(`Уроков в плане ${lessons.length}, а в КТП четверти ${ktp.length}`)
  const byN = new Map(ktp.map((k) => [k.n, k]))
  const seen = new Set<number>()
  const quarterCodes = new Set(ktp.flatMap((k) => k.objectives.map((o) => o.code)))
  const usedCodes = new Set<string>()
  const introduced = new Set<string>()
  let prevTopic = ''
  for (const l of lessons) {
    ctx.block = `plan_lesson ${l.id}`
    const at = line.get(ctx.block)
    const k = byN.get(l.ktp_n)
    if (!k) ctx.err(`Урока №${l.ktp_n} нет в КТП этой четверти`, at)
    if (seen.has(l.ktp_n)) ctx.err(`Урок КТП №${l.ktp_n} встречается дважды`, at)
    seen.add(l.ktp_n)
    if (k) {
      const want = k.assessment?.kind ?? 'none'
      if (l.assessment !== want) ctx.err(`Оценивание «${l.assessment}», а в КТП «${want}»`, at)
      const own = new Set(k.objectives.map((o) => o.code))
      for (const o of l.objectives)
        if (!own.has(o.code)) ctx.warn(`ЦО ${o.code} не указана у урока №${k.n} в КТП (повторение? объясните в ktp_changes)`, at)
    }
    for (const o of l.objectives) {
      usedCodes.add(o.code)
      if (o.level === 'intro') introduced.add(o.code)
      else if (!introduced.has(o.code) && (o.level === 'practice' || o.level === 'assessment') && quarterCodes.has(o.code))
        ctx.warn(`ЦО ${o.code} сразу на уровне «${o.level}» без «intro»`, at)
      introduced.add(o.code)
    }
    const topic = l.topic.ru.trim().toLowerCase()
    if (topic && topic === prevTopic) ctx.warn('Подтема совпадает с предыдущим уроком — разделите тему', at)
    prevTopic = topic
  }
  ctx.block = 'план'
  for (const k of ktp) if (!seen.has(k.n)) ctx.err(`Урок КТП №${k.n} («${k.topic.ru}») не попал в план`)
  for (const c of quarterCodes) if (!usedCodes.has(c)) ctx.warn(`ЦО ${c} из КТП четверти не встречается в плане`)
  lessons.sort((a, b) => a.ktp_n - b.ktp_n)
  head.lessons = lessons
  const ok = !ctx.issues.some((i) => i.level === 'error')
  return { plan: ok ? head : null, issues: ctx.issues }
}
