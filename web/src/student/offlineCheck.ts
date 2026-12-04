/** Checks one answer on the student's computer (no server): tests by the key, tools by their own checkers. */
import type { AttemptOut } from '../api'
import { offlineAutoAttempt, offlinePendingAttempt, offlineToolAttempt, type KeyEntry, type TaskLike } from '../lesson/offline'

const AUTO = ['single', 'multi', 'truefalse', 'order', 'match', 'categorize', 'text', 'number']

export async function checkOffline(task: TaskLike, entry: KeyEntry | undefined, answer: unknown, prev?: AttemptOut): Promise<AttemptOut> {
  if (AUTO.includes(task.type)) {
    if (!entry?.g) throw new Error('no_key')
    return offlineAutoAttempt(task, entry, answer, prev)
  }
  if (task.type === 'tool') {
    if (!entry?.checks) throw new Error('no_key')
    const config = task.config ?? {}
    let res
    if (task.tool === 'python') {
      const { checkPython } = await import('../tools/python/runner')
      res = await checkPython(String(answer ?? ''), entry.checks).catch((e: Error) => failAll(entry.checks, e.message === 'timeout' ? 'timeout' : 'checker_error'))
    } else if (task.tool === 'excel') {
      const { runChecks } = await import('../tools/excel/check')
      res = await runChecks(answer as never, entry.checks as never, config as never)
    } else if (task.tool === 'html') {
      const { runChecks } = await import('../tools/html/check')
      res = await runChecks(answer as never, entry.checks as never, config as never)
    } else if (task.tool === 'robot') {
      const { runChecks } = await import('../tools/robot/check')
      res = runChecks(answer as never, entry.checks as never, config as never)
    } else throw new Error('tool_not_supported_yet')
    return offlineToolAttempt(task, answer, res as never, prev)
  }
  return offlinePendingAttempt(task, answer, prev)
}

/** Same as server tools._fail_all: an infinite loop or a crashed checker scores nothing. */
function failAll(checks: unknown[], reason: string) {
  const results = (checks as { name?: unknown; points?: number }[]).map((c) => ({ ok: false, points: 0, max: c.points ?? 1, name: c.name, reason }))
  return { results, points: 0, max: results.reduce((s, r) => s + r.max, 0) }
}
