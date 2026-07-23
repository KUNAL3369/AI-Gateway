import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { LiveRequests } from './LiveRequests'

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

describe('LiveRequests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<LiveRequests />)
    expect(screen.getByText('Live Requests')).toBeInTheDocument()
  })

  it('shows connection status', () => {
    render(<LiveRequests />)
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
  })

  it('shows action buttons', () => {
    render(<LiveRequests />)
    expect(screen.getByText('Connect')).toBeInTheDocument()
  })

  it('shows zero events when disconnected', () => {
    render(<LiveRequests />)
    expect(screen.getByText('Disconnected')).toBeInTheDocument()
    expect(screen.getByText('Auto-scroll')).toBeInTheDocument()
  })
})
