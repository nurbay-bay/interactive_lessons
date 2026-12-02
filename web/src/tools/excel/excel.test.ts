import { describe, expect, it } from 'vitest'
import { display, evaluateAll, shiftFormula, Sheet, expandRange } from './engine'
import { runChecks } from './check'

const val = (cells: Record<string, string>, addr: string) => new Sheet(cells).get(addr)
const show = (cells: Record<string, string>, addr: string) => display(val(cells, addr))

describe('excel engine', () => {
  const data = { A1: '10', A2: '20', A3: '30', A4: 'текст', B1: '-5', B2: '2,5' }

  it('Russian and English functions, ; and ,', () => {
    expect(val({ ...data, C1: '=СУММ(A1:A4)' }, 'C1')).toBe(60)
    expect(val({ ...data, C1: '=sum(A1:A3)' }, 'C1')).toBe(60)
    expect(val({ ...data, C1: '=СРЗНАЧ(A1:A3)' }, 'C1')).toBe(20)
    expect(val({ ...data, C1: '=МАКС(A1:A3;B1)' }, 'C1')).toBe(30)
    expect(val({ ...data, C1: '=MIN(A1:A3,B1)' }, 'C1')).toBe(-5)
    expect(val({ ...data, C1: '=ABS(B1)+КОРЕНЬ(16)+СТЕПЕНЬ(2;3)' }, 'C1')).toBe(17)
    expect(val({ ...data, C1: '=B2*2' }, 'C1')).toBe(5)
    expect(val({ C1: '=ОКРУГЛ(2,675;2)' }, 'C1')).toBe(2.68)
    expect(val({ C1: '=ROUND(2.5,0)' }, 'C1')).toBe(3)
  })

  it('SUMIF / COUNTIF with criteria', () => {
    const t = { A1: 'яблоко', A2: 'груша', A3: 'Яблоко', B1: '3', B2: '4', B3: '5' }
    expect(val({ ...t, C1: '=СУММЕСЛИ(A1:A3;"яблоко";B1:B3)' }, 'C1')).toBe(8)
    expect(val({ ...t, C1: '=СЧЁТЕСЛИ(B1:B3;">3")' }, 'C1')).toBe(2)
    expect(val({ ...t, C1: '=СЧЕТЕСЛИ(A1:A3;"я*")' }, 'C1')).toBe(2)
    expect(val({ ...t, C1: '=СУММЕСЛИ(B1:B3;"<>4")' }, 'C1')).toBe(8)
  })

  it('logic: ЕСЛИ, И, ИЛИ, НЕ, comparisons', () => {
    const t = { A1: '15' }
    expect(val({ ...t, B1: '=ЕСЛИ(A1>=10;"сдал";"не сдал")' }, 'B1')).toBe('сдал')
    expect(val({ ...t, B1: '=ЕСЛИ(И(A1>10;A1<20);1;0)' }, 'B1')).toBe(1)
    expect(val({ ...t, B1: '=ИЛИ(A1<0;A1>100)' }, 'B1')).toBe(false)
    expect(val({ ...t, B1: '=НЕ(A1=15)' }, 'B1')).toBe(false)
    expect(show({ ...t, B1: '=A1>5' }, 'B1')).toBe('ИСТИНА')
    // the unused branch is not evaluated
    expect(val({ A1: '0', B1: '=ЕСЛИ(A1=0;0;1/A1)' }, 'B1')).toBe(0)
  })

  it('errors, cycles, Cyrillic references', () => {
    expect(show({ A1: '=1/0' }, 'A1')).toBe('#ДЕЛ/0!')
    expect(show({ A1: '=СУМ(1)' }, 'A1')).toBe('#ИМЯ?')
    expect(show({ A1: '=1+"абв"' }, 'A1')).toBe('#ЗНАЧ!')
    expect(show({ A1: '=B1', B1: '=A1' }, 'A1')).toBe('#ЦИКЛ!')
    expect(show({ A1: '=(1+2' }, 'A1')).toBe('#ОШИБКА!')
    expect(val({ A1: '7', C2: '=А1*2' }, 'C2')).toBe(14) // Cyrillic А
    expect(val({ A1: '=-2^2' }, 'A1')).toBe(4) // like Excel
    expect(val({ A1: '=10%' }, 'A1')).toBe(0.1)
    expect(val({ A1: '="Итого: "&5*2' }, 'A1')).toBe('Итого: 10')
  })

  it('display uses a decimal comma', () => {
    expect(display(1 / 3)).toBe('0,3333333333')
    expect(display(2.5)).toBe('2,5')
    expect(display(1e12)).toBe('1E+12')
  })

  it('fill down shifts relative references only', () => {
    expect(shiftFormula('=B2*$C$1+C$1', 1, 0)).toBe('=B3*$C$1+C$1')
    expect(shiftFormula('=СУММ(A1:A3)', 0, 1)).toBe('=СУММ(B1:B3)')
    expect(shiftFormula('=A1', -1, 0)).toBe('=#ССЫЛКА!')
    expect(show({ A2: '=A1' }, 'A2')).toBe('')
    expect(expandRange('B2:A1')).toEqual(['A1', 'B1', 'A2', 'B2'])
  })

  it('random is reproducible for the same seed', () => {
    const a = evaluateAll({ A1: '=СЛУЧМЕЖДУ(1;6)', A2: '=СЛЧИС()' }, 3)
    const b = evaluateAll({ A1: '=СЛУЧМЕЖДУ(1;6)', A2: '=СЛЧИС()' }, 3)
    expect(a).toEqual(b)
    expect(a.A1).toBeGreaterThanOrEqual(1)
    expect(a.A1).toBeLessThanOrEqual(6)
  })

  it('VLOOKUP exact', () => {
    const t = { A1: 'a', B1: '1', A2: 'b', B2: '2', D1: '=ВПР("b";A1:B2;2;ЛОЖЬ)' }
    expect(val(t, 'D1')).toBe(2)
  })
})

