import { describe, expect, it } from 'vitest'
import { presetRanges } from './reportDates'

function preset(today: string, key: string) {
  const found = presetRanges(today).find((p) => p.key === key)
  if (!found) throw new Error(`no preset ${key}`)
  return found
}

describe('presetRanges', () => {
  it('lists the presets in order with their labels', () => {
    const list = presetRanges('2026-12-10')
    expect(list.map((p) => p.key)).toEqual(['7', '30', '90', 'month', 'last-month'])
    expect(list.map((p) => p.label)).toEqual([
      'Last 7 days',
      'Last 30 days',
      'Last 90 days',
      'This month',
      'Last month',
    ])
  })

  it('rolling presets end today and count today as a day', () => {
    expect(preset('2026-12-10', '7')).toMatchObject({ from: '2026-12-04', to: '2026-12-10' })
    expect(preset('2026-12-10', '30')).toMatchObject({ from: '2026-11-11', to: '2026-12-10' })
    expect(preset('2026-12-10', '90')).toMatchObject({ from: '2026-09-12', to: '2026-12-10' })
  })

  it('this month runs from the 1st to today', () => {
    expect(preset('2026-12-10', 'month')).toMatchObject({ from: '2026-12-01', to: '2026-12-10' })
    expect(preset('2026-12-01', 'month')).toMatchObject({ from: '2026-12-01', to: '2026-12-01' })
    expect(preset('2026-12-31', 'month')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('last month is the whole previous month', () => {
    expect(preset('2026-12-10', 'last-month')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(preset('2026-05-20', 'last-month')).toMatchObject({ from: '2026-04-01', to: '2026-04-30' })
  })

  it('last month works across a year change', () => {
    expect(preset('2026-01-15', 'last-month')).toMatchObject({ from: '2025-12-01', to: '2025-12-31' })
    expect(preset('2026-01-15', 'month')).toMatchObject({ from: '2026-01-01', to: '2026-01-15' })
  })

  it('last month knows February and leap years', () => {
    expect(preset('2026-03-01', 'last-month')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' })
    expect(preset('2028-03-01', 'last-month')).toMatchObject({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('rolling presets cross month and year ends', () => {
    expect(preset('2026-01-03', '7')).toMatchObject({ from: '2025-12-28', to: '2026-01-03' })
    expect(preset('2026-03-01', '30')).toMatchObject({ from: '2026-01-31', to: '2026-03-01' })
    expect(preset('2028-03-01', '7')).toMatchObject({ from: '2028-02-24', to: '2028-03-01' })
  })

  it('never returns a start after the end, and uses YYYY-MM-DD', () => {
    for (const today of ['2026-01-01', '2026-02-28', '2026-12-31', '2028-02-29']) {
      for (const p of presetRanges(today)) {
        expect(p.from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(p.to).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        expect(p.from <= p.to).toBe(true)
      }
    }
  })
})
