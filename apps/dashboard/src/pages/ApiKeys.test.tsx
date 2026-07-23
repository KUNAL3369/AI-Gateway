import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiKeys } from './ApiKeys'

const mockRefetch = vi.fn()

const MOCK_KEYS = {
  keys: [
    { id: 'key-1', name: 'Production Key', keyPreview: 'sk-abc...xyz', scopes: ['admin'], createdAt: '2026-07-01', lastUsed: '2026-07-17', enabled: true },
    { id: 'key-2', name: 'Dev Key', keyPreview: 'sk-dev...000', scopes: ['developer'], createdAt: '2026-07-10', lastUsed: '2026-07-15', enabled: false },
  ],
}

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    if (path === '/api/keys') {
      return { data: MOCK_KEYS, loading: false, error: null, refetch: mockRefetch }
    }
    return { data: null, loading: false, error: null, refetch: vi.fn() }
  },
}))

vi.mock('@/api/client', () => ({
  getApiClient: () => ({
    post: vi.fn().mockResolvedValue({ data: { success: true }, error: null, status: 200 }),
    delete: vi.fn().mockResolvedValue({ data: { success: true }, error: null, status: 200 }),
  }),
}))

describe('ApiKeys', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<ApiKeys />)
    expect(screen.getByText('API Key Management')).toBeInTheDocument()
  })

  it('shows key list', () => {
    render(<ApiKeys />)
    expect(screen.getByText('Production Key')).toBeInTheDocument()
    expect(screen.getByText('Dev Key')).toBeInTheDocument()
  })

  it('shows key previews', () => {
    render(<ApiKeys />)
    expect(screen.getByText('sk-abc...xyz')).toBeInTheDocument()
    expect(screen.getByText('sk-dev...000')).toBeInTheDocument()
  })

  it('shows stat cards', () => {
    render(<ApiKeys />)
    expect(screen.getByText('Total Keys')).toBeInTheDocument()
    expect(screen.getByText('Selected')).toBeInTheDocument()
  })

  it('shows status for enabled/disabled keys', () => {
    render(<ApiKeys />)
    // "Active" appears in stat card label AND key status badge; "Disabled" appears in both too
    expect(screen.getAllByText('Active').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Disabled').length).toBeGreaterThanOrEqual(1)
  })

  it('shows new key form button', () => {
    render(<ApiKeys />)
    expect(screen.getByText('Create Key')).toBeInTheDocument()
  })

  it('shows scope badges', () => {
    render(<ApiKeys />)
    expect(screen.getByText(/Scopes: admin/)).toBeInTheDocument()
    expect(screen.getByText(/Scopes: developer/)).toBeInTheDocument()
  })

  it('shows refresh button', () => {
    render(<ApiKeys />)
    expect(screen.getByText('Refresh')).toBeInTheDocument()
  })

  it('refresh triggers refetch', async () => {
    const user = userEvent.setup()
    render(<ApiKeys />)

    await user.click(screen.getByText('Refresh'))
    expect(mockRefetch).toHaveBeenCalled()
  })

  it('shows last used date', () => {
    render(<ApiKeys />)
    expect(screen.getByText(/2026-07-17/)).toBeInTheDocument()
  })
})
