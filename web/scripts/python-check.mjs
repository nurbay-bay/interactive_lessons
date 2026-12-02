// Server-side checker for Python tasks: runs student code + lesson checks in Pyodide (WebAssembly sandbox).
// Usage: echo '{"code": "...", "checks": [...]}' | node scripts/python-check.mjs   -> JSON on stdout
// The server kills this process on timeout (infinite loops).
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPyodide } from 'pyodide'

const here = dirname(fileURLToPath(import.meta.url))
const pyDir = resolve(here, '../src/tools/python/py')

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const { code, checks } = JSON.parse(Buffer.concat(chunks).toString('utf8'))

const py = await loadPyodide({ stdout: () => {}, stderr: () => {} })
py.FS.mkdirTree('/bilimall')
for (const f of ['turtle.py', 'harness.py']) py.FS.writeFile(`/bilimall/${f}`, readFileSync(resolve(pyDir, f), 'utf8'))
py.runPython('import sys; sys.path.insert(0, "/bilimall")')
const harness = py.pyimport('harness')
process.stdout.write(harness.bilimall_check(code, JSON.stringify(checks)))
