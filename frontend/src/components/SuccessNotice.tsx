import { CircleCheck } from 'lucide-react'
import type { ReactNode } from 'react'

// Green confirmation message (role="status")
function SuccessNotice({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-left text-sm text-success"
    >
      <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
      <p className="min-w-0 flex-1 break-words">{children}</p>
    </div>
  )
}

export default SuccessNotice
