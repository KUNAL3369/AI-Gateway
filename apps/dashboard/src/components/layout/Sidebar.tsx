import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  LayoutDashboard,
  BarChart3,
  Server,
  Key,
  Settings,
  Radio,
  ShieldCheck,
  KeyRound,
  Activity,
  ChevronLeft,
  ChevronRight,
  Bell,
  GitBranch,
} from 'lucide-react'
import { cn } from '@/lib/utils'

type NavItem = {
  readonly to: string
  readonly label: string
  readonly icon: typeof LayoutDashboard
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/dashboard/health', label: 'Health', icon: Activity },
  { to: '/dashboard/metrics', label: 'Metrics', icon: BarChart3 },
  { to: '/dashboard/providers', label: 'Providers', icon: Server },
  { to: '/dashboard/accounts', label: 'Accounts', icon: Key },
  { to: '/dashboard/config', label: 'Config', icon: Settings },
  { to: '/dashboard/live', label: 'Live Requests', icon: Radio },
  { to: '/dashboard/traces', label: 'Traces', icon: GitBranch },
  { to: '/dashboard/audit', label: 'Security Center', icon: ShieldCheck },
  { to: '/dashboard/alerts', label: 'Alerts', icon: Bell },
  { to: '/dashboard/api-keys', label: 'API Keys', icon: KeyRound },
]

export function Sidebar(): React.JSX.Element {
  const [collapsed, setCollapsed] = useState<boolean>(false)
  const width = collapsed ? 64 : 240

  return (
    <motion.aside
      initial={false}
      animate={{ width }}
      transition={{ duration: 0.2, ease: 'easeInOut' }}
      className="flex h-screen flex-col border-r bg-card"
    >
      <div className="flex h-14 items-center justify-between border-b px-4">
        {!collapsed && (
          <span className="text-lg font-bold">AIGateway</span>
        )}
        <button
          onClick={() => setCollapsed((prev) => !prev)}
          className="rounded-md p-1 hover:bg-accent"
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
      <nav className="flex-1 space-y-1 p-2">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/dashboard'}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
              )
            }
          >
            <item.icon size={18} />
            {!collapsed && <span>{item.label}</span>}
          </NavLink>
        ))}
      </nav>
    </motion.aside>
  )
}
