/** Warm-up games as students get them from the server (server/app/games.py): questions without answers. */
import type { GameReveal } from '../lesson/control'
import type { Interactive, L10n } from '../lesson/types'

export type Keyed = { key: string; text: L10n }
export type CrossWord = { row: number; col: number; dir: 'across' | 'down'; len: number; n: number; clue: string }
export type CrossGrid = { rows: number; cols: number; words: CrossWord[] }
export type GQ = {
  type: 'single' | 'multi' | 'order' | 'match' | 'text' | 'crossword'
  text: L10n
  seconds: number
  image?: string
  emoji?: string
  hint?: L10n | null
  options?: L10n[]
  choose?: number
  items?: Keyed[]
  left?: L10n[]
  right?: Keyed[]
  grid?: { ru: CrossGrid; kz: CrossGrid }
}

export const gameQuestions = (item: Interactive): GQ[] => ((item.params as { questions?: GQ[] }).questions ?? [])

/** Colours and shapes of answer tiles (colour-blind friendly: the shape tells them apart too). */
export const TILES = [
  { shape: '▲', cls: 't0' },
  { shape: '◆', cls: 't1' },
  { shape: '●', cls: 't2' },
  { shape: '■', cls: 't3' },
  { shape: '★', cls: 't4' },
  { shape: '⬟', cls: 't5' },
]

/** Points like the server gives in a live game: half for being right, half for being quick. */
export function speedPoints(frac: number, elapsed: number, seconds: number): number {
  if (frac <= 0) return 0
  return Math.round(frac * (500 + 500 * Math.max(0, 1 - elapsed / Math.max(1, seconds))))
}

/** Cells of a crossword word, in reading order. */
export const wordCells = (w: CrossWord) =>
  Array.from({ length: w.len }, (_, k) => (w.dir === 'across' ? [w.row, w.col + k] : [w.row + k, w.col]) as [number, number])

export type Check = GameReveal & { frac: number; ok: boolean; pts: number }
