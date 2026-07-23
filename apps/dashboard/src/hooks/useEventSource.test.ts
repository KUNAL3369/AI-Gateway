import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useEventSource } from './useEventSource'

// Mock EventSource
class MockEventSource {
  url: string
  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: (() => void) | null = null
  readyState = 0

  constructor(url: string) {
    this.url = url
    this.readyState = 1 // OPEN
  }

  close(): void {
    this.readyState = 2 // CLOSED
  }

  simulateOpen(): void {
    this.onopen?.()
  }

  simulateMessage(data: string): void {
    this.onmessage?.(new MessageEvent('message', { data }))
  }

  simulateError(): void {
    this.onerror?.()
  }
}

let mockInstance: MockEventSource | null = null

vi.mock('@/api/client', () => ({
  getApiClient: () => ({
    getBaseUrl: () => 'http://localhost:8080',
  }),
}))

describe('useEventSource', () => {
  beforeEach(() => {
    mockInstance = null
    vi.stubGlobal('EventSource', class extends MockEventSource {
      constructor(url: string) {
        super(url)
        mockInstance = this
      }
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts disconnected', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    expect(result.current.connected).toBe(false)
    expect(result.current.events).toEqual([])
    expect(result.current.error).toBeNull()
  })

  it('connects on connect call', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    expect(mockInstance).not.toBeNull()
    expect(mockInstance?.url).toBe('http://localhost:8080/api/sse')
  })

  it('handles open event', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    act(() => {
      mockInstance?.simulateOpen()
    })

    expect(result.current.connected).toBe(true)
    expect(result.current.error).toBeNull()
  })

  it('receives and parses messages', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    act(() => {
      mockInstance?.simulateOpen()
    })

    act(() => {
      mockInstance?.simulateMessage(JSON.stringify({ type: 'test', data: 'hello' }))
    })

    expect(result.current.events).toHaveLength(1)
    expect(result.current.events[0]).toEqual({ type: 'test', data: 'hello' })
  })

  it('handles error event', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    act(() => {
      mockInstance?.simulateError()
    })

    expect(result.current.connected).toBe(false)
    expect(result.current.error).toBe('Connection lost')
  })

  it('clears events', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    act(() => {
      mockInstance?.simulateMessage(JSON.stringify({ type: 'test' }))
    })

    expect(result.current.events).toHaveLength(1)

    act(() => {
      result.current.clear()
    })

    expect(result.current.events).toHaveLength(0)
  })

  it('disconnects and closes EventSource', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    const closeSpy = vi.spyOn(mockInstance!, 'close')

    act(() => {
      result.current.disconnect()
    })

    expect(closeSpy).toHaveBeenCalled()
    expect(result.current.connected).toBe(false)
  })

  it('respects maxEvents limit', () => {
    const { result } = renderHook(() =>
      useEventSource('/api/sse', { maxEvents: 3 })
    )

    act(() => {
      result.current.connect()
    })

    for (let i = 0; i < 5; i++) {
      act(() => {
        mockInstance?.simulateMessage(JSON.stringify({ id: i }))
      })
    }

    expect(result.current.events).toHaveLength(3)
    // Should keep the last 3
    expect(result.current.events[0]).toEqual({ id: 2 })
    expect(result.current.events[1]).toEqual({ id: 3 })
    expect(result.current.events[2]).toEqual({ id: 4 })
  })

  it('ignores non-JSON messages', () => {
    const { result } = renderHook(() => useEventSource('/api/sse'))

    act(() => {
      result.current.connect()
    })

    act(() => {
      mockInstance?.simulateMessage('not json {{{')
    })

    expect(result.current.events).toHaveLength(0)
  })

  it('auto-connects when autoConnect is true', () => {
    renderHook(() =>
      useEventSource('/api/sse', { autoConnect: true })
    )

    expect(mockInstance).not.toBeNull()
  })
})
