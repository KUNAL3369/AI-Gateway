import { useState, useEffect, useCallback, useRef } from 'react'
import { getApiClient } from '@/api/client'

type UseEventSourceReturn<T> = {
  readonly events: readonly T[]
  readonly connected: boolean
  readonly error: string | null
  readonly connect: () => void
  readonly disconnect: () => void
  readonly clear: () => void
}

/**
 * Hook for consuming an SSE (Server-Sent Events) stream.
 *
 * Uses the browser's native EventSource API via a proxy-friendly URL.
 * Automatically reconnects on transient errors.
 */
export function useEventSource<T>(
  path: string,
  options?: {
    readonly maxEvents?: number
    readonly autoConnect?: boolean
  }
): UseEventSourceReturn<T> {
  const [events, setEvents] = useState<readonly T[]>([])
  const [connected, setConnected] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)
  const sourceRef = useRef<EventSource | null>(null)
  const maxEvents = options?.maxEvents ?? 200
  const autoConnect = options?.autoConnect ?? false

  const disconnect = useCallback((): void => {
    if (sourceRef.current != null) {
      sourceRef.current.close()
      sourceRef.current = null
    }
    setConnected(false)
  }, [])

  const connect = useCallback((): void => {
    disconnect()

    // Build the full URL using the same base as the API client
    const base = getApiClient().getBaseUrl?.() ?? ''
    const url = `${base}${path}`

    try {
      const source = new EventSource(url)
      sourceRef.current = source

      source.onopen = (): void => {
        setConnected(true)
        setError(null)
      }

      source.onmessage = (event: MessageEvent): void => {
        try {
          const data = JSON.parse(event.data) as T
          setEvents((prev) => {
            const next = [...prev, data]
            return next.length > maxEvents ? next.slice(-maxEvents) : next
          })
        } catch {
          // Non-JSON message — ignore
        }
      }

      source.onerror = (): void => {
        setConnected(false)
        setError('Connection lost')
        // EventSource auto-reconnects; we just track the state
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to connect')
    }
  }, [path, maxEvents, disconnect])

  const clear = useCallback((): void => {
    setEvents([])
  }, [])

  // Auto-connect on mount if requested
  useEffect(() => {
    if (autoConnect) {
      connect()
    }
    return disconnect
  }, [autoConnect, connect, disconnect])

  return { events, connected, error, connect, disconnect, clear }
}
