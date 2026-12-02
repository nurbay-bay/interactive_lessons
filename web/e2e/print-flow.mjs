// End-to-end check of «Печать / PDF» (M4) in a real browser (installed Chrome):
// the 5th-grade reference lesson (worksheet, cards, all task types) → print page → sheets in RU and KZ,
// answer key, a real PDF from Chrome; then for a running lesson: sheets signed with names and
// a QR code that opens the lesson stage for a student (after login).
// Run (with server + vite running): node e2e/print-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage()
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 10000 })
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Печать/ }).first().click()
  await teacher.waitForURL(/\/teacher\/lessons\/\d+\/print/)
  step('teacher opened «Печать» for the saved lesson')

  const sheets = teacher.locator('section.sheet')
  await teacher.getByText('Практическая работа «Юный историк»').first().waitFor()
  await teacher.getByRole('heading', { name: 'Задания урока' }).waitFor()
  if (await teacher.getByText('Ключ ответов — только для учителя').count()) throw new Error('the key must be off by default')
  const cards = await teacher.locator('.cut-card').allInnerTexts()
  if (!cards.includes('ENIAC') || cards.length !== 6) throw new Error(`cards: ${cards}`)
  const ruCount = await sheets.count()
  step(`RU sheets: ${ruCount} (worksheet, paper tasks, notes, homework, 6 cut-out cards), no key by default`)

  await teacher.getByLabel(/Ключ ответов \(учителю\)/).check()
  await teacher.getByRole('heading', { name: /Ключ ответов — только для учителя/ }).waitFor()
  const keyRows = await teacher.locator('section.sheet').last().locator('tbody tr').count()
  const paperTasks = await teacher.locator('.paper-task').count()
  if (keyRows !== paperTasks) throw new Error(`key rows ${keyRows} ≠ paper tasks ${paperTasks}`)
  step(`answer key on: ${keyRows} answers = ${paperTasks} tasks on the paper sheet`)

  await teacher.getByRole('button', { name: 'RU + KZ' }).click()
  await teacher.getByRole('heading', { name: 'Сабақ тапсырмалары' }).waitFor()
  if ((await sheets.count()) !== 2 * (ruCount + 1)) throw new Error('RU + KZ must print every sheet in both languages')
  step('RU + KZ: every sheet in both languages (KZ texts come from the lesson and the KZ interface texts)')

  await teacher.emulateMedia({ media: 'print' })
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/print-sheets.png`, fullPage: false })
  const pdf = await teacher.pdf({ format: 'A4', preferCSSPageSize: true })
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  if (pages < 2 * (ruCount + 1)) throw new Error(`PDF has ${pages} pages`)
  if (SHOTS) writeFileSync(`${SHOTS}/lesson.pdf`, pdf)
  await teacher.emulateMedia({ media: 'screen' })
  step(`Chrome made a PDF: ${pages} A4 pages, ${Math.round(pdf.length / 1024)} KB`)

  // a running lesson with 5Б: names on the sheets, QR codes to the stages
  await teacher.goto(`${BASE}/teacher`)
  await teacher.getByRole('button', { name: /Начать 5Б/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+$/)
  const sid = teacher.url().split('/').pop()
  await teacher.getByRole('button', { name: /Печать/ }).click()
  await teacher.waitForURL(/\/print$/)
  await teacher.getByText(/Подписать листы именами/).waitFor()
  const named = await teacher.locator('.sheet-name .fill:first-child').allInnerTexts()
  for (const n of ['Алиева Айгерим', 'Жумабеков Ерлан', 'Смирнова Анна'])
    if (!named.includes(n)) throw new Error(`no sheet for ${n}: ${named}`)
  const qrUrl = await teacher.locator('.stage-qr').nth(1).getAttribute('data-url')
  if (!qrUrl?.includes(`/play/${sid}?stage=`)) throw new Error(`QR: ${qrUrl}`)
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/print-session.png`, fullPage: false })
  step(`session print: sheets signed with the names of 5Б, stage QR ${qrUrl}`)

  const student = await (await browser.newContext()).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(qrUrl) // as a phone camera would
  await student.waitForURL(/\/login\?next=/)
  await student.getByRole('button', { name: '5Б' }).click()
  await student.getByRole('button', { name: 'Смирнова Анна' }).click()
  await student.waitForURL(new RegExp(`/play/${sid}\\?stage=`))
  const stageNo = Number(new URL(qrUrl).searchParams.get('stage'))
  await student.locator('.stage-btn.cur').waitFor()
  const cur = await student.locator('.stage-btn.cur .num').innerText()
  if (cur !== String(stageNo + 1) && cur !== '✅') throw new Error(`QR opened stage «${cur}», expected ${stageNo + 1}`)
  step(`student scanned the QR, logged in and landed on stage ${stageNo + 1}`)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
