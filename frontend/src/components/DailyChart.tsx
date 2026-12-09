import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { shortDate } from '../dayUtils'
import type { DailyCount } from '../types/admin'

const CONFIG = {
  created: { label: 'Created', color: 'var(--chart-1)' },
  resolved: { label: 'Resolved', color: 'var(--chart-2)' },
} satisfies ChartConfig

export default function DailyChart({ days }: { days: DailyCount[] }) {
  const n = days.length
  if (n === 0) return null

  return (
    <div
      role="figure"
      aria-label={`Tickets created and resolved per day, from ${shortDate(days[0].day)} to ${shortDate(days[n - 1].day)}`}
    >
      <ChartContainer config={CONFIG} className="aspect-auto h-64 w-full">
        <BarChart accessibilityLayer data={days} margin={{ top: 8, right: 8 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            minTickGap={24}
            tickFormatter={shortDate}
          />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} />
          <ChartTooltip
            content={<ChartTooltipContent labelFormatter={(day) => shortDate(String(day))} />}
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="created" fill="var(--color-created)" radius={2} />
          <Bar dataKey="resolved" fill="var(--color-resolved)" radius={2} />
        </BarChart>
      </ChartContainer>
    </div>
  )
}
