import type { Production } from '../api'
import { assessStage, type ProductionAssessment, type StageState } from './delays'
import { dayKind, rangeFor, shiftDays, stageText } from './gantt'
import { STAGE_LABELS, STAGES, type StageKey } from './stages'

export type CalendarRow = { production: Production; assessment: ProductionAssessment; stages: StageState[]; color: number }

export const PALETTE: Record<number, { bar: string; border: string; text: string }> = {
  0: { bar: 'bg-sky-700', border: 'border-sky-700 dark:border-sky-400', text: 'text-sky-700 dark:text-sky-300' },
  1: { bar: 'bg-violet-700', border: 'border-violet-700 dark:border-violet-400', text: 'text-violet-700 dark:text-violet-300' },
  2: { bar: 'bg-teal-700', border: 'border-teal-700 dark:border-teal-400', text: 'text-teal-700 dark:text-teal-300' },
  3: { bar: 'bg-fuchsia-700', border: 'border-fuchsia-700 dark:border-fuchsia-400', text: 'text-fuchsia-700 dark:text-fuchsia-300' },
  4: { bar: 'bg-lime-800', border: 'border-lime-800 dark:border-lime-400', text: 'text-lime-800 dark:text-lime-300' },
  5: { bar: 'bg-slate-600', border: 'border-slate-600 dark:border-slate-400', text: 'text-slate-600 dark:text-slate-300' },
}

const colorOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % Object.keys(PALETTE).length

export const assignColors = (rows: Omit<CalendarRow, 'color'>[]): CalendarRow[] =>
  rows.map((row) => ({ ...row, color: colorOf(row.production.quote_id) }))

export function monthGrid(anchor: string): { weeks: string[][]; month: string } {
  const month = anchor.slice(0, 7)
  const { start, end } = rangeFor(anchor, 'month')
  const first = rangeFor(start, 'week').start
  const last = rangeFor(end, 'week').end
  const weeks: string[][] = []
  for (let monday = first; monday <= last; monday = shiftDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => shiftDays(monday, i)))
  }
  return { weeks, month }
}

export type DayEntry =
  | {
      kind: 'stage'
      quoteId: string
      name: string
      stage: StageKey
      label: string
      counter: string
      late: boolean
      external: boolean
      color: number
      continues: boolean
    }
  | { kind: 'deadline'; quoteId: string; name: string; label: string; overdue: boolean; color: number }

export function dayEntries(rows: CalendarRow[], iso: string, today: string): DayEntry[] {
  const entries: DayEntry[] = []
  for (const { production, assessment, stages, color } of rows) {
    const { quote_id: quoteId, quote_name: name } = production
    if (dayKind(iso) === 'work') {
      const running = stages
        .filter((s) => s.planned_start <= iso && iso <= s.planned_end)
        .sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage))
      for (const s of running) {
        const external = s.kind === 'external'
        entries.push({
          kind: 'stage',
          quoteId,
          name,
          stage: s.stage,
          label: `${name} · ${STAGE_LABELS[s.stage]}${external ? ' zewn.' : ''}`,
          counter: stageText(s, today),
          late: assessStage(s, today).late,
          external,
          color,
          continues: s.planned_start < iso,
        })
      }
    }
    for (const s of stages) {
      if (s.kind === 'external' && s.promised_date === iso) {
        entries.push({
          kind: 'deadline',
          quoteId,
          name,
          label: `⏰ ${name}: ${STAGE_LABELS[s.stage]} termin`,
          overdue: iso < today && !s.returned_at,
          color,
        })
      }
    }
    if (production.promised_end === iso) {
      entries.push({
        kind: 'deadline',
        quoteId,
        name,
        label: `⏰ ${name}: koniec obiecany`,
        overdue: iso < today && assessment.forecastEnd > production.promised_end,
        color,
      })
    }
  }
  return entries
}

const WEEKEND_MARKS = ['sb', 'nd']

// `days` are Monday to Friday; weekend deadlines are carried into the Friday cell.
export function weekRows(rows: CalendarRow[], days: string[], today: string): { row: CalendarRow; cells: DayEntry[][] }[] {
  const friday = days[days.length - 1]
  return rows
    .map((row) => {
      const cells = days.map((iso) => dayEntries([row], iso, today))
      if (friday) {
        const carried = WEEKEND_MARKS.flatMap((mark, i) =>
          dayEntries([row], shiftDays(friday, i + 1), today)
            .filter((e) => e.kind === 'deadline')
            .map((e) => ({ ...e, label: `${e.label} (${mark})` })),
        )
        cells[cells.length - 1] = [...cells[cells.length - 1], ...carried]
      }
      return { row, cells }
    })
    .filter(({ cells }) => cells.some((c) => c.length > 0))
}
