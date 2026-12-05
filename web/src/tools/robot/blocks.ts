/**
 * Descriptions of the robot blocks (RU/KZ) and the two-way conversion between the editor's saved
 * state (Blockly JSON) and the program tree. No Blockly import here, so it is tested in Node.
 */
import { COLORS, type Expr, type Node } from './program.ts'

export type Lang = 'ru' | 'kz'
type Text = [ru: string, kz: string]
type Option = [value: string, text: Text]
export type Arg =
  | { name: string; kind: 'list'; options: Option[] }
  | { name: string; kind: 'value'; def: number | string }
  | { name: string; kind: 'bool' }
  | { name: string; kind: 'body' }
  | { name: string; kind: 'text'; def: string }

export type BlockSpec = {
  type: string
  category: Category
  /** %1, %2 … are the args in order; a `body` arg goes on its own row after its label */
  label: Text
  shape: 'statement' | 'last' | 'number' | 'boolean' | 'color'
  args: Arg[]
  /** statement or expression operator; `opArg` takes it from a dropdown instead */
  op?: string
  opArg?: string
  /** second row (the "else" branch) */
  extra?: Text
}

export type Category = 'move' | 'motor' | 'sensors' | 'control' | 'look' | 'math'
export const CATEGORIES: { id: Category; name: Text; colour: number }[] = [
  { id: 'move', name: ['Движение', 'Қозғалыс'], colour: 210 },
  { id: 'motor', name: ['Мотор', 'Мотор'], colour: 260 },
  { id: 'sensors', name: ['Датчики', 'Датчиктер'], colour: 180 },
  { id: 'control', name: ['Управление', 'Басқару'], colour: 40 },
  { id: 'look', name: ['Экран и звук', 'Экран мен дыбыс'], colour: 290 },
  { id: 'math', name: ['Числа и переменные', 'Сандар мен айнымалылар'], colour: 120 },
]

const COLOR_NAMES: Record<string, Text> = {
  white: ['белый', 'ақ'],
  black: ['чёрный', 'қара'],
  red: ['красный', 'қызыл'],
  green: ['зелёный', 'жасыл'],
  blue: ['синий', 'көк'],
  yellow: ['жёлтый', 'сары'],
}
export const colorName = (c: string, lang: Lang) => COLOR_NAMES[c]?.[lang === 'kz' ? 1 : 0] ?? c

const same = (v: string): Option => [v, [v, v]]
const colors: Option[] = COLORS.map((c) => [c, COLOR_NAMES[c]])
const port = (def: string): Arg => ({ name: 'port', kind: 'list', options: [def, ...['A', 'B', 'C', 'D', 'E', 'F'].filter((p) => p !== def)].map(same) })
const dir: Arg = { name: 'dir', kind: 'list', options: [['forward', ['вперёд', 'алға']], ['backward', ['назад', 'артқа']]] }
const side: Arg = { name: 'dir', kind: 'list', options: [['right', ['направо', 'оңға']], ['left', ['налево', 'солға']]] }
const turning: Arg = { name: 'dir', kind: 'list', options: [['cw', ['по часовой', 'сағат тілімен']], ['ccw', ['против часовой', 'сағат тіліне қарсы']]] }
const units = (list: string[]): Arg => {
  const names: Record<string, Text> = { cm: ['см', 'см'], rot: ['оборотов', 'айналым'], deg: ['градусов', 'градус'], s: ['секунд', 'секунд'] }
  return { name: 'unit', kind: 'list', options: list.map((u) => [u, names[u]]) }
}
const value = (name: string, def: number | string): Arg => ({ name, kind: 'value', def })
const bool = (name: string): Arg => ({ name, kind: 'bool' })
const body = (name: string): Arg => ({ name, kind: 'body' })

