// End-to-end check of the robot tool in a real browser (installed Chrome): the teacher starts the 2nd-grade
// maze lesson for 2А, a student drags blocks, runs the virtual robot in 3D, opens the garage, the server
// checks the program; a saved program for the maze is shown as blocks and solved.
// Run (with server + vite running): node e2e/robot-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/2-q3-touch-sensor-robot.lesson.md'), 'utf8')
const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  for (const s of await (await fetch(`${BASE}/api/sessions`)).json())
    await fetch(`${BASE}/api/sessions/${s.id}/close`, { method: 'POST' })

  const teacher = await browser.newPage()
  teacher.on('pageerror', (e) => errors.push(`teacher: ${e.message}`))
  await teacher.goto(`${BASE}/teacher/import`)
  await teacher.fill('textarea.source', lesson)
  await teacher.getByText('Урок собран').waitFor({ timeout: 15000 })
  await teacher.getByRole('button', { name: /Сохранить/ }).click()
  await teacher.waitForURL(/\/teacher$/)
  await teacher.getByRole('button', { name: /Начать 2А/ }).first().click()
  await teacher.waitForURL(/\/teacher\/session\/\d+/)
  step('teacher started the robot lesson for 2А')

  const student = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  await student.goto(`${BASE}/login`)
  await student.getByRole('button', { name: '2А' }).click()
  await student.getByRole('button', { name: 'Бекова Дана' }).click()
  await student.waitForURL(/\/student$/)
  await student.getByRole('button', { name: /Выход из лабиринта/ }).first().click()
  await student.waitForURL(/\/play\/\d+/)
  await student.getByRole('button', { name: /Нашёл стену/ }).first().click()

  const tool = student.locator('.rbtool').first()
  await tool.locator('.rb-scene canvas').waitFor({ timeout: 30000 })
  await tool.locator('.blocklySvg').first().waitFor()
  step('block editor and 3D field are shown')

  // drag one block from the toolbox under the "start" block
  const ws = await tool.locator('.rb-blocks').boundingBox()
  await tool.locator('.blocklyToolboxCategory', { hasText: 'Движение' }).click()
  const flyBlock = tool.locator('.blocklyFlyout:visible .blocklyDraggable').first()
  await flyBlock.waitFor()
  const from = await flyBlock.boundingBox()
  await student.mouse.move(from.x + 15, from.y + from.height / 2)
  await student.mouse.down()
  await student.mouse.move(ws.x + ws.width - 160, ws.y + 300, { steps: 12 })
  await student.mouse.up()
  await student.waitForTimeout(500)
  step('a block was dragged into the program area')

  // the program of the task, as the editor saves it (dragging five blocks is covered by blocks.test.ts)
  const setProgram = async (card, blocks) => {
    const key = await student.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith('bilimall:') && k.includes('t_touch')))
    if (!key) throw new Error('draft is not saved in the browser')
    await student.evaluate(([k, v]) => localStorage.setItem(k, v), [key, JSON.stringify({ workspace: { blocks: { languageVersion: 0, blocks } } })])
  }
  const chain = (list) => list.reduceRight((next, b) => (next ? { ...b, next: { block: next } } : b), null)
  const num = (n) => ({ shadow: { type: 'rb_number', fields: { NUM: n } } })
  await setProgram(tool, [
    chain([
      { type: 'rb_hat', x: 20, y: 20 },
      { type: 'rb_start', fields: { dir: 'forward' } },
      { type: 'rb_wait_until', inputs: { cond: { block: { type: 'rb_pressed', fields: { port: 'E' } } } } },
      { type: 'rb_stop' },
      { type: 'rb_move', fields: { dir: 'backward', unit: 'cm' }, inputs: { value: num(10) } },
    ]),
  ])
  await student.reload()
  await student.getByRole('button', { name: /Нашёл стену/ }).first().click()
  const again = student.locator('.rbtool').first()
  await again.locator('.rb-scene canvas').waitFor({ timeout: 30000 })

  await again.getByRole('button', { name: '×4' }).click()
  await again.getByRole('button', { name: /Пуск/ }).click()
  await again.getByText(/Робот коснулся стены/).waitFor({ timeout: 30000 })
  step('the robot drove to the wall and backed off on screen')
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/robot-run.png` })

  await again.getByRole('button', { name: /Крупнее/ }).click()
  await student.waitForTimeout(500)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/robot-big.png` })
  await again.getByRole('button', { name: /Обычный размер|⤡/ }).click()
  await again.locator('.rb-scene').scrollIntoViewIfNeeded()
  await student.waitForTimeout(300)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/robot-lesson.png` })
  await again.getByRole('button', { name: /Гараж/ }).click()
  await again.getByRole('button', { name: 'Уборщик' }).click()
  await again.getByRole('button', { name: /Вид сверху/ }).click()
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/robot-garage.png` })
  step('garage: another robot chosen, top view')

  // free build: a box dragged on the plan, a long block on a motor
  await again.getByRole('button', { name: /Вид сбоку/ }).click()
  await again.getByRole('button', { name: '+ кубик' }).click()
  const box = again.locator('.rb-part[data-part="box"]')
  const plan = await again.locator('.rb-plan').boundingBox()
  const b = await box.boundingBox()
  const before = await box.getAttribute('transform')
  await student.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await student.mouse.down()
  await student.mouse.move(plan.x + plan.width * 0.5, plan.y + plan.height * 0.2, { steps: 8 })
  await student.mouse.up()
  const after = await box.getAttribute('transform')
  if (before === after) throw new Error(`the box was not moved: ${after}`)
  await again.locator('.rb-part[data-part="F"]').click()
  await again.getByRole('button', { name: 'брусок' }).click()
  await again.getByRole('button', { name: 'вверх' }).click()
  await again.locator('input[name="size"]').fill('14')
  await again.locator('.rb-part[data-part="C"]').click()
  await again.locator('input[name="x"]').fill('-6')
  if (!(await again.locator('.rb-part[data-part="C"]').getAttribute('transform')).startsWith('translate(-6 ')) throw new Error('the sensor was not moved')
  await student.waitForTimeout(600)
  if (SHOTS) await again.locator('.rb-garage').screenshot({ path: `${SHOTS}/robot-build.png` })
  if (SHOTS) await again.locator('.rb-scene').screenshot({ path: `${SHOTS}/robot-build-3d.png` })
  step('free build: box dragged, long block on motor F, colour sensor moved')
  await again.getByRole('button', { name: 'Уборщик' }).click()

  await again.getByRole('button', { name: /Проверить/ }).click()
  await again.getByText(/засчитано/).waitFor({ timeout: 30000 })
  const ok = await again.locator('.pycheck.ok').count()
  if (ok !== 3) throw new Error(`expected 3 passed checks, got ${ok}: ${await again.locator('.pytool-checks').innerText()}`)
  step('server drove the program: 3 of 3, including the hidden wall')

  await student.getByRole('button', { name: 'KZ' }).click()
  await again.getByRole('button', { name: /Іске қосу/ }).waitFor()
  await again.locator('.blocklySvg').first().getByText('тоқтау').first().waitFor()
  step('Kazakh blocks')
  await student.getByRole('button', { name: 'RU' }).click()

  await teacher.reload()
  await teacher.getByText('Бекова Дана').waitFor()
  const cells = await teacher.locator('tr', { hasText: 'Бекова Дана' }).locator('.cell').allInnerTexts()
  if (!cells.includes('7')) throw new Error(`teacher board does not show 7 points: ${cells.join(', ')}`)
  step(`teacher board shows the score: ${cells.join(', ')}`)

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  await browser.close()
}
