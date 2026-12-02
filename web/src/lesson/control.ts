/** Teacher-led lesson (M5): shared by the student player, the teacher's board and the projector.
 * Server side: server/app/classroom.py. Times are UTC ISO strings; `now` is the server clock. */
import { useEffect, useState } from 'react'

export type Timer = { ends_at?: string; left?: number; total: number } | null
export type Control = {
  mode: 'self' | 'teacher_led'
  stage: number
  stage_at: string
  locked: boolean
  timer: Timer
  closed: boolean
  now: string
  pick?: { id: number; name: string; n: number } | null
  show?: 'stage' | 'live' | 'glossary' | 'groups'
  /** a health interactive the teacher started on every screen */
  run?: { id: string; at: string } | null
  /** a warm-up game the class plays together (server: games.py) */
  game?: GameState | null
  /** only in the student's own /live: their group, mates and role (server: groups.py) */
  group?: MyGroup | null
  /** only in the student's own /live: their score and, after «show the answer», their result */
  me?: { score: number; answered: boolean; last?: GameReveal & { ok: boolean; frac: number; pts: number } }
}
export type GroupMember = { id: number; name: string; role: { ru: string; kz: string } | null }
export type MyGroup = { id: number; epoch: number; members: GroupMember[]; me: GroupMember }
/** What the teacher and the projector see: every group, and the students who are in none. */
export type GroupsView = { round: number; epoch: number; roles: { ru: string; kz: string }[]; list: { id: number; doc?: { text: string; at: string } | null; code?: { text: string; at: string } | null; members: GroupMember[] }[]; loose: { id: number; name: string }[] }
export type GroupsIn = { action: 'random' | 'balanced' | 'manual' | 'move' | 'rotate' | 'clear'; size?: number; groups?: number[][]; student_id?: number; to?: number | null }
export type GameState = { id: string; q: number; count: number; phase: 'question' | 'reveal' | 'end'; at: string; seconds: number; board: boolean }
/** What a checked game answer shows: the solution (choice indices / order / pairs / text) or, for a crossword, which words are right. */
export type GameReveal = { correct?: unknown; explain?: { ru: string; kz: string } | null; words_ok?: boolean[] }

/** Server clock minus this computer's clock, ms (school PCs are often minutes off). */
export const clockOffset = (c: Pick<Control, 'now'>, localNow = Date.now()) => Date.parse(c.now) - localNow

/** Seconds left on the timer at `serverNow` (ms). Paused timers keep their `left`. */
export function timerLeft(t: Timer, serverNow: number): number | null {
  if (!t) return null
  if (t.ends_at) return Math.max(0, (Date.parse(t.ends_at) - serverNow) / 1000)
  return Math.max(0, t.left ?? 0)
}

/** 125 → "2:05", 3725 → "1:02:05"; negative values get a minus (overtime). */
export function fmtClock(sec: number): string {
  const sign = sec < 0 ? '−' : ''
  const s = Math.floor(Math.abs(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${sign}${h}:${String(m).padStart(2, '0')}:${ss}` : `${sign}${m}:${ss}`
}

/** May the student open stage `i` (i === stageCount is the results page)? Self-paced: any stage. */
export function stageOpen(c: Control | null, i: number, stageCount: number): boolean {
  if (!c || c.mode !== 'teacher_led') return true
  if (i === stageCount) return c.stage >= stageCount - 1
  return i <= c.stage
}

/** Re-render every `ms` and return the server time (ms) corrected by `offset`. */
export function useServerNow(offset: number, ms = 500): number {
  const [, setNow] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), ms)
    return () => clearInterval(id)
  }, [offset, ms])
  return Date.now() + offset
}
