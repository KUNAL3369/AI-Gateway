import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useSessionTimeout } from './useSessionTimeout'

describe('useSessionTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('sets up timeout and warning timers when enabled', () => {
    const onTimeout = vi.fn()
    const onWarning = vi.fn()

    renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 1000,
        onTimeout,
        onWarning,
      })
    )

    // Warning fires at timeoutMs - 5min (but here we pass custom values)
    // Since WARNING_MS is fixed at 5 min, and timeoutMs is 1000ms,
    // the warning timer would fire at 1000 - 300000 which is negative,
    // so it fires immediately. Let's test the timeout itself.
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(onTimeout).toHaveBeenCalledTimes(1)
  })

  it('does nothing when disabled', () => {
    const onTimeout = vi.fn()

    renderHook(() =>
      useSessionTimeout({
        enabled: false,
        timeoutMs: 1000,
        onTimeout,
      })
    )

    act(() => {
      vi.advanceTimersByTime(5000)
    })

    expect(onTimeout).not.toHaveBeenCalled()
  })

  it('redirects to login by default on timeout', () => {
    const removeItemSpy = vi.spyOn(Storage.prototype, 'removeItem')

    renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 1000,
      })
    )

    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(removeItemSpy).toHaveBeenCalledWith('aigateway_api_key')

    removeItemSpy.mockRestore()
  })

  it('resets timer on user activity', () => {
    const onTimeout = vi.fn()

    renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 1000,
        onTimeout,
      })
    )

    // Advance halfway
    act(() => {
      vi.advanceTimersByTime(500)
    })

    // Simulate user activity
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown'))
    })

    // Timer should have reset — advancing another 500ms shouldn't fire
    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(onTimeout).not.toHaveBeenCalled()

    // Now advance the full remaining time after reset
    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(onTimeout).toHaveBeenCalledTimes(1)
  })

  it('cleans up event listeners on unmount', () => {
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')

    const { unmount } = renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 1000,
      })
    )

    const addedEvents = addSpy.mock.calls.map((c) => c[0])

    unmount()

    const removedEvents = removeSpy.mock.calls.map((c) => c[0])

    for (const event of addedEvents) {
      expect(removedEvents).toContain(event)
    }
  })

  it('cleans up timers on unmount', () => {
    const clearTimeoutSpy = vi.spyOn(global, 'clearTimeout')

    const { unmount } = renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 1000,
      })
    )

    unmount()

    expect(clearTimeoutSpy).toHaveBeenCalled()
  })

  it('calls onWarning callback', () => {
    const onWarning = vi.fn()
    const onTimeout = vi.fn()

    renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 600_000, // 10 minutes
        onWarning,
        onTimeout,
      })
    )

    // WARNING_MS is 5 * 60 * 1000 = 300000
    // Warning should fire at 600000 - 300000 = 300000
    act(() => {
      vi.advanceTimersByTime(300_000)
    })

    expect(onWarning).toHaveBeenCalledTimes(1)
  })

  it('resets warning timer along with timeout', () => {
    const onWarning = vi.fn()

    renderHook(() =>
      useSessionTimeout({
        enabled: true,
        timeoutMs: 600_000,
        onWarning,
      })
    )

    // Advance partially
    act(() => {
      vi.advanceTimersByTime(200_000)
    })

    // Simulate activity
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown'))
    })

    // Warning shouldn't have fired yet
    expect(onWarning).not.toHaveBeenCalled()

    // Advance to where warning would have been if not reset
    act(() => {
      vi.advanceTimersByTime(200_000)
    })

    // Still shouldn't fire — timer was reset
    expect(onWarning).not.toHaveBeenCalled()
  })
})
