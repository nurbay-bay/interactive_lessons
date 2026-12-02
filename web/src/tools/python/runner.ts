/** Main-thread side of the Python worker: one shared worker, restart on Stop/timeout. */

export type PyError = { type: string; message: string; line: number | null }
export type TurtleCmd = Record<string, unknown> & { op: string }
export type RunResult = { stdout: string; error: PyError | null; need_input: boolean; turtle: TurtleCmd[] }
export type CheckResult = {
  results: { ok: boolean; points: number; max: number; name?: { ru: string; kz: string } | null; reason?: string; expected?: string; got?: unknown; error?: PyError }[]
  points: number
  max: number
}

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e) => {
      const { id, ok, result, error } = e.data
      const p = pending.get(id)
      pending.delete(id)
      if (ok) p?.resolve(result)
      else p?.reject(new Error(error))
    }
  }
  return worker
}

/** Kill the running program (infinite loop, Stop button). The next call boots a fresh Python. */
export function stopPython(reason = 'stopped') {
  worker?.terminate()
  worker = null
  for (const p of pending.values()) p.reject(new Error(reason))
  pending.clear()
}

function call<T>(msg: Record<string, unknown>, timeoutMs: number): Promise<T> {
  const id = ++seq
  const w = getWorker()
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => stopPython('timeout'), timeoutMs)
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(timer)
        resolve(v as T)
      },
      reject: (e) => {
        clearTimeout(timer)
        reject(e)
      },
    })
    w.postMessage({ id, ...msg })
  })
}

/** Load Python in the background (first load takes a few seconds). */
export const bootPython = () => call<void>({ kind: 'boot' }, 60000)
export const runPython = (code: string, inputs: string[], timeoutMs = 10000) =>
  bootPython().then(() => call<RunResult>({ kind: 'run', code, inputs }, timeoutMs))
export const checkPython = (code: string, checks: unknown[], timeoutMs = 20000) =>
  bootPython().then(() => call<CheckResult>({ kind: 'check', code, checks }, timeoutMs))
