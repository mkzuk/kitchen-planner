import { shiftDays } from './gantt'
import { isRegularWorkday, isWorkday, type DayOff } from './workdays'

export const RANGE_MAX_DAYS = 31

export type DayOffGroup = { name: string; from: string; to: string; dates: string[] }

export function rangeError(from: string, to: string): string | null {
  if (to < from) return 'Data „Do” nie może być wcześniejsza niż „Od”.'
  if (shiftDays(from, RANGE_MAX_DAYS - 1) < to) return `Zakres może obejmować najwyżej ${RANGE_MAX_DAYS} dni.`
  return null
}

export function newDaysOff(from: string, to: string): string[] {
  const dates: string[] = []
  for (let day = from; day <= to; day = shiftDays(day, 1)) if (isWorkday(day)) dates.push(day)
  return dates
}

function adjacent(a: string, b: string): boolean {
  for (let day = shiftDays(a, 1); day < b; day = shiftDays(day, 1)) if (isRegularWorkday(day)) return false
  return true
}

export function groupDaysOff(list: DayOff[]): DayOffGroup[] {
  const groups: DayOffGroup[] = []
  for (const { date, name } of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    const last = groups[groups.length - 1]
    if (last && last.name === name && adjacent(last.to, date)) {
      last.to = date
      last.dates.push(date)
    } else groups.push({ name, from: date, to: date, dates: [date] })
  }
  return groups
}
