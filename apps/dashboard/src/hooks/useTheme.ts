import { useState, useCallback, useEffect } from 'react'

type Theme = 'light' | 'dark' | 'system'

type UseThemeReturn = {
  readonly theme: Theme
  readonly resolvedTheme: 'light' | 'dark'
  readonly setTheme: (theme: Theme) => void
}

function getSystemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(resolved: 'light' | 'dark'): void {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
}

export function useTheme(): UseThemeReturn {
  const [theme, setThemeState] = useState<Theme>(() => {
    return (localStorage.getItem('aigateway_theme') as Theme | null) ?? 'system'
  })

  const resolvedTheme: 'light' | 'dark' = theme === 'system' ? getSystemTheme() : theme

  useEffect(() => {
    applyTheme(resolvedTheme)
  }, [resolvedTheme])

  const setTheme = useCallback((newTheme: Theme): void => {
    localStorage.setItem('aigateway_theme', newTheme)
    setThemeState(newTheme)
  }, [])

  return { theme, resolvedTheme, setTheme }
}
