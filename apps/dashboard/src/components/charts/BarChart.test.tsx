import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { BarChart } from './BarChart'

// Mock recharts to avoid SVG rendering issues in jsdom
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="responsive-container">{children}</div>,
  BarChart: ({ children }: { children: React.ReactNode }) => <div data-testid="bar-chart">{children}</div>,
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

describe('BarChart', () => {
  const mockData = [
    { provider: 'openai', errors: 10 },
    { provider: 'anthropic', errors: 3 },
  ]

  const mockSeries = [
    { key: 'errors', color: '#ef4444', name: 'Errors' },
  ]

  it('renders without crashing', () => {
    render(<BarChart data={mockData} series={mockSeries} xKey="provider" />)
  })

  it('renders with custom height', () => {
    render(<BarChart data={mockData} series={mockSeries} xKey="provider" height={200} />)
  })

  it('renders with multiple series', () => {
    const multiSeries = [
      { key: 'errors', color: '#ef4444', name: 'Errors' },
      { key: 'warnings', color: '#f59e0b', name: 'Warnings' },
    ]
    render(<BarChart data={mockData} series={multiSeries} xKey="provider" />)
  })

  it('renders with empty data', () => {
    render(<BarChart data={[]} series={mockSeries} xKey="provider" />)
  })
})
