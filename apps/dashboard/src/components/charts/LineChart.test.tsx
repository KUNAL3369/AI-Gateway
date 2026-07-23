import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { LineChart } from './LineChart'

// Mock recharts to avoid SVG rendering issues in jsdom
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="responsive-container">{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div data-testid="line-chart">{children}</div>,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

describe('LineChart', () => {
  const mockData = [
    { time: '10:00', requests: 10 },
    { time: '10:01', requests: 20 },
  ]

  const mockSeries = [
    { key: 'requests', color: '#3b82f6', name: 'Requests' },
  ]

  it('renders without crashing', () => {
    render(<LineChart data={mockData} series={mockSeries} xKey="time" />)
  })

  it('renders with custom height', () => {
    render(<LineChart data={mockData} series={mockSeries} xKey="time" height={200} />)
  })

  it('renders with multiple series', () => {
    const multiSeries = [
      { key: 'requests', color: '#3b82f6', name: 'Requests' },
      { key: 'errors', color: '#ef4444', name: 'Errors' },
    ]
    render(<LineChart data={mockData} series={multiSeries} xKey="time" />)
  })

  it('renders with empty data', () => {
    render(<LineChart data={[]} series={mockSeries} xKey="time" />)
  })
})
