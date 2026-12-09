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
    return <p className="text-sm text-muted-foreground">{emptyText}</p>
  }

  const max = Math.max(1, ...items.map((i) => i.value))

  return (
    <ul className="space-y-3 text-sm">
      {items.map((item) => (
        <li key={item.key} className={item.muted ? 'text-muted-foreground' : undefined}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">
              {item.to ? (
                <Link to={item.to} className="font-medium text-primary hover:underline">
                  {item.label}
                </Link>
              ) : (
                item.label
              )}
              {item.note && <span className="text-muted-foreground"> &middot; {item.note}</span>}
            </span>
            <span className="font-medium tabular-nums">{item.value}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-chart-1"
              style={{ width: `${(item.value / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
