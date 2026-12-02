import { describe, expect, it } from 'vitest'
import { selectAll } from 'css-select'
import type { Element } from 'domhandler'
import { normValue, parseHtml, runChecks, specificity, Styler } from './check'

const PAGE = `<!DOCTYPE html>
<html>
<head><title>Мой сайт</title>
<style>
  h1 { color: red; }
  .note { background: #ff0 url(x.png); padding: 4px 8px; }
  #main p { color: blue !important; }
  p { color: green; font-size: 18px; }
</style>
</head>
<body>
  <h1>Привет</h1>
  <div id="main"><p class="note">Текст <b>жирный</b></p></div>
  <p style="color: purple">Свободный</p>
  <ul><li>один<li>два</ul>
  <img src="cat.png" alt="Кот">
  <a href="https://example.com">ссылка</a>
</body>
</html>`

describe('html checks: cascade', () => {
  const st = new Styler(parseHtml(PAGE), 'h1 { font-family: "Arial", sans-serif; }')
  const queryAll = (sel: string) => selectAll(sel, st.doc) as Element[]
  const el = (sel: string) => queryAll(sel)[0]

  it('specificity, !important, inline style, inheritance, shorthands', () => {
    expect(normValue(st.get(el('h1'), 'color')!)).toBe('rgb(255, 0, 0)')
    expect(st.get(el('.note'), 'color')).toBe('blue') // !important beats the later p rule
    expect(st.get(queryAll('p')[1], 'color')).toBe('purple') // inline
    expect(st.get(el('b'), 'color')).toBe('blue') // inherited from p
    expect(st.get(el('b'), 'font-size')).toBe('18px')
    expect(normValue(st.get(el('.note'), 'background-color')!)).toBe('rgb(255, 255, 0)')
    expect(st.get(el('.note'), 'padding-left')).toBe('8px')
    expect(normValue(st.get(el('h1'), 'font-family')!)).toBe('arial, sans-serif') // CSS tab
    expect(st.get(el('img'), 'color')).toBeUndefined()
  })

  it('value normalisation and specificity numbers', () => {
    expect(normValue('#F00')).toBe(normValue('red'))
    expect(normValue('rgba(0,128,0,1)')).toBe(normValue('green'))
    expect(normValue('0px')).toBe('0')
    expect(specificity('#main p')).toBe(10001)
    expect(specificity('ul li.item:hover')).toBe(202)
  })
})

describe('html checks: runChecks', () => {
  it('passes a correct page', () => {
    const r = runChecks({ html: PAGE }, [
      { type: 'element', selector: 'li', min: 2 },
      { type: 'element', selector: 'img', attr: { alt: '.+' } },
      { type: 'element', selector: 'a', attr: { href: '^https?://' }, text: 'ССЫЛКА' },
      { type: 'style', selector: 'h1', property: 'color', value: '#ff0000' },
      { type: 'style', selector: 'p', property: 'font-size', match: 'px$' },
      { type: 'code', must: ['<ul'], forbid: ['<font'] },
      { type: 'valid' },
    ])
    expect(r.results.map((x) => x.reason ?? 'ok')).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
  })

  it('reports missing elements, wrong styles, unclosed tags', () => {
    const bad = '<html><head><title>x</title></head><body><div><h1>Заголовок</h1><p>Текст</p>\n<section>не закрыт</body></html>'
    const r = runChecks({ html: bad, css: 'h1 { color: blue }' }, [
      { type: 'element', selector: 'img' },
      { type: 'style', selector: 'h1', property: 'color', value: 'red' },
      { type: 'style', selector: 'p', property: 'color', value: 'red', hidden: true },
      { type: 'valid' },
    ])
    expect(r.results[0]).toMatchObject({ ok: false, reason: 'no_element', selector: 'img' })
    expect(r.results[1]).toMatchObject({ ok: false, reason: 'style_value', expected: 'red', got: 'blue' })
    expect(r.results[2]).toMatchObject({ ok: false, reason: 'style_missing' })
    expect(r.results[2].expected).toBeUndefined()
    expect(r.results[3].ok).toBe(false)
    expect(r.results[3].missing).toEqual(expect.arrayContaining(['<!DOCTYPE html>', '<div> (1)', '<section> (2)']))
  })

  it('partial credit when only some elements are styled', () => {
    const r = runChecks({ html: '<p class="a">1</p><p>2</p>', css: '.a { color: red }' }, [
      { type: 'style', selector: 'p', property: 'color', value: 'red', points: 2 },
    ])
    expect(r.results[0]).toMatchObject({ ok: false, points: 1 })
  })
})
