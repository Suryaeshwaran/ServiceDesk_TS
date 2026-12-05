import { Link } from 'react-router-dom'

export interface BarItem {
  key: string | number
  label: string
  value: number
  note?: string
  to?: string
  muted?: boolean
}

export default function BarList({
  items,
  emptyText,
}: {
  items: BarItem[]
  emptyText: string
}) {
  if (items.length === 0) {
    return <p className="bar-list__empty">{emptyText}</p>
  }

  const max = Math.max(1, ...items.map((i) => i.value))

  return (
    <ul className="bar-list">
      {items.map((item) => (
        <li
          key={item.key}
          className={`bar-list__row${item.muted ? ' is-muted' : ''}`}
        >
          <span className="bar-list__label">
            {item.to ? <Link to={item.to}>{item.label}</Link> : item.label}
            {item.note && <span className="bar-list__note"> &middot; {item.note}</span>}
          </span>
          <span className="bar-list__track" aria-hidden="true">
            <span
              className="bar-list__fill"
              style={{ width: `${(item.value / max) * 100}%` }}
            />
          </span>
          <span className="bar-list__value">{item.value}</span>
        </li>
      ))}
    </ul>
  )
}
