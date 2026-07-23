import { Sun, Moon, LogOut, Circle } from 'lucide-react'
import { useTheme } from '@/hooks/useTheme'
import { useAuth } from '@/hooks/useAuth'
import { useApi } from '@/hooks/useApi'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { NotificationCenter } from '@/components/notifications/NotificationCenter'

type HealthStatus = {
  readonly status: string
  readonly version: string
  readonly uptime: number
}

export function TopBar(): React.JSX.Element {
  const { resolvedTheme, setTheme } = useTheme()
  const { logout } = useAuth()
  const navigate = useNavigate()
  const { data: health } = useApi<HealthStatus>('/health')

  function handleLogout(): void {
    logout()
    void navigate('/dashboard/login')
  }

  function toggleTheme(): void {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
  }

  const isHealthy = health?.status === 'ok'

  return (
    <header className="flex h-14 items-center justify-between border-b px-6">
      {/* Left: gateway status indicator */}
      <div className="flex items-center gap-3 text-sm">
        <div className="flex items-center gap-1.5">
          <Circle
            size={7}
            className={cn(
              isHealthy ? 'fill-green-500 text-green-500' : 'fill-gray-400 text-gray-400'
            )}
          />
          <span className="text-muted-foreground">
            {isHealthy ? 'Connected' : 'Disconnected'}
          </span>
        </div>
        {health?.version != null && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-mono text-muted-foreground">
            v{health.version}
          </span>
        )}
      </div>

      {/* Right: notifications + theme + logout */}
      <div className="flex items-center gap-2">
        <NotificationCenter />
        <button
          onClick={toggleTheme}
          className="rounded-md p-2 hover:bg-accent"
        >
          {resolvedTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          onClick={handleLogout}
          className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  )
}