export const BLOCKS: BlockSpec[] = [
  { type: 'rb_move', category: 'move', op: 'move', shape: 'statement', label: ['ехать %1 на %2 %3', '%1 %2 %3 жүру'], args: [dir, value('value', 20), units(['cm', 'rot', 'deg', 's'])] },
  { type: 'rb_turn', category: 'move', op: 'turn', shape: 'statement', label: ['повернуть %1 на %2 градусов', '%1 %2 градусқа бұрылу'], args: [side, value('value', 90)] },
  { type: 'rb_start', category: 'move', op: 'start', shape: 'statement', label: ['начать движение %1', '%1 қозғала бастау'], args: [dir] },
  { type: 'rb_steer', category: 'move', op: 'steer', shape: 'statement', label: ['ехать с поворотом %1', '%1 бұрылыспен жүру'], args: [value('value', 30)] },
  { type: 'rb_tank', category: 'move', op: 'tank', shape: 'statement', label: ['моторы: левый %1 правый %2', 'моторлар: сол %1 оң %2'], args: [value('left', 30), value('right', 30)] },
  { type: 'rb_stop', category: 'move', op: 'stop', shape: 'statement', label: ['остановиться', 'тоқтау'], args: [] },
  { type: 'rb_speed', category: 'move', op: 'speed', shape: 'statement', label: ['скорость %1 %', 'жылдамдық %1 %'], args: [value('value', 50)] },

  {
    type: 'rb_motor', category: 'motor', op: 'motor', shape: 'statement', label: ['мотор %1 крутить %2 на %3 %4', '%1 моторын %2 %3 %4 айналдыру'],
    args: [port('F'), turning, value('value', 1), units(['rot', 'deg', 's'])],
  },
  { type: 'rb_motor_start', category: 'motor', op: 'motor_start', shape: 'statement', label: ['включить мотор %1 %2', '%1 моторын %2 қосу'], args: [port('F'), turning] },
  { type: 'rb_motor_stop', category: 'motor', op: 'motor_stop', shape: 'statement', label: ['выключить мотор %1', '%1 моторын өшіру'], args: [port('F')] },

  { type: 'rb_distance', category: 'sensors', op: 'distance', shape: 'number', label: ['расстояние %1 (см)', 'қашықтық %1 (см)'], args: [port('D')] },
  { type: 'rb_is_color', category: 'sensors', op: 'is_color', shape: 'boolean', label: ['датчик %1 видит %2', '%1 датчигі %2 түсін көріп тұр'], args: [port('C'), { name: 'color', kind: 'list', options: colors }] },
  { type: 'rb_color', category: 'sensors', op: 'color', shape: 'color', label: ['цвет %1', '%1 түсі'], args: [port('C')] },
  { type: 'rb_color_name', category: 'sensors', shape: 'color', label: ['%1', '%1'], args: [{ name: 'name', kind: 'list', options: colors }] },
  { type: 'rb_reflection', category: 'sensors', op: 'reflection', shape: 'number', label: ['яркость пола %1', 'еден жарықтығы %1'], args: [port('C')] },
  { type: 'rb_pressed', category: 'sensors', op: 'pressed', shape: 'boolean', label: ['кнопка касания %1 нажата', '%1 жанасу батырмасы басылды'], args: [port('E')] },

  { type: 'rb_wait', category: 'control', op: 'wait', shape: 'statement', label: ['ждать %1 секунд', '%1 секунд күту'], args: [value('value', 1)] },
  { type: 'rb_wait_until', category: 'control', op: 'wait_until', shape: 'statement', label: ['ждать, пока не %1', '%1 болғанша күту'], args: [bool('cond')] },
  { type: 'rb_repeat', category: 'control', op: 'repeat', shape: 'statement', label: ['повторить %1 раз %2', '%1 рет қайталау %2'], args: [value('times', 4), body('do')] },
  { type: 'rb_forever', category: 'control', op: 'forever', shape: 'last', label: ['повторять всегда %1', 'әрқашан қайталау %1'], args: [body('do')] },
  { type: 'rb_until', category: 'control', op: 'until', shape: 'statement', label: ['повторять, пока не %1 %2', '%1 болғанша қайталау %2'], args: [bool('cond'), body('do')] },
  { type: 'rb_if', category: 'control', op: 'if', shape: 'statement', label: ['если %1 то %2', 'егер %1 болса %2'], args: [bool('cond'), body('then')] },
  { type: 'rb_if_else', category: 'control', op: 'if', shape: 'statement', label: ['если %1 то %2', 'егер %1 болса %2'], args: [bool('cond'), body('then'), body('else')], extra: ['иначе', 'әйтпесе'] },
  { type: 'rb_stop_program', category: 'control', op: 'stop_program', shape: 'last', label: ['закончить программу', 'программаны аяқтау'], args: [] },

  { type: 'rb_say', category: 'look', op: 'say', shape: 'statement', label: ['показать на экране %1', 'экранға %1 шығару'], args: [value('value', 'Привет')] },
  { type: 'rb_light', category: 'look', op: 'light', shape: 'statement', label: ['лампочка %1', 'шам %1'], args: [{ name: 'color', kind: 'list', options: colors }] },
  { type: 'rb_beep', category: 'look', op: 'beep', shape: 'statement', label: ['звуковой сигнал', 'дыбыс сигналы'], args: [] },

  { type: 'rb_compare', category: 'math', opArg: 'op', shape: 'boolean', label: ['%1 %2 %3', '%1 %2 %3'], args: [value('a', 0), { name: 'op', kind: 'list', options: [['lt', ['<', '<']], ['gt', ['>', '>']], ['eq', ['=', '=']]] }, value('b', 20)] },
  { type: 'rb_logic', category: 'math', opArg: 'op', shape: 'boolean', label: ['%1 %2 %3', '%1 %2 %3'], args: [bool('a'), { name: 'op', kind: 'list', options: [['and', ['и', 'және']], ['or', ['или', 'немесе']]] }, bool('b')] },
  { type: 'rb_not', category: 'math', op: 'not', shape: 'boolean', label: ['не %1', '%1 емес'], args: [bool('a')] },
  { type: 'rb_math', category: 'math', opArg: 'op', shape: 'number', label: ['%1 %2 %3', '%1 %2 %3'], args: [value('a', 1), { name: 'op', kind: 'list', options: [['add', ['+', '+']], ['sub', ['−', '−']], ['mul', ['×', '×']], ['div', ['÷', '÷']], ['mod', ['остаток', 'қалдық']]] }, value('b', 1)] },
  { type: 'rb_random', category: 'math', op: 'random', shape: 'number', label: ['случайное от %1 до %2', '%1 мен %2 арасынан кездейсоқ сан'], args: [value('a', 1), value('b', 10)] },
  { type: 'rb_set', category: 'math', op: 'set', shape: 'statement', label: ['задать %1 = %2', '%1 = %2 деп беру'], args: [{ name: 'name', kind: 'text', def: 'n' }, value('value', 0)] },
  { type: 'rb_change', category: 'math', op: 'change', shape: 'statement', label: ['изменить %1 на %2', '%1 мәнін %2 санына өзгерту'], args: [{ name: 'name', kind: 'text', def: 'n' }, value('value', 1)] },
  { type: 'rb_var', category: 'math', op: 'var', shape: 'number', label: ['переменная %1', '%1 айнымалысы'], args: [{ name: 'name', kind: 'text', def: 'n' }] },
  { type: 'rb_timer', category: 'math', op: 'timer', shape: 'number', label: ['таймер (секунды)', 'таймер (секунд)'], args: [] },
  { type: 'rb_heading', category: 'math', op: 'heading', shape: 'number', label: ['угол поворота', 'бұрылу бұрышы'], args: [] },
]

