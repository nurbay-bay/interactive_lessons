import { describe, expect, it } from 'vitest'
import { parentOf } from './App'

describe('parentOf', () => {
  it('ведёт на уровень выше', () => {
    expect(parentOf('/')).toBeNull()
    expect(parentOf('/teacher')).toBe('/')
    expect(parentOf('/teacher/reports')).toBe('/teacher')
    expect(parentOf('/teacher/course/5')).toBe('/teacher/course')
    expect(parentOf('/teacher/session/7/projector')).toBe('/teacher/session/7')
    expect(parentOf('/teacher/lessons/3/preview')).toBe('/teacher/lessons/3')
    expect(parentOf('/play/9')).toBe('/student')
    expect(parentOf('/hw/9')).toBe('/student')
    expect(parentOf('/pack/play')).toBe('/pack')
    expect(parentOf('/login')).toBe('/')
  })
})
