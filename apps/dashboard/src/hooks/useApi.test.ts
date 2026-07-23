import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useApi } from './useApi'

const mockGet = vi.fn()

vi.mock('@/api/client', () => ({
  getApiClient: () => ({
    get: mockGet,
  }),
}))

describe('useApi', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('starts in loading state', () => {
    mockGet.mockReturnValue(new Promise(() => {})) // never resolves

    const { result } = renderHook(() => useApi<{ data: string }>('/api/test'))

    expect(result.current.loading).toBe(true)
    expect(result.current.data).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('fetches data successfully', async () => {
    const mockData = { data: 'hello' }
    mockGet.mockResolvedValue({ data: mockData, error: null, status: 200 })

    const { result } = renderHook(() => useApi<{ data: string }>('/api/test'))

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.data).toEqual(mockData)
    expect(result.current.error).toBeNull()
    expect(mockGet).toHaveBeenCalledWith('/api/test')
  })

  it('handles fetch error', async () => {
    mockGet.mockResolvedValue({ data: null, error: 'Not found', status: 404 })

    const { result } = renderHook(() => useApi<{ data: string }>('/api/missing'))

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(result.current.data).toBeNull()
    expect(result.current.error).toBe('Not found')
  })

  it('refetch increments trigger and re-fetches', async () => {
    const mockData = { data: 'hello' }
    mockGet.mockResolvedValue({ data: mockData, error: null, status: 200 })

    const { result } = renderHook(() => useApi<{ data: string }>('/api/test'))

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })

    expect(mockGet).toHaveBeenCalledTimes(1)

    mockGet.mockResolvedValue({ data: { data: 'updated' }, error: null, status: 200 })

    result.current.refetch()

    await waitFor(() => {
      expect(mockGet).toHaveBeenCalledTimes(2)
    })
  })

  it('calls the correct API path', async () => {
    mockGet.mockResolvedValue({ data: null, error: null, status: 200 })

    renderHook(() => useApi<{ items: string[] }>('/api/items'))

    expect(mockGet).toHaveBeenCalledWith('/api/items')
  })
})
