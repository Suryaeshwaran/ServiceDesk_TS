import { LifeBuoy } from 'lucide-react'
import { cn } from '@/lib/utils'

function ProductName({ icon = true, className }: { icon?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 font-semibold whitespace-nowrap', className)}>
      {icon && <LifeBuoy aria-hidden="true" className="size-5 text-primary" />}
      Service Desk
    </span>
  )
}

export default ProductName
