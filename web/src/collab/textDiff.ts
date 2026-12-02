/** Helpers for the shared text editor (SharedText.tsx): a <textarea> only says «the value is now X»,
 * the CRDT needs «at p, delete d, insert s». */
export type Edit = { pos: number; del: number; ins: string }
export type DeltaOp = { retain?: number; insert?: string | object; delete?: number }

/** The smallest single replacement that turns `a` into `b` (null when equal). */
export function diffText(a: string, b: string): Edit | null {
  if (a === b) return null
  let p = 0
  const max = Math.min(a.length, b.length)
  while (p < max && a[p] === b[p]) p++
  let s = 0
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  // never cut a surrogate pair (emoji) in half
  const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
  if (p > 0 && p < a.length && isHigh(a.charCodeAt(p - 1))) p--
  if (s > 0 && isHigh(a.charCodeAt(a.length - s - 1)) && a.length - s - 1 >= p) s--
  return { pos: p, del: a.length - p - s, ins: b.slice(p, b.length - s) }
}

/** Where a caret at `index` ends up after a Yjs text delta (someone else's typing). An insert exactly at the caret stays after it. */
export function mapIndex(index: number, delta: DeltaOp[]): number {
  let cursor = 0
  let shift = 0
  for (const op of delta) {
    if (op.retain) cursor += op.retain
    else if (typeof op.insert === 'string') {
      if (cursor < index) shift += op.insert.length
    } else if (op.delete) {
      if (index > cursor) shift -= Math.min(op.delete, index - cursor)
      cursor += op.delete
    }
  }
  return index + shift
}
