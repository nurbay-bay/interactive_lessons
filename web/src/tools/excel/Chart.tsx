/** Simple SVG charts from a sheet range: column, bar, line, pie. */
import { display, isErr, rangeRows, type Sheet, type Val } from './engine'
import type { ExcelChart } from './check'

const COLORS = ['#1a9e95', '#e0a526', '#5b7bd5', '#d6604d', '#8e6bbf', '#4f9d4a', '#c2577f', '#7a8a99']

type Data = { labels: string[]; series: { name: string; values: number[] }[] }

const isText = (v: Val) => typeof v === 'string' && v.trim() !== ''

/** First column with text → category labels; first row with text → series names; the rest are numbers by column. */
function chartData(sheet: Sheet, range: string): Data {
  const rows = rangeRows(range).map((r) => r.map((a) => sheet.get(a)))
  if (!rows.length) return { labels: [], series: [] }
  const header = rows[0].slice(1).some(isText) || (rows[0].length === 1 && isText(rows[0][0]))
  const body = header ? rows.slice(1) : rows
  const labelCol = rows[0].length > 1 && body.some((r) => isText(r[0]) || (header && r[0] !== null))
  const first = labelCol ? 1 : 0
  const labels = body.map((r, i) => (labelCol ? display(r[0]) : String(i + 1)))
  const series = []
  for (let c = first; c < rows[0].length; c++) {
    const name = header ? display(rows[0][c]) : `${c - first + 1}`
    series.push({ name, values: body.map((r) => (typeof r[c] === 'number' && !isErr(r[c]) ? (r[c] as number) : 0)) })
  }
  return { labels, series }
}

const W = 520
const H = 280
const PAD = { l: 48, r: 12, t: 28, b: 44 }

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  return [1, 2, 2.5, 5, 10].map((k) => k * p).find((m) => m >= v) ?? v
}
const short = (s: string, n = 10) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function Chart({ chart, sheet }: { chart: ExcelChart; sheet: Sheet }) {
  const { labels, series } = chartData(sheet, chart.range)
  const title = chart.title ?? ''
  if (!series.length || !labels.length) return <div className="xl-chart muted">∅ {chart.range}</div>

  if (chart.type === 'pie') {
    const s = series[0]
    const total = s.values.reduce((a, v) => a + Math.max(0, v), 0) || 1
    let angle = -Math.PI / 2
    const cx = 140
    const cy = H / 2 + 8
    const R = 100
    return (
      <svg className="xl-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title || s.name}>
        {title && <text x={W / 2} y={18} textAnchor="middle" className="xl-chart-title">{title}</text>}
        {s.values.map((v, i) => {
          const a = (Math.max(0, v) / total) * Math.PI * 2
          const x1 = cx + R * Math.cos(angle)
          const y1 = cy + R * Math.sin(angle)
          angle += a
          const x2 = cx + R * Math.cos(angle)
          const y2 = cy + R * Math.sin(angle)
          const d = a >= Math.PI * 2 - 1e-9
            ? `M ${cx - R} ${cy} a ${R} ${R} 0 1 0 ${2 * R} 0 a ${R} ${R} 0 1 0 ${-2 * R} 0`
            : `M ${cx} ${cy} L ${x1} ${y1} A ${R} ${R} 0 ${a > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`
          return <path key={i} d={d} fill={COLORS[i % COLORS.length]} stroke="var(--surface)" strokeWidth={1.5} />
        })}
        {labels.map((l, i) => (
          <g key={i} transform={`translate(270 ${44 + i * 26})`}>
            <rect width={16} height={16} fill={COLORS[i % COLORS.length]} rx={3} />
            <text x={22} y={14} className="xl-chart-legend">
              {short(l, 18)} — {Math.round((Math.max(0, s.values[i]) / total) * 100)} %
            </text>
          </g>
        ))}
      </svg>
    )
  }

  const all = series.flatMap((s) => s.values)
  const max = niceMax(Math.max(0, ...all))
  const min = Math.min(0, ...all) < 0 ? -niceMax(-Math.min(...all)) : 0
  const pw = W - PAD.l - PAD.r
  const ph = H - PAD.t - PAD.b
  const horizontal = chart.type === 'bar'
  const scale = (v: number) => ((v - min) / (max - min)) * (horizontal ? pw : ph)
  const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4)
  const n = labels.length
  const band = (horizontal ? ph : pw) / n
  const bw = (band * 0.75) / series.length

  return (
    <svg className="xl-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title || series.map((s) => s.name).join(', ')}>
      {title && <text x={W / 2} y={18} textAnchor="middle" className="xl-chart-title">{title}</text>}
      {ticks.map((v, i) =>
        horizontal ? (
          <g key={i}>
            <line x1={PAD.l + scale(v)} x2={PAD.l + scale(v)} y1={PAD.t} y2={PAD.t + ph} className="xl-grid-line" />
            <text x={PAD.l + scale(v)} y={H - PAD.b + 14} textAnchor="middle" className="xl-chart-label">{display(Number(v.toPrecision(6)))}</text>
          </g>
        ) : (
          <g key={i}>
            <line x1={PAD.l} x2={PAD.l + pw} y1={PAD.t + ph - scale(v)} y2={PAD.t + ph - scale(v)} className="xl-grid-line" />
            <text x={PAD.l - 6} y={PAD.t + ph - scale(v) + 4} textAnchor="end" className="xl-chart-label">{display(Number(v.toPrecision(6)))}</text>
          </g>
        ),
      )}
      {labels.map((l, i) =>
        horizontal ? (
          <text key={i} x={PAD.l - 6} y={PAD.t + band * i + band / 2 + 4} textAnchor="end" className="xl-chart-label">{short(l, 7)}</text>
        ) : (
          <text key={i} x={PAD.l + band * i + band / 2} y={H - PAD.b + 16} textAnchor="middle" className="xl-chart-label">{short(l)}</text>
        ),
      )}
      {chart.type === 'line'
        ? series.map((s, si) => {
            const pts = s.values.map((v, i) => `${PAD.l + band * i + band / 2},${PAD.t + ph - scale(v)}`)
            return (
              <g key={si}>
                <polyline points={pts.join(' ')} fill="none" stroke={COLORS[si % COLORS.length]} strokeWidth={2.5} />
                {pts.map((p, i) => {
                  const [x, y] = p.split(',').map(Number)
                  return <circle key={i} cx={x} cy={y} r={3.5} fill={COLORS[si % COLORS.length]} />
                })}
              </g>
            )
          })
        : series.map((s, si) =>
            s.values.map((v, i) => {
              const zero = scale(0)
              const len = Math.abs(scale(v) - zero)
              const off = band * i + band * 0.125 + bw * si
              return horizontal ? (
                <rect key={`${si}-${i}`} x={PAD.l + Math.min(zero, scale(v))} y={PAD.t + off} width={len} height={bw} fill={COLORS[si % COLORS.length]} rx={2} />
              ) : (
                <rect key={`${si}-${i}`} x={PAD.l + off} y={PAD.t + ph - Math.max(zero, scale(v))} width={bw} height={len} fill={COLORS[si % COLORS.length]} rx={2} />
              )
            }),
          )}
      {series.length > 1 &&
        series.map((s, si) => (
          <g key={si} transform={`translate(${PAD.l + si * 120} ${H - 12})`}>
            <rect width={10} height={10} y={-9} fill={COLORS[si % COLORS.length]} rx={2} />
            <text x={14} className="xl-chart-label">{short(s.name, 14)}</text>
          </g>
        ))}
    </svg>
  )
}
