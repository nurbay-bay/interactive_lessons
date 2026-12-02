/**
 * Offline mode of the student player (stage M4).
 *
 * The server sends an obfuscated checking key with the lesson (server/app/offline.py). When the
 * connection is lost, answers are checked here with that key, kept in localStorage and sent to
 * the server once it is reachable again. The server re-checks them; its points are what count.
 * No DOM / React here: pure functions + small localStorage helpers (tested in offline.test.ts).
 */
import type { AttemptOut, ResultOut } from '../api'
import { journalMark, levelOf } from './grading'
import type { L10n } from './types'

export type KeyBox = { v: number; s: number; d: string }
type Reveal = { explain?: L10n | null; correct?: unknown }
export type KeyEntry =
  | { g: Record<string, unknown>; r: Reveal; checks?: undefined }
  | { checks: unknown[]; g?: undefined; r?: undefined }
export type OfflineKey = Record<string, KeyEntry>

/** xorshift32 keystream, byte for byte the same as server/app/offline.py. */
function keystream(seed: number, n: number): Uint8Array {
  let x = seed >>> 0 || 1
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    out[i] = x & 0xff
  }
  return out
}

export function deobfuscate<T = unknown>(box: KeyBox): T {
  const bin = atob(box.d)
  const ks = keystream(box.s, bin.length)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) ^ ks[i]
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}

export function obfuscate(obj: unknown, seed: number): KeyBox {
  const bytes = new TextEncoder().encode(JSON.stringify(obj))
  const ks = keystream(seed, bytes.length)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i] ^ ks[i])
  return { v: 1, s: seed, d: btoa(bin) }
}

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

/**
 * Fraction 0..1 of an auto-checked answer, in the student's answer format
 * (opaque keys for order/match/categorize). Mirrors server/app/grading.py task_fraction.
 */
export function offlineFraction(type: string, g: Record<string, unknown>, answer: unknown): number {
  if (answer === null || answer === undefined) return 0
  try {
    switch (type) {
      case 'single':
        return (g.correct as number[]).includes(Number(answer)) ? 1 : 0
      case 'multi': {
        const right = new Set(g.correct as number[])
        const chosen = new Set((answer as unknown[]).map(Number))
        let good = 0
        let bad = 0
        chosen.forEach((i) => (right.has(i) ? good++ : bad++))
        return right.size ? Math.max(0, (good - bad) / right.size) : 0
      }
      case 'truefalse': {
        const truth = g.correct as boolean[]
        const arr = answer as unknown[]
        return truth.filter((v, i) => arr[i] === v).length / truth.length
      }
      case 'order': {
        const keys = g.keys as string[]
        const arr = answer as string[]
        return keys.filter((k, pos) => arr[pos] === k).length / keys.length
      }
      case 'match': {
        const right = g.right as string[]
        const map = answer as Record<string, string>
        return Object.entries(map).filter(([left, rk]) => right[Number(left)] === rk).length / right.length
      }
      case 'categorize': {
        const items = g.items as Record<string, number>
        const map = answer as Record<string, number>
        const n = Object.keys(items).length
        return Object.entries(map).filter(([k, gi]) => k in items && items[k] === Number(gi)).length / n
      }
      case 'text':
        return (g.answers as string[]).includes(norm(String(answer))) ? 1 : 0
      case 'number': {
        const v = Number(answer)
        return Number.isFinite(v) && Math.abs(v - Number(g.answer)) <= Number(g.tolerance ?? 0) ? 1 : 0
      }
    }
  } catch {
    return 0
  }
  return 0
}

export const roundHalf = (x: number) => Math.round(x * 2) / 2

export type TaskLike = { id: string; type: string; graded: boolean; points: number; descriptor?: string; level?: string; tool?: string; config?: Record<string, unknown> }

/** Checks allowed for a tool task (as server _tool_attempts): config.attempts, default 3 graded / unlimited practice. */
export function toolAttempts(task: TaskLike): number {
  const v = task.config?.attempts
  return v === undefined || v === null ? (task.graded ? 3 : 0) : Number(v)
}

/** Graded auto tasks are checked once; practice tasks may be retried until correct (as server _final). */
export function isFinal(task: TaskLike, a: { points: number } | undefined): boolean {
  return !!a && (task.graded || a.points >= task.points)
}

/** Attempt for an auto-checked task, checked on this computer. */
export function offlineAutoAttempt(task: TaskLike, entry: KeyEntry, answer: unknown, prev?: AttemptOut): AttemptOut {
  const points = roundHalf(offlineFraction(task.type, entry.g ?? {}, answer) * task.points)
  const a: AttemptOut = { answer, points, max: task.points, status: 'auto', tries: (prev?.tries ?? 0) + 1, offline: true }
  return isFinal(task, a) ? { ...a, ...(entry.r ?? {}) } : a
}

