/** Blockly workspace with the robot blocks. The parent keeps the saved state; a new `key` reloads it. */
import * as Blockly from 'blockly/core'
import * as en from 'blockly/msg/en'
import * as ru from 'blockly/msg/ru'
import { useEffect, useRef } from 'react'
import { BLOCKS, CATEGORIES, HAT, NUMBER, shadowFor, TEXT, type Arg, type BlockSpec, type Lang, type WorkspaceState } from './blocks'

/** menu entries of the editor itself (Blockly has no Kazakh translation) */
const KZ_MENU = {
  DUPLICATE_BLOCK: 'Көшірме жасау',
  DELETE_BLOCK: 'Блокты өшіру',
  DELETE_X_BLOCKS: '%1 блокты өшіру',
  DELETE_ALL_BLOCKS: 'Барлық %1 блокты өшіру?',
  UNDO: 'Болдырмау',
  REDO: 'Қайтару',
  CLEAN_UP: 'Блоктарды реттеу',
  COLLAPSE_BLOCK: 'Блокты жию',
  EXPAND_BLOCK: 'Блокты жаю',
  DISABLE_BLOCK: 'Блокты өшіріп қою',
  ENABLE_BLOCK: 'Блокты қосу',
  ADD_COMMENT: 'Түсініктеме қосу',
}

function define(lang: Lang) {
  const i = lang === 'kz' ? 1 : 0
  Blockly.setLocale(en as unknown as Record<string, string>)
  Blockly.setLocale(ru as unknown as Record<string, string>)
  if (lang === 'kz') Blockly.setLocale(KZ_MENU)
  const colourOf = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.colour]))

  const arg = (a: Arg) => {
    if (a.kind === 'list') return { type: 'field_dropdown', name: a.name, options: a.options.map(([v, t]) => [t[i], v]) }
    if (a.kind === 'text') return { type: 'field_input', name: a.name, text: a.def }
    if (a.kind === 'bool') return { type: 'input_value', name: a.name, check: 'Boolean' }
    if (a.kind === 'body') return { type: 'input_statement', name: a.name }
    return { type: 'input_value', name: a.name }
  }
  const json = (s: BlockSpec) => {
    // rows: text with its inline args, then each body on a row of its own
    const out: Record<string, unknown> = { type: s.type, colour: colourOf[s.category], inputsInline: true }
    const inline = s.args.filter((a) => a.kind !== 'body')
    const bodies = s.args.filter((a) => a.kind === 'body')
    let text = s.label[i]
    bodies.forEach((_, k) => (text = text.replace(`%${inline.length + k + 1}`, '').trim()))
    out.message0 = text
    out.args0 = inline.map(arg)
    let row = 1
    bodies.forEach((b, k) => {
      if (k === 1 && s.extra) {
        out[`message${row}`] = s.extra[i]
        out[`args${row}`] = []
        row++
      }
      out[`message${row}`] = '%1'
      out[`args${row}`] = [arg(b)]
      row++
    })
    if (s.shape === 'statement') Object.assign(out, { previousStatement: null, nextStatement: null })
    else if (s.shape === 'last') out.previousStatement = null
    else out.output = s.shape === 'number' ? 'Number' : s.shape === 'boolean' ? 'Boolean' : 'String'
    return out
  }

  const all = [
    ...BLOCKS.map(json),
    { type: HAT, message0: lang === 'kz' ? '▶ программа басталғанда' : '▶ когда программа запущена', nextStatement: null, colour: 50, hat: 'cap' },
    { type: NUMBER, message0: '%1', args0: [{ type: 'field_number', name: 'NUM', value: 0 }], output: 'Number', colour: 120 },
    { type: TEXT, message0: '%1', args0: [{ type: 'field_input', name: 'TEXT', text: '' }], output: 'String', colour: 290 },
  ]
  for (const def of all) {
    Blockly.Blocks[def.type as string] = {
      init(this: Blockly.Block) {
        this.jsonInit(def)
      },
    }
  }
}

function toolbox(lang: Lang) {
  const i = lang === 'kz' ? 1 : 0
  return {
    kind: 'categoryToolbox',
    contents: CATEGORIES.map((c) => ({
      kind: 'category',
      name: c.name[i],
      colour: String(c.colour),
      contents: BLOCKS.filter((b) => b.category === c.id).map((b) => ({
        kind: 'block',
        type: b.type,
        inputs: Object.fromEntries(b.args.flatMap((a) => (a.kind === 'value' ? [[a.name, { shadow: shadowFor(a.def) }]] : []))),
      })),
    })),
  }
}

export function BlockEditor(props: { initial: WorkspaceState; lang: Lang; readOnly?: boolean; onChange: (state: WorkspaceState) => void }) {
  const { initial, lang, readOnly } = props
  const host = useRef<HTMLDivElement>(null)
  const latest = useRef(initial)
  const onChange = useRef(props.onChange)
  useEffect(() => {
    onChange.current = props.onChange
  })

  useEffect(() => {
    define(lang)
    const ws = Blockly.inject(host.current!, {
      toolbox: readOnly ? undefined : toolbox(lang),
      readOnly,
      renderer: 'zelos',
      media: `${import.meta.env.BASE_URL}blockly/`, // served by the site: works without internet
      sounds: false,
      trashcan: true,
      zoom: { controls: true, startScale: 0.9, minScale: 0.4, maxScale: 1.4 },
      move: { scrollbars: true, drag: true, wheel: true },
    })
    try {
      Blockly.serialization.workspaces.load(latest.current as Record<string, unknown>, ws)
    } catch (e) {
      console.warn('robot program could not be restored', e)
    }
    const listener = (e: Blockly.Events.Abstract) => {
      if (e.isUiEvent || ws.isDragging()) return
      latest.current = Blockly.serialization.workspaces.save(ws) as WorkspaceState
      onChange.current(latest.current)
    }
    ws.addChangeListener(listener)
    const watcher = new ResizeObserver(() => Blockly.svgResize(ws))
    watcher.observe(host.current!)
    return () => {
      watcher.disconnect()
      ws.dispose()
    }
  }, [lang, readOnly])

  return <div ref={host} className="rb-blocks" />
}
