// End-to-end check of the warm-up games (M5) in a real browser (installed Chrome). The 5th-grade lesson gets games on
// stage 1. The class plays the quiz together: question on the projector and two student screens, «show the answer» with
// the split of answers, the multi-answer question, the class result, the top-5 only after the teacher turns it on.
// Then one student plays every other game alone (true/false, odd one out, order, pairs, picture, crossword), and
// a word cloud collects words from two students on the projector.
// Run (with server + vite running): node e2e/games-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const A = 'Смирнова Анна'
const B = 'Жумабеков Ерлан'
const games = `
# interactive g_quiz
template: quiz_race
title: {ru: Викторина, kz: Викторина}
params:
  seconds: 60
  questions:
    - text: {ru: Какая ЭВМ была первой электронной?, kz: Алғашқы электрондық ЭЕМ қайсы?}
      options: [{ru: Паскалина, kz: Паскалина}, ENIAC, {ru: Абак, kz: Абак}]
      correct: 1
      explain: {ru: ENIAC — 1946 год, kz: ENIAC — 1946 жыл}
    - text: {ru: Какие машины механические?, kz: Қай машиналар механикалық?}
      options: [{ru: Паскалина, kz: Паскалина}, {ru: Арифмометр, kz: Арифмометр}, {ru: Смартфон, kz: Смартфон}]
      correct: [0, 1]

# interactive g_tf
template: true_false_race
title: {ru: Верно или нет, kz: Дұрыс па}
params:
  statements: [{text: {ru: ENIAC весил 27 тонн, kz: ENIAC 27 тонна болған}, answer: true}]

# interactive g_odd
template: odd_one_out
title: {ru: Что лишнее, kz: Қайсысы артық}
params:
  rounds: [{items: [{ru: абак, kz: абак}, {ru: счёты, kz: есепшот}, {ru: смартфон, kz: смартфон}], odd: 2, why: {ru: остальные — ручные, kz: қалғандары — қолмен}}]

# interactive g_order
template: order_race
title: {ru: По порядку, kz: Ретімен}
params:
  rounds: [{items: [{ru: абак, kz: абак}, {ru: Паскалина, kz: Паскалина}, ENIAC]}]

# interactive g_match
template: match_race
title: {ru: Пары, kz: Жұптар}
params:
  rounds: [{pairs: [{left: {ru: Паскаль, kz: Паскаль}, right: {ru: Паскалина, kz: Паскалина}}, {left: {ru: Лебедев, kz: Лебедев}, right: МЭСМ}]}]

# interactive g_guess
template: guess_picture
title: {ru: Угадай, kz: Тап}
params:
  rounds: [{emoji: "🖥️", hint: {ru: Главная часть компьютера, kz: Компьютердің басты бөлігі}, answers: {ru: [процессор], kz: [процессор]}}]

# interactive g_cross
template: crossword
title: {ru: Кроссворд, kz: Сөзжұмбақ}
params:
  words:
    - {answer: {ru: Процессор, kz: Процессор}, clue: {ru: Мозг компьютера, kz: Компьютердің миы}}
    - {answer: {ru: Монитор, kz: Монитор}, clue: {ru: Экран, kz: Экран}}
    - {answer: {ru: Принтер, kz: Принтер}, clue: {ru: Печатает на бумаге, kz: Қағазға басады}}

# interactive g_cloud
template: word_cloud
title: {ru: Облако слов, kz: Сөз бұлты}
params: {prompt: {ru: С чем у тебя связан компьютер?, kz: Компьютер сенде немен байланысты?}, words: 2}

`
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8')
  .replace(/items: \[w_light, w_abacus, t1a, t1b\]/, 'items: [w_light, w_abacus, t1a, t1b, g_quiz, g_tf, g_odd, g_order, g_match, g_guess, g_cross, g_cloud]')
  .replace(/^# glossary/m, `${games}# glossary`)

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
const login = async (name) => {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  await p.goto(`${BASE}/login`)
  await p.getByRole('button', { name: '5Б' }).click()
  await p.getByRole('button', { name }).click()
  await p.getByRole('button', { name: /История развития/ }).first().click()
  await p.waitForURL(/\/play\/\d+/)
  return p
}
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 10000 })
  if (await teacher.getByText(/Неизвестный шаблон|params\./).count()) throw new Error('games: converter issues')
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Начать 5Б/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+$/)
  const sid = teacher.url().split('/').pop()
  step('lesson with 7 games + a word cloud converted without issues, started for 5Б')

  const a = await login(A)
  const b = await login(B)
  const proj = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  proj.on('pageerror', (e) => errors.push(`projector: ${e.message}`))
  await proj.goto(`${BASE}/teacher/session/${sid}/projector`)
  await proj.locator('.pj-stage').waitFor()

  // --- the class plays the quiz together ---
  await teacher.getByRole('button', { name: /▶ 🏁 Викторина/ }).click()
  for (const p of [a, b]) await p.locator('.gm-overlay').getByText('Какая ЭВМ была первой электронной?').waitFor({ timeout: 8000 })
  await proj.locator('.pg-q', { hasText: 'Какая ЭВМ была первой электронной?' }).waitFor({ timeout: 8000 })
  await a.locator('.gm-overlay .gq-tile', { hasText: 'ENIAC' }).click()
  await b.locator('.gm-overlay .gq-tile', { hasText: 'Абак' }).click()
  await a.getByText('Ответ принят').waitFor()
  await proj.locator('.pg-answered', { hasText: '2/3' }).waitFor({ timeout: 8000 })
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/game-question.png` })
  await proj.getByRole('button', { name: /Показать ответ/ }).click()
  await proj.getByText('Верно ответили: 1 из 2').waitFor({ timeout: 8000 })
  await proj.locator('.gq-tile.right', { hasText: 'ENIAC' }).waitFor()
  await a.locator('.gm-verdict', { hasText: 'Верно!' }).waitFor({ timeout: 8000 })
  await b.locator('.gm-verdict', { hasText: 'Неверно' }).waitFor({ timeout: 8000 })
  if (SHOTS) {
    await proj.screenshot({ path: `${SHOTS}/game-reveal.png` })
    await a.screenshot({ path: `${SHOTS}/game-student-right.png` })
  }
  step('quiz with the class: both answered, «show the answer» → split on the projector, ✅ / ❌ on the student screens')

  await proj.keyboard.press('Enter') // next question
  await a.locator('.gm-overlay').getByText('Какие машины механические?').waitFor({ timeout: 8000 })
  await a.locator('.gm-overlay .gq-tile', { hasText: 'Паскалина' }).click()
  await a.locator('.gm-overlay .gq-tile', { hasText: 'Арифмометр' }).click()
  await a.locator('.gm-overlay').getByRole('button', { name: 'Ответить' }).click()
  await a.getByText('Ответ принят').waitFor()
  await proj.keyboard.press('Enter') // show the answer
  await a.locator('.gm-verdict', { hasText: 'Верно!' }).waitFor({ timeout: 8000 })
  await proj.keyboard.press('Enter') // results
  await proj.getByText(/Рейтинг с именами выключен/).waitFor({ timeout: 8000 })
  if (await proj.getByText(A).count()) throw new Error('no names on the projector before the teacher allows the top-5')
  await a.getByText('Игра окончена!').waitFor({ timeout: 8000 })
  await proj.getByRole('button', { name: /Показать топ-5/ }).click()
  await proj.locator('.pg-top li').first().filter({ hasText: A }).waitFor({ timeout: 8000 })
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/game-results.png` })
  await proj.keyboard.press('Enter') // close
  await a.locator('.gm-overlay').waitFor({ state: 'detached', timeout: 8000 })
  step('multi-answer question, class results without names, top-5 after the teacher allowed it, game closed')

  // --- one student plays the other games alone ---
  const card = (title) => a.locator('.game-card', { has: a.getByRole('heading', { name: title }) })
  const play = async (title) => {
    await card(title).getByRole('button', { name: /Играть/ }).click()
    return card(title)
  }
  const verdict = async (c) => {
    await c.locator('.gm-verdict', { hasText: 'Верно!' }).waitFor()
    await c.getByRole('button', { name: /Итоги/ }).click()
    await c.locator('.gm-score').waitFor()
  }
  let c = await play('Верно или нет')
  await c.getByRole('button', { name: 'Верно', exact: true }).click()
  await verdict(c)
  c = await play('Что лишнее')
  await c.locator('.gq-tile', { hasText: 'смартфон' }).click()
  await c.getByText('остальные — ручные').waitFor()
  await verdict(c)
  c = await play('По порядку')
  for (const x of ['абак', 'Паскалина', 'ENIAC']) await c.locator('.gq-pool button', { hasText: x }).click()
  await c.getByRole('button', { name: 'Ответить' }).click()
  await verdict(c)
  c = await play('Пары')
  await c.locator('.gq-left', { hasText: 'Паскаль' }).click()
  await c.getByRole('button', { name: 'Паскалина', exact: true }).click()
  await c.getByRole('button', { name: 'МЭСМ', exact: true }).click()
  await c.getByRole('button', { name: 'Ответить' }).click()
  await verdict(c)
  c = await play('Угадай')
  await c.getByLabel('Твой ответ').fill('Процессор')
  await c.getByRole('button', { name: 'Ответить' }).click()
  await verdict(c)
  step('alone: true/false, odd one out (with the reason), order, pairs, picture guess — all right')

  const view = await (await fetch(`${BASE}/api/sessions/${sid}/projector`)).json()
  const grid = view.lesson.interactives.g_cross.params.questions[0].grid.ru
  c = await play('Кроссворд')
  const answers = ['ПРОЦЕССОР', 'МОНИТОР', 'ПРИНТЕР']
  for (const [i, w] of grid.words.entries()) {
    await c.locator('.cw-clues li').filter({ hasText: w.clue }).click()
    for (let k = 0; k < w.len; k++) {
      const [r, col] = w.dir === 'across' ? [w.row, w.col + k] : [w.row + k, w.col]
      const cell = c.locator(`[data-cell="${r}:${col}"]`)
      if (await cell.isEnabled()) await cell.fill(answers[i][k])
    }
  }
  await c.getByRole('button', { name: 'Проверить' }).click()
  await c.getByText('Кроссворд разгадан!').waitFor()
  if (SHOTS) await a.screenshot({ path: `${SHOTS}/game-crossword.png`, fullPage: true })
  await verdict(c)
  step(`alone: crossword of ${grid.words.length} words (${grid.rows}×${grid.cols} grid, built by the server without letters) solved`)

  // --- word cloud ---
  for (const [p, words] of [[a, ['алгоритм', 'Компьютер']], [b, ['компьютер']]]) {
    const wc = p.locator('.card', { has: p.getByRole('heading', { name: /Облако слов/ }) })
    for (const [i, w] of words.entries()) await wc.getByLabel(`Слово ${i + 1}`).fill(w)
    await wc.getByRole('button', { name: 'Отправить' }).click()
    await wc.getByText('Сохранено').waitFor()
  }
  await proj.locator('.wc-word', { hasText: 'компьютер' }).locator('sup', { hasText: '2' }).waitFor({ timeout: 8000 })
  if (SHOTS) await proj.screenshot({ path: `${SHOTS}/game-cloud.png` })
  await proj.locator('.wc-word', { hasText: 'алгоритм' }).click()
  await proj.locator('.wc-word', { hasText: 'алгоритм' }).waitFor({ state: 'detached' })
  step('word cloud: «компьютер» ×2 on the projector, a word hidden with a click')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
