import { describe, expect, it } from 'vitest'
import { convertPlan, type KtpLesson } from './plan'

const t = (ru: string) => ({ ru, kz: ru + ' (kz)' })
const ktp: KtpLesson[] = [17, 18, 19].map((n, i) => ({
  n,
  quarter: 2,
  section: t('Python'),
  topic: t('Рекурсия'),
  objectives: [{ code: '10.2.1.1', text: t('объяснять рекурсию') }],
  hours: 1,
  assessment: i === 2 ? { kind: 'sor', n: 2 } : null,
}))

const plan = (lessons: string) => `# quarter_plan
grade: 10
quarter: 2
variant: light
idea: {ru: От простого к сложному, kz: Қарапайымнан күрделіге}
ktp_changes: []
${lessons}`

const lesson = (n: number, topic: string, level: string, assessment = 'none') => `
# plan_lesson p${n}
ktp_n: ${n}
topic: {ru: ${topic}, kz: ${topic} kz}
objectives:
  - code: 10.2.1.1
    level: ${level}
assessment: ${assessment}
tools: [python]
summary: {ru: Делаем, kz: Жасаймыз}
`

describe('quarter plan', () => {
  it('accepts a correct plan', () => {
    const r = convertPlan(plan(lesson(17, 'Что такое рекурсия', 'intro') + lesson(18, 'Факториал', 'practice') + lesson(19, 'СОР', 'assessment', 'sor')), ktp)
    expect(r.issues).toEqual([])
    expect(r.plan?.lessons.map((l) => l.ktp_n)).toEqual([17, 18, 19])
    expect(r.plan?.variant).toBe('light')
  })
  it('catches missing lessons, wrong assessment and repeated subtopics', () => {
    const r = convertPlan(plan(lesson(17, 'Рекурсия', 'practice') + lesson(18, 'Рекурсия', 'practice')), ktp)
    const msgs = r.issues.map((i) => i.message)
    expect(r.plan).toBeNull()
    expect(msgs).toContain('Уроков в плане 2, а в КТП четверти 3')
    expect(msgs.some((m) => m.includes('№19'))).toBe(true)
    expect(msgs.some((m) => m.includes('без «intro»'))).toBe(true)
    expect(msgs.some((m) => m.includes('Подтема совпадает'))).toBe(true)
    const r2 = convertPlan(plan(lesson(17, 'a', 'intro') + lesson(18, 'b', 'practice') + lesson(19, 'c', 'assessment')), ktp)
    expect(r2.issues.some((i) => i.level === 'error' && i.message.includes('в КТП «sor»'))).toBe(true)
  })
})
