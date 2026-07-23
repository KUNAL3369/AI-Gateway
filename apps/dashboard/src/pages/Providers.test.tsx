import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Providers } from './Providers'
import { PROVIDERS_RESPONSE } from '@/test/mocks'

const mockRefetch = vi.fn()
const mockGet = vi.fn()

vi.mock('@/api/client', () => ({
  getApiClient: () => ({
    get: mockGet,
    post: vi.fn().mockResolvedValue({ data: { success: true }, error: null, status: 200 }),
  }),
}))

// Mock useApi to control data
vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    if (path === '/api/providers') {
      return {
        data: PROVIDERS_RESPONSE,
        loading: false,
        error: null,
        refetch: mockRefetch,
      }
    }
    return { data: null, loading: false, error: null, refetch: vi.fn() }
  },
}))

describe('Providers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGet.mockResolvedValue({
      data: {
        id: 'openai',
        type: 'openai',
        enabled: true,
        healthy: true,
        baseUrl: 'https://api.openai.com',
        models: ['gpt-4'],
        accounts: [{ id: 'acc-1', enabled: true }],
        accountCount: 1,
        health: {
          lastSuccessAt: '2026-07-17T10:00:00Z',
          lastFailureAt: undefined,
          consecutiveFailures: 0,
          consecutiveSuccesses: 42,
          totalRequests: 1000,
          totalErrors: 23,
          errorRate: 2.3,
          avgLatencyMs: 150,
          p50Latency: 120,
          p95Latency: 350,
          p99Latency: 800,
          circuitState: 'closed',
          retryCount: 5,
        },
        uptime: 86400,
        dailyCost: 12.5,
        monthlyCost: 340,
        tokensToday: 500000,
        tokensThisMonth: 12000000,
      },
      error: null,
      status: 200,
    })
  })

  it('renders the page title', () => {
    render(<Providers />)
    expect(screen.getByText('Providers')).toBeInTheDocument()
  })

  it('shows provider list', () => {
    render(<Providers />)
    // Provider id appears as both a bold span and a type span
    const openaiElements = screen.getAllByText('openai')
    expect(openaiElements.length).toBeGreaterThanOrEqual(2)
    const anthropicElements = screen.getAllByText('anthropic')
    expect(anthropicElements.length).toBeGreaterThanOrEqual(1)
  })

  it('shows status badges', () => {
    render(<Providers />)
    const enabledBadges = screen.getAllByText('Enabled')
    const disabledBadges = screen.getAllByText('Disabled')
    expect(enabledBadges.length).toBeGreaterThanOrEqual(2)
    expect(disabledBadges.length).toBeGreaterThanOrEqual(1)
  })

  it('shows model tags', () => {
    render(<Providers />)
    expect(screen.getByText('gpt-4')).toBeInTheDocument()
    expect(screen.getByText('claude-3-opus')).toBeInTheDocument()
  })

  it('truncates models > 3 and shows +N', () => {
    render(<Providers />)
    expect(screen.getByText('+1')).toBeInTheDocument()
  })

  it('clicking a provider opens detail panel', async () => {
    const user = userEvent.setup()
    render(<Providers />)

    // Click the row (use the bold font-medium span for the id)
    const openaiBold = screen.getAllByText('openai')[0]!
    await user.click(openaiBold)

    await waitFor(() => {
      expect(screen.getByText('Total Requests')).toBeInTheDocument()
    })

    expect(screen.getByText('1,000')).toBeInTheDocument()
    expect(screen.getByText('2.3%')).toBeInTheDocument()
    expect(screen.getByText('150ms')).toBeInTheDocument()
    expect(screen.getByText('closed')).toBeInTheDocument()
  })

  it('shows operation buttons in detail panel', async () => {
    const user = userEvent.setup()
    render(<Providers />)

    const openaiBold = screen.getAllByText('openai')[0]!
    await user.click(openaiBold)

    await waitFor(() => {
      expect(screen.getByText('Disable')).toBeInTheDocument()
    })

    expect(screen.getByText('Health Check')).toBeInTheDocument()
    expect(screen.getByText('Reset Circuit')).toBeInTheDocument()
    expect(screen.getByText('Clear Cache')).toBeInTheDocument()
  })

  it('refresh button triggers refetch', async () => {
    const user = userEvent.setup()
    render(<Providers />)

    await user.click(screen.getByText('Refresh'))
    expect(mockRefetch).toHaveBeenCalled()
  })

  it('shows account list in detail', async () => {
    const user = userEvent.setup()
    render(<Providers />)

    const openaiBold = screen.getAllByText('openai')[0]!
    await user.click(openaiBold)

    await waitFor(() => {
      expect(screen.getByText('acc-1')).toBeInTheDocument()
    })
  })
})
