import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { convertLesson } from '../../lesson/convert'
import { BLOCKS, programFromState, stateFromProgram } from './blocks'
import { programErrors, STATEMENTS, type Node } from './program'

describe('robot blocks', () => {
  it('a program survives the trip through the editor state', () => {
    const program: Node[] = [
      { op: 'speed', value: 40 },
      {
        op: 'repeat',
        times: 4,
        do: [
          { op: 'move', dir: 'forward', value: { op: 'var', name: 'n' }, unit: 'cm' },
          { op: 'if', cond: { op: 'and', a: { op: 'is_color', port: 'C', color: 'red' }, b: { op: 'lt', a: { op: 'distance', port: 'D' }, b: 20 } }, then: [{ op: 'beep' }], else: [{ op: 'say', value: 'ok' }] },
        ],
      },
      { op: 'wait_until', cond: { op: 'not', a: { op: 'pressed', port: 'E' } } },
      { op: 'set', name: 'n', value: { op: 'add', a: 1, b: 2 } },
      { op: 'say', value: { op: 'color', port: 'C' } },
      { op: 'motor', port: 'F', dir: 'cw', value: 2, unit: 'rot' },
    ]
    expect(programFromState(stateFromProgram(program))).toEqual(program)
  })
  it('every command has a block', () => {
    const ops = new Set(BLOCKS.map((b) => b.op))
    expect(Object.keys(STATEMENTS).filter((op) => !ops.has(op))).toEqual([])
  })
  it('blocks made with default values give a valid program', () => {
    for (const spec of BLOCKS.filter((b) => b.shape === 'statement' || b.shape === 'last')) {
      const program = programFromState({ blocks: { blocks: [{ type: 'rb_hat', next: { block: { type: spec.type } } }] } })
      expect(programErrors(program), spec.type).toEqual([])
    }
  })
  it('the reference programs of the example lesson can be shown as blocks', () => {
    const md = readFileSync(resolve(__dirname, '../../../../docs/examples/2-q3-touch-sensor-robot.lesson.md'), 'utf8').replace(/\r\n/g, '\n')
    const tasks = Object.values(convertLesson(md).lesson!.tasks).filter((t) => t.tool === 'robot')
    expect(tasks).toHaveLength(2)
    for (const t of tasks) {
      const program = (t.solution as { program: Node[] }).program
      expect(programFromState(stateFromProgram(program)).map((n) => n.op)).toEqual(program.map((n) => n.op))
    }
  })
})
