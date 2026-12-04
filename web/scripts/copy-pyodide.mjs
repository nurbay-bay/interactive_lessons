// Copies the Pyodide runtime from node_modules into public/pyodide so the site serves Python
// itself (works on the school network and later offline). Runs on npm install / dev / build.
import { copyFileSync, cpSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = resolve(here, '../node_modules/pyodide')
const dst = resolve(here, '../public/pyodide')
const files = ['pyodide.mjs', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']
mkdirSync(dst, { recursive: true })
for (const f of files) {
  const from = resolve(src, f)
  const to = resolve(dst, f)
  if (!existsSync(to) || statSync(to).size !== statSync(from).size) copyFileSync(from, to)
}
console.log('pyodide ready in public/pyodide')

// the block editor's own pictures and cursors (otherwise it loads them from the internet)
cpSync(resolve(here, '../node_modules/blockly/media'), resolve(here, '../public/blockly'), { recursive: true })
console.log('block editor media ready in public/blockly')
