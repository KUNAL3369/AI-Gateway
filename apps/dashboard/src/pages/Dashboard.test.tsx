import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { Dashboard } from './Dashboard'

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    data: {
      totalRequests: 1234,
      errorRate: 1.5,
      avgLatencyMs: 200,
      activeConnections: 10,
    },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/hooks/useEventSource', () => ({
  useEventSource: () => ({
    events: [],
    connected: false,
    error: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    clear: vi.fn(),
  }),
}))

describe('Dashboard', () => {
  it('renders the dashboard page', () => {
    render(
      <BrowserRouter>
        <Dashboard />
      </BrowserRouter>
    )
    // Should render without errors — check for main heading or stats
    expect(document.querySelector('.space-y-6')).toBeInTheDocument()
  })
})