export const HAT = 'rb_hat'
export const NUMBER = 'rb_number'
export const TEXT = 'rb_text'
const SPEC = new Map(BLOCKS.map((b) => [b.type, b]))

// --- editor state ⇄ program ---------------------------------------------------------------------

export type BlockState = {
  type: string
  id?: string
  x?: number
  y?: number
  deletable?: boolean
  fields?: Record<string, unknown>
  inputs?: Record<string, { block?: BlockState; shadow?: BlockState }>
  next?: { block?: BlockState }
}
export type WorkspaceState = { blocks?: { languageVersion?: number; blocks?: BlockState[] } }

const inputOf = (b: BlockState, name: string) => b.inputs?.[name]?.block ?? b.inputs?.[name]?.shadow

function expression(b: BlockState | undefined, fallback: Expr): Expr {
  if (!b) return fallback
  if (b.type === NUMBER) return Number(b.fields?.NUM ?? 0)
  if (b.type === TEXT) return String(b.fields?.TEXT ?? '')
  if (b.type === 'rb_color_name') return String(b.fields?.name ?? 'white')
  const spec = SPEC.get(b.type)
  if (!spec) return fallback
  return toNode(b, spec)
}

function toNode(b: BlockState, spec: BlockSpec): Node {
  const node: Node = { op: spec.op ?? String(b.fields?.[spec.opArg!]) }
  for (const a of spec.args) {
    if (a.name === spec.opArg) continue
    if (a.kind === 'list' || a.kind === 'text') node[a.name] = String(b.fields?.[a.name] ?? (a.kind === 'text' ? a.def : a.options[0][0]))
    else if (a.kind === 'body') node[a.name] = chain(inputOf(b, a.name))
    else node[a.name] = expression(inputOf(b, a.name), a.kind === 'bool' ? false : 0)
  }
  return node
}

