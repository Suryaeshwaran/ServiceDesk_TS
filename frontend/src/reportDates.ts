import { parseDay } from './dayUtils'

export interface Preset {
  key: string
  label: string
  from: string
  to: string
}

function toIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

// `today` is the company's date ("YYYY-MM-DD") as reported by the server
export function presetRanges(today: string): Preset[] {
  const t = parseDay(today)
  const firstOfMonth = new Date(t.getFullYear(), t.getMonth(), 1)
  const firstOfLastMonth = new Date(t.getFullYear(), t.getMonth() - 1, 1)
  const lastOfLastMonth = new Date(t.getFullYear(), t.getMonth(), 0)

  return [
    { key: '7', label: 'Last 7 days', from: toIso(addDays(t, -6)), to: today },
    { key: '30', label: 'Last 30 days', from: toIso(addDays(t, -29)), to: today },
    { key: '90', label: 'Last 90 days', from: toIso(addDays(t, -89)), to: today },
    { key: 'month', label: 'This month', from: toIso(firstOfMonth), to: today },
    {
      key: 'last-month',
      label: 'Last month',
      from: toIso(firstOfLastMonth),
      to: toIso(lastOfLastMonth),
    },
  ]
}
