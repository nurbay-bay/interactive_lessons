/** Scoring of auto-checked tasks and conversion to the journal mark (spec §4). */
import type { Lesson, Task } from './types'

/**
 * Student answers, by task type (indices always refer to the ORIGINAL order in the lesson file):
 *  single: number · multi: number[] · truefalse: boolean[] · order: number[] (student's order of item indices)
 *  match: number[] (for left i -> chosen right index) · categorize: number[] (for flat item k -> chosen group)
 *  text: string · number: number
 */
export type Answer = number | number[] | boolean[] | string | null

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

/** Fraction of correct elements, 0..1. */
export function taskFraction(t: Task, a: Answer): number {
  if (a === null || a === undefined) return 0
  switch (t.type) {
    case 'single':
      return t.options?.[a as number]?.correct ? 1 : 0
    case 'multi': {
      const chosen = new Set(a as number[])
      const opts = t.options ?? []
      const right = opts.filter((o) => o.correct).length
      let good = 0
      let bad = 0
      opts.forEach((o, i) => {
        if (!chosen.has(i)) return
        if (o.correct) good++
        else bad++
      })
      return Math.max(0, (good - bad) / right)
    }
    case 'truefalse': {
      const st = t.statements ?? []
      const arr = a as boolean[]
      return st.filter((s, i) => arr[i] === s.answer).length / st.length
    }
    case 'order': {
      const arr = a as number[]
      const n = t.items?.length ?? 0
      return arr.filter((idx, pos) => idx === pos).length / n
    }
    case 'match': {
      const arr = a as number[]
      const n = t.pairs?.length ?? 0
      return arr.filter((r, l) => r === l).length / n
    }
    case 'categorize': {
      const arr = a as number[]
      const truth = flatGroups(t)
      return truth.filter((g, k) => arr[k] === g).length / truth.length
    }
    case 'text':
      return (t.answers ?? []).some((x) => norm(x) === norm(String(a))) ? 1 : 0
    case 'number':
      return Math.abs(Number(a) - (t.answer ?? NaN)) <= (t.tolerance ?? 0) ? 1 : 0
    default:
      return 0
  }
}

/** For categorize: group index of each item in flattened order. */
export function flatGroups(t: Task): number[] {
  return (t.groups ?? []).flatMap((g, gi) => g.items.map(() => gi))
}

/** Points for a task: fraction × points, rounded to 0.5 to keep partial credit readable. */
export function taskPoints(t: Task, a: Answer): number {
  return Math.round(taskFraction(t, a) * t.points * 2) / 2
}

/** 10-point journal mark: round-half-up of pct×10, but at least 1 when anything was earned. */
export function journalMark(points: number, max: number): number {
  if (max <= 0 || points <= 0) return 0
  const mark = Math.floor((points / max) * 10 + 0.5 + 1e-9)
  return Math.min(10, Math.max(1, mark))
}

export type Level = 'high' | 'mid' | 'low'
export function levelOf(points: number, max: number): Level {
  const p = max ? points / max : 0
  return p >= 0.8 ? 'high' : p >= 0.5 ? 'mid' : 'low'
}

export function maxPoints(lesson: Lesson): number {
  return lesson.descriptors.reduce((s, d) => s + d.points, 0)
}

/** Points ranges per 10-point mark, e.g. [[1,4,1],[5,8,2],…]. */
export function scaleRanges(max: number): [number, number, number][] {
  const out: [number, number, number][] = []
  for (let p = 0; p <= max; p++) {
    const m = journalMark(p, max)
    const last = out[out.length - 1]
    if (last && last[2] === m) last[1] = p
    else out.push([p, p, m])
  }
  return out
}
