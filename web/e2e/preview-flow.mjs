// End-to-end check of «Просмотр как ученик»: the teacher pastes a lesson and, before saving it, opens it as a student,
// solves a quiz task and a spreadsheet task (checked by the server) — and nothing is stored (no sessions, no attempts).
// Run (with server + vite running): node e2e/preview-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/8-q2-logic-functions-excel.lesson.md'), 'utf8')
const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const count = async () => (await (await fetch(`${BASE}/api/sessions?active=false`)).json()).length

const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
try {
  const before = await count()
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${BASE}/teacher/import`)
  await page.fill('textarea.source', lesson)
  await page.getByText('Урок собран').waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: /Как ученик/ }).click()
  await page.waitForURL(/\/teacher\/preview$/)
  await page.getByText(/Просмотр урока глазами ученика/).waitFor()
  step('unsaved lesson opened in student view')

  // quiz: true/false, the solution is revealed after the check
  const tf = page.locator('.task').first()
  for (const [i, v] of [[0, 'Неверно'], [1, 'Верно'], [2, 'Верно'], [3, 'Неверно']])
    await tf.locator('.tf-row').nth(i).getByRole('button', { name: v, exact: true }).click()
  await tf.getByRole('button', { name: 'Проверить' }).click()
  await tf.getByText('4 / 4').waitFor()
  step('true/false task checked: 4 / 4')

  // spreadsheet: server check works in preview too
  await page.getByRole('button', { name: /Функция ЕСЛИ/ }).first().click()
  const tool = page.locator('.xltool').first()
  await tool.locator('table.xl-grid tbody tr').nth(1).locator('td').nth(2).click()
  await page.keyboard.type('=ЕСЛИ(B2>=50;"зачёт";"незачёт")')
  await page.keyboard.press('Enter')
  await tool.locator('table.xl-grid tbody tr').nth(1).locator('td').nth(2).click()
  await page.keyboard.press('Control+C')
  await tool.locator('table.xl-grid tbody tr').nth(2).locator('td').nth(2).click()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Control+V')
  await tool.getByRole('button', { name: /Проверить/ }).click()
  await tool.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const ok = await tool.locator('.pycheck.ok').count()
  if (ok !== 3) throw new Error(`preview spreadsheet: ${ok} checks passed`)
  step('spreadsheet task checked by the server in preview: 3 of 3')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview.png` })

  await page.getByRole('button', { name: /Итоги/ }).first().click()
  await page.locator('.big-mark').waitFor()
  const mark = await page.locator('.big-mark').innerText()
  step(`results page shows the journal mark: ${mark}`)

  if ((await count()) !== before) throw new Error('preview created a lesson session')
  step('nothing was stored on the server')
  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
