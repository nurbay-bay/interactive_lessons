import { describe, expect, it } from 'vitest'
import type { L10n, Task } from '../lesson/types'
import { LETTERS, answerKey, cardItems, paperTask, seededOrder } from './model'

const L = (s: string): L10n => ({ ru: s, kz: s })
const tx = (v?: L10n) => v?.ru ?? ''
const words = { true: 'Верно', false: 'Неверно' }
const base = { level: 'A', graded: true, check: 'auto', points: 3, question: L('?'), hints: [] } as const

describe('print model', () => {
  it('splits cards by lines and |', () => {
    expect(cardItems('АБАК | ENIAC\n\n СМАРТФОН ')).toEqual(['АБАК', 'ENIAC', 'СМАРТФОН'])
  })

  it('shuffles deterministically and never keeps the original order', () => {
    for (let n = 2; n < 9; n++) {
      const o = seededOrder(`t${n}`, n)
      expect([...o].sort()).toEqual([...Array(n).keys()])
      expect(o).not.toEqual([...Array(n).keys()])
      expect(seededOrder(`t${n}`, n)).toEqual(o)
    }
  })

  it('the key matches the printed sheet for order / match / categorize', () => {
    const order = { ...base, id: 'o', type: 'order', items: ['a', 'b', 'c', 'd'].map(L) } as Task
    const printed = (paperTask(order) as { items: L10n[] }).items.map(tx)
    const seq = answerKey(order, tx, words).split(' → ').map((n) => printed[Number(n) - 1])
    expect(seq).toEqual(['a', 'b', 'c', 'd'])

    const match = { ...base, id: 'm', type: 'match', pairs: [['1', 'x'], ['2', 'y'], ['3', 'z']].map(([l, r]) => ({ left: L(l), right: L(r) })) } as Task
    const right = (paperTask(match) as { right: L10n[] }).right.map(tx)
    for (const part of answerKey(match, tx, words).split(', ')) {
      const [l, letter] = part.split('–')
      expect(right[LETTERS.indexOf(letter)]).toBe({ 1: 'x', 2: 'y', 3: 'z' }[l])
    }

    const cat = { ...base, id: 'c', type: 'categorize', groups: [{ name: L('G1'), items: [L('a'), L('b')] }, { name: L('G2'), items: [L('c')] }] } as Task
    const items = (paperTask(cat) as { items: L10n[] }).items.map(tx)
    const key = answerKey(cat, tx, words)
    const g1 = key.split('; ')[0].replace('G1: ', '').split(', ').map((n) => items[Number(n) - 1])
    expect(g1.sort()).toEqual(['a', 'b'])
  })

  it('keys of simple types', () => {
    const multi = { ...base, id: 'x', type: 'multi', options: [L('a'), L('b'), L('c')].map((text, i) => ({ text, correct: i !== 1 })) } as Task
    expect(answerKey(multi, tx, words)).toBe('A, C')
    const tf = { ...base, id: 'y', type: 'truefalse', statements: [{ text: L('s'), answer: true }, { text: L('t'), answer: false }] } as Task
    expect(answerKey(tf, tx, words)).toBe('1 — Верно; 2 — Неверно')
    expect(answerKey({ ...base, id: 'n', type: 'number', answer: 304, tolerance: 0 } as Task, tx, words)).toBe('304')
    expect(paperTask({ ...base, id: 'p', type: 'tool', tool: 'python' } as Task).kind).toBe('computer')
  })
})
