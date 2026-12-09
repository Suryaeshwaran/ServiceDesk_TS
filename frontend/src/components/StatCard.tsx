import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface StatCardProps {
  value: ReactNode
  label: ReactNode
  // With "to", the whole card is a link
  to?: string
}

function StatCard({ value, label, to }: StatCardProps) {
  const className = 'flex flex-col items-start gap-1 rounded-xl border bg-card p-4'
  const content = (
    <>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </>
  )

  return to ? (
    <Link to={to} className={`${className} hover:border-primary hover:bg-accent`}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  )
}

export default StatCard
