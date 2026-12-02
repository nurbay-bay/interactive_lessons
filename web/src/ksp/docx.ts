/** Render the abstract КСП (model.ts) to a .docx in the browser. Look follows the teacher's
 *  sample: A4 landscape, 1.27 cm margins, Times New Roman 12, shaded label cells. */
import {
  AlignmentType, Document, ExternalHyperlink, Packer, PageBreak, PageOrientation, Paragraph, ShadingType, Table,
  TableCell, TableLayoutType, TableRow, TextRun, WidthType,
} from 'docx'
import { marked, type Token, type Tokens } from 'marked'
import type { Block, KvRow } from './model'

const FONT = 'Times New Roman'
const MONO = 'Courier New'
const PAGE_W = 16838 - 2 * 720 // landscape A4 minus margins, in twips
const SHADE = { fill: 'E7EDF2', type: ShadingType.CLEAR, color: 'auto' }
const CELL_MARGINS = { top: 60, bottom: 60, left: 100, right: 100 }

type Fmt = { bold?: boolean; italics?: boolean; strike?: boolean; mono?: boolean }
type Inline = TextRun | ExternalHyperlink
type Child = Paragraph | Table

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

function run(text: string, f: Fmt): TextRun {
  return new TextRun({ text: decode(text), bold: f.bold, italics: f.italics, strike: f.strike, font: f.mono ? MONO : undefined })
}

function inline(tokens: Token[] | undefined, f: Fmt = {}): Inline[] {
  const out: Inline[] = []
  for (const tk of tokens ?? []) {
    switch (tk.type) {
      case 'strong': out.push(...inline((tk as Tokens.Strong).tokens, { ...f, bold: true })); break
      case 'em': out.push(...inline((tk as Tokens.Em).tokens, { ...f, italics: true })); break
      case 'del': out.push(...inline((tk as Tokens.Del).tokens, { ...f, strike: true })); break
      case 'codespan': out.push(run((tk as Tokens.Codespan).text, { ...f, mono: true })); break
      case 'br': out.push(new TextRun({ break: 1 })); break
      case 'link': {
        const l = tk as Tokens.Link
        out.push(new ExternalHyperlink({ link: l.href, children: [new TextRun({ text: decode(l.text), style: 'Hyperlink' })] }))
        break
      }
      case 'image': out.push(run(`[${(tk as Tokens.Image).text}]`, f)); break
      case 'text': {
        const t = tk as Tokens.Text
        if (t.tokens?.length) out.push(...inline(t.tokens, f))
        else out.push(run(t.text, f))
        break
      }
      default: out.push(run(('text' in tk ? String(tk.text) : tk.raw) ?? '', f))
    }
  }
  return out
}

const para = (children: Inline[], extra: Partial<ConstructorParameters<typeof Paragraph>[0] & object> = {}) =>
  new Paragraph({ children, spacing: { after: 40 }, ...extra })

function blocks(tokens: Token[], indent = 0): Child[] {
  const out: Child[] = []
  for (const tk of tokens) {
    switch (tk.type) {
      case 'space': break
      case 'paragraph': out.push(para(inline((tk as Tokens.Paragraph).tokens), indentOf(indent))); break
      case 'text': {
        const t = tk as Tokens.Text
        out.push(para(t.tokens ? inline(t.tokens) : [run(t.text, {})], indentOf(indent)))
        break
      }
      case 'heading': out.push(para(inline((tk as Tokens.Heading).tokens, { bold: true }), { spacing: { before: 80, after: 40 } })); break
      case 'list': {
        const l = tk as Tokens.List
        l.items.forEach((item, i) => {
          const marker = l.ordered ? `${Number(l.start || 1) + i}. ` : item.task ? (item.checked ? '☑ ' : '☐ ') : '• '
          const [first, ...rest] = item.tokens
          const firstRuns = first && (first.type === 'text' || first.type === 'paragraph')
            ? inline((first as Tokens.Text).tokens ?? [], {})
            : []
          out.push(para([new TextRun(marker), ...firstRuns], { indent: { left: 360 * (indent + 1), hanging: 280 } }))
          const tail = firstRuns.length ? rest : item.tokens
          out.push(...blocks(tail, indent + 1))
        })
        break
      }
      case 'table': {
        const t = tk as Tokens.Table
        const n = t.header.length
        const mk = (cells: Tokens.TableCell[], head: boolean) =>
          new TableRow({
            tableHeader: head,
            children: cells.map((c) => new TableCell({
              children: [para(inline(c.tokens, { bold: head }))],
              shading: head ? SHADE : undefined,
              margins: CELL_MARGINS,
            })),
          })
        out.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          columnWidths: Array(n).fill(Math.floor(PAGE_W / n)),
          rows: [mk(t.header, true), ...t.rows.map((r) => mk(r, false))],
        }))
        out.push(para([]))
        break
      }
      case 'code':
        for (const line of (tk as Tokens.Code).text.split('\n')) {
          out.push(para([new TextRun({ text: line || ' ', font: MONO, size: 20 })], { spacing: { after: 0 }, ...indentOf(indent) }))
        }
        break
      case 'blockquote': out.push(...blocks((tk as Tokens.Blockquote).tokens, indent + 1)); break
      case 'hr': out.push(para([new TextRun('—————')])); break
      default: if (tk.raw.trim()) out.push(para([run(tk.raw.trim(), {})], indentOf(indent)))
    }
  }
  return out
}

