import { describe, expect, it } from 'vitest'
import { runChecks, type RobotCheck } from './check'
import { DEFAULT_BUILD, resolveBuild, resolveField, type Build, type FieldSpec, type MotorPart } from './field'
import { programErrors, usedOps, type Node } from './program'
import { simulate, type Physics } from './sim'

const move = (value: number, dir = 'forward', unit = 'cm'): Node => ({ op: 'move', dir, value, unit })
const turn = (dir: 'left' | 'right', value = 90): Node => ({ op: 'turn', dir, value })
const run = (program: Node[], field: FieldSpec = {}, physics: Physics = 'ideal') =>
  simulate(program, { field: resolveField(field), build: DEFAULT_BUILD, physics })
const end = (r: ReturnType<typeof run>) => r.frames[r.frames.length - 1]

describe('robot movement', () => {
  it('drives the asked distance and turns the asked angle', () => {
    const r = run([move(50), turn('right'), move(30)])
    expect(r.ended).toBe(true)
    expect(end(r).x).toBeCloseTo(130, 0)
    expect(end(r).y).toBeCloseTo(75, 0)
    expect(end(r).angle).toBeCloseTo(90, 0)
  })
  it('counts wheel rotations by the wheel size', () => {
    const r = run([move(2, 'forward', 'rot')])
    expect(125 - end(r).y).toBeCloseTo(2 * Math.PI * 5.6, 0)
  })
  it('real physics is a little inexact but repeats exactly', () => {
    const program = [move(80), turn('left'), move(40)]
    const a = run(program, {}, 'real')
    const b = run(program, {}, 'real')
    expect(end(a)).toEqual(end(b))
    expect(Math.hypot(end(a).x - 60, end(a).y - 45)).toBeLessThan(5)
  })
  it('walls stop the robot and are counted as a bump', () => {
    const r = run([move(300)])
    expect(r.bumps).toBe(1)
    expect(end(r).y).toBeCloseTo(8.5, 1)
  })
  it('an endless loop is stopped by the time limit', () => {
    const r = run([{ op: 'forever', do: [] }])
    expect(r.ended).toBe(false)
    expect(r.time).toBeLessThan(62)
  })
})

describe('robot sensors', () => {
  it('stops before a wall by the distance sensor', () => {
    const program: Node[] = [{ op: 'start', dir: 'forward' }, { op: 'wait_until', cond: { op: 'lt', a: { op: 'distance' }, b: 20 } }, { op: 'stop' }]
    const r = run(program, { walls: [[0, 30, 200, 30]] }, 'real')
    expect(r.ahead).toBeGreaterThan(14)
    expect(r.ahead).toBeLessThanOrEqual(20)
    expect(r.bumps).toBe(0)
  })
  it('reads the floor colour', () => {
    const r = run([move(40), { op: 'say', value: { op: 'color' } }], { zones: [{ id: 'z', x: 80, y: 60, w: 40, h: 30, color: 'red' }] })
    expect(r.said).toEqual(['red'])
  })
  it('a sensor that is not fitted stops the program with an error', () => {
    const r = run([{ op: 'say', value: { op: 'distance', port: 'C' } }])
    expect(r.error).toEqual({ code: 'no_sensor', port: 'C', sensor: 'distance' })
  })
  it('the force sensor feels the wall', () => {
    const r = run([{ op: 'start', dir: 'forward' }, { op: 'wait_until', cond: { op: 'pressed' } }, move(10, 'backward')])
    expect(r.ended).toBe(true)
    expect(end(r).y).toBeCloseTo(18.5, 0)
  })
})

