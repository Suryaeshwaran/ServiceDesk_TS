// "2026-12-05" -> a local Date at midnight (avoids the UTC shift of new Date("2026-12-05"))
export function parseDay(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function shortDate(value: string): string {
  return parseDay(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
}

export function longDate(value: string): string {
  return parseDay(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
