import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router-dom'
import { Sidebar } from './Sidebar'

function renderSidebar() {
  return render(
    <BrowserRouter>
      <Sidebar />
    </BrowserRouter>
  )
}

describe('Sidebar', () => {
  it('renders the app name', () => {
    renderSidebar()
    expect(screen.getByText('AIGateway')).toBeInTheDocument()
  })

  it('renders all navigation items', () => {
    renderSidebar()
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByText('Health')).toBeInTheDocument()
    expect(screen.getByText('Metrics')).toBeInTheDocument()
    expect(screen.getByText('Providers')).toBeInTheDocument()
    expect(screen.getByText('Accounts')).toBeInTheDocument()
    expect(screen.getByText('Config')).toBeInTheDocument()
    expect(screen.getByText('Live Requests')).toBeInTheDocument()
    expect(screen.getByText('Traces')).toBeInTheDocument()
    expect(screen.getByText('Security Center')).toBeInTheDocument()
    expect(screen.getByText('Alerts')).toBeInTheDocument()
    expect(screen.getByText('API Keys')).toBeInTheDocument()
  })

  it('renders nav links with correct hrefs', () => {
    renderSidebar()
    const dashboardLink = screen.getByText('Dashboard').closest('a')
    expect(dashboardLink?.getAttribute('href')).toBe('/dashboard')

    const healthLink = screen.getByText('Health').closest('a')
    expect(healthLink?.getAttribute('href')).toBe('/dashboard/health')

    const tracesLink = screen.getByText('Traces').closest('a')
    expect(tracesLink?.getAttribute('href')).toBe('/dashboard/traces')

    const alertsLink = screen.getByText('Alerts').closest('a')
    expect(alertsLink?.getAttribute('href')).toBe('/dashboard/alerts')
  })

  it('collapses and expands sidebar', async () => {
    const user = userEvent.setup()
    renderSidebar()

    // Initially expanded — app name visible
    expect(screen.getByText('AIGateway')).toBeInTheDocument()

    // Click collapse button
    const collapseBtn = screen.getByRole('button')
    await user.click(collapseBtn)

    // After collapse — app name hidden, but nav items still in DOM
    expect(screen.queryByText('AIGateway')).not.toBeInTheDocument()

    // Click expand
    await user.click(collapseBtn)
    expect(screen.getByText('AIGateway')).toBeInTheDocument()
  })
})