describe('fields', () => {
  it('the maze can be solved', () => {
    const solve = [move(100), turn('right'), move(50), turn('right'), move(100), turn('left'), move(50), turn('left'), move(100)]
    const res = runChecks(
      { program: solve },
      [{ type: 'zone', zone: 'finish' }, { type: 'no_bumps' }],
      { field: { preset: 'maze' }, physics: 'real' },
    )
    expect(res.results.map((r) => r.ok)).toEqual([true, true])
  })
  it('a proportional line follower goes around the oval', () => {
    const program: Node[] = [
      {
        op: 'forever',
        do: [
          { op: 'tank', left: { op: 'add', a: 20, b: { op: 'mul', a: { op: 'sub', a: { op: 'reflection' }, b: 48 }, b: 0.45 } }, right: { op: 'sub', a: 20, b: { op: 'mul', a: { op: 'sub', a: { op: 'reflection' }, b: 48 }, b: 0.45 } } },
        ],
      },
    ]
    const res = runChecks({ program }, [{ type: 'on_line', min: 0.9, within: 200 }, { type: 'visit', zones: ['finish'] }], {
      field: { preset: 'line' },
      time: 40,
    })
    expect(res.results).toMatchObject([{ ok: true }, { ok: true }])
  })
  it('kegelring: pins are pushed out of the circle', () => {
    const program: Node[] = [{ op: 'repeat', times: 6, do: [move(40), move(40, 'backward'), turn('right', 60)] }]
    const res = runChecks({ program }, [{ type: 'pins', min: 6 }, { type: 'in_ring' }], { field: { preset: 'ring' }, physics: 'real' })
    expect(res.results).toMatchObject([{ ok: true }, { ok: true }])
  })
  it('traffic light: waiting for green passes, driving through does not', () => {
    const checks: RobotCheck[] = [{ type: 'red_light' }, { type: 'zone', zone: 'finish' }]
    const config = { field: { preset: 'traffic' as const }, physics: 'real' as const }
    const polite = runChecks(
      { program: [{ op: 'start', dir: 'forward' }, { op: 'wait_until', cond: { op: 'is_color', color: 'red' } }, { op: 'stop' }, { op: 'wait_until', cond: { op: 'is_color', color: 'green' } }, move(100)] },
      checks,
      config,
    )
    expect(polite.results.map((r) => r.ok)).toEqual([true, true])
    const rude = runChecks({ program: [move(160)] }, checks, config)
    expect(rude.results.map((r) => r.ok)).toEqual([false, true])
  })
})

describe('robot checks', () => {
  it('a variant of the field catches a hard-coded distance', () => {
    const checks: RobotCheck[] = [
      { type: 'distance', min: 10, max: 22 },
      { type: 'distance', min: 10, max: 22, field: { walls: [[0, 60, 200, 60]] }, hidden: true },
    ]
    const config = { field: { walls: [[0, 30, 200, 30]] as [number, number, number, number][] } }
    const hard = runChecks({ program: [move(70)] }, checks, config)
    expect(hard.results.map((r) => r.ok)).toEqual([true, false])
    expect(hard.results[1].reason).toBe('hidden_fail')
    expect(hard.results[1].expected).toBeUndefined()
  })
  it('standing still earns nothing', () => {
    const res = runChecks({ program: [] }, [{ type: 'no_bumps' }, { type: 'finished' }, { type: 'red_light' }])
    expect(res.points).toBe(0)
  })
  it('requires and limits blocks', () => {
    const program: Node[] = [{ op: 'repeat', times: 4, do: [move(20), turn('right')] }]
    const res = runChecks({ program }, [{ type: 'blocks', must: ['repeat'], max: 3 }, { type: 'blocks', forbid: ['turn'] }])
    expect(res.results.map((r) => r.ok)).toEqual([true, false])
    expect(usedOps(program).statements).toBe(3)
  })
  it('reports mistakes in a program', () => {
    expect(programErrors([{ op: 'fly' }])[0]).toContain('fly')
    expect(programErrors([{ op: 'move', dir: 'up', value: 1 }])).toHaveLength(2)
    expect(runChecks({ program: [{ op: 'fly' }] }, [{ type: 'finished' }]).results[0].reason).toBe('bad_program')
  })
  it('the garage is ignored when the lesson forbids it', () => {
    const answer = { program: [move(1, 'forward', 'rot')], robot: { wheel: 'large' as const } }
    const check: RobotCheck[] = [{ type: 'zone', zone: { x: 90, y: 95, w: 20, h: 10 } }]
    expect(runChecks(answer, check, {}).results[0].ok).toBe(true)
    expect(runChecks(answer, check, { garage: false }).results[0].ok).toBe(false)
  })
})

