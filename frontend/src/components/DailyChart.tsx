import { shortDate } from '../dayUtils'
import type { DailyCount } from '../types/admin'

const W = 720
const H = 240
const M = { top: 12, right: 8, bottom: 28, left: 36 }

export default function DailyChart({ days }: { days: DailyCount[] }) {
  const n = days.length
  if (n === 0) return null

  const max = Math.max(1, ...days.map((d) => Math.max(d.created, d.resolved)))
  const plotW = W - M.left - M.right
  const plotH = H - M.top - M.bottom
  const slot = plotW / n
  const barW = Math.max(1, slot * 0.4)
  const baseline = M.top + plotH
  const y = (value: number) => baseline - (value / max) * plotH

  const ticks = Array.from(new Set([0, Math.ceil(max / 2), max]))
  const labelIndexes =
    n <= 7 ? days.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1]

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="daily-chart"
      role="img"
      aria-label={`Tickets created and resolved per day, from ${shortDate(days[0].day)} to ${shortDate(days[n - 1].day)}`}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line
            x1={M.left}
            x2={W - M.right}
            y1={y(t)}
            y2={y(t)}
            className="daily-chart__grid"
          />
          <text x={M.left - 6} y={y(t) + 4} textAnchor="end" className="daily-chart__label">
            {t}
          </text>
        </g>
      ))}

      {days.map((d, i) => {
        const centre = M.left + i * slot + slot / 2
        return (
          <g key={d.day}>
            <title>{`${shortDate(d.day)}: ${d.created} created, ${d.resolved} resolved`}</title>
            <rect
              x={M.left + i * slot}
              y={M.top}
              width={slot}
              height={plotH}
              fill="transparent"
            />
            {d.created > 0 && (
              <rect
                x={centre - barW - 0.5}
                y={y(d.created)}
                width={barW}
                height={baseline - y(d.created)}
                className="daily-chart__bar--created"
              />
            )}
            {d.resolved > 0 && (
              <rect
                x={centre + 0.5}
                y={y(d.resolved)}
                width={barW}
                height={baseline - y(d.resolved)}
                className="daily-chart__bar--resolved"
              />
            )}
          </g>
        )
      })}

      {labelIndexes.map((i) => {
        const anchor =
          n <= 7 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'
        const x =
          anchor === 'start'
            ? M.left
            : anchor === 'end'
              ? W - M.right
              : M.left + i * slot + slot / 2
        return (
          <text
            key={days[i].day}
            x={x}
            y={H - 8}
            textAnchor={anchor}
            className="daily-chart__label"
          >
            {shortDate(days[i].day)}
          </text>
        )
      })}
    </svg>
  )
}
