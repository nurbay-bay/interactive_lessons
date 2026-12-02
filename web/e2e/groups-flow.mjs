// End-to-end check of groups, roles and the shared text (M5) in a real browser (installed Chrome):
// two students join → the teacher splits the class into groups of two → each student sees the group and a role →
// «change roles» swaps them → both open the shared document, what one types the other sees, typing at the same
// time ends with the same text on both screens → the teacher reads the text on the board → the projector shows the groups.
// Run (with server + vite running): node e2e/groups-flow.mjs   [BASE=http://localhost:5173]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
const NAMES = ['Смирнова Анна', 'Жумабеков Ерлан']

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json()) await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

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

  const students = []
  for (const name of NAMES) {
    const page = await (await browser.newContext()).newPage()
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
    await page.goto(`${BASE}/login`)
    await page.getByRole('button', { name: '5Б' }).click()
    await page.getByRole('button', { name: name }).click()
    await page.waitForURL(/\/student$/)
    await page.getByRole('button', { name: /История развития вычислительной техники/ }).first().click()
    await page.waitForURL(/\/play\/\d+/)
    await page.getByRole('heading', { name: /Считаем как 400 лет назад/ }).waitFor()
    students.push(page)
  }
  step('teacher started the lesson, two students joined')

  const [a, b] = students
  const panel = teacher.locator('.lc-groups')
  await panel.locator('summary').click()
  await panel.getByRole('button', { name: /Случайно/ }).click()
  await panel.locator('.grp-card:not(.loose)', { hasText: 'Группа 1' }).waitFor({ timeout: 8000 })
  const members = await panel.locator('.grp-card:not(.loose) .grp-member').count()
  if (members !== 2) throw new Error(`expected 2 students in one group, got ${members}`)
  step('teacher split the class: one group of two with roles')

  const roleOf = async (p) => (await p.locator('.my-group summary b').nth(1).innerText()).trim()
  for (const p of students) await p.locator('.my-group summary').waitFor({ timeout: 8000 })
  const [ra, rb] = [await roleOf(a), await roleOf(b)]
  if (!ra || !rb || ra === rb) throw new Error(`roles: ${ra} / ${rb}`)
  step(`students see their group and roles: ${ra} / ${rb}`)

  await panel.getByRole('button', { name: /Сменить роли/ }).click()
  await a.waitForFunction((was) => document.querySelector('.my-group summary b:nth-of-type(2)')?.textContent?.trim() !== was, ra, { timeout: 8000 })
  step('«change roles»: the roles moved on')

  for (const p of students) {
    await p.locator('.my-group summary').click()
    await p.getByRole('button', { name: /Общий документ группы/ }).click()
    await p.locator('.shared-bar .pill', { hasText: 'на связи' }).waitFor({ timeout: 8000 })
  }
  step('both opened the shared document: connected through WebSocket')

  const ta = a.locator('.shared-text textarea')
  const tb = b.locator('.shared-text textarea')
  await ta.fill('Привет!')
  await b.waitForFunction(() => document.querySelector('.shared-text textarea')?.value === 'Привет!', null, { timeout: 5000 })
  step('what the first student typed appeared on the second screen')

  // both type at once: one at the start, one at the end
  await Promise.all([
    ta.evaluate((el) => {
      el.value = 'Анна: ' + el.value
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }),
    tb.evaluate((el) => {
      el.value = el.value + ' Ерлан здесь.'
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }),
  ])
  await a.waitForFunction(() => document.querySelector('.shared-text textarea')?.value.includes('Ерлан здесь.'), null, { timeout: 5000 })
  await b.waitForFunction(() => document.querySelector('.shared-text textarea')?.value.includes('Анна: '), null, { timeout: 5000 })
  const [va, vb] = [await ta.inputValue(), await tb.inputValue()]
  if (va !== vb || va !== 'Анна: Привет! Ерлан здесь.') throw new Error(`texts differ: «${va}» / «${vb}»`)
  step(`typing at the same time: both screens show «${va}»`)

  await teacher.locator('.grp-doc summary').waitFor({ timeout: 10000 })
  await teacher.locator('.grp-doc summary').click()
  await teacher.locator('.grp-doc pre', { hasText: 'Анна: Привет! Ерлан здесь.' }).waitFor({ timeout: 5000 })
  step('the teacher reads the group text on the board')

  // a student reconnects (page reload): the text comes back from the room
  await b.reload()
  await b.locator('.my-group summary').click()
  await b.getByRole('button', { name: /Общий документ группы/ }).click()
  await b.waitForFunction(() => document.querySelector('.shared-text textarea')?.value === 'Анна: Привет! Ерлан здесь.', null, { timeout: 8000 })
  step('after a reload the text is back from the room')

  // the shared program: typed in one editor, seen and run on the other screen
  for (const p of [a, b]) {
    await p.getByRole('button', { name: /Общий код/ }).click()
    await p.locator('.shared-code .shared-bar .pill', { hasText: 'на связи' }).waitFor({ timeout: 8000 })
  }
  await a.locator('.shared-code .cm-content').click()
  await a.keyboard.type('print(2 + 3)')
  await b.locator('.shared-code .cm-content', { hasText: 'print(2 + 3)' }).waitFor({ timeout: 5000 })
  step('shared code: what one student typed in the editor appeared in the other editor')
  await b.locator('.shared-code').getByRole('button', { name: /Запустить/ }).click()
  await b.locator('.shared-code .pytool-console pre.c-out', { hasText: '5' }).waitFor({ timeout: 60000 })
  step('the second student ran the shared program: the console says 5')
  await teacher.locator('.grp-doc summary', { hasText: /Общий код/ }).click({ timeout: 10000 })
  await teacher.locator('.grp-doc pre', { hasText: 'print(2 + 3)' }).waitFor({ timeout: 5000 })
  step('the teacher reads the group program on the board')

  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  proj.on('pageerror', (e) => errors.push(`projector: ${e.message}`))
  await proj.goto(`${BASE}/teacher/session/${sid}/projector`)
  await proj.getByRole('button', { name: 'Группы' }).waitFor()
  await proj.getByRole('button', { name: 'Группы' }).click()
  await proj.locator('.grp-card', { hasText: 'Группа 1' }).waitFor({ timeout: 8000 })
  if (await proj.getByText('Ерлан здесь').count()) throw new Error('the projector must not show the group text')
  step('projector: group composition with roles, no texts')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