describe('attachment motor', () => {
  it('turns the asked number of rotations', () => {
    const program: Node[] = [{ op: 'motor', dir: 'cw', value: 3, unit: 'rot' }, { op: 'motor', dir: 'ccw', value: 360, unit: 'deg' }]
    const res = runChecks({ program }, [{ type: 'motor', rotations: 2 }])
    expect(res.results[0].ok).toBe(true)
  })
  it('needs a motor on the port', () => {
    const r = run([{ op: 'motor', port: 'C', dir: 'cw', value: 1, unit: 'rot' }])
    expect(r.error).toEqual({ code: 'no_sensor', port: 'C', sensor: 'motor' })
  })
})

describe('free build', () => {
  const build = (change: (parts: Build['parts']) => unknown[]) => resolveBuild({ parts: change(resolveBuild().parts) })
  const drive = (b: Build, program: Node[], field: FieldSpec = {}) => simulate(program, { field: resolveField(field), build: b, physics: 'ideal' })
  const sweeping: MotorPart = { kind: 'motor', port: 'F', x: 0, y: 8, z: 4, yaw: 0, attach: 'beam', size: 12, axis: 'up' }

  it('the short form of a build and its parts are the same robot', () => {
    expect(resolveBuild(resolveBuild())).toEqual(resolveBuild())
    expect(resolveBuild().parts.map((p) => (p.kind === 'box' ? p.kind : p.port))).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })
  it('keeps sizes and places in range and gives a port only once', () => {
    const b = resolveBuild({
      parts: [{ kind: 'box', x: 99, w: 500, h: 0 }, { kind: 'distance', port: 'D' }, { kind: 'color', port: 'D' }, { kind: 'rocket', port: 'C' }],
    })
    expect(b.parts).toHaveLength(2)
    expect(b.parts[0]).toMatchObject({ x: 15, w: 20, h: 0.5 })
  })
  it('where the wheels are decides how the robot drives', () => {
    // both wheels turned to look right: the robot goes sideways
    const side = build((parts) => parts.map((p) => (p.kind === 'motor' && p.port <= 'B' ? { ...p, yaw: 90, x: 0, y: p.port === 'A' ? 5 : -5 } : p)))
    const r = drive(side, [move(20)])
    expect(end(r).x).toBeCloseTo(120, 0)
    expect(end(r).y).toBeCloseTo(125, 0)
  })
  it('a wheel with its axle up does not drive', () => {
    const flat = build((parts) => parts.map((p) => (p.kind === 'motor' ? { ...p, axis: 'up' } : p)))
    expect(drive(flat, [move(20)]).travelled).toBe(0)
  })
  it('without motors on A and B the movement commands explain the mistake', () => {
    const none = build((parts) => parts.filter((p) => p.kind !== 'motor'))
    expect(drive(none, [move(20)]).error).toEqual({ code: 'no_sensor', port: 'A', sensor: 'motor' })
  })
  it('a long block on a motor turns and sweeps the pins away', () => {
    const sweeper = build((parts) => [...parts.filter((p) => p.kind !== 'motor' || p.port <= 'B'), sweeping])
    const field: FieldSpec = { pins: [[112, 112]] }
    const spin: Node[] = [{ op: 'motor_start', dir: 'cw' }, { op: 'wait', value: 2 }, { op: 'motor_stop' }]
    expect(drive(sweeper, spin, field).pinsOut).toBe(1)
    expect(drive(resolveBuild(), [], field).pinsOut).toBe(0)
  })
  it('a box sticking out reaches the wall first', () => {
    const long = build((parts) => [...parts, { kind: 'box', x: 0, y: 12, z: 3, yaw: 0, w: 3, l: 10, h: 2, color: '#f2c230' }])
    const field: FieldSpec = { walls: [[0, 40, 200, 40]] }
    expect(end(drive(long, [move(200)], field)).y).toBeCloseTo(57, 0)
    expect(end(drive(resolveBuild(), [move(200)], field)).y).toBeCloseTo(48.5, 0)
  })
  it('a force sensor at the back feels a wall behind', () => {
    const back = build((parts) => parts.map((p) => (p.kind === 'force' ? { ...p, y: -8, yaw: 180 } : p)))
    const r = drive(back, [{ op: 'start', dir: 'backward' }, { op: 'wait_until', cond: { op: 'pressed' } }, { op: 'stop' }])
    expect(r.ended).toBe(true)
    expect(r.bumps).toBe(1)
  })
})
