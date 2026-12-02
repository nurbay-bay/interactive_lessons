/** Lesson JSON produced by the converter (spec: docs/lesson-format.md). */

export type Lang = 'ru' | 'kz'
export type L10n = { ru: string; kz: string; en?: string }

export type Objective = { code: string; text: L10n }

export type Badge = { id: string; icon: string; kind: 'mastery' | 'persistence' | 'help' | 'fun'; name: L10n; for?: L10n }

export type LessonMeta = {
  grade: number
  quarter: number
  number: number
  duration: number
  section: L10n
  topic: L10n
  objectives: Objective[]
  review_objectives: Objective[]
  goals: { all?: L10n; most?: L10n; some?: L10n }
  criteria?: L10n
  language_goals?: L10n
  values?: L10n
  cross_links?: L10n
  prior_knowledge?: L10n
  safety?: L10n
  assessment: 'fo' | 'sor' | 'soch'
  scale: 'round'
  tools: string[]
  badges: Badge[]
}

export type Descriptor = { id: string; objective: string; text: L10n; points: number; recommendation?: L10n }

export type Phase = 'start' | 'middle' | 'end'
export type Stage = {
  id: string
  phase: Phase
  title: L10n
  minutes: number
  teacher?: L10n
  students?: L10n
  assessment?: L10n
  resources?: L10n
  content?: L10n
  notes?: L10n
  offline: boolean
  items: string[]
}

export const TASK_TYPES = [
  'single', 'multi', 'truefalse', 'order', 'match', 'categorize', 'text', 'number',
  'open', 'upload', 'checklist', 'external', 'tool',
] as const
export type TaskType = (typeof TASK_TYPES)[number]
export const AUTO_TYPES: TaskType[] = ['single', 'multi', 'truefalse', 'order', 'match', 'categorize', 'text', 'number']

export type Option = { text: L10n; correct: boolean }
export type RubricItem = { text: L10n; points: number; expected?: L10n; descriptor?: string }

export type Task = {
  id: string
  type: TaskType
  level: 'A' | 'B' | 'C' | 'star'
  graded: boolean
  check: 'auto' | 'strict' | 'teacher'
  descriptor?: string
  points: number
  minutes?: number
  question: L10n
  hints: L10n[]
  explain?: L10n
  // type-specific
  options?: Option[]
  statements?: { text: L10n; answer: boolean }[]
  items?: L10n[] // order
  pairs?: { left: L10n; right: L10n }[]
  groups?: { name: L10n; items: L10n[] }[]
  answers?: string[]
  answer?: number
  tolerance?: number
  rubric?: RubricItem[]
  checklist?: RubricItem[]
  fields?: L10n[]
  accept?: string[]
  url?: string
  evidence?: string
  tool?: string
  config?: { starter?: string; attempts?: number; [k: string]: unknown }
  checks?: unknown // python: PyCheck[] (see tools/python); excel: ExcelCheck[] (tools/excel/check.ts)
  solution?: unknown // excel: reference cells + charts (teacher only, never sent to students)
}

export type Interactive = { id: string; template: string; title: L10n; minutes?: number; badge?: string; params: Record<string, unknown> }
export type GlossaryTerm = { term: L10n; def: L10n; image?: string }
export type Homework = { title: L10n; text: L10n; tasks: string[]; upload: boolean; rubric: RubricItem[]; journal: boolean }
export type Printable = { id: string; kind: 'worksheet' | 'cards' | 'key'; title: L10n; content: L10n }

export type Lesson = {
  format: 1
  meta: LessonMeta
  descriptors: Descriptor[]
  stages: Stage[]
  tasks: Record<string, Task>
  interactives: Record<string, Interactive>
  glossary: GlossaryTerm[]
  differentiation?: { support?: L10n; star: string[] }
  homework?: Homework
  printables: Printable[]
}

export type Issue = { level: 'error' | 'warning'; block: string; line?: number; message: string }
export type ConvertResult = { lesson: Lesson | null; issues: Issue[] }
