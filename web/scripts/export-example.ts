// Regenerates server/tests/fixtures/example_lesson.json from the reference lesson.
// Run: npx vite-node scripts/export-example.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { convertLesson } from '../src/lesson/convert'

const root = resolve(__dirname, '../..')
const src = readFileSync(resolve(root, 'docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
const { lesson, issues } = convertLesson(src)
if (!lesson) throw new Error(JSON.stringify(issues, null, 1))
writeFileSync(resolve(root, 'server/tests/fixtures/example_lesson.json'), JSON.stringify(lesson, null, 1))
console.log('ok', Object.keys(lesson.tasks).length, 'tasks')