function chain(first: BlockState | undefined): Node[] {
  const out: Node[] = []
  for (let b = first; b; b = b.next?.block) {
    const spec = SPEC.get(b.type)
    if (spec) out.push(toNode(b, spec))
  }
  return out
}

/** The program is what hangs under the "when started" block; loose blocks are not run. */
export function programFromState(state: WorkspaceState | undefined): Node[] {
  const hat = state?.blocks?.blocks?.find((b) => b.type === HAT)
  return chain(hat?.next?.block)
}

const specFor = (n: Node): BlockSpec | undefined => {
  if (n.op === 'if') return SPEC.get((n.else as Node[] | undefined)?.length ? 'rb_if_else' : 'rb_if')
  return BLOCKS.find((s) => s.op === n.op || s.args.some((a) => a.name === s.opArg && a.kind === 'list' && a.options.some((o) => o[0] === n.op)))
}

export const shadowFor = (def: number | string): BlockState =>
  typeof def === 'number' ? { type: NUMBER, fields: { NUM: def } } : { type: TEXT, fields: { TEXT: def } }

function exprState(e: Expr, def: number | string): { block?: BlockState; shadow?: BlockState } {
  if (typeof e === 'number') return { shadow: shadowFor(e) }
  if (typeof e === 'string')
    return COLORS.includes(e as never) ? { shadow: shadowFor(def), block: { type: 'rb_color_name', fields: { name: e } } } : { shadow: shadowFor(e) }
  if (typeof e === 'boolean') return { shadow: shadowFor(def) }
  const block = nodeState(e)
  return block ? { shadow: shadowFor(def), block } : { shadow: shadowFor(def) }
}

function nodeState(n: Node): BlockState | undefined {
  const spec = specFor(n)
  if (!spec) return undefined
  const b: BlockState = { type: spec.type, fields: {}, inputs: {} }
  for (const a of spec.args) {
    const v = a.name === spec.opArg ? n.op : n[a.name]
    if (a.kind === 'list' || a.kind === 'text') {
      if (v !== undefined) b.fields![a.name] = v
    } else if (a.kind === 'body') {
      const first = chainState(v as Node[] | undefined)
      if (first) b.inputs![a.name] = { block: first }
    } else if (a.kind === 'bool') {
      const inner = v && typeof v === 'object' ? nodeState(v as Node) : undefined
      if (inner) b.inputs![a.name] = { block: inner }
    } else b.inputs![a.name] = exprState((v ?? a.def) as Expr, a.def)
  }
  return b
}

function chainState(list: Node[] | undefined): BlockState | undefined {
  let first: BlockState | undefined
  for (let i = (list?.length ?? 0) - 1; i >= 0; i--) {
    const b = nodeState(list![i])
    if (!b) continue
    if (first) b.next = { block: first }
    first = b
  }
  return first
}

export function stateFromProgram(program: Node[]): WorkspaceState {
  const first = chainState(program)
  return {
    blocks: { languageVersion: 0, blocks: [{ type: HAT, x: 20, y: 20, deletable: false, ...(first ? { next: { block: first } } : {}) }] },
  }
}
