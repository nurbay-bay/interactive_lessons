/// <reference lib="webworker" />
// Runs student Python in Pyodide off the main thread. The page can terminate this
// worker at any moment (Stop button, infinite loop) and start a fresh one.
import harnessSrc from './py/harness.py?raw'
import turtleSrc from './py/turtle.py?raw'

type PyHarness = { bilimall_run: (code: string, inputs: string) => string; bilimall_check: (code: string, checks: string) => string }
let harness: Promise<PyHarness> | null = null

function boot(): Promise<PyHarness> {
  harness ??= (async () => {
    const base = new URL('/pyodide/', self.location.origin).href
    const { loadPyodide } = await import(/* @vite-ignore */ `${base}pyodide.mjs`)
    const py = await loadPyodide({ indexURL: base, stdout: () => {}, stderr: () => {} })
    py.FS.mkdirTree('/bilimall')
    py.FS.writeFile('/bilimall/turtle.py', turtleSrc)
    py.FS.writeFile('/bilimall/harness.py', harnessSrc)
    py.runPython('import sys; sys.path.insert(0, "/bilimall")')
    return py.pyimport('harness') as PyHarness
  })()
  return harness
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { id: number; kind: 'boot' | 'run' | 'check'; code?: string; inputs?: string[]; checks?: unknown[] }
  try {
    const h = await boot()
    if (msg.kind === 'boot') return self.postMessage({ id: msg.id, ok: true })
    const out =
      msg.kind === 'run'
        ? h.bilimall_run(msg.code ?? '', JSON.stringify(msg.inputs ?? []))
        : h.bilimall_check(msg.code ?? '', JSON.stringify(msg.checks ?? []))
    self.postMessage({ id: msg.id, ok: true, result: JSON.parse(out) })
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: String(err) })
  }
}
