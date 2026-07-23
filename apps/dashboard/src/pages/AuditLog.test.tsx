import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuditLog } from './AuditLog'
import { AUDIT_ENTRIES } from '@/test/mocks'

const mockRefetch = vi.fn()

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    return { data: { entries: AUDIT_ENTRIES, total: 2 }, loading: false, error: null, refetch: mockRefetch }
  },
}))

describe('AuditLog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<AuditLog />)
    expect(screen.getByText('Security Center')).toBeInTheDocument()
  })

  it('shows audit entries', () => {
    render(<AuditLog />)
    expect(screen.getByText('api_key.create')).toBeInTheDocument()
    expect(screen.getByText('auth.login_failed')).toBeInTheDocument()
  })

  it('shows actor and resource info', () => {
    render(<AuditLog />)
    expect(screen.getByText('admin')).toBeInTheDocument()
    expect(screen.getByText('user1')).toBeInTheDocument()
  })

  it('shows result badges', () => {
    render(<AuditLog />)
    expect(screen.getByText('success')).toBeInTheDocument()
    expect(screen.getByText('failure')).toBeInTheDocument()
  })

  it('shows stat cards', () => {
    render(<AuditLog />)
    expect(screen.getByText('Total Events')).toBeInTheDocument()
    expect(screen.getByText('Failures')).toBeInTheDocument()
    expect(screen.getByText('Successes')).toBeInTheDocument()
  })

  it('shows search bar', () => {
    render(<AuditLog />)
    expect(screen.getByPlaceholderText('Search audit entries...')).toBeInTheDocument()
  })

  it('shows filter options', async () => {
    const user = userEvent.setup()
    render(<AuditLog />)
    // Filters are hidden by default; click the Filters button to reveal them
    await user.click(screen.getByText('Filters'))
    expect(screen.getByText('All Results')).toBeInTheDocument()
  })

  it('shows export buttons', () => {
    render(<AuditLog />)
    expect(screen.getByText('JSON')).toBeInTheDocument()
    expect(screen.getByText('CSV')).toBeInTheDocument()
  })

  it('refresh button works', async () => {
    const user = userEvent.setup()
    render(<AuditLog />)

    await user.click(screen.getByText('Refresh'))
    expect(mockRefetch).toHaveBeenCalled()
  })
})
