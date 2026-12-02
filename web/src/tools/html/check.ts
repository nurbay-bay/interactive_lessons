/**
 * Checks of HTML/CSS tasks (docs/lesson-format.md §2.4.3). No browser needed: the page is parsed with htmlparser2,
 * selectors are matched with css-select and CSS is cascaded here (specificity, !important, inheritance, common shorthands),
 * so the server (web/scripts/tool-check.mjs) and the browser give the same result. Imports keep the .ts extension.
 */
import { Parser } from 'htmlparser2'
import { DomHandler, type ChildNode, type Document, type Element } from 'domhandler'
import { is, selectAll } from 'css-select'

export type HtmlAnswer = { html: string; css?: string }
export type HtmlConfig = { html?: string; css?: string; tabs?: ('html' | 'css')[]; attempts?: number }
export type HtmlCheck = {
  type: 'element' | 'style' | 'code' | 'valid'
  name?: unknown
  points?: number
  hidden?: boolean
  selector?: string
  min?: number
  max?: number
  text?: string
  attr?: Record<string, string>
  property?: string
  value?: string | string[]
  match?: string
  must?: string[]
  forbid?: string[]
  in?: 'html' | 'css' | 'all'
  structure?: boolean
}
export type CheckResult = {
  ok: boolean
  points: number
  max: number
  name?: unknown
  reason?: string
  selector?: string
  expected?: string
  got?: string
  missing?: string[]
}

// ---------- HTML ----------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
// end tags that HTML allows to omit — not an error
const OPTIONAL_END = new Set(['html', 'head', 'body', 'p', 'li', 'dt', 'dd', 'option', 'optgroup', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'colgroup', 'rt', 'rp'])

export type Parsed = { doc: Document; unclosed: { tag: string; line: number }[]; source: string }

export function parseHtml(source: string): Parsed {
  const handler = new DomHandler(undefined, { withStartIndices: true })
  const stack: { tag: string; start: number }[] = []
  const unclosed: Parsed['unclosed'] = []
  const lineOf = (i: number) => source.slice(0, i).split('\n').length
  // wrap the handler to learn which tags were closed implicitly (= the student forgot the end tag)
  const parser: Parser = new Parser(
    {
      onopentag: (name, attrs) => {
        stack.push({ tag: name, start: parser.startIndex })
        handler.onopentag(name, attrs)
      },
      onclosetag: (name: string, implied?: boolean) => {
        const top = stack.pop()
        if (implied && top && !VOID.has(name) && !OPTIONAL_END.has(name)) unclosed.push({ tag: name, line: lineOf(top.start) })
        handler.onclosetag()
      },
      ontext: (t) => handler.ontext(t),
      oncomment: (t) => handler.oncomment(t),
      oncommentend: () => handler.oncommentend(),
      onprocessinginstruction: (n, d) => handler.onprocessinginstruction(n, d),
      onend: () => handler.onend(),
      onerror: (e) => handler.onerror(e),
      onparserinit: (p) => handler.onparserinit(p),
      onreset: () => handler.onreset(),
      oncdatastart: () => handler.oncdatastart(),
      oncdataend: () => handler.oncdataend(),
    },
    { lowerCaseTags: true, lowerCaseAttributeNames: true },
  )
  parser.write(source)
  parser.end()
  return { doc: handler.root, unclosed, source }
}

export function textOf(n: ChildNode | Document): string {
  if (n.type === 'text') return (n as unknown as { data: string }).data
  if ('children' in n && n.type !== 'script' && n.type !== 'style') return (n.children as ChildNode[]).map(textOf).join('')
  return ''
}
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim()

function select(doc: Document, selector: string): Element[] {
  try {
    return selectAll(selector, doc) as unknown as Element[]
  } catch {
    return []
  }
}

// ---------- CSS ----------

type Decl = { prop: string; value: string; important: boolean; spec: number; order: number }
type Rule = { selectors: string[]; decls: { prop: string; value: string; important: boolean }[] }

