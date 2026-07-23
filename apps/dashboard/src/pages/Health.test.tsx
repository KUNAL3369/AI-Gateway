import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Health } from './Health'
import { HEALTH_RESPONSE } from '@/test/mocks'

const mockRefetch = vi.fn()

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    if (path === '/api/health/detailed') {
      return { data: HEALTH_RESPONSE, loading: false, error: null, refetch: mockRefetch }
    }
    return { data: null, loading: false, error: null, refetch: vi.fn() }
  },
}))

describe('Health', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<Health />)
    expect(screen.getByText('System Health')).toBeInTheDocument()
  })

  it('shows status badge', () => {
    render(<Health />)
    expect(screen.getByText('Healthy')).toBeInTheDocument()
  })

  it('shows version', () => {
    render(<Health />)
    expect(screen.getByText('v1.2.3')).toBeInTheDocument()
  })

  it('shows uptime formatted', () => {
    render(<Health />)
    // 86400 seconds = 1 day, formatUptime always appends seconds
    // "1d 0s" appears both in main uptime card and Gateway subsystem uptime
    expect(screen.getAllByText('1d 0s').length).toBeGreaterThanOrEqual(1)
  })

  it('shows memory info', () => {
    render(<Health />)
    expect(screen.getByText('45')).toBeInTheDocument()
    expect(screen.getByText('/ 128 MB')).toBeInTheDocument()
    expect(screen.getByText(/RSS: 200 MB/)).toBeInTheDocument()
  })

  it('shows CPU load', () => {
    render(<Health />)
    // "Load: 0.5" appears in health summary bar and as CPU subsystem message
    expect(screen.getAllByText(/Load: 0.5/).length).toBeGreaterThanOrEqual(1)
  })

  it('shows health summary counts', () => {
    render(<Health />)
    expect(screen.getByText(/4 Healthy/)).toBeInTheDocument()
    expect(screen.getByText('1 Degraded')).toBeInTheDocument()
  })

  it('shows all subsystems', () => {
    render(<Health />)
    expect(screen.getByText('Gateway')).toBeInTheDocument()
    expect(screen.getByText('Provider Registry')).toBeInTheDocument()
    expect(screen.getByText('Circuit Breakers')).toBeInTheDocument()
    expect(screen.getByText('Memory')).toBeInTheDocument()
    expect(screen.getByText('CPU')).toBeInTheDocument()
  })

  it('shows subsystem count', () => {
    render(<Health />)
    expect(screen.getByText(/Subsystems \(5\)/)).toBeInTheDocument()
  })

  it('shows subsystem details', () => {
    render(<Health />)
    // Details are inside a hidden lg:block div, text is split across p and span
    // Use text matching function to find the combined text
    const detailsElements = screen.getAllByText((_, element) =>
      element?.textContent?.includes('openCircuits') ?? false
    )
    expect(detailsElements.length).toBeGreaterThanOrEqual(1)
  })

  it('shows subsystem messages', () => {
    render(<Health />)
    expect(screen.getByText('Running')).toBeInTheDocument()
    expect(screen.getByText('3 providers active')).toBeInTheDocument()
  })

  it('refresh button works', async () => {
    const user = userEvent.setup()
    render(<Health />)

    await user.click(screen.getByText('Refresh'))
    expect(mockRefetch).toHaveBeenCalled()
  })

  it('shows external memory when available', () => {
    render(<Health />)
    expect(screen.getByText(/External: 30 MB/)).toBeInTheDocument()
  })
})
