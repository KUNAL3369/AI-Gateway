import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Accounts } from './Accounts'

const mockRefetch = vi.fn()

const MOCK_ACCOUNTS = {
  accounts: [
    { id: 'acc-openai-1', provider: 'openai', enabled: true, status: 'active' as const, requestCount: 5000, errorCount: 2, lastUsed: '2026-07-17T10:00:00Z' },
    { id: 'acc-anthropic-1', provider: 'anthropic', enabled: true, status: 'cooldown' as const, requestCount: 1200, errorCount: 10, lastUsed: '2026-07-16T18:00:00Z' },
    { id: 'acc-google-1', provider: 'google', enabled: false, status: 'disabled' as const, requestCount: 300, errorCount: 0 },
  ],
}

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    if (path === '/api/accounts') {
      return { data: MOCK_ACCOUNTS, loading: false, error: null, refetch: mockRefetch }
    }
    return { data: null, loading: false, error: null, refetch: vi.fn() }
  },
}))

describe('Accounts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<Accounts />)
    expect(screen.getByText('Accounts')).toBeInTheDocument()
  })

  it('shows summary stat cards', () => {
    render(<Accounts />)
    expect(screen.getByText('Total Accounts')).toBeInTheDocument()
    // "Active" appears in stat card label AND status badge
    expect(screen.getAllByText(/Active/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Total Requests')).toBeInTheDocument()
  })

  it('shows correct account count', () => {
    render(<Accounts />)
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('shows account table', () => {
    render(<Accounts />)
    expect(screen.getByText('acc-openai-1')).toBeInTheDocument()
    expect(screen.getByText('acc-anthropic-1')).toBeInTheDocument()
    expect(screen.getByText('acc-google-1')).toBeInTheDocument()
  })

  it('shows providers', () => {
    render(<Accounts />)
    expect(screen.getByText('openai')).toBeInTheDocument()
    expect(screen.getByText('anthropic')).toBeInTheDocument()
    expect(screen.getByText('google')).toBeInTheDocument()
  })

  it('shows status badges', () => {
    render(<Accounts />)
    expect(screen.getAllByText(/Active/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/Cooldown/).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/Disabled/).length).toBeGreaterThanOrEqual(1)
  })

  it('shows request counts', () => {
    render(<Accounts />)
    expect(screen.getByText('5,000')).toBeInTheDocument()
    expect(screen.getByText('1,200')).toBeInTheDocument()
    expect(screen.getByText('300')).toBeInTheDocument()
  })

  it('shows dash for missing lastUsed', () => {
    render(<Accounts />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('refresh button triggers refetch', async () => {
    const user = userEvent.setup()
    render(<Accounts />)
    await user.click(screen.getByText('Refresh'))
    expect(mockRefetch).toHaveBeenCalled()
  })
})
