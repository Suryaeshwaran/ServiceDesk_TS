import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

// The browser's own dropdown, styled to match. Allows an empty "All" option.
function NativeSelect({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export default NativeSelect
