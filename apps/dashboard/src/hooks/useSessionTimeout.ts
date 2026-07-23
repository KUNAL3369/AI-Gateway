import { useEffect, useCallback } from 'react'

const SESSION_TIMEOUT_MS = 30 * 60 * 1000 // 30 minutes
const WARNING_MS = 5 * 60 * 1000 // Show warning 5 minutes before timeout

type SessionTimeoutOptions = {
  readonly timeoutMs?: number
  readonly onTimeout?: () => void
  readonly onWarning?: () => void
  readonly enabled?: boolean
}

/**
 * Session timeout hook that logs out the user after inactivity.
 *
 * - Tracks user activity (mouse, keyboard, touch events)
 * - Shows warning before timeout
 * - Auto-logs out on timeout
 * - Resets timer on user activity
 */
export function useSessionTimeout(options: SessionTimeoutOptions = {}): void {
  const {
    timeoutMs = SESSION_TIMEOUT_MS,
    onTimeout,
    onWarning,
    enabled = true
  } = options

  const handleTimeout = useCallback((): void => {
    localStorage.removeItem('aigateway_api_key')
    if (onTimeout != null) {
      onTimeout()
    } else {
      window.location.href = '/dashboard/login'
    }
  }, [onTimeout])

  const handleWarning = useCallback((): void => {
    if (onWarning != null) {
      onWarning()
    }
  }, [onWarning])

  useEffect(() => {
    if (!enabled) return

    let timeoutId: ReturnType<typeof setTimeout> | undefined
    let warningId: ReturnType<typeof setTimeout> | undefined

    const resetTimer = (): void => {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
      if (warningId !== undefined) clearTimeout(warningId)

      // Set warning before timeout
      warningId = setTimeout(handleWarning, timeoutMs - WARNING_MS)
      // Set actual timeout
      timeoutId = setTimeout(handleTimeout, timeoutMs)
    }

    const activityEvents = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart']

    for (const event of activityEvents) {
      document.addEventListener(event, resetTimer, { passive: true })
    }

    // Start the timer
    resetTimer()

    return () => {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
      if (warningId !== undefined) clearTimeout(warningId)
      for (const event of activityEvents) {
        document.removeEventListener(event, resetTimer)
      }
    }
  }, [timeoutMs, handleTimeout, handleWarning, enabled])
}
