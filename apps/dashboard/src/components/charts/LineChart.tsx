import { memo } from 'react'
import {
  ResponsiveContainer,
  LineChart as ReLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'

type DataPoint = {
  readonly [key: string]: string | number
}

type SeriesConfig = {
  readonly key: string
  readonly color: string
  readonly name?: string
}

type LineChartProps = {
  readonly data: readonly DataPoint[]
  readonly series: readonly SeriesConfig[]
  readonly xKey: string
  readonly height?: number
}

export const LineChart = memo(function LineChart({
  data,
  series,
  xKey,
  height = 300
}: LineChartProps): React.JSX.Element {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ReLineChart data={[...data]}>
        <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
        <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip />
        <Legend />
        {series.map((s) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            stroke={s.color}
            name={s.name ?? s.key}
            strokeWidth={2}
            dot={false}
          />
        ))}
      </ReLineChart>
    </ResponsiveContainer>
  )
})
