import logoDark from '@/assets/logo-dark.png'
import logoLight from '@/assets/logo-light.png'
import { cn } from '@/lib/utils'

// Set the size with a width class, for example "w-48". Height follows.
function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('mx-auto block w-48', className)}>
      <img src={logoLight} alt="" className="h-auto w-full dark:hidden" />
      <img src={logoDark} alt="" className="hidden h-auto w-full dark:block" />
    </span>
  )
}

export default BrandLogo