const indentOf = (level: number) => (level ? { indent: { left: 360 * level } } : {})

/** Markdown → docx paragraphs/tables. Single newlines become line breaks (teachers write that way). */
export function mdToDocx(md: string): Child[] {
  if (!md.trim()) return [para([])]
  return blocks(marked.lexer(md, { gfm: true, breaks: true }))
}

/** A table cell must end with a paragraph. */
function cellChildren(md: string): Child[] {
  const c = mdToDocx(md)
  if (c[c.length - 1] instanceof Table) c.push(para([]))
  return c
}

function cell(md: string, opts: { width: number; span?: number; shade?: boolean; bold?: boolean }): TableCell {
  return new TableCell({
    children: opts.bold ? [para([new TextRun({ text: md, bold: true })])] : cellChildren(md),
    columnSpan: opts.span,
    width: { size: opts.width, type: WidthType.DXA },
    shading: opts.shade ? SHADE : undefined,
    margins: CELL_MARGINS,
  })
}

const scale = (widths: number[]) => {
  const sum = widths.reduce((a, b) => a + b, 0)
  return widths.map((x) => Math.floor((x / sum) * PAGE_W))
}

function kvTable(rows: KvRow[]): Table {
  const cols = scale([3400, 6500, 5419]) // as in the sample
  return new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: cols,
    layout: TableLayoutType.FIXED,
    rows: rows.map((r) =>
      r.kind === 'kv'
        ? new TableRow({ children: [cell(r.label, { width: cols[0], shade: true, bold: true }), cell(r.md, { width: cols[1] + cols[2], span: 2 })] })
        : new TableRow({ children: r.cells.map((c, i) => cell(c, { width: cols[i], shade: i === 0, bold: i === 0 })) }),
    ),
  })
}

function gridTable(b: Extract<Block, { t: 'table' }>): Table {
  const cols = scale(b.widths)
  return new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: cols,
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({ tableHeader: true, children: b.head.map((h, i) => cell(h, { width: cols[i], shade: true, bold: true })) }),
      ...b.rows.map((r) => new TableRow({ cantSplit: false, children: r.map((c, i) => cell(c, { width: cols[i] })) })),
    ],
  })
}

export function kspDocument(doc: Block[]): Document {
  const children: Child[] = []
  for (const b of doc) {
    switch (b.t) {
      case 'title':
        children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: b.text, bold: true, size: 28 })] }))
        break
      case 'kv': children.push(kvTable(b.rows)); break
      case 'heading':
        children.push(new Paragraph({ spacing: { before: 200, after: 80 }, keepNext: true, children: [new TextRun({ text: b.text, bold: true })] }))
        break
      case 'md': children.push(...mdToDocx(b.md)); break
      case 'table': children.push(gridTable(b)); break
      case 'pagebreak': children.push(new Paragraph({ children: [new PageBreak()] })); break
    }
  }
  return new Document({
    creator: 'BilimAll',
    styles: { default: { document: { run: { font: FONT, size: 24 } } } },
    sections: [{
      properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 720, right: 720, bottom: 720, left: 720 } } },
      children,
    }],
  })
}

export async function kspBlob(doc: Block[]): Promise<Blob> {
  return Packer.toBlob(kspDocument(doc))
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
