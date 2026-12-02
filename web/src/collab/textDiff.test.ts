import { describe, expect, it } from 'vitest'
import { diffText, mapIndex, type Edit } from './textDiff'

const apply = (a: string, e: Edit) => a.slice(0, e.pos) + e.ins + a.slice(e.pos + e.del)

describe('diffText', () => {
  it('finds the single replaced range', () => {
    expect(diffText('abc', 'abc')).toBeNull()
    expect(diffText('abc', 'abXc')).toEqual({ pos: 2, del: 0, ins: 'X' })
    expect(diffText('abcd', 'ad')).toEqual({ pos: 1, del: 2, ins: '' })
    expect(diffText('', 'hi')).toEqual({ pos: 0, del: 0, ins: 'hi' })
    expect(diffText('aaa', 'aa')).toEqual({ pos: 2, del: 1, ins: '' })
  })
  it('always reproduces the new text, also with emoji and repeated letters', () => {
    const cases: [string, string][] = [['a😀b', 'a😃b'], ['😀', '😃😀'], ['abab', 'ab'], ['привет мир', 'привет, мир!'], ['x', '']]
    for (const [a, b] of cases) expect(apply(a, diffText(a, b)!)).toBe(b)
  })
})

describe('mapIndex', () => {
  it('moves the caret with other people’s edits', () => {
    expect(mapIndex(5, [{ insert: 'xx' }])).toBe(7) // insert before the caret
    expect(mapIndex(5, [{ retain: 5 }, { insert: 'xx' }])).toBe(5) // insert at the caret: it stays before
    expect(mapIndex(5, [{ retain: 6 }, { insert: 'xx' }])).toBe(5)
    expect(mapIndex(5, [{ retain: 2 }, { delete: 2 }])).toBe(3)
    expect(mapIndex(5, [{ retain: 3 }, { delete: 10 }])).toBe(3) // the caret was inside the deleted piece
  })
})
