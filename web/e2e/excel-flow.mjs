// End-to-end check of the spreadsheet tool in a real browser (installed Chrome):
// the teacher pastes the 8th-grade «Логические функции» lesson and starts it for 8А; a student types a formula,
// points at cells with the mouse, fills it down with the fill handle, sends it for checking, builds a chart;
// the teacher's board shows the score.
// Run (with server + vite running): node e2e/excel-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/8-q2-logic-functions-excel.lesson.md'), 'utf8')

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
  await teacher.getByRole('button', { name: /Начать 8А/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+/)
  step('teacher pasted the Excel lesson and started it for 8А')

  const student = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '8А' }).click()
  await student.getByRole('button', { name: 'Нурланова Дана' }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /Логические функции/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByRole('button', { name: /Функция ЕСЛИ/ }).first().click()
  step('student opened the lesson')

  const tool = student.locator('.xltool').first()
  const cell = (addr) => {
    const m = addr.match(/^([A-Z])(\d+)$/)
    return tool.locator('table.xl-grid tbody tr').nth(Number(m[2]) - 1).locator('td').nth(m[1].charCodeAt(0) - 65)
  }
  // locked source data cannot be overwritten
  await cell('B2').click()
  await student.keyboard.type('1')
  await tool.getByText(/исходные данные задания/).waitFor()
  step('locked cell refused editing')

  // type the formula, pointing at B2 with the mouse
  await cell('C2').click()
  await student.keyboard.type('=ЕСЛИ(')
  await cell('B2').click()
  await student.keyboard.type('>=50;"зачёт";"незачёт"')
  await student.keyboard.press('Enter')
  const c2 = await cell('C2').innerText()
  if (c2.trim() !== 'зачёт') throw new Error(`C2 shows «${c2}»`)
  step('formula typed with a mouse-pointed reference → C2 = зачёт')

  // fill handle: drag C2 down to C7
  await cell('C2').click()
  const handle = tool.locator('.xl-handle')
  const hb = await handle.boundingBox()
  const tb = await cell('C7').boundingBox()
  await student.mouse.move(hb.x + 4, hb.y + 4)
  await student.mouse.down()
  await student.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2, { steps: 8 })
  await student.mouse.up()
  const col = []
  for (let r = 2; r <= 7; r++) col.push((await cell(`C${r}`).innerText()).trim())
  if (col.join(',') !== 'зачёт,незачёт,зачёт,зачёт,незачёт,зачёт') throw new Error(`filled column: ${col.join(',')}`)
  step(`fill handle copied the formula down: ${col.join(', ')}`)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/excel-filled.png`, fullPage: true })

  await tool.getByRole('button', { name: /Проверить/ }).click()
  await tool.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const passed = await tool.locator('.pycheck.ok').count()
  step(`server checked the sheet: ${passed} check(s) passed`)
  if (passed !== 3) throw new Error(`expected 3 passed checks, got ${passed}`)

  // star task: СЧЁТЕСЛИ + pie chart
  await student.getByRole('button', { name: /Рефлексия/ }).first().click()
  await student.getByText(/Задания со звёздочкой/).click()
  const star = student.locator('.xltool').last()
  const scell = (addr) => {
    const m = addr.match(/^([A-Z])(\d+)$/)
    return star.locator('table.xl-grid tbody tr').nth(Number(m[2]) - 1).locator('td').nth(m[1].charCodeAt(0) - 65)
  }
  await scell('B2').click()
  await student.keyboard.type('=счётесли($D$2:$D$16;A2)')
  await student.keyboard.press('Enter')
  await scell('B2').click()
  await student.keyboard.press('Control+C')
  await scell('B3').click()
  await student.keyboard.press('Shift+ArrowDown')
  await student.keyboard.press('Shift+ArrowDown')
  await student.keyboard.press('Control+V')
  const counts = []
  for (let r = 2; r <= 5; r++) counts.push((await scell(`B${r}`).innerText()).trim())
  if (counts.join(',') !== '4,7,3,1') throw new Error(`СЧЁТЕСЛИ counts: ${counts.join(',')}`)
  step(`copy/paste shifted the formula: counts ${counts.join(', ')}`)
  await scell('A1').click()
  await student.keyboard.press('Shift+ArrowRight')
  for (let i = 0; i < 4; i++) await student.keyboard.press('Shift+ArrowDown')
  await star.getByRole('button', { name: /Диаграмма/ }).click()
  await star.getByRole('button', { name: 'Круговая' }).click()
  await star.getByRole('button', { name: /Добавить/ }).click()
  await star.locator('svg.xl-chart path').first().waitFor()
  await star.getByRole('button', { name: /Проверить/ }).click()
  await star.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const starOk = await star.locator('.pycheck.ok').count()
  step(`pie chart built, star task checked: ${starOk} of 3`)
  if (starOk !== 3) throw new Error(`star task: ${starOk} checks passed`)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/excel-chart.png`, fullPage: true })

  await teacher.reload()
  await teacher.getByText('Нурланова Дана').waitFor()
  const row = teacher.locator('tr', { hasText: 'Нурланова Дана' })
  const cells = await row.locator('.cell').allInnerTexts()
  step(`teacher board shows the student's scores: ${cells.join(', ')}`)
  if (!cells.includes('4')) throw new Error('teacher board does not show 4 points for t_if')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