describe('excel checks', () => {
  const config = { cells: { A1: 'Цена', B1: 'Кол-во', A2: 100, B2: 3, A3: 50, B3: 4 }, locked: ['A1:B3'] }
  const checks = [
    { type: 'value' as const, cell: 'C2:C3', expect: [300, 200], points: 2 },
    { type: 'formula' as const, cell: 'C2:C3', points: 1 },
    { type: 'formula' as const, cell: 'C4', uses: ['СУММ'], points: 1 },
    { type: 'whatif' as const, set: { A2: 10 }, expect: { C2: 30, C4: 230 }, hidden: true, points: 2 },
    { type: 'chart' as const, chart: 'column' as const, range: 'A2:A3', points: 1 },
  ]

  it('full marks for formulas + chart', () => {
    const r = runChecks(
      { cells: { C2: '=A2*B2', C3: '=A3*B3', C4: '=SUM(C2:C3)' }, charts: [{ type: 'column', range: 'A1:C3' }] },
      checks,
      config,
    )
    expect(r.results.map((x) => x.ok)).toEqual([true, true, true, true, true])
    expect(r.points).toBe(7)
  })

  it('typed numbers instead of formulas fail the formula and what-if checks', () => {
    const r = runChecks({ cells: { C2: '300', C3: '200', C4: '500' } }, checks, config)
    expect(r.results[0].ok).toBe(true)
    expect(r.results[1]).toMatchObject({ ok: false, reason: 'not_formula', cell: 'C2' })
    expect(r.results[2]).toMatchObject({ ok: false, reason: 'not_formula' })
    expect(r.results[3].ok).toBe(false)
    expect(r.results[3].expected).toBeUndefined() // hidden
    expect(r.results[4]).toMatchObject({ ok: false, reason: 'chart_missing' })
  })

  it('locked cells cannot be changed by the student', () => {
    const r = runChecks({ cells: { A2: '1000', C2: '=A2*B2', C3: '=A3*B3' } }, [checks[0]], config)
    expect(r.results[0].ok).toBe(true)
  })

  it('missing function is reported by its spelling in the task', () => {
    const r = runChecks({ cells: { C4: '=C2+C3' } }, [checks[2]], config)
    expect(r.results[0]).toMatchObject({ reason: 'uses', missing: ['СУММ'] })
  })

  it('partial credit for a range', () => {
    const r = runChecks({ cells: { C2: '=A2*B2', C3: '=1' } }, [checks[0]], config)
    expect(r.results[0]).toMatchObject({ ok: false, points: 1, cell: 'C3', expected: '200', got: '1' })
  })
})
