// End-to-end check of the lesson ZIP (M4) in a real browser (installed Chrome, Windows PowerShell):
// the teacher downloads the Python lesson as a ZIP, it is unpacked and opened with its own tiny server
// (serve.ps1, like open-lesson.bat does), a student does the lesson with no BilimAll server at all,
// saves the signed result file and shows a QR; the teacher accepts the file on the board,
// then "scans" the QR (opens its link): the answers are already there, nothing is counted twice.
// Run (with server + vite running): node e2e/pack-flow.mjs   [BASE=http://localhost:5173] [SHOTS=dir]
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const BASE = process.env.BASE ?? 'http://localhost:5173'
const SHOTS = process.env.SHOTS
const lesson = readFileSync(resolve(import.meta.dirname, '../../docs/examples/10-q2-recursion-python.lesson.md'), 'utf8')
const GOOD = 'def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\n\nn = int(input("n = "))\nprint(fact(n))\n'
const NAME = 'Касымов Нурлан'

const errors = []
const step = (msg) => console.log(`✔ ${msg}`)
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome', headless: true })
let server = null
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
  const sid = Number(teacher.url().split('/').pop())
  step('teacher started the Python lesson for 10А')

  const dl = teacher.waitForEvent('download', { timeout: 300000 })
  await teacher.getByRole('button', { name: /Скачать урок \(ZIP\)/ }).click()
  const dir = mkdtempSync(join(tmpdir(), 'bilimall-pack-'))
  const zipPath = join(dir, 'lesson.zip')
  await (await dl).saveAs(zipPath)
  execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zipPath, '-C', dir]) // Windows tar, not Git's
  const root = join(dir, `BilimAll-lesson-${sid}`)
  step(`teacher downloaded the ZIP and it was unpacked: ${root}`)

  // what open-lesson.bat does, without opening a browser window
  server = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'serve.ps1'), '-NoBrowser'])
  const packUrl = await new Promise((ok, fail) => {
    let out = ''
    server.stdout.on('data', (d) => {
      out += d
      const m = out.match(/http:\/\/localhost:\d+\/pack/)
      if (m) ok(m[0])
    })
    server.on('exit', () => fail(new Error(`serve.ps1 exited: ${out}`)))
    setTimeout(() => fail(new Error('serve.ps1 did not start')), 30000)
  })
  step(`serve.ps1 is serving the lesson at ${packUrl}`)

  const ctx = await browser.newContext({ acceptDownloads: true })
  const student = await ctx.newPage()
  student.on('pageerror', (e) => errors.push(`student: ${e.message}`))
  const apiCalls = []
  student.on('request', (r) => r.url().includes('/api/') && apiCalls.push(r.url()))
  await student.goto(packUrl)
  await student.getByRole('button', { name: NAME }).click()
  await student.getByText('Что будет без базового случая?').waitFor()
  await student.getByText(/Урок без интернета/).first().waitFor()
  await student.getByText('Бесконечные вызовы и RecursionError').click()
  await student.getByRole('button', { name: /^Проверить$/ }).first().click()
  await student.getByText('2 / 2').waitFor()
  step('pack: test answer checked on the student PC (2/2)')

  await student.getByRole('button', { name: /Факториал/ }).first().click()
  await student.locator('.cm-content').first().click()
  await student.keyboard.press('Control+A')
  await student.keyboard.insertText(GOOD)
  await student.getByRole('button', { name: /Проверить/ }).first().click()
  await student.getByText(/засчитано/).first().waitFor({ timeout: 120000 })
  const passed = await student.locator('.pycheck.ok').count()
  if (passed !== 3) throw new Error(`pack Python check: expected 3 passed, got ${passed}`)
  step('pack: Python from the ZIP checked the code, hidden test included (3/3)')

  await student.getByRole('button', { name: /Итоги/ }).first().click()
  await student.getByText('Сдать работу без интернета').waitFor()
  const fileDl = student.waitForEvent('download')
  await student.getByRole('button', { name: /Сохранить файл/ }).click()
  const resultPath = join(dir, 'result.json')
  await (await fileDl).saveAs(resultPath)
  await student.getByRole('button', { name: /Показать QR/ }).click()
  const qrUrl = await student.locator('.qr-img').getAttribute('data-url')
  if (!qrUrl?.includes('/r#')) throw new Error(`no QR link: ${qrUrl}`)
  if (SHOTS) await student.screenshot({ path: `${SHOTS}/pack-results.png`, fullPage: true })
  if (apiCalls.length) throw new Error(`the ZIP lesson must not call any server API: ${apiCalls.join(', ')}`)
  step(`student saved the result file and showed a QR (${qrUrl.length} characters), no API calls`)

  await teacher.reload()
  await teacher.locator('input[type=file]').setInputFiles(resultPath)
  await teacher.getByText(/принято ответов: 2/).waitFor({ timeout: 30000 })
  await teacher.reload()
  const row = teacher.locator('tr', { hasText: NAME })
  await row.locator('.cell').first().waitFor()
  const cells = await row.locator('.cell').allInnerTexts()
  // cells marked «checked without a connection»
  const offline = (await row.locator('.cell:has([data-icon="📴"])').allInnerTexts()).map((x) => x.trim())
  if (!offline.includes('2') || !offline.includes('4')) throw new Error(`board after the file: ${cells.join(', ')}`)
  step(`teacher accepted the file, board: ${cells.join(', ')}`)
  if (SHOTS) await teacher.screenshot({ path: `${SHOTS}/pack-board.png`, fullPage: true })

  const phone = await browser.newPage()
  phone.on('pageerror', (e) => errors.push(`phone: ${e.message}`))
  await phone.goto(qrUrl)
  await phone.getByText(/уже были приняты: 2/).waitFor({ timeout: 30000 })
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/pack-qr.png`, fullPage: true })
  step('QR link opened (as a phone camera would): the same answers are not counted twice')

  // a hand-edited file is refused
  const f = JSON.parse(readFileSync(resultPath, 'utf8'))
  f.data = f.data.replace('"answer":1', '"answer":0')
  writeFileSync(resultPath, JSON.stringify(f))
  await teacher.locator('input[type=file]').setInputFiles(resultPath)
  await teacher.getByText(/изменён вручную/).waitFor()
  step('a hand-edited result file is refused')

  if (errors.length) throw new Error(`page errors:\n${errors.join('\n')}`)
  console.log('E2E OK')
} catch (e) {
  console.error('E2E FAILED:', e.message)
  if (errors.length) console.error(errors.join('\n'))
  process.exitCode = 1
} finally {
  server?.kill()
  await browser.close()
}
