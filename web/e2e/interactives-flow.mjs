// End-to-end check of the lesson interactives (M5) in a real browser (installed Chrome), 5th-grade reference lesson:
// mood traffic light, abacus (57), timeline (12 stops), «what came first?» (60 s game, fast-forwarded clock),
// a physical minute the teacher starts for everyone (student screen + projector), inventor lab, final reflection;
// the projector shows the invention and the reflection without names, the board shows 🟢.
// Run (with server + vite running): node e2e/interactives-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
const NAME = 'Жумабеков Ерлан'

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
  if (await teacher.getByText(/Неизвестный шаблон|пока показывается/).count()) throw new Error('reference lesson: interactive warnings')
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Начать 5Б/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+$/)
  const sid = teacher.url().split('/').pop()
  step('reference lesson converted without interactive warnings, started for 5Б')

  const student = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.clock.install()
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '5Б' }).click()
  await student.getByRole('button', { name: NAME }).click()
  await student.getByRole('button', { name: /История развития/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)

  // stage 1: mood + abacus
  const mood = student.locator('.card.rf').first()
  await mood.getByRole('button', { name: /Нужна помощь/ }).click()
  await mood.getByRole('button', { name: 'Отправить' }).click()
  await mood.getByText('Сохранено').waitFor()
  const abacus = student.locator('.abacus')
  await abacus.getByRole('button', { name: 'десятки 5', exact: true }).click()
  await abacus.getByRole('button', { name: 'единицы 7', exact: true }).click()
  await student.getByText('На счётах: 57').waitFor()
  await student.clock.runFor(1500)
  await student.getByText('Все числа набраны!').waitFor()
  await student.getByText('На счётах: 57').waitFor()
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/ia-abacus.png`, fullPage: true })
  step('stage 1: mood traffic light 🔴 sent; 57 on the abacus (tens 5, units 7) — done')

  // stage 2: timeline
  await student.locator('.stage-btn').nth(1).click()
  await student.locator('.tl-card', { hasText: 'Абак' }).waitFor()
  for (let i = 0; i < 11; i++) await student.getByRole('button', { name: /Позже ▶/ }).click()
  await student.getByText('Ты прошёл(а) всю ленту времени!').waitFor()
  await student.locator('.tl-card', { hasText: 'Будущее' }).waitFor()
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/ia-timeline.png` })
  step('stage 2: all 12 stops of the timeline visited')

  // stage 3: «what came first?» — 60 s on a fast-forwarded clock
  await student.locator('.stage-btn').nth(2).click()
  await student.getByRole('button', { name: /Играть/ }).click()
  for (let i = 0; i < 4; i++) {
    const cards = student.locator('.wf-card')
    await cards.first().waitFor()
    await cards.first().click()
    await student.clock.runFor(1400)
  }
  await student.getByText(/из 4\b/).first().waitFor({ timeout: 3000 }).catch(() => {})
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/ia-which.png` })
  await student.clock.runFor(61000)
  const result = await student.locator('.wf-result').innerText()
  if (!/Верно: \d из 4/.test(result)) throw new Error(`which_first result: ${result}`)
  step(`stage 3: «what came first?» played: ${result.trim()}`)

  // stage 4: the teacher starts the physical minute for everyone
  for (let i = 0; i < 3; i++) await teacher.getByRole('button', { name: 'Следующий этап' }).click()
  await teacher.getByText('Этап 4 из 8').waitFor()
  await teacher.getByRole('button', { name: /▶ 🤸 Живая лента времени/ }).click()
  await student.clock.runFor(3500)
  await student.locator('.hx-overlay').getByText(/Ручной этап|Механический этап/).waitFor({ timeout: 8000 })
  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  proj.on('pageerror', (e) => errors.push(`projector: ${e.message}`))
  await proj.goto(`${BASE}/teacher/session/${sid}/projector`)
  await proj.locator('.hx-run.big').waitFor()
  if (SHOTS) {
    await student.screenshot({ path: `${SHOTS}/ia-phys-student.png` })
    await proj.screenshot({ path: `${SHOTS}/ia-phys-projector.png` })
  }
  await proj.getByRole('button', { name: /Стоп/ }).first().click()
  await student.clock.runFor(3500)
  await student.locator('.hx-overlay').waitFor({ state: 'detached', timeout: 8000 })
  await proj.locator('.hx-run.big').waitFor({ state: 'detached' })
  step('stage 4: physical minute ran on the student screen and the projector, stopped from the projector')

  // stage 6: inventor lab; stage 8: reflection
  await student.locator('.stage-btn').nth(5).click()
  for (const opt of ['👓 очки', '🧠 искусственный интеллект', '📚 помогает учиться', '☀️ солнце'])
    await student.getByRole('button', { name: opt }).click()
  await student.getByLabel('Название изобретения').fill('Умные очки-учитель')
  await student.locator('.il-card', { hasText: 'Умные очки-учитель' }).waitFor()
  await student.getByRole('button', { name: 'Отправить' }).click()
  await student.getByText('Сохранено').waitFor()
  await student.locator('.stage-btn').nth(7).click()
  const final = student.locator('.card.rf').last()
  await final.getByRole('button', { name: /Я могу рассказать об этапах/ }).click()
  await final.locator('textarea').fill('ENIAC весил как кит')
  await final.getByRole('button', { name: 'Отправить' }).click()
  await final.getByText('Сохранено').waitFor()
  step('stage 6: invention saved; stage 8: final reflection 🟢 with a phrase')

  await proj.keyboard.press('ArrowRight')
  await proj.keyboard.press('ArrowRight')
  await proj.locator('.il-card', { hasText: 'Умные очки-учитель' }).waitFor({ timeout: 8000 })
  if (await proj.getByText(NAME).count()) throw new Error('projector must not show the student name next to the invention')
  for (let i = 0; i < 2; i++) await proj.keyboard.press('ArrowRight')
  await proj.locator('.pj-phrases', { hasText: 'ENIAC весил как кит' }).waitFor({ timeout: 8000 })
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/ia-projector-reflection.png` })
  step('projector: the invention and the reflection phrase, without names')

  await teacher.getByRole('row', { name: new RegExp(NAME) }).getByRole('cell', { name: '🟢' }).waitFor({ timeout: 8000 })
  step('board: 🚦 column shows the final reflection 🟢 (not the mood at the start)')

  // the other templates, in «view as student» (nothing is stored)
  const extra = [
    ['r_emoji', 'emoji_scale', 'Смайлики'], ['r_ladder', 'success_ladder', 'Лесенка'], ['r_tree', 'success_tree', 'Дерево'],
    ['r_target', 'target', 'Мишень'], ['r_321', 'three_two_one', '3-2-1'], ['r_finish', 'finish_sentence', 'Закончи фразу'],
    ['h_eyes', 'eye_gym', 'Глаза'], ['h_neuro', 'neuro_gym', 'Нейро'],
  ]
  const more = lesson
    .replace(/items: \[w_reflect\]/, `items: [w_reflect, ${extra.map((x) => x[0]).join(', ')}]`)
    .replace(/^# glossary/m, extra.map(([id, tpl, title]) => `# interactive ${id}\ntemplate: ${tpl}\ntitle: {ru: ${title}, kz: ${title}}\n\n`).join('') + '# glossary')
  const pv = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  pv.on('pageerror', (e) => errors.push(`preview: ${e.message}`))
  await pv.goto(`${BASE}/teacher/import`)
  await pv.fill('textarea.source', more)
  await pv.getByText('Урок собран').waitFor({ timeout: 10000 })
  await pv.getByRole('button', { name: /Как ученик/ }).click()
  await pv.waitForURL(/\/teacher\/preview$/)
  await pv.locator('.stage-btn').nth(7).click()
  const card = (title) => pv.locator('.card', { has: pv.getByRole('heading', { name: new RegExp(title) }) })
  const send = async (title) => {
    await card(title).getByRole('button', { name: 'Отправить' }).click()
    await card(title).getByText('Сохранено').waitFor()
  }
  await card('Смайлики').getByRole('radio', { name: /Хорошо/ }).click()
  await send('Смайлики')
  await card('Лесенка').getByRole('radio', { name: /Могу сделать сам/ }).click()
  await send('Лесенка')
  await card('Дерево').getByRole('button', { name: /Всё получилось/ }).click()
  await send('Дерево')
  const sectors = ['Я понял\\(а\\) тему', 'Я работал', 'Мне было интересно', 'Я справился']
  for (const [i, name] of sectors.entries()) await card('Мишень').getByRole('button', { name: new RegExp(`${name}.*: ${4 - (i % 2)}$`) }).click()
  await card('Мишень').getByText('· 4/4').first().waitFor()
  await send('Мишень')
  const inputs = card('3-2-1').locator('input')
  for (const i of [0, 3, 5]) await inputs.nth(i).fill(`ответ ${i}`)
  await send('3-2-1')
  await card('Закончи фразу').getByRole('button', { name: 'Меня удивило…' }).click()
  await card('Закончи фразу').locator('textarea').fill('что ENIAC весил 27 тонн')
  await send('Закончи фразу')
  step('preview: emoji scale, ladder, tree, target (4 sectors), 3-2-1, finish the sentence — all sent')
  await pv.locator('.hx-card', { hasText: 'Глаза' }).getByRole('button', { name: /Начать/ }).click()
  await pv.locator('.hx-dot.eye-h').waitFor()
  await pv.locator('.hx-card', { hasText: 'Нейро' }).getByRole('button', { name: /Начать/ }).click()
  await pv.getByText(/«Колечко»/).first().waitFor()
  if (SHOTS) await pv.screenshot({ path: `${SHOTS}/ia-reflections.png`, fullPage: true })
  step('preview: eye gymnastics (moving dot) and neuro gymnastics run on their own')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
