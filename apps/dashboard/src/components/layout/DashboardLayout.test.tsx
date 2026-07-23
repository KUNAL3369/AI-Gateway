import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { DashboardLayout } from './DashboardLayout'

// Mock the session timeout hook to avoid real timers
vi.mock('@/hooks/useSessionTimeout', () => ({
  useSessionTimeout: vi.fn(),
}))

// Mock matchMedia for jsdom
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Routes>
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<div>Test Content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

describe('DashboardLayout', () => {
  it('renders the sidebar', () => {
    renderLayout()
    expect(screen.getByText('AIGateway')).toBeInTheDocument()
  })

  it('renders child content', () => {
    renderLayout()
    expect(screen.getByText('Test Content')).toBeInTheDocument()
  })
})
