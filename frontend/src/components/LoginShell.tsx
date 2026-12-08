import type { ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import BrandLogo from './BrandLogo'
import ProductName from './ProductName'
import ThemeToggle from './ThemeToggle'

interface LoginShellProps {
  title: string
  description?: string
  children: ReactNode
}

// Shared frame of the two login screens. These are the only screens with the logo.
function LoginShell({ title, description, children }: LoginShellProps) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-4 py-16">
      <ThemeToggle className="fixed top-4 right-4" />
      <BrandLogo className="mb-4 w-56" />
      <ProductName icon={false} className="mb-8 text-3xl font-bold" />

      <Card className="w-full max-w-sm text-left">
        <CardContent>
          <h1 className="text-xl font-semibold">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          <div className="mt-6">{children}</div>
        </CardContent>
      </Card>
    </main>
  )
}

export default LoginShell
