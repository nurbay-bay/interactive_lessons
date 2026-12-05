/**
 * Robot tool: block editor + 3D field + garage + checks. Same contract as the other tools:
 * props in, onCheck(answer) out. The run is computed at once (sim.ts) and then played back.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { L10n, Lang } from '../../lesson/types'
import { Icon } from '../../ui/Icon'
import { BlockEditor } from './BlockEditor'
import { colorName, programFromState, stateFromProgram, type WorkspaceState } from './blocks'
import { buildFor, runProgram, type RobotAnswer, type RobotCheck, type RobotConfig } from './check'
import { lightColor, resolveField, sensorsOf, type Build, type RawBuild } from './field'
import { Garage } from './Garage'
import { Scene } from './Scene'
import type { Frame, RunResult } from './sim'

export type RbPublicCheck = Pick<RobotCheck, 'name' | 'type' | 'zone' | 'zones' | 'must' | 'forbid' | 'min' | 'max' | 'text' | 'within' | 'rotations' | 'field'> & { points: number }
export type RbOutcome = {
  checks?: { ok: boolean; points: number; max: number; name?: L10n | null; reason?: string; expected?: string; got?: string }[] | null
  points: number
  max: number
  last_points?: number | null
  attempts_left?: number | null
}

const startReadings = (field: RobotConfig['field'], build: Build) => {
  const { ahead, floor } = runProgram([], { field, physics: 'ideal', time: 1 }, build).run.frames[0]
  return { ahead, floor }
}

type Draft = { workspace: WorkspaceState; robot?: RawBuild }

function initial(config: RobotConfig, saved: RobotAnswer | undefined, storageKey: string): Draft {
  try {
    const s = localStorage.getItem(storageKey)
    if (s) return JSON.parse(s) as Draft
  } catch {
    /* storage unavailable */
  }
  return {
    workspace: (saved?.workspace as WorkspaceState | undefined) ?? stateFromProgram(saved?.program ?? config.program ?? []),
    robot: saved?.robot,
  }
}

