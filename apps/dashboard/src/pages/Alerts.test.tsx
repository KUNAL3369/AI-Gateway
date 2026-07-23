import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Alerts } from './Alerts'
import { ALERTS_RULES_RESPONSE, ALERTS_HISTORY_RESPONSE } from '@/test/mocks'

const mockRefetchRules = vi.fn()
const mockRefetchHistory = vi.fn()

let apiCallCount = 0

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    apiCallCount++
    if (path === '/api/alerts/rules') {
      return { data: ALERTS_RULES_RESPONSE, loading: false, error: null, refetch: mockRefetchRules }
    }
    if (path === '/api/alerts/history') {
      return { data: ALERTS_HISTORY_RESPONSE, loading: false, error: null, refetch: mockRefetchHistory }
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

describe('Alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiCallCount = 0
  })

  it('renders page title', () => {
    render(<Alerts />)
    expect(screen.getByText('Alert Center')).toBeInTheDocument()
  })

  it('shows summary cards', () => {
    render(<Alerts />)
    expect(screen.getByText('Active Rules')).toBeInTheDocument()
    expect(screen.getByText('Critical Alerts')).toBeInTheDocument()
    expect(screen.getByText('Warning Alerts')).toBeInTheDocument()
    expect(screen.getByText('Acknowledged')).toBeInTheDocument()
  })

  it('displays correct counts', () => {
    render(<Alerts />)
    // 2 active rules
    expect(screen.getByText('2')).toBeInTheDocument()
    // 1 unacknowledged critical + 1 acknowledged = two elements with "1"
    const ones = screen.getAllByText('1')
    expect(ones.length).toBeGreaterThanOrEqual(2)
  })

  it('shows rules tab by default', () => {
    render(<Alerts />)
    expect(screen.getByText(/Rules \(2\)/)).toBeInTheDocument()
    expect(screen.getByText('High Error Rate')).toBeInTheDocument()
    expect(screen.getByText('High Latency')).toBeInTheDocument()
  })

  it('displays severity badges', () => {
    render(<Alerts />)
    expect(screen.getByText('Critical')).toBeInTheDocument()
    expect(screen.getByText('Warning')).toBeInTheDocument()
  })

  it('switches to history tab', async () => {
    const user = userEvent.setup()
    render(<Alerts />)

    await user.click(screen.getByText(/History/))

    expect(screen.getByText('High Error Rate')).toBeInTheDocument()
    expect(screen.getByText('Error rate exceeded 5%')).toBeInTheDocument()
  })

  it('shows create form when New Rule button is clicked', async () => {
    const user = userEvent.setup()
    render(<Alerts />)

    await user.click(screen.getByText('New Rule'))

    expect(screen.getByText('Create Alert Rule')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Rule name')).toBeInTheDocument()
  })

  it('refresh button triggers both refetches', async () => {
    const user = userEvent.setup()
    render(<Alerts />)

    await user.click(screen.getByText('Refresh'))
    expect(mockRefetchRules).toHaveBeenCalled()
    expect(mockRefetchHistory).toHaveBeenCalled()
  })
})
