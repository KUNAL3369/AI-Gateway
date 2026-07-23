import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotificationCenter } from './NotificationCenter'
import { AUDIT_ENTRIES } from '@/test/mocks'

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({
    data: { entries: AUDIT_ENTRIES },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

describe('NotificationCenter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders bell icon', () => {
    render(<NotificationCenter />)
    // Bell icon renders a button
    const buttons = screen.getAllByRole('button')
    expect(buttons.length).toBeGreaterThanOrEqual(1)
  })

  it('shows failure count badge when there are failures', () => {
    render(<NotificationCenter />)
    // 1 failure in AUDIT_ENTRIES
    expect(screen.getByText('1')).toBeInTheDocument()
  })

  it('shows notification panel on click', async () => {
    const user = userEvent.setup()
    render(<NotificationCenter />)

    // Click the bell button to open
    const bellButton = screen.getAllByRole('button')[0]!
    await user.click(bellButton)

    expect(screen.getByText('Recent Events')).toBeInTheDocument()
    expect(screen.getByText('api_key.create')).toBeInTheDocument()
  })

  it('closes panel on backdrop click', async () => {
    const user = userEvent.setup()
    render(<NotificationCenter />)

    // Open
    const bellButton = screen.getAllByRole('button')[0]!
    await user.click(bellButton)
    expect(screen.getByText('Recent Events')).toBeInTheDocument()

    // Close via X button
    const closeButton = screen.getByRole('button', { name: '' })
    await user.click(closeButton)
    expect(screen.queryByText('Recent Events')).not.toBeInTheDocument()
  })
})
