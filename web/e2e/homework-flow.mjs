// End-to-end check of homework and «Догони урок» (M5) in a real browser (installed Chrome).
// The 5th-grade lesson gets an online homework task. Anna is at the lesson, Erlan is not. The teacher gives the homework
// and finishes the lesson (Erlan gets «н»). Anna answers the online task at home, sends a photo of her notebook and
// a note; the teacher checks it by the rubric with a comment; Anna sees the mark. Erlan finds «Догони урок» on his page,
// does a task of the missed lesson, and the teacher sees his work next to the «н».
// Run (with server + vite running): node e2e/homework-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const A = 'Смирнова Анна'
const B = 'Жумабеков Ерлан'
const hwTask = `# task t_hw
type: number
level: B
graded: true
points: 2
question: {ru: Сколько лет прошло от Паскалины (1642) до ENIAC (1946)?, kz: Паскалинадан (1642) ENIAC-қа (1946) дейін неше жыл өтті?}
answer: 304

# homework
`
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace('# homework\n', hwTask)
  .replace('upload: true\nrubric:', 'tasks: [t_hw]\nupload: true\nrubric:')
// 2×2 PNG: «a photo of the notebook»
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64')

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
const login = async (name) => {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  await p.goto(`${BASE}/login`)
  await p.getByRole('button', { name: '5Б' }).click()
  await p.getByRole('button', { name }).click()
  await p.waitForURL(/\/student$/)
  return p
}
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  teacher.on('dialog', (d) => d.accept())
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 10000 })
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Начать 5Б/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+$/)
  step('lesson with an online homework task started for 5Б')

  const a = await login(A)
  await a.getByRole('button', { name: /История развития/ }).first().click()
  await a.waitForURL(/\/play\/\d+/)
  await a.getByText('Какой запрос лучше всего найдёт год создания компьютера ENIAC?').waitFor()

  // --- the teacher gives the homework and finishes the lesson ---
  await teacher.getByRole('button', { name: /^\s*ДЗ/ }).click()
  await teacher.getByRole('button', { name: /Задать ДЗ/ }).click()
  await teacher.getByText(/Задано /).waitFor()
  await teacher.getByRole('button', { name: /Завершить/ }).click()
  await teacher.getByText('урок завершён').waitFor()
  step('homework given with a due date (next week), lesson finished')

  // --- Anna does the homework at home ---
  await a.goto(`${BASE}/student`)
  await a.locator('.todo-item', { hasText: 'Лента времени' }).click()
  await a.waitForURL(/\/hw\/\d+/)
  await a.getByText(/срок — /).first().waitFor()
  await a.locator('.hw-page input[inputmode=decimal]').fill('304')
  await a.getByRole('button', { name: /^Проверить$/ }).first().click()
  await a.getByText('2 / 2').waitFor({ timeout: 8000 })
  await a.setInputFiles('.hw-add input', { name: 'тетрадь.png', mimeType: 'image/png', buffer: PNG })
  await a.locator('.hw-file img').waitFor({ timeout: 8000 })
  await a.fill('.hw-page textarea', 'Интервью с бабушкой: её первый телефон был дисковый')
  await a.getByRole('button', { name: 'Отправить учителю' }).click()
  await a.locator('.pill', { hasText: 'Отправлено' }).waitFor({ timeout: 8000 })
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/hw-student-sent.png`, fullPage: true })
  step('student: online task checked at once (2/2), photo of the notebook attached, sent with a note')

  // --- the teacher checks it ---
  await teacher.getByRole('button', { name: 'Класс', exact: true }).click()
  await teacher.getByRole('button', { name: /^\s*ДЗ/ }).click()
  const row = teacher.locator('tr', { hasText: A })
  await row.getByText('Отправлено').waitFor({ timeout: 12000 })
  await row.getByRole('button', { name: 'Проверить' }).click()
  const dlg = teacher.locator('.hw-check')
  await dlg.locator('img').waitFor()
  await dlg.getByText('Интервью с бабушкой').waitFor()
  await dlg.getByText('Онлайн-задания: 2 из 2').waitFor()
  await dlg.getByRole('button', { name: /Все пункты/ }).click()
  await dlg.locator('textarea').fill('Отличная лента! Добавь ещё фото самой ленты.')
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/hw-teacher-check.png` })
  await dlg.getByRole('button', { name: /Сохранить \(8\/8\)/ }).click()
  await row.getByText('Проверено').waitFor({ timeout: 8000 })
  if ((await row.locator('td').nth(-2).innerText()).trim() !== '10') throw new Error('homework mark should be 10')
  step('teacher: photo and note seen, rubric ticked, comment written → mark 10')

  await a.reload()
  await a.locator('.hw-verdict .big-mark', { hasText: '10' }).waitFor({ timeout: 8000 })
  await a.getByText('Отличная лента!').waitFor()
  if (await a.locator('.hw-add').count()) throw new Error('checked homework must be frozen')
  step('student sees the mark and the teacher\'s comment; the work is frozen')

  // --- «Догони урок» for Erlan, who missed the lesson ---
  const b = await login(B)
  await b.getByText('Догони урок').waitFor({ timeout: 8000 })
  if (SHOTS) await b.screenshot({ path: `${SHOTS}/catchup-home.png`, fullPage: true })
  await b.locator('.todo-item', { hasText: 'История развития' }).first().click()
  await b.waitForURL(/\/play\/\d+/)
  await b.locator('.catchup-note').waitFor()
  await b.getByText('ENIAC год создания').click()
  await b.getByRole('button', { name: /^Проверить$/ }).first().click()
  await b.getByText('1 / 1').first().waitFor({ timeout: 8000 })
  step('absent student: «Догони урок» on his page, the closed lesson opens for him and answers are checked')

  await teacher.getByRole('button', { name: 'Класс', exact: true }).click()
  const rowB = teacher.locator('tr', { hasText: B })
  await rowB.locator('.catchup-pill').waitFor({ timeout: 8000 })
  if (!(await rowB.innerText()).includes('н')) throw new Error('the «н» must stay for the absent student')
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/catchup-board.png` })
  step('teacher board: «н» stays, the catch-up result is shown next to it with a button to put it in the journal')

  if (errors.length) throw new Error(errors.join('\n'))
  console.log('homework flow OK')
} finally {
  await browser.close()
}
