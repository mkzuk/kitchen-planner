const DAY_MS = 86_400_000

const toUtc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

const shift = (iso: string, days: number) => toIso(toUtc(iso) + days * DAY_MS)

export function easter(year: number): string {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return toIso(Date.UTC(year, month - 1, day))
}

const FIXED = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-24', '12-25', '12-26']

export function holidays(year: number): string[] {
  const e = easter(year)
  return [...FIXED.map((md) => `${year}-${md}`), e, shift(e, 1), shift(e, 49), shift(e, 60)]
}

export type DayOff = { date: string; name: string }

let daysOff = new Map<string, string>()

export function setDaysOff(list: DayOff[]): void {
  daysOff = new Map(list.map((d) => [d.date, d.name]))
}

export const daysOffList = (): DayOff[] => [...daysOff].map(([date, name]) => ({ date, name }))

export function isRegularWorkday(iso: string): boolean {
  const weekday = new Date(toUtc(iso)).getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  return !holidays(Number(iso.slice(0, 4))).includes(iso)
}

export const isWorkday = (iso: string): boolean => isRegularWorkday(iso) && !daysOff.has(iso)

export function holidayName(iso: string): string | null {
  return daysOff.get(iso) ?? (holidays(Number(iso.slice(0, 4))).includes(iso) ? 'Święto' : null)
}

export function nextWorkday(iso: string): string {
  let day = iso
  while (!isWorkday(day)) day = shift(day, 1)
  return day
}

export function addWorkdays(iso: string, n: number): string {
  let day = nextWorkday(iso)
  for (let left = n; left > 0; left--) day = nextWorkday(shift(day, 1))
  return day
}

export function subtractWorkdays(iso: string, n: number): string {
  let day = iso
  for (let left = n; left > 0; left--) do day = shift(day, -1); while (!isWorkday(day))
  return day
}

export function workdaysBetween(fromIso: string, endIso: string): number {
  let count = 0
  for (let day = fromIso; day <= endIso; day = shift(day, 1)) if (isWorkday(day)) count++
  return count
}