export function RobotTool(props: {
  config: RobotConfig
  saved?: RobotAnswer
  storageKey: string
  checks: RbPublicCheck[]
  lang: Lang
  outcome?: RbOutcome
  disabled?: boolean
  onCheck?: (answer: RobotAnswer) => Promise<void>
}) {
  const { config, saved, storageKey, checks, lang, outcome, disabled, onCheck } = props
  const { t } = useTranslation()
  const [draft, setDraft] = useState<Draft>(() => initial(config, saved, storageKey))
  const [version, setVersion] = useState(0) // a new number reloads the editor
  const [run, setRun] = useState<RunResult | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [top, setTop] = useState(false)
  const [big, setBig] = useState(false)
  const [garage, setGarage] = useState(false)
  const [variant, setVariant] = useState(0)
  const [busy, setBusy] = useState(false)

  const build = useMemo(() => buildFor(config, { program: [], robot: draft.robot }), [config, draft.robot])
  // visible checks with their own field are examples the student may try ("wall elsewhere")
  const variants = useMemo(() => [undefined, ...checks.filter((c) => c.field).map((c) => c.field!)], [checks])
  const field = useMemo(() => resolveField({ ...config.field, ...variants[variant] }), [config.field, variants, variant])
  const still = useMemo<Frame>(
    () => ({
      t: 0,
      x: field.start.x,
      y: field.start.y,
      angle: field.start.angle,
      pins: field.pins,
      led: null,
      say: '',
      beep: false,
      light: field.light ? lightColor(field.light, 0) : null,
      motors: [],
      // what the sensors see before the start
      ...startReadings({ ...config.field, ...variants[variant] }, build),
    }),
    [field, config.field, variants, variant, build],
  )
  const frame = run?.frames[Math.min(index, run.frames.length - 1)] ?? still

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft))
    } catch {
      /* ignore */
    }
  }, [draft, storageKey])

  const reset = () => {
    setPlaying(false)
    setRun(null)
    setIndex(0)
  }

  // playback: frames are 50 ms of robot time apart
  const position = useRef(0)
  useEffect(() => {
    if (!playing || !run) return
    let last = performance.now()
    let id = requestAnimationFrame(function tick(now) {
      position.current += ((now - last) / 50) * speed
      last = now
      const next = Math.min(run.frames.length - 1, Math.floor(position.current))
      setIndex(next)
      if (next >= run.frames.length - 1) setPlaying(false)
      else id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [playing, run, speed])

  function play() {
    const program = programFromState(draft.workspace)
    const result = runProgram(program, config, build, variants[variant]).run
    position.current = 0
    setRun(result)
    setIndex(0)
    setPlaying(true)
  }

  function startOver() {
    if (!confirm(t('rb.resetConfirm'))) return
    setDraft((d) => ({ ...d, workspace: stateFromProgram(config.program ?? []) }))
    setVersion(version + 1)
    reset()
  }

  async function check() {
    if (!onCheck) return
    setBusy(true)
    try {
      await onCheck({ program: programFromState(draft.workspace), robot: build, workspace: draft.workspace })
    } finally {
      setBusy(false)
    }
  }

  const done = !!run && !playing && index >= run.frames.length - 1
  const sound = useRef<AudioContext | null>(null)
  useEffect(() => {
    if (!frame.beep) return
    try {
      const ctx = (sound.current ??= new AudioContext())
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 880
      g.gain.value = 0.08
      o.connect(g).connect(ctx.destination)
      o.start()
      o.stop(ctx.currentTime + 0.25)
    } catch {
      /* no sound on this computer */
    }
  }, [frame.beep])
  useEffect(() => () => void sound.current?.close(), [])

  const tx = (v?: L10n | null) => v?.[lang] ?? ''
  const noAttempts = outcome?.attempts_left === 0
  const hasDistance = sensorsOf(build, 'distance').length > 0
  const hasColor = sensorsOf(build, 'color').length > 0

  return (
    <div className={`rbtool ${big ? 'big' : ''}`}>
      <div className="pytool-bar">
        <button className="primary" onClick={play}>
          ▶ {t('rb.run')}
        </button>
        <button onClick={reset} disabled={!run}>
          ⟲ {t('rb.toStart')}
        </button>
        <div className="seg" role="group" aria-label={t('rb.speed')}>
          {[1, 2, 4].map((s) => (
            <button key={s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>
              ×{s}
            </button>
          ))}
        </div>
        <button onClick={() => setTop(!top)}>{top ? t('rb.view3d') : t('rb.viewTop')}</button>
        {config.garage !== false && !disabled && (
          <button className={garage ? 'primary' : ''} onClick={() => setGarage(!garage)}>
            <Icon e="🛠️" /> {t('rb.garage')}
          </button>
        )}
        <button onClick={() => setBig(!big)}>{big ? `⤡ ${t('ht.small')}` : <><Icon e="⛶" /> {t('ht.big')}</>}</button>
        {!disabled && <button onClick={startOver}>↺ {t('py.reset')}</button>}
        <span style={{ flex: 1 }} className="muted">
          {busy && <><Icon e="🔍" /> {t('py.checking')}</>}
        </span>
        {onCheck && !disabled && (
          <button className="primary" disabled={busy || noAttempts} onClick={check}>
            <Icon e="✅" /> {t('p.check')}
            {outcome?.attempts_left != null ? ` (${t('py.left', { n: outcome.attempts_left })})` : ''}
          </button>
        )}
      </div>

      {garage && (
        <Garage
          build={build}
          onChange={(robot) => {
            setDraft((d) => ({ ...d, robot }))
            reset()
          }}
        />
      )}

      <div className="rbtool-main">
        <BlockEditor key={version} initial={draft.workspace} lang={lang} readOnly={disabled} onChange={(workspace) => setDraft((d) => ({ ...d, workspace }))} />
        <div className="rb-side">
          {variants.length > 1 && (
            <div className="seg">
              {variants.map((_, i) => (
                <button
                  key={i}
                  className={variant === i ? 'on' : ''}
                  onClick={() => {
                    setVariant(i)
                    reset()
                  }}
                >
                  {t('rb.variant', { n: i + 1 })}
                </button>
              ))}
            </div>
          )}
          <Scene field={field} build={build} frame={frame} view={top ? 'top' : garage && !run ? 'robot' : 'side'} fallback={t('rb.no3d')} />
          <div className="rb-status">
            <span>
              {t('rb.time')}: <b>{frame.t.toFixed(1)}</b>
            </span>
            {hasDistance && (
              <span>
                {t('rb.ahead')}: <b>{Math.round(frame.ahead)} см</b>
              </span>
            )}
            {hasColor && (
              <span>
                {t('rb.floor')}: <b>{colorName(frame.floor, lang)}</b>
              </span>
            )}
            {frame.say && <span className="rb-screen">{frame.say}</span>}
          </div>
          {done && run.error && (
            <div className="error">
              {t(`rb.error.${run.error.code}`, { port: run.error.port ?? '', sensor: run.error.sensor ? t(`rb.sensor.${run.error.sensor}`) : '' })}
            </div>
          )}
          {done && !run.error && !run.ended && <div className="muted">{t('rb.timeUp')}</div>}
          {done && run.bumps > 0 && <div className="muted">{t('rb.bumps', { n: run.bumps })}</div>}
          {done && run.redViolation && <div className="error">{t('rb.red')}</div>}
          {done && field.pins.length > 0 && <div className="muted">{t('rb.pinsOut', { n: run.pinsOut, m: field.pins.length })}</div>}
        </div>
      </div>

      {checks.length > 0 && (
        <div className="pytool-checks">
          <b>{t('py.tests')}</b>
          {checks.map((c, i) => {
            const r = outcome?.checks?.[i]
            return (
              <div key={i} className={`pycheck ${r ? (r.ok ? 'ok' : 'bad') : ''}`}>
                <span>{r ? (r.ok ? <Icon e="✅" /> : <Icon e="❌" />) : <Icon e="⬜" />}</span>
                <div style={{ flex: 1 }}>
                  {tx(c.name) || t(`rb.chk.${c.type}`, { n: c.min ?? '', text: c.text, r: c.rotations })}
                  {r && !r.ok && r.reason && (
                    <div className="error">{t(`rb.fail.${r.reason}`, { e: r.expected ?? '', g: r.got ?? '', defaultValue: t('xl.fail.other') })}</div>
                  )}
                </div>
                <b>
                  {r ? r.points : 0}/{c.points}
                </b>
              </div>
            )
          })}
          {outcome && outcome.checks && (
            <div className="muted" style={{ marginTop: 4 }}>
              {t('py.score', { last: outcome.last_points ?? outcome.points, best: outcome.points, max: outcome.max })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
