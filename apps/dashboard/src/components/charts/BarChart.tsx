import { memo } from 'react'
import {
  ResponsiveContainer,
  BarChart as ReBarChart,
  Bar,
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

type BarChartProps = {
  readonly data: readonly DataPoint[]
  readonly series: readonly SeriesConfig[]
  readonly xKey: string
  readonly height?: number
}

export const BarChart = memo(function BarChart({
  data,
  series,
  xKey,
  height = 300
}: BarChartProps): React.JSX.Element {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ReBarChart data={[...data]}>
        <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
        <XAxis dataKey={xKey} tick={{ fontSize: 12 }} />
        <YAxis tick={{ fontSize: 12 }} />
        <Tooltip />
        <Legend />
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            fill={s.color}
            name={s.name ?? s.key}
            radius={[4, 4, 0, 0]}
          />
        ))}
      </ReBarChart>
    </ResponsiveContainer>
  )
})
