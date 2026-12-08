import { Circle, CircleCheck, CircleDot, Clock, Lock, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const STYLES: Record<string, { icon: LucideIcon; className: string }> = {
  Open: { icon: Circle, className: 'border-input text-foreground' },
  'In Progress': { icon: CircleDot, className: 'border-primary/40 bg-primary/5 text-primary' },
  Pending: { icon: Clock, className: 'border-warning/40 bg-warning/10 text-warning' },
  Resolved: { icon: CircleCheck, className: 'border-success/40 bg-success/10 text-success' },
  Closed: { icon: Lock, className: 'border-transparent bg-muted text-muted-foreground' },
}

function StatusBadge({ status, className }: { status: string; className?: string }) {
  const { icon: Icon, className: colour } = STYLES[status] ?? STYLES.Open

  return (
    <Badge variant="outline" className={cn(colour, className)}>
      <Icon aria-hidden="true" />
      {status}
    </Badge>
  )
}

export default StatusBadge
