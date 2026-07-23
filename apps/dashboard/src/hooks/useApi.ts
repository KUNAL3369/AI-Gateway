import { useState, useEffect, useCallback } from 'react'
import { getApiClient } from '@/api/client'

export type UseApiReturn<T> = {
  readonly data: T | null
  readonly loading: boolean
  readonly error: string | null
  readonly refetch: () => void
}

export function useApi<T>(path: string): UseApiReturn<T> {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [trigger, setTrigger] = useState<number>(0)

  const refetch = useCallback((): void => {
    setTrigger((prev) => prev + 1)
  }, [])

  useEffect(() => {
    let cancelled = false

    async function fetchData(): Promise<void> {
      setLoading(true)
      setError(null)

      const response = await getApiClient().get<T>(path)

      if (!cancelled) {
        if (response.error != null) {
          setError(response.error)
        } else {
          setData(response.data)
        }
        setLoading(false)
      }
    }

    void fetchData()
    return () => { cancelled = true }
  }, [path, trigger])

  return { data, loading, error, refetch }
}
