// End-to-end check of the teacher-led lesson and the projector (M5) in a real browser (installed Chrome):
// the teacher takes over the 5th-grade lesson → the student's next stages are locked → the teacher opens
// the next stage and everyone moves there → «look at the board» covers the student's screen → a timer
// shows on the student screen → the projector shows the stage and the timer, picks a random student
// on «R», shows class results on «2», and a presenter key (PageDown) moves the class on.
// Run (with server + vite running): node e2e/classroom-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
const NAME = 'Смирнова Анна'

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 10000 })
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Начать 5Б/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+$/)
  const sid = teacher.url().split('/').pop()
  await teacher.getByText('Этап 1 из 8').waitFor()
  step('teacher started the lesson; the board has the lesson control (stage 1 of 8)')

  const student = await (await browser.newContext()).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '5Б' }).click()
  await student.getByRole('button', { name: NAME }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /История развития вычислительной техники/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByRole('heading', { name: /Считаем как 400 лет назад/ }).waitFor()
  if (await student.locator('.stage-btn:disabled').count()) throw new Error('self-paced lesson must not lock stages')
  step('student opened the lesson, self-paced: every stage open')

  await teacher.getByRole('button', { name: /Веду я/ }).click()
  await student.getByText('Следующий этап откроет учитель').waitFor({ timeout: 8000 })
  const locked = await student.locator('.stage-btn:disabled').count()
  if (locked !== 8) throw new Error(`expected 7 locked stages + results, got ${locked}`)
  step('teacher took over: the student sees 7 stages + results locked 🔒')

  await teacher.getByRole('button', { name: 'Следующий этап' }).click()
  await student.getByRole('heading', { name: 'Машина времени' }).waitFor({ timeout: 8000 })
  await teacher.getByRole('row', { name: new RegExp(NAME) }).getByRole('cell', { name: '2/8' }).waitFor({ timeout: 8000 })
  step('teacher opened stage 2 — the student moved there by themselves (the board shows 2/8)')

  await teacher.getByRole('button', { name: /Внимание на доску/ }).click()
  await student.getByRole('heading', { name: /Смотрим на доску/ }).waitFor({ timeout: 8000 })
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/classroom-attention.png` })
  await teacher.getByRole('button', { name: /Открыть экраны/ }).click()
  await student.getByRole('heading', { name: /Смотрим на доску/ }).waitFor({ state: 'detached', timeout: 8000 })
  step('«Внимание на доску» covered the student screen and went away')

  await teacher.getByRole('button', { name: /Таймер 10 мин/ }).click()
  const pill = student.locator('.timer-pill')
  await pill.waitFor({ timeout: 8000 })
  const shown = await pill.innerText()
  if (!/(10:00|9:5\d)/.test(shown)) throw new Error(`student timer: ${shown}`)
  step(`timer started: the student sees ${shown.trim()}`)
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/classroom-board.png` })

  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  proj.on('pageerror', (e) => errors.push(`projector: ${e.message}`))
  await proj.goto(`${BASE}/teacher/session/${sid}/projector`)
  await proj.locator('.pj-stage', { hasText: '2/8 · Машина времени' }).waitFor()
  await proj.locator('.pj-timer').waitFor()
  if (await proj.getByText('ENIAC').count() === 0) throw new Error('projector does not show the stage content')
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/projector-stage.png` })
  step('projector: stage 2 with its content and the running timer')

  await proj.keyboard.press('KeyR')
  await proj.locator('.pj-pick', { hasText: NAME }).waitFor({ timeout: 5000 })
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/projector-pick.png` })
  await proj.keyboard.press('Escape')
  await teacher.locator('.lesson-control .pill', { hasText: NAME }).waitFor({ timeout: 8000 })
  step(`«R» picked a random student who is in the lesson: ${NAME} (the board shows it too)`)

  await proj.keyboard.press('Digit2')
  await proj.getByText('Где сейчас класс').waitFor()
  await proj.locator('.pj-big', { hasText: '1/3' }).waitFor()
  const notJoined = await proj.locator('.pj-live p').first().innerText()
  if (!notJoined.includes('Алиева Айгерим') || notJoined.includes(NAME)) throw new Error(`not joined: ${notJoined}`)
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/projector-live.png` })
  step('«2»: class results — 1 of 3 joined, the others are listed to log in')

  await proj.keyboard.press('Digit1')
  await proj.keyboard.press('PageDown') // what a wireless presenter sends
  await proj.locator('.pj-stage', { hasText: '3/8' }).waitFor()
  await student.getByRole('heading', { level: 2, name: /Что появилось раньше/ }).waitFor({ timeout: 8000 })
  await teacher.getByText('Этап 3 из 8').waitFor({ timeout: 8000 })
  step('presenter PageDown on the projector: stage 3 for the projector, the student and the board')

  await teacher.getByRole('button', { name: /Самостоятельно/ }).click()
  await student.locator('.stage-btn:disabled').first().waitFor({ state: 'detached', timeout: 8000 })
  step('back to self-paced: all stages open again')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
