import { describe, expect, it } from 'vitest'
import type { Interactive } from '../lesson/types'
import { checkInteractive, lightOf, parseStop, pickPair, whichItems } from './catalog'
import { healthSteps, runAt, totalSeconds } from './healthSteps'

const it_ = (template: string, params: Record<string, unknown> = {}): Interactive => ({ id: 'w', template, title: { ru: 'x', kz: 'x' }, params })
const timeline = it_('timeline_explorer', { stops: ['абак', 'Паскалина 1642', 'ENIAC 1946', 'Intel 4004 1971'] })

describe('interactives catalog', () => {
  it('reads timeline stops with years', () => {
    expect(parseStop('Паскалина 1642')).toEqual({ title: 'Паскалина', year: 1642 })
    expect(parseStop('абак')).toEqual({ title: 'абак' })
    expect(parseStop({ ru: 'ENIAC 1946', kz: 'ENIAC 1946' })).toEqual({ title: { ru: 'ENIAC', kz: 'ENIAC' }, year: 1946 })
  })

  it('«what came first?» takes its own items or the timeline of the lesson', () => {
    const lesson = { interactives: { t: timeline } }
    expect(whichItems(it_('which_first'), lesson).map((s) => s.year)).toEqual([1642, 1946, 1971])
    const own = it_('which_first', { items: [{ text: { ru: 'A', kz: 'A' }, year: 1 }, { text: 'B', year: 2 }, { text: 'C', year: 3 }] })
    expect(whichItems(own, lesson).map((s) => s.year)).toEqual([1, 2, 3])
    const [a, b] = pickPair(whichItems(own, lesson), () => 0)
    expect(a.year).not.toBe(b.year)
  })

  it('converter checks', () => {
    const lesson = { interactives: {} }
    expect(checkInteractive(it_('fizminutka'), lesson).errors[0]).toMatch(/Неизвестный шаблон/)
    expect(checkInteractive(it_('quiz_race'), lesson).errors[0]).toMatch(/params.questions/)
    const q = (correct: unknown) => it_('quiz_race', { questions: [{ text: 'a', options: ['x', 'y', 'z'], correct }] })
    expect(checkInteractive(q(1), lesson).errors).toEqual([])
    expect(checkInteractive(q([0, 2]), lesson).errors).toEqual([])
    expect(checkInteractive(q(3), lesson).errors[0]).toMatch(/от 0 до 2/)
    expect(checkInteractive(it_('true_false_race', { statements: [{ text: 'a', answer: 'да' }] }), lesson).errors[0]).toMatch(/true\/false/)
    expect(checkInteractive(it_('odd_one_out', { rounds: [{ items: ['a', 'b', 'c'], odd: 5 }] }), lesson).errors[0]).toMatch(/odd/)
    expect(checkInteractive(it_('crossword', { words: [{ answer: 'ab', clue: 'x' }] }), lesson).errors[0]).toMatch(/от 3 до 15 слов/)
    expect(checkInteractive(it_('guess_picture', { rounds: [{ image: 'https://x/y.png', answers: ['a'] }] }), lesson).warnings[0]).toMatch(/без сети/)
    expect(checkInteractive(it_('word_cloud', { words: 9 }), lesson).errors[0]).toMatch(/от 1 до 5/)
    expect(checkInteractive(it_('which_first'), lesson).errors[0]).toMatch(/3\+ событий/)
    expect(checkInteractive(it_('which_first'), { interactives: { t: timeline } }).errors).toEqual([])
    expect(checkInteractive(it_('abacus', { target: 57 }), lesson).errors).toEqual([])
    expect(checkInteractive(it_('abacus', { target: 123456 }), lesson).errors).toHaveLength(1)
    expect(checkInteractive(it_('physminute', { steps: [{ text: { ru: 'a', kz: 'a' }, seconds: 500 }] }), lesson).errors[0]).toMatch(/от 3 до 120/)
    expect(checkInteractive(it_('timeline_explorer'), lesson).errors[0]).toMatch(/stops/)
    expect(checkInteractive(it_('target', { sectors: Array(7).fill('x') }), lesson).errors[0]).toMatch(/не больше 6/)
  })

  it('self-rating → traffic light', () => {
    expect([1, 2, 3, 4, 5].map((s) => lightOf(s, 5))).toEqual(['red', 'red', 'yellow', 'green', 'green'])
  })
})

describe('health exercises', () => {
  it('built-in sets and own steps', () => {
    expect(healthSteps(it_('eye_gym')).length).toBeGreaterThan(4)
    const own = healthSteps(it_('physminute', { seconds: 20, steps: [{ ru: 'a', kz: 'а' }, { text: { ru: 'b', kz: 'б' }, seconds: 30, icon: '🦒' }] }))
    expect(own.map((s) => s.seconds)).toEqual([20, 30])
    expect(own[1].icon).toBe('🦒')
    expect(totalSeconds(own)).toBe(50)
  })

  it('the step that is on: the same on every screen', () => {
    const steps = healthSteps(it_('physminute', { seconds: 10, steps: ['a', 'b', 'c'] }))
    expect(runAt(steps, 0)).toEqual({ index: 0, left: 10, done: false })
    expect(runAt(steps, 25)).toEqual({ index: 2, left: 5, done: false })
    expect(runAt(steps, 31).done).toBe(true)
  })
})