/** Attempt for a tool task from local check results ({results, points, max} of the tool's checker). */
export function offlineToolAttempt(
  task: TaskLike,
  answer: unknown,
  res: { results: AttemptOut['checks']; points: number; max: number },
  prev?: AttemptOut,
): AttemptOut {
  const last = res.max ? roundHalf(res.points * (task.points / res.max)) : 0
  const tries = (prev?.tries ?? 0) + 1
  const limit = toolAttempts(task)
  return {
    answer,
    points: Math.max(prev?.points ?? 0, last),
    max: task.points,
    status: 'auto',
    tries,
    checks: res.results,
    last_points: last,
    attempts_left: limit ? Math.max(0, limit - tries) : null,
    offline: true,
  }
}

/** Open answers, checklists: kept for the teacher. */
export function offlinePendingAttempt(task: TaskLike, answer: unknown, prev?: AttemptOut): AttemptOut {
  return { answer, points: 0, max: task.points, status: 'pending', tries: (prev?.tries ?? 0) + 1, offline: true }
}

/** Why an answer can't be accepted offline (same reasons the server gives), or null. */
export function offlineRefusal(task: TaskLike, prev?: AttemptOut): string | null {
  if (!prev) return null
  if (prev.status === 'teacher') return 'already_checked'
  if (task.type !== 'tool' && prev.status === 'auto' && isFinal(task, prev)) return 'already_checked'
  if (task.type === 'tool') {
    const limit = toolAttempts(task)
    if (limit && prev.tries >= limit) return 'no_attempts_left'
  }
  return null
}

/**
 * Preliminary result computed on this computer (subset of server compute_result):
 * teacher-checked tasks count as not yet checked.
 */
export function offlineResult(
  descriptors: { id: string; objective: string; text: L10n; points: number; recommendation?: L10n | null }[],
  tasks: Record<string, TaskLike>,
  attempts: Record<string, AttemptOut>,
  /** online homework tasks: scored as homework, not in the lesson result */
  homework: string[] = [],
): ResultOut {
  const earned: Record<string, number> = Object.fromEntries(descriptors.map((d) => [d.id, 0]))
  let star = 0
  for (const [tid, a] of Object.entries(attempts)) {
    const t = tasks[tid]
    if (!t || homework.includes(tid) || !['auto', 'teacher'].includes(a.status)) continue
    if (t.level === 'star') star += a.points
    if (t.graded && t.descriptor && t.descriptor in earned) earned[t.descriptor] += a.points
  }
  const out = descriptors.map((d) => {
    const level = levelOf(earned[d.id], d.points)
    return {
      id: d.id,
      objective: d.objective,
      text: d.text,
      points: earned[d.id],
      max: d.points,
      level,
      recommendation: level === 'low' ? (d.recommendation ?? null) : null,
    }
  })
  const points = out.reduce((s, d) => s + d.points, 0)
  const max = out.reduce((s, d) => s + d.max, 0)
  const pending = Object.values(tasks)
    .filter((t) => t.graded && !homework.includes(t.id) && !['single', 'multi', 'truefalse', 'order', 'match', 'categorize', 'text', 'number', 'tool'].includes(t.type))
    .filter((t) => attempts[t.id]?.status !== 'teacher')
    .map((t) => t.id)
  return { points, max, mark: journalMark(points, max), preliminary: true, pending_tasks: pending, star_points: star, descriptors: out }
}

// --- storage: queue of unsent answers + snapshot of the lesson (survives a reload while the server is down)

/** uid: the server applies each answer once, whether it comes by sync, result file or QR. */
export type QueueItem = { kind: 'answer' | 'interactive'; task_id: string; answer: unknown; uid: string }
export type Snapshot = { lesson: unknown; key: KeyBox | null; attempts: Record<string, AttemptOut>; closed: boolean; sign?: string }

export function queueItem(kind: QueueItem['kind'], task_id: string, answer: unknown): QueueItem {
  const uid = Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
  return { kind, task_id, answer, uid }
}

const qKey = (sid: number, student: number) => `bilimall:queue:${sid}:${student}`
const sKey = (sid: number, student: number) => `bilimall:snap:${sid}:${student}`

function read<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function write(k: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(k)
    else localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* storage full or unavailable: the answer still lives in memory until the page closes */
  }
}

export const readQueue = (sid: number, student: number) => read<QueueItem[]>(qKey(sid, student), [])
export const writeQueue = (sid: number, student: number, q: QueueItem[]) => write(qKey(sid, student), q.length ? q : null)
export const readSnapshot = (sid: number, student: number) => read<Snapshot | null>(sKey(sid, student), null)
export const writeSnapshot = (sid: number, student: number, s: Snapshot | null) => write(sKey(sid, student), s)

/** Network down or the teacher's server not answering (Vite proxy gives 5xx): work offline. */
export function isOfflineError(e: unknown): boolean {
  const status = (e as { status?: number })?.status
  return !status || status >= 500
}
