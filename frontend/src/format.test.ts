import { describe, expect, it } from 'vitest'
import { formatDateTime, formatDuration, formatFileSize } from './format'

describe('formatFileSize', () => {
  it.each([
    [0, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [1024, '1.0 KB'],
    [1536, '1.5 KB'],
    [200 * 1024, '200.0 KB'],
    [1024 * 1024, '1.0 MB'],
    [5.5 * 1024 * 1024, '5.5 MB'],
    [10 * 1024 * 1024, '10.0 MB'],
  ])('%d bytes -> %s', (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected)
  })
})

describe('formatDuration', () => {
  it.each([
    [0, 'under 1 min'],
    [59, 'under 1 min'],
    [60, '1 min'],
    [89, '1 min'],
    [90, '2 min'],
    [45 * 60, '45 min'],
    [3600, '1 h'],
    [3660, '1 h 1 min'],
    [5400, '1 h 30 min'],
    [23 * 3600, '23 h'],
    [86400, '1 d'],
    [90000, '1 d 1 h'],
    [2 * 86400, '2 d'],
    [2 * 86400 + 5 * 3600, '2 d 5 h'],
    [30 * 86400, '30 d'],
  ])('%d seconds -> %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })

  it('rounds up to the next unit instead of showing "60 min" or "24 h"', () => {
    expect(formatDuration(3599)).toBe('1 h')
    expect(formatDuration(86399)).toBe('1 d')
  })
})

describe('formatDateTime', () => {
  it('shows the local date and time of the moment', () => {
    // Built from local parts, so the test does not depend on the time zone
    const iso = new Date(2026, 11, 5, 14, 30).toISOString()
    const text = formatDateTime(iso)
    expect(text).toContain('2026')
    expect(text).toContain('30')
    expect(text.replace('2026', '')).toMatch(/5/)
  })

  it('keeps the day when the UTC date differs from the local date', () => {
    const iso = new Date(2026, 0, 1, 0, 5).toISOString() // just after local midnight
    expect(formatDateTime(iso)).toContain('2026')
  })
})
