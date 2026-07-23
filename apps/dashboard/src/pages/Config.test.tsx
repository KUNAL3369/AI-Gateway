import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Config } from './Config'

const mockRefetch = vi.fn()

vi.mock('@/hooks/useApi', () => ({
  useApi: (path: string) => {
    if (path === '/api/config') {
      return {
        data: { server: { host: '0.0.0.0', port: 8080 }, providers: { openai: { enabled: true } } },
        loading: false,
        error: null,
        refetch: mockRefetch,
      }
    }
    if (path === '/api/config/versions') {
      return {
        data: { versions: [] },
        loading: false,
        error: null,
        refetch: vi.fn(),
      }
    }
    return { data: null, loading: false, error: null, refetch: vi.fn() }
  },
}))

vi.mock('@/api/client', () => ({
  getApiClient: () => ({
    put: vi.fn().mockResolvedValue({ data: { success: true }, error: null, status: 200 }),
    post: vi.fn().mockResolvedValue({ data: { valid: true, errors: [], warnings: [] }, error: null, status: 200 }),
  }),
}))

describe('Config', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders page title', () => {
    render(<Config />)
    expect(screen.getByText('Configuration Management')).toBeInTheDocument()
  })

  it('shows all tabs', () => {
    render(<Config />)
    expect(screen.getByText('Editor')).toBeInTheDocument()
    expect(screen.getByText('Validate')).toBeInTheDocument()
    expect(screen.getByText('Versions')).toBeInTheDocument()
    expect(screen.getByText('Diff')).toBeInTheDocument()
  })

  it('shows config sections', () => {
    render(<Config />)
    // Config section keys are rendered with CSS capitalize class
    expect(screen.getByText('server')).toBeInTheDocument()
    expect(screen.getByText('providers')).toBeInTheDocument()
  })

  it('shows JSON editor in editor tab', () => {
    render(<Config />)
    const textarea = screen.getByRole('textbox')
    expect(textarea).toBeInTheDocument()
  })

  it('shows action buttons', () => {
    render(<Config />)
    expect(screen.getByText('Reload')).toBeInTheDocument()
    expect(screen.getByText('Export')).toBeInTheDocument()
    expect(screen.getByText('Validate & Save')).toBeInTheDocument()
  })

  it('shows file name', () => {
    render(<Config />)
    expect(screen.getByText('gateway.config.json')).toBeInTheDocument()
  })

  it('switches to validate tab', async () => {
    const user = userEvent.setup()
    render(<Config />)

    await user.click(screen.getByText('Validate'))
    expect(screen.getByText('Run Validation')).toBeInTheDocument()
  })

  it('switches to versions tab', async () => {
    const user = userEvent.setup()
    render(<Config />)

    await user.click(screen.getByText('Versions'))
    expect(screen.getByText('Configuration Version History')).toBeInTheDocument()
    expect(screen.getByText('No configuration versions recorded yet.')).toBeInTheDocument()
  })

  it('switches to diff tab', async () => {
    const user = userEvent.setup()
    render(<Config />)

    await user.click(screen.getByText('Diff'))
    expect(screen.getByText('Base Config (JSON)')).toBeInTheDocument()
    expect(screen.getByText('Compare Configs')).toBeInTheDocument()
  })
})
