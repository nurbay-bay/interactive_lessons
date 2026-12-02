// End-to-end check of the HTML/CSS tool in a real browser (installed Chrome): the teacher starts the 10th-grade
// «Основы CSS» lesson for 10А, a student writes CSS, the live preview changes, the server checks the page,
// a class is added in the HTML tab; the teacher's board shows the score.
// Run (with server + vite running): node e2e/html-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/10-q3-css-basics-html.lesson.md'), 'utf8')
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
  step('teacher started the CSS lesson for 10А')

  const student = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '10А' }).click()
  await student.getByRole('button', { name: 'Омарова Жания' }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /Основы CSS/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByRole('button', { name: /Цвет и шрифт/ }).first().click()

  const tool = student.locator('.httool').first()
  const frame = tool.frameLocator('iframe.httool-frame')
  await frame.locator('h1').waitFor()
  const editor = tool.locator('.cm-content:visible').first()
  await editor.click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText('body { background: #eee; }\nh1 { color: blue; }\np { font-size: 18px; }\n')
  await student.waitForTimeout(800) // live preview updates after a short pause
  const color = await frame.locator('h1').evaluate((e) => getComputedStyle(e).color)
  if (color !== 'rgb(0, 0, 255)') throw new Error(`preview h1 color: ${color}`)
  step('CSS typed, live preview shows a blue heading')

  await tool.getByRole('button', { name: /Проверить/ }).click()
  await tool.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const ok = await tool.locator('.pycheck.ok').count()
  if (ok !== 3) throw new Error(`expected 3 passed checks, got ${ok}`)
  step('server checked the page: 3 of 3')
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/html-checked.png`, fullPage: true })

  // classes: edit the HTML tab and the CSS tab of the next task
  await student.getByRole('button', { name: /Классы/ }).first().click()
  const t3 = student.locator('.httool').first()
  const html = t3.locator('.cm-content:visible').first()
  await html.click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText(
    '<!DOCTYPE html>\n<html>\n<head><meta charset="utf-8"><title>Правила</title></head>\n<body>\n<p class="important">Не трогай провода.</p>\n<p>Обычное правило.</p>\n<p class="important">Не ешь за компьютером.</p>\n</body>\n</html>\n',
  )
  await t3.getByRole('button', { name: 'style.css' }).click()
  await t3.locator('.cm-content:visible').first().click()
  await student.keyboard.insertText('.important { color: red; background: yellow; }')
  await t3.getByRole('button', { name: /Проверить/ }).click()
  await t3.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const ok3 = await t3.locator('.pycheck.ok').count()
  if (ok3 !== 4) throw new Error(`class task: ${ok3} checks passed`)
  step('HTML + CSS tabs: class task checked 4 of 4')

  await teacher.reload()
  await teacher.getByText('Омарова Жания').waitFor()
  const cells = await teacher.locator('tr', { hasText: 'Омарова Жания' }).locator('.cell').allInnerTexts()
  step(`teacher board shows the student's scores: ${cells.join(', ')}`)
  if (cells.filter((c) => c === '4').length < 2) throw new Error('teacher board does not show 4 points for both tasks')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
