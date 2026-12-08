import { ArrowDown, ArrowUp, Minus, OctagonAlert, type LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const STYLES: Record<string, { icon: LucideIcon; className: string }> = {
  Critical: { icon: OctagonAlert, className: 'border-destructive/40 bg-destructive/10 text-destructive' },
  High: { icon: ArrowUp, className: 'border-warning/40 bg-warning/10 text-warning' },
  Medium: { icon: Minus, className: 'border-transparent bg-muted text-foreground' },
  Low: { icon: ArrowDown, className: 'border-transparent bg-muted text-muted-foreground' },
}

function PriorityBadge({ priority, className }: { priority: string; className?: string }) {
  const { icon: Icon, className: colour } = STYLES[priority] ?? STYLES.Medium

  return (
    <Badge variant="outline" className={cn(colour, className)}>
      <Icon aria-hidden="true" />
      {priority}
    </Badge>
  )
}

export default PriorityBadge
