// End-to-end check of the offline mode (M4) in a real browser (installed Chrome):
// a student opens the Python lesson, then the teacher's server becomes unreachable. The student answers
// a test and checks Python code — both are checked in the browser by the hidden key — reloads the page
// (the lesson comes back from this computer), then the connection returns: answers are sent by themselves,
// the server re-checks them and the teacher's board shows them marked 📴.
// Run (with server + vite running): node e2e/offline-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/10-q2-recursion-python.lesson.md'), 'utf8')
const GOOD = 'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\n\nn = int(input("n = "))\nprint(fact(n))\n'
const NAME = 'Омарова Жания'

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
  await teacher.getByRole('button', { name: /Начать 10А/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+/)
  step('teacher started the Python lesson for 10А')

  const ctx = await browser.newContext()
  const student = await ctx.newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '10А' }).click()
  await student.getByRole('button', { name: NAME }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /Рекурсия на практике/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByText('Что будет без базового случая?').waitFor()
  step('student opened the lesson online')

  // the teacher's server goes away (the page itself stays: only the API is cut)
  await ctx.route('**/api/**', (r) => r.abort('internetdisconnected'))
  await student.getByText('Бесконечные вызовы и RecursionError').click()
  await student.getByRole('button', { name: /^Проверить$/ }).first().click()
  await student.getByText(/Нет связи с сервером учителя/).waitFor({ timeout: 10000 })
  await student.getByText('проверено на этом компьютере').waitFor()
  await student.getByText('2 / 2').waitFor()
  step('offline: test answer checked in the browser (2/2), banner shown')

  await student.getByRole('button', { name: /Факториал/ }).first().click()
  const editor = student.locator('.cm-content').first()
  await editor.click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText(GOOD)
  await student.getByRole('button', { name: /Проверить/ }).first().click()
  await student.getByText(/засчитано/).first().waitFor({ timeout: 90000 })
  const passed = await student.locator('.pycheck.ok').count()
  if (passed !== 3) throw new Error(`offline Python check: expected 3 passed checks (incl. hidden), got ${passed}`)
  await student.getByText('Ждут отправки: 2.').waitFor()
  step('offline: Python code checked in the browser, hidden test included (3/3); 2 answers queued')
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/offline-python.png`, fullPage: true })

  await student.reload()
  await student.getByText('Что будет без базового случая?').waitFor({ timeout: 15000 })
  await student.getByText('Ждут отправки: 2.').waitFor()
  step('reload while the server is down: the lesson and answers come back from this computer')

  const boardBefore = await (await fetch(`${BASE}/api/sessions/${new URL(student.url()).pathname.split('/').pop()}/board`)).json()
  const rowBefore = boardBefore.students.find((s) => s.name === NAME)
  if (Object.keys(rowBefore.attempts).length) throw new Error('server got answers while offline?')

  await ctx.unroute('**/api/**')
  await student.getByText(/все ответы отправлены учителю/).waitFor({ timeout: 30000 })
  step('connection back: queued answers sent automatically')

  await teacher.reload()
  const row = teacher.locator('tr', { hasText: NAME })
  await row.waitFor()
  const cells = await row.locator('.cell').allInnerTexts()
  // cells marked «checked without a connection»
  const offline = (await row.locator('.cell:has([data-icon="📴"])').allInnerTexts()).map((x) => x.trim())
  step(`teacher board: ${cells.join(', ')}`)
  if (!offline.includes('2') || !offline.includes('4')) throw new Error('board must show 2📴 (test) and 4📴 (Python) re-checked by the server')
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/offline-board.png`, fullPage: true })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
