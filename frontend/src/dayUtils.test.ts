import { describe, expect, it } from 'vitest'
import { longDate, parseDay, shortDate } from './dayUtils'

describe('parseDay', () => {
  it('gives local midnight of the same calendar day', () => {
    const d = parseDay('2026-12-05')
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 5])
    expect([d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([0, 0, 0])
  })

  it('does not shift the day, whatever the time zone (no UTC parsing)', () => {
    for (const value of ['2026-01-01', '2026-12-31', '2028-02-29']) {
      const d = parseDay(value)
      const [y, m, day] = value.split('-').map(Number)
      expect([d.getFullYear(), d.getMonth() + 1, d.getDate()]).toEqual([y, m, day])
    }
  })

  it('handles single-digit parts and leap days', () => {
    expect(parseDay('2028-02-29').getDate()).toBe(29)
    expect(parseDay('2026-3-7').getMonth()).toBe(2)
  })
})

// The output follows the browser language, so these tests only look for the
// day as a separate number (for example "5 Dec", "Dec 5" or "12月5日")
const hasNumber = (text: string, n: number) =>
  new RegExp(`(^|\\D)${n}(\\D|$)`).test(text)

describe('shortDate and longDate', () => {
  it('shortDate shows the day number and no year', () => {
    const text = shortDate('2026-12-05')
    expect(hasNumber(text, 5)).toBe(true)
    expect(text).not.toContain('2026')
  })

  it('longDate shows the day number and the year', () => {
    const text = longDate('2026-12-05')
    expect(text).toContain('2026')
    expect(hasNumber(text.replace('2026', ''), 5)).toBe(true)
  })

  it('shows the same day at the edges of the year', () => {
    expect(hasNumber(shortDate('2026-01-01'), 1)).toBe(true)
    expect(hasNumber(shortDate('2026-12-31'), 31)).toBe(true)
  })
})
