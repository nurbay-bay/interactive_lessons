import { describe, expect, it } from 'vitest'
import { clockOffset, fmtClock, stageOpen, timerLeft, type Control } from './control'

const base: Control = { mode: 'teacher_led', stage: 2, stage_at: '', locked: false, timer: null, closed: false, now: '2026-12-02T08:00:00.000Z' }

describe('teacher-led control', () => {
  it('opens stages up to the teacher’s one; results only after the last stage', () => {
    expect([0, 1, 2, 3].map((i) => stageOpen(base, i, 5))).toEqual([true, true, true, false])
    expect(stageOpen(base, 5, 5)).toBe(false)
    expect(stageOpen({ ...base, stage: 4 }, 5, 5)).toBe(true)
    expect(stageOpen({ ...base, mode: 'self' }, 4, 5)).toBe(true)
    expect(stageOpen(null, 4, 5)).toBe(true) // no connection: the student is never stuck
  })

  it('timer uses the server clock and keeps paused time', () => {
    const now = Date.parse(base.now)
    expect(timerLeft({ ends_at: '2026-12-02T08:02:05.000Z', total: 300 }, now)).toBe(125)
    expect(timerLeft({ ends_at: '2026-12-02T07:59:00.000Z', total: 300 }, now)).toBe(0)
    expect(timerLeft({ left: 42.5, total: 300 }, now)).toBe(42.5)
    expect(timerLeft(null, now)).toBeNull()
    expect(clockOffset(base, now - 90_000)).toBe(90_000) // this PC is 1.5 min behind
  })

  it('formats clocks', () => {
    expect(fmtClock(125)).toBe('2:05')
    expect(fmtClock(59.9)).toBe('0:59')
    expect(fmtClock(3725)).toBe('1:02:05')
    expect(fmtClock(-65)).toBe('−1:05')
  })
})
