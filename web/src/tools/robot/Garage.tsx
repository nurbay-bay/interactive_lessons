/**
 * Garage: a quick build without connection points. Parts are dragged on a plan seen from above;
 * height, rotation, size and port are set below. Ready-made robots give a starting point.
 */
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BODY_RADIUS, footprint, LIMITS, MAX_PARTS, resolveBuild, TRACKS, WHEELS,
  type Build, type MotorPart, type Part, type SimpleBuild,
} from './field.ts'
import { PORTS, type Port } from './program.ts'

const PRESETS: { id: string; build: SimpleBuild }[] = [
  { id: 'base', build: {} },
  { id: 'racer', build: { wheel: 'large', track: 'wide', sensors: { E: 'none', F: 'none' }, paint: '#e0483c' } },
  { id: 'line', build: { wheel: 'small', track: 'narrow', sensors: { E: 'none', F: 'color' }, paint: '#2f6fd6' } },
  { id: 'cleaner', build: { track: 'wide', paint: '#f2a81d' } },
]
const PAINTS = ['#14a3a1', '#f2a81d', '#e0483c', '#2f6fd6', '#2fa35a', '#8a5cc7', '#5b6668']
const NEW: Part['kind'][] = ['motor', 'color', 'distance', 'force', 'box']
const FILL: Record<Part['kind'], string> = { motor: '#e9eeee', color: '#30383a', distance: '#9fd3d1', force: '#e0483c', box: '#f2c230' }
const VIEW = 24 // half of the plan, cm

const snap = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, Math.round(v * 2) / 2))

function fresh(kind: Part['kind'], port: Port): Part {
  const place = { x: 0, y: 11, z: 3, yaw: 0 }
  if (kind === 'box') return { kind, ...place, w: 6, l: 3, h: 3, color: '#f2c230' }
  if (kind === 'motor') return { kind, port, ...place, x: 9, y: -4, z: WHEELS.medium / 2, attach: 'wheel', size: WHEELS.medium, axis: 'side' }
  if (kind === 'color') return { kind, port, ...place, y: 7, z: 1 }
  return { kind, port, ...place, y: 10 }
}

function Choice<V extends string>(props: { value: V; values: readonly V[]; name: (v: V) => string; pick: (v: V) => void }) {
  return (
    <div className="seg">
      {props.values.map((v) => (
        <button key={v} className={props.value === v ? 'on' : ''} onClick={() => props.pick(v)}>
          {props.name(v)}
        </button>
      ))}
    </div>
  )
}

