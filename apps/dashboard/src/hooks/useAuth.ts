import { useState, useCallback } from 'react'
import { getApiClient, resetApiClient } from '@/api/client'

type UseAuthReturn = {
  readonly isAuthenticated: boolean
  readonly login: (apiKey: string) => void
  readonly logout: () => void
}

export function useAuth(): UseAuthReturn {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return localStorage.getItem('aigateway_api_key') != null
  })

  const login = useCallback((apiKey: string): void => {
    localStorage.setItem('aigateway_api_key', apiKey)
    getApiClient().setApiKey(apiKey)
    setIsAuthenticated(true)
  }, [])

  const logout = useCallback((): void => {
    localStorage.removeItem('aigateway_api_key')
    resetApiClient()
    setIsAuthenticated(false)
  }, [])

  return { isAuthenticated, login, logout }
}
