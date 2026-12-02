import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Packer } from 'docx'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { convertLesson } from '../lesson/convert'
import type { Lesson } from '../lesson/types'
import { kspDocument } from './docx'
import { buildKsp, kspFileName, type Block } from './model'
import { defaultProfile, normalizeProfile, type KspProfile } from './profile'

const load = (name: string): Lesson => {
  const src = readFileSync(resolve(__dirname, '../../../docs/examples', name), 'utf8').replace(/\r\n/g, '\n')
  const res = convertLesson(src)
  if (!res.lesson) throw new Error(JSON.stringify(res.issues))
  return res.lesson
}
const history = load('5-q1-history-of-computing.lesson.md')
const recursion = load('10-q2-recursion-python.lesson.md')

const labels = (doc: Block[]) => doc.flatMap((b) => (b.t === 'kv' ? b.rows.map((r) => (r.kind === 'kv' ? r.label : r.cells[0])) : []))
const headings = (doc: Block[]) => doc.flatMap((b) => (b.t === 'heading' ? [b.text] : []))

async function docXml(doc: Block[]) {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(kspDocument(doc)))
  return zip.file('word/document.xml')!.async('string')
}

describe('КСП model', () => {
  it('default profile follows the sample: no «Критерии», «Языковые цели»', () => {
    const doc = buildKsp(history, defaultProfile(), 'kz', { teacherName: 'Нурмолдин Н.Б.', className: '5Б' })
    const l = labels(doc)
    expect(l[0]).toBe('Бөлім')
    expect(l).toContain('Педагогтің аты-жөні')
    expect(l).toContain('Сынып: 5Б')
    expect(l).not.toContain('Бағалау критерийлері')
    expect(l).not.toContain('Тілдік мақсаттар')
    expect(headings(doc)).toContain('Сабақтың барысы')
  })

  it('switch, rename and reorder sections', () => {
    const p = defaultProfile()
    p.header = p.header.map((s) =>
      s.id === 'criteria' ? { ...s, on: true, title: { ru: 'Критерии успеха' } } : s.id === 'date' ? { ...s, on: false } : s,
    )
    const topic = p.header.findIndex((s) => s.id === 'topic')
    p.header.unshift(p.header.splice(topic, 1)[0])
    p.header.push({ id: 'custom_1', on: true, title: { ru: 'Тип урока' }, text: { ru: 'Комбинированный' } })
    const doc = buildKsp(history, p, 'ru')
    const l = labels(doc)
    expect(l[0]).toBe('Тема урока')
    expect(l).toContain('Критерии успеха')
    expect(l).not.toContain('Дата')
    expect(l[l.length - 1]).toBe('Тип урока')
    // criteria missing in the lesson file → descriptors are used
    const kv = doc.find((b) => b.t === 'kv')!
    const crit = kv.t === 'kv' ? kv.rows.find((r) => r.kind === 'kv' && r.label === 'Критерии успеха') : null
    expect(crit && crit.kind === 'kv' && crit.md.length).toBeGreaterThan(10)
  })

  it('flow: one row per phase by default, one per stage on request', () => {
    const rowsOf = (p: KspProfile) => {
      const doc = buildKsp(history, p, 'ru')
      const i = doc.findIndex((b) => b.t === 'heading' && b.text === 'Ход урока')
      const t = doc[i + 1]
      return t.t === 'table' ? t.rows : []
    }
    expect(rowsOf(defaultProfile()).length).toBe(3)
    expect(rowsOf({ ...defaultProfile(), flow: 'stage' }).length).toBe(history.stages.length)
  })

  it('«both» makes RU then KZ copy', () => {
    const doc = buildKsp(recursion, defaultProfile(), 'both')
    const titles = doc.filter((b) => b.t === 'title')
    expect(titles.map((b) => (b.t === 'title' ? b.text : ''))).toEqual(['Краткосрочный (поурочный) план', 'Қысқа мерзімді (сабақ) жоспар'])
  })

  it('answer key and scale come from the lesson', () => {
    const doc = buildKsp(recursion, defaultProfile(), 'ru')
    const key = doc.find((b) => b.t === 'table' && b.head[1] === 'Ответ')
    expect(key && key.t === 'table' && key.rows[0][1]).toContain('RecursionError')
    const scale = doc.find((b) => b.t === 'table' && b.rows[0]?.[0] === 'Оценка')
    expect(scale && scale.t === 'table' && scale.rows[0].at(-1)).toBe('10')
  })

  it('stored profile gets new sections switched off', () => {
    const p = normalizeProfile({ id: 'x', name: 'Old', header: [{ id: 'topic', on: true }, { id: 'bogus', on: true }], body: [] })
    expect(p.header[0]).toEqual({ id: 'topic', on: true })
    expect(p.header.find((s) => s.id === 'bogus')).toBeUndefined()
    expect(p.header.find((s) => s.id === 'section')?.on).toBe(false)
    expect(p.body.map((s) => s.id)).toContain('flow')
  })

  it('file name', () => {
    expect(kspFileName(history, 'kz')).toMatch(/^КСП_5кл_.+_kz\.docx$/)
  })
})

describe('Word file', () => {
  it('is landscape A4, Times New Roman, has content and markdown formatting', async () => {
    const xml = await docXml(buildKsp(history, defaultProfile(), 'kz', { teacherName: 'Нурмолдин Н.Б.' }))
    expect(xml).toMatch(/<w:pgSz[^>]*w:w="16838"[^>]*w:h="11906"/)
    expect(xml).toMatch(/w:orient="landscape"/)
    expect(xml).toContain('Нурмолдин Н.Б.')
    expect(xml).toContain('Сабақтың барысы')
    expect(xml).toContain('<w:b/>')
    expect(xml).not.toContain('**')
  })

  it('both languages for the python lesson', async () => {
    const xml = await docXml(buildKsp(recursion, defaultProfile(), 'both'))
    expect(xml).toContain('Рекурсия на практике')
    expect(xml).toContain('Рекурсия практикада')
    expect(xml).toContain('w:type="page"')
  })
})
