/** Garage: ready-made robots and a few choices that really change how the robot drives. */
import { useTranslation } from 'react-i18next'
import { DEFAULT_BUILD, TRACKS, WHEELS, type Build, type Sensor } from './field.ts'

const PRESETS: { id: string; build: Build }[] = [
  { id: 'base', build: DEFAULT_BUILD },
  { id: 'racer', build: { wheel: 'large', track: 'wide', sensors: { C: 'color', D: 'distance', E: 'none', F: 'none' }, paint: '#e0483c' } },
  { id: 'line', build: { wheel: 'small', track: 'narrow', sensors: { C: 'color', D: 'distance', E: 'none', F: 'color' }, paint: '#2f6fd6' } },
  { id: 'cleaner', build: { wheel: 'medium', track: 'wide', sensors: { C: 'color', D: 'distance', E: 'force', F: 'motor' }, paint: '#f2a81d' } },
]
const PAINTS = ['#14a3a1', '#f2a81d', '#e0483c', '#2f6fd6', '#2fa35a', '#8a5cc7', '#5b6668']
const SENSORS: Sensor[] = ['color', 'distance', 'force', 'motor', 'none']

export function Garage(props: { build: Build; onChange: (build: Build) => void }) {
  const { build, onChange } = props
  const { t } = useTranslation()
  const same = (a: Build) => JSON.stringify(a) === JSON.stringify(build)
  const seg = <K extends 'wheel' | 'track'>(key: K, values: object) => (
    <div className="rb-row">
      <span>{t(`rb.${key}`)}</span>
      <div className="seg">
        {(Object.keys(values) as Build[K][]).map((v) => (
          <button key={v} className={build[key] === v ? 'on' : ''} onClick={() => onChange({ ...build, [key]: v })}>
            {t(`rb.size.${v}`)}
          </button>
        ))}
      </div>
    </div>
  )
  return (
    <div className="rb-garage">
      <div className="rb-row">
        <span>{t('rb.ready')}</span>
        {PRESETS.map((p) => (
          <button key={p.id} className={same(p.build) ? 'primary' : ''} onClick={() => onChange(p.build)}>
            {t(`rb.preset.${p.id}`)}
          </button>
        ))}
      </div>
      {seg('wheel', WHEELS)}
      {seg('track', TRACKS)}
      <div className="rb-row">
        <span>{t('rb.ports')}</span>
        <span className="muted">{t('rb.drivePorts')}</span>
        {(['C', 'D', 'E', 'F'] as const).map((p) => (
          <label key={p}>
            {p}{' '}
            <select value={build.sensors[p] ?? 'none'} onChange={(e) => onChange({ ...build, sensors: { ...build.sensors, [p]: e.target.value as Sensor } })}>
              {SENSORS.map((s) => (
                <option key={s} value={s}>
                  {t(`rb.sensor.${s}`)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="rb-row">
        <span>{t('rb.paint')}</span>
        {PAINTS.map((c) => (
          <button key={c} className={`rb-paint ${build.paint === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => onChange({ ...build, paint: c })} />
        ))}
      </div>
    </div>
  )
}
