import { describe, expect, it } from 'vitest'
import {
  deobfuscate,
  obfuscate,
  offlineAutoAttempt,
  offlineFraction,
  offlineRefusal,
  offlineResult,
  offlineToolAttempt,
  type KeyEntry,
} from './offline'

describe('offline key', () => {
  it('decodes exactly what the server encodes (shared vector with server/tests/test_offline.py)', () => {
    expect(deobfuscate({ v: 1, s: 12345, d: 'AY3ByOlASIepzG5nktXbSYzwaK7NL+5XjhS1c32+' })).toEqual({ a: 'привет', n: [1, 2] })
    expect(obfuscate({ a: 'привет', n: [1, 2] }, 12345).d).toBe('AY3ByOlASIepzG5nktXbSYzwaK7NL+5XjhS1c32+')
  })
})

describe('offline grading mirrors the server', () => {
  it('scores every auto type', () => {
    expect(offlineFraction('single', { correct: [1] }, 1)).toBe(1)
    expect(offlineFraction('single', { correct: [1] }, 0)).toBe(0)
    expect(offlineFraction('multi', { correct: [0, 2] }, [0, 1])).toBe(0)
    expect(offlineFraction('multi', { correct: [0, 2] }, [0, 2])).toBe(1)
    expect(offlineFraction('multi', { correct: [0, 2] }, [0])).toBe(0.5)
    expect(offlineFraction('truefalse', { correct: [true, false] }, [true, true])).toBe(0.5)
    expect(offlineFraction('order', { keys: ['a', 'b', 'c'] }, ['a', 'c', 'b'])).toBeCloseTo(1 / 3)
    expect(offlineFraction('match', { right: ['x', 'y'] }, { 0: 'x', 1: 'x' })).toBe(0.5)
    expect(offlineFraction('categorize', { items: { k1: 0, k2: 1 } }, { k1: 0, k2: 0 })).toBe(0.5)
    expect(offlineFraction('text', { answers: ['ёлка'.replace('ё', 'е')] }, '  ЁЛКА ')).toBe(1)
    expect(offlineFraction('number', { answer: 304, tolerance: 0 }, '304')).toBe(1)
    expect(offlineFraction('number', { answer: 304, tolerance: 0 }, 'abc')).toBe(0)
  })

  it('reveals the solution only on the final check', () => {
    const entry: KeyEntry = { g: { answer: 304, tolerance: 0 }, r: { correct: 304, explain: null } }
    const practice = { id: 's', type: 'number', graded: false, points: 1 }
    const wrong = offlineAutoAttempt(practice, entry, 300)
    expect(wrong.correct).toBeUndefined()
    expect(offlineRefusal(practice, wrong)).toBeNull() // practice: may retry
    const right = offlineAutoAttempt(practice, entry, 304, wrong)
    expect(right).toMatchObject({ points: 1, tries: 2, correct: 304, offline: true })
    expect(offlineRefusal(practice, right)).toBe('already_checked')
    const graded = { ...practice, graded: true }
    expect(offlineAutoAttempt(graded, entry, 1).correct).toBe(304)
  })

  it('tool attempts: best points count, attempts are limited', () => {
    const task = { id: 'py', type: 'tool', tool: 'python', graded: true, points: 4 }
    const a1 = offlineToolAttempt(task, 'x', { results: [], points: 2, max: 2 })
    const a2 = offlineToolAttempt(task, 'y', { results: [], points: 1, max: 2 }, a1)
    expect([a2.points, a2.last_points, a2.attempts_left]).toEqual([4, 2, 1])
    const a3 = offlineToolAttempt(task, 'z', { results: [], points: 0, max: 2 }, a2)
    expect(offlineRefusal(task, a3)).toBe('no_attempts_left')
  })

  it('computes a preliminary result', () => {
    const txt = { ru: 'd', kz: 'd' }
    const res = offlineResult(
      [{ id: 'd1', objective: 'o', text: txt, points: 4, recommendation: txt }],
      {
        t1: { id: 't1', type: 'single', graded: true, points: 1, descriptor: 'd1' },
        t2: { id: 't2', type: 'open', graded: true, points: 3, descriptor: 'd1' },
      },
      { t1: { answer: 0, points: 1, max: 1, status: 'auto', tries: 1 } },
    )
    expect(res).toMatchObject({ points: 1, max: 4, preliminary: true, pending_tasks: ['t2'] })
    expect(res.descriptors[0].recommendation).toEqual(txt)
  })
})
