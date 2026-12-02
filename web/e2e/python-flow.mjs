// End-to-end check in a real browser (installed Chrome; nothing is downloaded):
// teacher pastes the Python demo lesson and starts it for 10А, a student writes code,
// runs it with input(), sends it for checking, and the teacher's board shows the score.
// Run (with server + vite running): node e2e/python-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/10-q2-recursion-python.lesson.md'), 'utf8')
const GOOD = 'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\n\nn = int(input("n = "))\nprint(fact(n))\n'

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
try {
  // independent of earlier runs: close lessons that are still running
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage()
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 10000 })
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  step('teacher pasted and saved the lesson')

  await teacher.getByRole('button', { name: /Начать 10А/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+/)
  step('teacher started the lesson for 10А')

  const student = await (await browser.newContext()).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '10А' }).click()
  await student.getByRole('button', { name: 'Ли Виктория' }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /Рекурсия на практике/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByRole('button', { name: /Факториал/ }).first().click()
  step('student opened the lesson')

  const editor = student.locator('.cm-content').first()
  await editor.click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText(GOOD)
  await student.getByRole('button', { name: /Запустить/ }).first().click()
  const input = student.getByPlaceholder(/Программа ждёт ввода/)
  await input.waitFor({ timeout: 60000 }) // first Python boot downloads ~10 MB from the local server
  await input.fill('5')
  await input.press('Enter')
  await student.locator('.pytool-console').getByText('120', { exact: false }).waitFor({ timeout: 20000 })
  step('program ran in the browser with input() → 120')
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/python-run.png`, fullPage: true })

  await student.getByRole('button', { name: /Проверить/ }).first().click()
  await student.getByText(/засчитано/).first().waitFor({ timeout: 60000 })
  const passed = await student.locator('.pycheck.ok').count()
  step(`server checked the code: ${passed} test(s) passed`)
  if (passed !== 3) throw new Error(`expected 3 passed checks, got ${passed}`)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/python-checked.png`, fullPage: true })

  // stop button: an infinite loop must not freeze the page
  await editor.click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText('while True:\n    pass\n')
  await student.getByRole('button', { name: /Запустить/ }).first().click()
  await student.getByRole('button', { name: /Стоп/ }).first().click()
  await student.getByText('Программа остановлена.').waitFor({ timeout: 10000 })
  step('infinite loop stopped with the Stop button')

  // turtle: the star task on the last stage
  await student.getByRole('button', { name: /Рефлексия/ }).first().click()
  await student.getByText(/Задания со звёздочкой/).click()
  await student.getByRole('button', { name: /Запустить/ }).last().click()
  await student.locator('canvas.turtle-canvas').waitFor({ timeout: 30000 })
  step('turtle drawing rendered')
  if (SHOTS) {
    await student.waitForTimeout(1500)
    await student.screenshot({ path: `${SHOTS}/python-turtle.png`, fullPage: true })
  }

  await teacher.reload()
  await teacher.getByText('Ли Виктория').waitFor()
  const row = teacher.locator('tr', { hasText: 'Ли Виктория' })
  const cells = await row.locator('.cell').allInnerTexts()
  step(`teacher board shows the student's scores: ${cells.join(', ')}`)
  if (!cells.includes('4')) throw new Error('teacher board does not show 4 points for t_fact')
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/board.png`, fullPage: true })

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
