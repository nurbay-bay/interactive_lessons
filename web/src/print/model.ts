/**
 * Print / PDF of a lesson (stage M4): what goes on paper. Pure functions, no DOM (tested in model.test.ts).
 * The page itself is print/PrintView.tsx; the PDF is the browser's «Save as PDF».
 */
import type { L10n, Lang, Lesson, Task } from '../lesson/types'

export type PrintLang = Lang | 'both'
export const PARTS = ['worksheets', 'cards', 'paper', 'notes', 'homework', 'key'] as const
export type PartId = (typeof PARTS)[number]

/** Latin letters, as in ҰБТ tests (the same in RU and KZ classes). */
export const LETTERS = 'ABCDEFGHIJKLMNOP'

/** Cards: one per line, or several per line separated by « | ». */
export function cardItems(content: string): string[] {
  return content
    .split('\n')
    .flatMap((line) => line.split('|'))
    .map((s) => s.trim())
    .filter(Boolean)
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Same order every time for the same task (paper sheet and key agree); never the original order for n > 1. */
export function seededOrder(seed: string, n: number): number[] {
  let x = hash(seed) || 1
  const rnd = () => {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x / 2 ** 32
  }
  const order = [...Array(n).keys()]
  for (let attempt = 0; attempt < 5; attempt++) {
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    if (n < 2 || order.some((v, i) => v !== i)) break
  }
  if (n > 1 && order.every((v, i) => v === i)) order.push(order.shift()!)
  return order
}

/** A task as it is printed for students (no answers). */
export type PaperTask =
  | { kind: 'choice'; multi: boolean; options: L10n[] }
  | { kind: 'truefalse'; statements: L10n[] }
  | { kind: 'order'; items: L10n[] } // shuffled; the student numbers them
  | { kind: 'match'; left: L10n[]; right: L10n[] } // right shuffled, lettered
  | { kind: 'categorize'; groups: L10n[]; items: L10n[] } // items shuffled, numbered
  | { kind: 'blank' }
  | { kind: 'lines'; n: number }
  | { kind: 'fields'; fields: L10n[] }
  | { kind: 'computer' }

export function paperTask(t: Task): PaperTask {
  switch (t.type) {
    case 'single':
    case 'multi':
      return { kind: 'choice', multi: t.type === 'multi', options: (t.options ?? []).map((o) => o.text) }
    case 'truefalse':
      return { kind: 'truefalse', statements: (t.statements ?? []).map((s) => s.text) }
    case 'order': {
      const items = t.items ?? []
      return { kind: 'order', items: seededOrder(`${t.id}:order`, items.length).map((i) => items[i]) }
    }
    case 'match': {
      const pairs = t.pairs ?? []
      return { kind: 'match', left: pairs.map((p) => p.left), right: seededOrder(`${t.id}:match`, pairs.length).map((i) => pairs[i].right) }
    }
    case 'categorize': {
      const flat = (t.groups ?? []).flatMap((g) => g.items)
      return { kind: 'categorize', groups: (t.groups ?? []).map((g) => g.name), items: seededOrder(`${t.id}:cat`, flat.length).map((i) => flat[i]) }
    }
    case 'text':
    case 'number':
      return { kind: 'blank' }
    case 'checklist':
      return t.fields?.length ? { kind: 'fields', fields: t.fields } : { kind: 'lines', n: 6 }
    case 'open':
    case 'upload':
      return { kind: 'lines', n: 6 }
    default:
      return { kind: 'computer' } // tool / external: done on a computer
  }
}

type Tr = (v: L10n | undefined) => string

/** The answer key line of a task for the teacher, in the letters/numbers of the printed sheet. */
export function answerKey(t: Task, tx: Tr, words: { true: string; false: string }): string {
  switch (t.type) {
    case 'single':
    case 'multi':
      return (t.options ?? []).flatMap((o, i) => (o.correct ? [LETTERS[i]] : [])).join(', ')
    case 'truefalse':
      return (t.statements ?? []).map((s, i) => `${i + 1} — ${s.answer ? words.true : words.false}`).join('; ')
    case 'order': {
      // printed item k shows original item order[k]; the right sequence lists printed numbers
      const order = seededOrder(`${t.id}:order`, t.items?.length ?? 0)
      return order.map((_, orig) => order.indexOf(orig) + 1).join(' → ')
    }
    case 'match': {
      const order = seededOrder(`${t.id}:match`, t.pairs?.length ?? 0)
      return (t.pairs ?? []).map((_, i) => `${i + 1}–${LETTERS[order.indexOf(i)]}`).join(', ')
    }
    case 'categorize': {
      const flat = (t.groups ?? []).flatMap((g, gi) => g.items.map(() => gi))
      const order = seededOrder(`${t.id}:cat`, flat.length)
      return (t.groups ?? [])
        .map((g, gi) => `${tx(g.name)}: ${order.flatMap((orig, k) => (flat[orig] === gi ? [k + 1] : [])).join(', ')}`)
        .join('; ')
    }
    case 'text':
      return (t.answers ?? []).join(' / ')
    case 'number':
      return `${t.answer}${t.tolerance ? ` ± ${t.tolerance}` : ''}`
    default: {
      const items = t.checklist ?? t.rubric ?? []
      return items.map((r) => `${tx(r.text)}${r.expected ? ` (${tx(r.expected)})` : ''} — ${r.points}`).join('; ')
    }
  }
}

/** Tasks in lesson order (stage by stage, then ★ tasks, then homework tasks), each once. */
export function tasksInOrder(L: Lesson): { stage: number | null; task: Task }[] {
  const seen = new Set<string>()
  const out: { stage: number | null; task: Task }[] = []
  const add = (id: string, stage: number | null) => {
    const task = L.tasks[id]
    if (!task || seen.has(id)) return
    seen.add(id)
    out.push({ stage, task })
  }
  L.stages.forEach((s, i) => s.items.forEach((id) => add(id, i)))
  for (const id of L.differentiation?.star ?? []) add(id, null)
  for (const id of L.homework?.tasks ?? []) add(id, null)
  return out
}

/** Which parts a lesson can print at all (no empty sheets). */
export function availableParts(L: Lesson): PartId[] {
  return PARTS.filter((p) => {
    switch (p) {
      case 'worksheets':
        return L.printables.some((x) => x.kind === 'worksheet')
      case 'cards':
        return L.printables.some((x) => x.kind === 'cards')
      case 'paper':
      case 'key':
        return Object.keys(L.tasks).length > 0 || (p === 'key' && L.printables.some((x) => x.kind === 'key'))
      case 'notes':
        return L.stages.some((s) => s.notes)
      case 'homework':
        return !!L.homework
    }
  })
}

export const langsOf = (l: PrintLang): Lang[] => (l === 'both' ? ['ru', 'kz'] : [l])