function Paints(props: { value: string; pick: (c: string) => void; children?: ReactNode }) {
  return (
    <div className="rb-row">
      {props.children}
      {PAINTS.map((c) => (
        <button key={c} className={`rb-paint ${props.value === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => props.pick(c)} />
      ))}
    </div>
  )
}

export function Garage(props: { build: Build; onChange: (build: Build) => void }) {
  const { build, onChange } = props
  const { t } = useTranslation()
  const [selected, setSelected] = useState<number | null>(null)
  const plan = useRef<SVGSVGElement>(null)
  const drag = useRef<{ index: number; dx: number; dy: number } | null>(null)
  const part = selected === null ? undefined : build.parts[selected]
  const used = new Set(build.parts.flatMap((p) => (p.kind === 'box' ? [] : [p.port])))
  const free = PORTS.filter((p) => !used.has(p))

  const set = (parts: Part[]) => onChange(resolveBuild({ ...build, parts }))
  const change = (index: number, patch: Record<string, unknown>) => set(build.parts.map((p, i) => (i === index ? ({ ...p, ...patch } as Part) : p)))

  function add(kind: Part['kind']) {
    // a new motor takes A or B first, so that it drives; sensors take C…F first
    const port = kind === 'motor' ? free[0] : (free.find((p) => p > 'B') ?? free[0])
    set([...build.parts, fresh(kind, port ?? 'A')])
    setSelected(build.parts.length)
  }

  /** pointer position in robot coordinates (x right, y forward) */
  function point(e: PointerEvent): [number, number] {
    const box = plan.current!.getBoundingClientRect()
    return [((e.clientX - box.left) / box.width) * VIEW * 2 - VIEW, VIEW - ((e.clientY - box.top) / box.height) * VIEW * 2]
  }

  const radius = BODY_RADIUS[build.track]
  const slider = (key: string, label: string, value: number, [lo, hi]: readonly [number, number], step = 0.5) => (
    <label className="rb-slider">
      <span>{label}</span>
      <input type="range" name={key} min={lo} max={hi} step={step} value={value} onChange={(e) => change(selected!, { [key]: Number(e.target.value) })} />
      <b>{value}</b>
    </label>
  )
  const title = (p: Part) => (p.kind === 'box' ? t('rb.sensor.box') : `${p.port}: ${t(`rb.sensor.${p.kind}`)}`)

  return (
    <div className="rb-garage">
      <div className="rb-row">
        <span>{t('rb.ready')}</span>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className={JSON.stringify(resolveBuild(p.build)) === JSON.stringify(build) ? 'primary' : ''}
            onClick={() => {
              setSelected(null)
              onChange(resolveBuild(p.build))
            }}
          >
            {t(`rb.preset.${p.id}`)}
          </button>
        ))}
      </div>
      <div className="rb-row">
        <span>{t('rb.add')}</span>
        {NEW.map((kind) => (
          <button key={kind} disabled={build.parts.length >= MAX_PARTS || (kind !== 'box' && !free.length)} onClick={() => add(kind)}>
            + {t(`rb.sensor.${kind}`)}
          </button>
        ))}
      </div>
      {!free.length && <div className="muted">{t('rb.noPorts')}</div>}

      <div className="rb-build">
        <div>
          <svg
            ref={plan}
            className="rb-plan"
            viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const [x, y] = point(e)
              change(d.index, { x: snap(x - d.dx, LIMITS.x), y: snap(y - d.dy, LIMITS.y) })
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerLeave={() => (drag.current = null)}
          >
            {Array.from({ length: 9 }, (_, i) => (i - 4) * 5).map((v) => (
              <path key={v} d={`M${v} ${-VIEW}V${VIEW}M${-VIEW} ${v}H${VIEW}`} className="rb-grid" />
            ))}
            <rect x={-(TRACKS[build.track] - 2.4) / 2} y={-radius * 0.75} width={TRACKS[build.track] - 2.4} height={radius * 1.5} rx={1} fill={build.paint} />
            <path d={`M0 ${-radius - 5}l2.5 3.5h-5z`} className="rb-front" />
            {build.parts.map((p, i) => {
              const { w, l } = footprint(p)
              return (
                <g
                  key={i}
                  transform={`translate(${p.x} ${-p.y}) rotate(${p.yaw})`}
                  className={`rb-part ${selected === i ? 'on' : ''}`}
                  data-part={p.kind === 'box' ? 'box' : p.port}
                  onPointerDown={(e) => {
                    e.preventDefault()
                    const [x, y] = point(e)
                    drag.current = { index: i, dx: x - p.x, dy: y - p.y }
                    setSelected(i)
                  }}
                >
                  <rect x={-w / 2} y={-l / 2} width={w} height={l} rx={0.4} fill={p.kind === 'box' ? p.color : p.kind === 'motor' && p.attach === 'wheel' ? '#30383a' : FILL[p.kind]} />
                  {p.kind === 'motor' && p.attach === 'beam' && <rect x={-0.8} y={-p.size} width={1.6} height={p.size} fill="#f2c230" />}
                  {p.kind !== 'box' && (
                    <text transform={`rotate(${-p.yaw})`} y={0.9}>
                      {p.port}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
          <div className="muted">{t('rb.planHint')}</div>
        </div>

        <div className="rb-props">
          {!part && <div className="muted">{t('rb.pick')}</div>}
          {part && (
            <>
              <div className="rb-row">
                <b style={{ flex: 1 }}>{title(part)}</b>
                <button
                  onClick={() => {
                    set(build.parts.filter((_, i) => i !== selected))
                    setSelected(null)
                  }}
                >
                  {t('rb.remove')}
                </button>
              </div>
              {part.kind !== 'box' && (
                <label className="rb-row">
                  {t('rb.port')}
                  <select value={part.port} onChange={(e) => change(selected!, { port: e.target.value })}>
                    {PORTS.filter((p) => p === part.port || free.includes(p)).map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
              )}
              {part.kind === 'motor' && <MotorProps part={part} change={(patch) => change(selected!, patch)} />}
              {part.kind === 'motor' && part.attach !== 'none' && slider('size', t(`rb.size_${part.attach}`), part.size, LIMITS[part.attach])}
              {part.kind === 'box' && (
                <>
                  {slider('w', t('rb.boxW'), part.w, LIMITS.box)}
                  {slider('l', t('rb.boxL'), part.l, LIMITS.box)}
                  {slider('h', t('rb.boxH'), part.h, LIMITS.boxHeight)}
                  <Paints value={part.color} pick={(color) => change(selected!, { color })} />
                </>
              )}
              {slider('x', t('rb.posX'), part.x, LIMITS.x)}
              {slider('y', t('rb.posY'), part.y, LIMITS.y)}
              {!(part.kind === 'motor' && part.attach === 'wheel' && part.axis === 'side') && slider('z', t('rb.posZ'), part.z, LIMITS.z)}
              {slider('yaw', t('rb.yaw'), part.yaw, LIMITS.yaw, 15)}
            </>
          )}
        </div>
      </div>

      <div className="rb-row">
        <span>{t('rb.track')}</span>
        <Choice value={build.track} values={Object.keys(TRACKS) as Build['track'][]} name={(v) => t(`rb.size.${v}`)} pick={(track) => onChange({ ...build, track })} />
      </div>
      <Paints value={build.paint} pick={(paint) => onChange({ ...build, paint })}>
        <span>{t('rb.paint')}</span>
      </Paints>
    </div>
  )
}

function MotorProps({ part, change }: { part: MotorPart; change: (patch: Partial<MotorPart>) => void }) {
  const { t } = useTranslation()
  return (
    <>
      <div className="rb-row">
        {t('rb.attachTo')}
        <Choice
          value={part.attach}
          values={['wheel', 'beam', 'none'] as const}
          name={(v) => t(`rb.attach.${v}`)}
          pick={(attach) => change({ attach, size: attach === 'beam' ? 10 : WHEELS.medium, z: attach === 'beam' ? 4 : part.z })}
        />
      </div>
      <div className="rb-row">
        {t('rb.axis')}
        <Choice value={part.axis} values={['side', 'up'] as const} name={(v) => t(`rb.axes.${v}`)} pick={(axis) => change({ axis })} />
      </div>
    </>
  )
}
