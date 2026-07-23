import { render, type RenderOptions } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

function AllProviders({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <BrowserRouter>{children}</BrowserRouter>
}

function renderWithRouter(
  ui: ReactElement,
  options?: Omit<RenderOptions, 'wrapper'>
): ReturnType<typeof render> {
  return render(ui, { wrapper: AllProviders, ...options })
}

export { renderWithRouter }
