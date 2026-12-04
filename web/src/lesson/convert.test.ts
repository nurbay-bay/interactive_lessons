import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { convertLesson } from './convert'
import { journalMark, taskPoints } from './grading'

const example = readFileSync(resolve(__dirname, '../../../docs/examples/5-q1-history-of-computing.lesson.md'), 'utf8').replace(/\r\n/g, '\n')
const errors = (src: string) => convertLesson(src).issues.filter((i) => i.level === 'error')

describe('reference lesson', () => {
  const res = convertLesson(example)
  it('converts without errors', () => {
    expect(errors(example)).toEqual([])
    expect(res.lesson).not.toBeNull()
  })
  it('has expected structure', () => {
    const L = res.lesson!
    expect(L.meta.grade).toBe(5)
    expect(L.stages).toHaveLength(8)
    expect(L.descriptors.reduce((s, d) => s + d.points, 0)).toBe(30)
    expect(L.tasks.t2.items?.[1].kz).toBe('Бэббидждің аналитикалық машинасы')
    expect(L.glossary.length).toBeGreaterThanOrEqual(6)
  })
  it('has no warnings', () => {
    expect(res.issues.filter((i) => i.level === 'warning')).toEqual([])
  })
})

describe('validator catches known КСП mistakes', () => {
  it('timing that does not add up', () => {
    const bad = example.replace('# stage s1\nphase: start\ntitle: {ru: Начало. Считаем как 400 лет назад, kz: Басы. 400 жыл бұрынғыдай санаймыз}\nminutes: 6', '# stage s1\nphase: start\ntitle: {ru: Начало, kz: Басы}\nminutes: 4')
    expect(errors(bad).map((e) => e.message)).toContain('Сумма минут этапов = 43, а duration = 45')
  })
  it('descriptor points mismatch', () => {
    const bad = example.replace(/(# descriptor d_inv[\s\S]*?)points: 5/, '$1points: 6')
    expect(errors(bad).some((e) => e.block === 'descriptor d_inv' && e.message.includes('сумма баллов'))).toBe(true)
  })
  it('homework tasks are scored apart from the lesson descriptors', () => {
    const hwTask = '# task t_hw\ntype: number\nlevel: B\ngraded: true\ndescriptor: d_inv\npoints: 2\nquestion: {ru: 2+2?, kz: 2+2?}\nanswer: 4\n\n# homework\n'
    const src = example.replace('# homework\n', hwTask).replace('upload: true\nrubric:', 'tasks: [t_hw]\nupload: true\nrubric:')
    const r = convertLesson(src)
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([])
    expect(r.lesson?.homework?.tasks).toEqual(['t_hw'])
    expect(r.issues.some((i) => i.block === 'task t_hw' && i.message.includes('ДЗ'))).toBe(true)
  })
  it('objective not in lesson', () => {
    const bad = example.replace(/(# descriptor d_search\n)objective: 5\.3\.3\.1/, '$1objective: 5.9.9.9')
    expect(errors(bad).some((e) => e.message.includes('5.9.9.9'))).toBe(true)
  })
  it('review objective weight > 25% is warned', () => {
    // move d_inv onto the review objective: (5+4)/30 = 30 %
    const bad = example.replace(/(# descriptor d_inv\n)objective: 5\.1\.1\.1/, '$1objective: 5.3.3.1')
    expect(convertLesson(bad).issues.some((i) => i.message.includes('30 %'))).toBe(true)
  })
  it('password in text', () => {
    expect(errors(example + '\n// x\n# printable p_x\nkind: key\ntitle: x\ncontent: "Пароль: HbfnRita"\n').some((e) => e.message.includes('пароль'))).toBe(true)
  })
  it('russian block name and yaml error with line', () => {
    const errs = errors('# урок\ngrade: 5\n# lesson\ngrade: [5\n')
    expect(errs[0].message).toContain('Неизвестный тип блока «урок»')
    expect(errs.find((e) => e.message.startsWith('Ошибка YAML'))?.line).toBeGreaterThanOrEqual(4)
  })
  it('comma inside one-line {ru, kz} gives a helpful error', () => {
    const errs = errors('# lesson\nsection: {ru: Компьютеры, сети, kz: Компьютерлер}\n')
    expect(errs.some((e) => e.message.includes('запятая'))).toBe(true)
  })
  it('single with two correct options', () => {
    const bad = example.replace('  - text: {ru: компьютер, kz: компьютер}', '  - text: {ru: компьютер, kz: компьютер}\n    correct: true')
    expect(errors(bad).some((e) => e.block === 'task t1a' && e.message.includes('ровно один'))).toBe(true)
  })
})

describe('grading', () => {
  it('matches the КСП conversion table for 33 points', () => {
    const table: [number, number][] = [[0, 0], [1, 1], [4, 1], [5, 2], [8, 2], [9, 3], [11, 3], [12, 4], [14, 4], [15, 5], [18, 5], [19, 6], [21, 6], [22, 7], [24, 7], [25, 8], [28, 8], [29, 9], [31, 9], [32, 10], [33, 10]]
    for (const [p, m] of table) expect(journalMark(p, 33)).toBe(m)
  })
  it('scores tasks with partial credit', () => {
    const L = convertLesson(example).lesson!
    expect(taskPoints(L.tasks.t2, [0, 1, 2, 3, 4, 5])).toBe(6)
    expect(taskPoints(L.tasks.t2, [1, 0, 2, 3, 4, 5])).toBe(4)
    expect(taskPoints(L.tasks.t1b, 1)).toBe(1)
    expect(taskPoints(L.tasks.t4, [0, 0, 1, 1, 2, 2, 3, 3])).toBe(8)
    expect(taskPoints(L.tasks.t4, [0, 0, 2, 1, 1, 2, 3, 3])).toBe(6)
    expect(taskPoints(L.tasks.t5, [true, false, true, true])).toBe(3)
    expect(taskPoints(L.tasks.t_star1, 304)).toBe(1)
  })
})

describe('python demo lesson', () => {
  const src = readFileSync(resolve(__dirname, '../../../docs/examples/10-q2-recursion-python.lesson.md'), 'utf8')
  it('converts without errors and normalises checks', () => {
    const res = convertLesson(src)
    expect(res.issues.filter((i) => i.level === 'error')).toEqual([])
    const t = res.lesson!.tasks.t_fact
    expect(t.tool).toBe('python')
    expect((t.checks as { points: number }[]).reduce((s, c) => s + c.points, 0)).toBe(4)
    expect(t.config?.starter).toContain('def fact')
  })
  it('rejects broken python checks', () => {
    const bad = src.replace('    expr: fact(10)\n', '')
    expect(convertLesson(bad).issues.some((i) => i.level === 'error' && i.message.includes('«expr»'))).toBe(true)
  })
})

describe('Excel lesson (8 кл., логические функции)', () => {
  const xl = readFileSync(resolve(__dirname, '../../../docs/examples/8-q2-logic-functions-excel.lesson.md'), 'utf8').replace(/\r\n/g, '\n')
  it('converts without errors or warnings, the reference solution passes all checks', () => {
    const res = convertLesson(xl)
    expect(res.issues).toEqual([])
    expect(res.lesson!.tasks.t_if.solution).toMatchObject({ cells: { C7: '=ЕСЛИ(B7>=50;"зачёт";"незачёт")' } })
  })
  it('a wrong expected value is caught by the solution check', () => {
    const bad = xl.replace('expect: [1200, 500, 0, 1500, 0, 0]', 'expect: [1200, 500, 0, 1500, 1000, 0]')
    const msgs = errors(bad).map((e) => e.message)
    expect(msgs.some((m) => m.includes('checks[2]') && m.includes('D6') && m.includes('ожидается 1000'))).toBe(true)
  })
  it('unknown function and bad cell address', () => {
    const bad = xl.replace('uses: [ЕСЛИ, ИЛИ]', 'uses: [ЕСЛИ, ИЛЛИ]').replace('cell: C2:C7\n    uses', 'cell: C2:Ц\n    uses')
    const msgs = errors(bad).map((e) => e.message)
    expect(msgs.some((m) => m.includes('ИЛЛИ'))).toBe(true)
    expect(msgs.some((m) => m.includes('C2:Ц'))).toBe(true)
  })
})

describe('HTML lesson (10 кл., основы CSS)', () => {
  const ht = readFileSync(resolve(__dirname, '../../../docs/examples/10-q3-css-basics-html.lesson.md'), 'utf8').replace(/\r\n/g, '\n')
  it('converts without errors or warnings, reference pages pass all checks', () => {
    const res = convertLesson(ht)
    expect(res.issues).toEqual([])
    expect(res.lesson!.tasks.t_box.solution).toMatchObject({ css: expect.stringContaining('padding: 16px') })
  })
  it('an impossible check is caught by the reference page', () => {
    const bad = ht.replace("match: '^(1[0-9]|20)px$'", () => "match: '^(3[0-9])px$'")
    expect(errors(bad).some((e) => e.message.includes('checks[4]') && e.message.includes('.card'))).toBe(true)
  })
  it('bad selector', () => {
    const bad = ht.replace('selector: p.important\n    min: 2', 'selector: p..important\n    min: 2')
    expect(errors(bad).some((e) => e.message.includes('p..important'))).toBe(true)
  })
})

describe('Robot lesson (2 кл., датчик касания)', () => {
  const rb = readFileSync(resolve(__dirname, '../../../docs/examples/2-q3-touch-sensor-robot.lesson.md'), 'utf8').replace(/\r\n/g, '\n')
  it('converts without errors: the reference programs pass the checks', () => {
    const res = convertLesson(rb)
    expect(res.issues.filter((i) => i.level === 'error')).toEqual([])
  })
  it('catches a reference program that does not pass', () => {
    const res = convertLesson(rb.replace('value: 10, unit: cm', 'value: 30, unit: cm'))
    expect(res.issues.some((i) => i.message.includes('Эталонное решение'))).toBe(true)
  })
})
