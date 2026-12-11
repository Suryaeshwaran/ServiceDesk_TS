import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Routes } from 'react-router-dom'
import { vi } from 'vitest'
import { ThemeContext } from '../themeContext'

interface Options {
  // Where the browser starts, for example "/portal"
  route?: string
}

// Wraps a page in the router and the theme, like main.tsx does for the real app
export function renderWithRouter(ui: ReactNode, { route = '/' }: Options = {}) {
  return render(
    <ThemeContext.Provider value={{ theme: 'light', toggleTheme: vi.fn() }}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </ThemeContext.Provider>,
  )
}

// Renders <Routes> so tests can check where the browser ends up
export function renderRoutes(
  routes: ReactNode,
  { route = '/' }: Options = {},
) {
  return renderWithRouter(<Routes>{routes}</Routes>, { route })
}

export function Page({ name }: { name: string }) {
  return <p>{name}</p>
}