export function parseCss(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  let i = 0
  const parseBlock = (end: number) => {
    while (i < end) {
      const open = src.indexOf('{', i)
      if (open < 0 || open >= end) break
      const head = src.slice(i, open).trim()
      // find the matching close brace
      let depth = 1
      let j = open + 1
      while (j < src.length && depth) {
        if (src[j] === '{') depth++
        else if (src[j] === '}') depth--
        j++
      }
      if (head.startsWith('@')) {
        if (/^@(media|supports|layer)/i.test(head)) {
          const save = i
          i = open + 1
          parseBlock(j - 1)
          i = save
        }
      } else if (head) {
        const body = src.slice(open + 1, j - 1)
        const decls = body
          .split(';')
          .map((d) => d.trim())
          .filter((d) => d.includes(':'))
          .map((d) => {
            const k = d.indexOf(':')
            let value = d.slice(k + 1).trim()
            const important = /!\s*important\s*$/i.test(value)
            if (important) value = value.replace(/!\s*important\s*$/i, '').trim()
            return { prop: d.slice(0, k).trim().toLowerCase(), value, important }
          })
        rules.push({ selectors: splitSelectors(head), decls })
      }
      i = j
    }
  }
  parseBlock(src.length)
  return rules
}

function splitSelectors(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++
    if (ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** Specificity as one number: ids·10000 + classes·100 + types. */
export function specificity(sel: string): number {
  const s = sel.replace(/::?(before|after|first-line|first-letter|placeholder|marker|selection)\b/gi, '').replace(/\([^)]*\)/g, '')
  const ids = (s.match(/#[\w-]+/g) ?? []).length
  const classes = (s.match(/\.[\w-]+|\[[^\]]*\]|:[\w-]+/g) ?? []).length
  const types = (s.replace(/[#.:][\w-]+|\[[^\]]*\]/g, ' ').match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length
  return ids * 10000 + classes * 100 + types
}

const INHERITED = new Set([
  'color', 'font', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-variant', 'line-height', 'letter-spacing',
  'word-spacing', 'text-align', 'text-indent', 'text-transform', 'white-space', 'visibility', 'list-style', 'list-style-type',
  'list-style-position', 'list-style-image', 'cursor', 'direction', 'border-collapse', 'border-spacing', 'caption-side', 'quotes',
])
const SIDES = ['top', 'right', 'bottom', 'left']
const BORDER_STYLES = new Set(['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset'])

function boxSides(v: string): string[] {
  const p = v.split(/\s+/)
  const [t, r = t, b = t, l = r] = p
  return [t, r, b, l]
}
const isColorToken = (t: string) => /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\(|transparent$|currentcolor$)/i.test(t) || t.toLowerCase() in COLORS

/** Longhands set by a declaration (the declaration itself included). */
function expand(prop: string, value: string): Record<string, string> {
  const out: Record<string, string> = { [prop]: value }
  const tokens: string[] = value.match(/(?:[^\s(]+\([^)]*\)|[^\s]+)/g) ?? []
  if (prop === 'margin' || prop === 'padding') boxSides(value).forEach((v, i) => (out[`${prop}-${SIDES[i]}`] = v))
  if (prop === 'background') {
    const c = tokens.find(isColorToken)
    if (c) out['background-color'] = c
    const img = tokens.find((t) => /^url\(/i.test(t))
    if (img) out['background-image'] = img
  }
  if (prop === 'border' || /^border-(top|right|bottom|left)$/.test(prop)) {
    const sides = prop === 'border' ? SIDES : [prop.slice(7)]
    const width = tokens.find((t) => /^(\d|\.|thin|medium|thick)/i.test(t))
    const style = tokens.find((t) => BORDER_STYLES.has(t.toLowerCase()))
    const color = tokens.find(isColorToken)
    for (const s of sides) {
      if (width) out[`border-${s}-width`] = width
      if (style) out[`border-${s}-style`] = style
      if (color) out[`border-${s}-color`] = color
    }
    if (prop === 'border') {
      if (width) out['border-width'] = width
      if (style) out['border-style'] = style
      if (color) out['border-color'] = color
    }
  }
  if (['border-width', 'border-style', 'border-color'].includes(prop)) {
    const kind = prop.slice(7)
    boxSides(value).forEach((v, i) => (out[`border-${SIDES[i]}-${kind}`] = v))
  }
  if (prop === 'font') {
    const size = tokens.find((t) => /^[\d.]+(px|em|rem|pt|%)/.test(t))
    if (size) out['font-size'] = size.split('/')[0]
    if (tokens.some((t) => /^(bold|bolder|[1-9]00)$/.test(t))) out['font-weight'] = tokens.find((t) => /^(bold|bolder|[1-9]00)$/.test(t))!
    if (tokens.includes('italic')) out['font-style'] = 'italic'
    const fam = value.split(/[\d.]+(?:px|em|rem|pt|%)(?:\/\S+)?\s+/)[1]
    if (fam) out['font-family'] = fam
  }
  if (prop === 'list-style') {
    const type = tokens.find((t) => !/^(inside|outside|url\()/i.test(t))
    if (type) out['list-style-type'] = type
  }
  return out
}

export class Styler {
  private decls: (Decl & { selector: string })[] = []
  private parsed: Parsed

  constructor(parsed: Parsed, extraCss = '') {
    this.parsed = parsed
    const sheets = select(parsed.doc, 'style').map((s) => s.children.map((c) => (c.type === 'text' ? c.data : '')).join(''))
    let order = 0
    for (const rule of parseCss([...sheets, extraCss].join('\n')))
      for (const selector of rule.selectors)
        for (const d of rule.decls)
          for (const [prop, value] of Object.entries(expand(d.prop, d.value)))
            this.decls.push({ prop, value, important: d.important, spec: specificity(selector), order: order++, selector })
  }

  /** Cascaded value of a property for an element (undefined = not set anywhere). */
  get(el: Element, prop: string): string | undefined {
    prop = prop.toLowerCase()
    let best: Decl | undefined
    const better = (d: Decl) =>
      !best || (d.important !== best.important ? d.important : d.spec !== best.spec ? d.spec > best.spec : d.order > best.order)
    for (const d of this.decls) {
      if (d.prop !== prop || !better(d)) continue
      let ok = false
      try {
        ok = is(el, d.selector)
      } catch {
        ok = false // :hover and other dynamic selectors never match a static page
      }
      if (ok) best = d
    }
    const inline = el.attribs?.style
    if (inline)
      for (const part of inline.split(';')) {
        const k = part.indexOf(':')
        if (k < 0) continue
        let value = part.slice(k + 1).trim()
        const important = /!\s*important\s*$/i.test(value)
        if (important) value = value.replace(/!\s*important\s*$/i, '').trim()
        const v = expand(part.slice(0, k).trim().toLowerCase(), value)[prop]
        if (v !== undefined && (!best || !best.important || important)) best = { prop, value: v, important, spec: 1e6, order: 1e9 }
      }
    if (best) return best.value === 'inherit' && el.parent?.type === 'tag' ? this.get(el.parent as Element, prop) : best.value
    if (INHERITED.has(prop) && el.parent && el.parent.type === 'tag') return this.get(el.parent as Element, prop)
    return undefined
  }

  get doc() {
    return this.parsed.doc
  }
}

// ---------- value normalisation ----------

const COLORS: Record<string, string> = Object.fromEntries(
  (
    'black 000000,white ffffff,red ff0000,green 008000,blue 0000ff,yellow ffff00,orange ffa500,purple 800080,pink ffc0cb,' +
    'brown a52a2a,gray 808080,grey 808080,silver c0c0c0,navy 000080,teal 008080,olive 808000,maroon 800000,lime 00ff00,' +
    'aqua 00ffff,cyan 00ffff,fuchsia ff00ff,magenta ff00ff,gold ffd700,violet ee82ee,indigo 4b0082,coral ff7f50,salmon fa8072,' +
    'tomato ff6347,crimson dc143c,skyblue 87ceeb,lightblue add8e6,darkblue 00008b,lightgreen 90ee90,darkgreen 006400,' +
    'lightgray d3d3d3,lightgrey d3d3d3,darkgray a9a9a9,darkgrey a9a9a9,beige f5f5dc,khaki f0e68c,orchid da70d6,' +
    'turquoise 40e0d0,tan d2b48c,chocolate d2691e,wheat f5deb3,ivory fffff0,lavender e6e6fa,plum dda0dd,steelblue 4682b4,' +
    'royalblue 4169e1,seagreen 2e8b57,forestgreen 228b22,darkred 8b0000,darkorange ff8c00,lightyellow ffffe0,' +
    'lightpink ffb6c1,hotpink ff69b4,deeppink ff1493,whitesmoke f5f5f5,gainsboro dcdcdc,dodgerblue 1e90ff,' +
    'deepskyblue 00bfff,cornflowerblue 6495ed,midnightblue 191970,slategray 708090,darkviolet 9400d3,limegreen 32cd32,' +
    'yellowgreen 9acd32,springgreen 00ff7f,aquamarine 7fffd4,firebrick b22222,sienna a0522d,peru cd853f,goldenrod daa520,' +
    'orangered ff4500,mintcream f5fffa,honeydew f0fff0,aliceblue f0f8ff,azure f0ffff,snow fffafa,linen faf0e6,mistyrose ffe4e1'
  )
    .split(',')
    .map((x) => x.split(' ')),
)

function hexToRgb(h: string): string | null {
  let x = h.slice(1).toLowerCase()
  if (x.length === 3 || x.length === 4) x = [...x].map((c) => c + c).join('')
  if (x.length !== 6 && x.length !== 8) return null
  const n = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16))
  if (x.length === 8 && x.slice(6) !== 'ff') return `rgba(${n.join(', ')}, ${+(parseInt(x.slice(6), 16) / 255).toFixed(2)})`
  return `rgb(${n.join(', ')})`
}

/** Comparable form: lower case, single spaces, colours as rgb(), quotes and «0px» unified. */
export function normValue(v: string): string {
  return v
    .toLowerCase()
    .replace(/\s*!important\s*$/, '')
    .replace(/["']/g, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/#[0-9a-f]{3,8}\b/g, (h) => hexToRgb(h) ?? h)
    .replace(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?\s*\)/g, (_m, r, g, b, a) =>
      a === undefined || Number(a) === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Number(a)})`,
    )
    .replace(/\b[a-z]+\b/g, (w) => (w in COLORS ? hexToRgb('#' + COLORS[w])! : w))
    .replace(/(^|[\s(,])0(px|em|rem|%|pt)\b/g, '$10')
}

// ---------- checks ----------

type Outcome = Omit<Partial<CheckResult>, 'ok' | 'points' | 'max'> & { fraction: number }

function checkElement(p: Parsed, c: HtmlCheck): Outcome {
  let els = select(p.doc, c.selector ?? '*')
  if (c.text) els = els.filter((e) => norm(textOf(e)).includes(norm(c.text!)))
  for (const [name, re] of Object.entries(c.attr ?? {})) {
    const rx = new RegExp(re, 'iu')
    els = els.filter((e) => e.attribs[name.toLowerCase()] !== undefined && rx.test(e.attribs[name.toLowerCase()]))
  }
  const min = c.min ?? 1
  const n = els.length
  if (n < min) return { fraction: 0, reason: n ? 'too_few' : 'no_element', selector: c.selector, expected: String(min), got: String(n) }
  if (c.max !== undefined && n > c.max) return { fraction: 0, reason: 'too_many', selector: c.selector, expected: String(c.max), got: String(n) }
  return { fraction: 1 }
}

function checkStyle(st: Styler, c: HtmlCheck): Outcome {
  const els = select(st.doc, c.selector ?? '')
  if (!els.length) return { fraction: 0, reason: 'no_element', selector: c.selector }
  const want = (Array.isArray(c.value) ? c.value : c.value !== undefined ? [c.value] : []).map((v) => normValue(String(v)))
  const rx = c.match ? new RegExp(c.match, 'iu') : null
  let good = 0
  let fail: Outcome | undefined
  for (const e of els) {
    const raw = st.get(e, c.property ?? '')
    const got = raw === undefined ? undefined : normValue(raw)
    const ok = got !== undefined && (rx ? rx.test(got) : want.length ? want.includes(got) : true)
    if (ok) good++
    else
      fail ??= {
        fraction: 0,
        reason: got === undefined ? 'style_missing' : 'style_value',
        selector: c.selector,
        expected: rx ? c.match : (Array.isArray(c.value) ? c.value.join(' | ') : c.value),
        got: raw,
      }
  }
  return { ...fail, fraction: good / els.length }
}

function checkCode(answer: HtmlAnswer, c: HtmlCheck): Outcome {
  const html = answer.html.replace(/<!--[\s\S]*?-->/g, '')
  const css = (answer.css ?? '').replace(/\/\*[\s\S]*?\*\//g, '')
  const text = c.in === 'html' ? html : c.in === 'css' ? css : `${html}\n${css}`
  if ((c.must ?? []).some((re) => !new RegExp(re, 'iu').test(text))) return { fraction: 0, reason: 'must' }
  if ((c.forbid ?? []).some((re) => new RegExp(re, 'iu').test(text))) return { fraction: 0, reason: 'forbid' }
  return { fraction: 1 }
}

function checkValid(p: Parsed, c: HtmlCheck): Outcome {
  const problems = p.unclosed.map((u) => `<${u.tag}> (${u.line})`)
  if (c.structure !== false) {
    if (!/^\s*<!doctype\s+html\s*>/i.test(p.source)) problems.unshift('<!DOCTYPE html>')
    for (const tag of ['html', 'head', 'title', 'body'])
      if (!select(p.doc, tag).length || !new RegExp(`<${tag}[\\s>]`, 'i').test(p.source)) problems.push(`<${tag}>`)
  }
  return problems.length ? { fraction: 0, reason: p.unclosed.length && problems.length === p.unclosed.length ? 'unclosed' : 'structure', missing: problems } : { fraction: 1 }
}

/** Entry point used by the server checker (and the converter, on the reference solution). */
export function runChecks(answer: HtmlAnswer, checks: HtmlCheck[], _config: HtmlConfig = {}) {
  void _config
  const a: HtmlAnswer = { html: String(answer?.html ?? '').slice(0, 200_000), css: String(answer?.css ?? '').slice(0, 200_000) }
  const parsed = parseHtml(a.html)
  const styler = new Styler(parsed, a.css)
  const results: CheckResult[] = checks.map((c) => {
    const max = Number(c.points ?? 1)
    let r: Outcome
    try {
      r =
        c.type === 'element'
          ? checkElement(parsed, c)
          : c.type === 'style'
            ? checkStyle(styler, c)
            : c.type === 'code'
              ? checkCode(a, c)
              : c.type === 'valid'
                ? checkValid(parsed, c)
                : { fraction: 0, reason: 'unknown_check' }
    } catch {
      r = { fraction: 0, reason: 'checker_error' }
    }
    const { fraction, ...rest } = r
    const out: CheckResult = { ok: fraction >= 1, points: Math.round(fraction * max * 100) / 100, max, name: c.name ?? null, ...rest }
    if (out.ok) for (const k of ['reason', 'selector', 'expected', 'got', 'missing'] as const) delete out[k]
    if (c.hidden) {
      delete out.expected
      delete out.got
    }
    return out
  })
  return { results, points: results.reduce((s, r) => s + r.points, 0), max: results.reduce((s, r) => s + r.max, 0) }
}

/** Page shown in the preview frame: the student's HTML with the CSS tab applied (as if linked as style.css). */
export function previewDoc(answer: HtmlAnswer): string {
  const css = answer.css?.trim() ? `<style>\n${answer.css}\n</style>` : ''
  const html = answer.html
  if (!css) return html
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${css}</head>`) : css + html
}
