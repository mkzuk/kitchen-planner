import { describe, expect, test } from 'vitest'
import type { Production, ProductionStageRow } from '../../src/admin/production/api'
import { assessProduction } from '../../src/admin/production/model/delays'
import { assignColors, dayEntries, monthGrid, weekRows, PALETTE, type CalendarRow, type DayEntry } from '../../src/admin/production/model/calendar'

const today = '2026-11-05'

const stage = (
  key: ProductionStageRow['stage'],
  kind: ProductionStageRow['kind'],
  start: string,
  end: string,
  extra: Partial<ProductionStageRow> = {},
): ProductionStageRow =>
  ({
    stage: key,
    kind,
    total: 100,
    total_minutes: null,
    done: 0,
    planned_start: start,
    planned_end: end,
    promised_start: start,
    promised_end: end,
    ...extra,
  }) as ProductionStageRow

const production = (id: string, name: string, stages: ProductionStageRow[], promisedEnd: string, plannedEnd = promisedEnd): Production =>
  ({ quote_id: id, quote_name: name, promised_end: promisedEnd, planned_end: plannedEnd, stages }) as Production

const row = (p: Production, now = today): Omit<CalendarRow, 'color'> => ({
  production: p,
  assessment: assessProduction(p.stages, p.promised_end, now),
  stages: p.stages,
})

const nowak = (extra: Partial<ProductionStageRow> = {}) =>
  production(
    'q1',
    'Kuchnia Nowak',
    [
      stage('cutting', 'workshop', '2026-11-02', '2026-11-04', { total: 112, done: 112 }),
      stage('banding', 'workshop', '2026-11-03', '2026-11-05', { total: 40 }),
      stage('drilling', 'workshop', '2026-11-04', '2026-11-06', { total: 112, done: 30 }),
      stage('lacquer', 'external', '2026-11-06', '2026-11-10', {
        total: 38,
        promised_date: '2026-11-10',
        handed_over_at: '2026-11-04',
        returned_at: null,
        ...extra,
      }),
      stage('assembly', 'workshop', '2026-11-10', '2026-11-12', { total: 14, total_minutes: 300 }),
    ],
    '2026-11-12',
  )

const lis = () =>
  production(
    'q2',
    'Garderoba Lis',
    [
      stage('cutting', 'workshop', '2026-11-09', '2026-11-11'),
      stage('banding', 'workshop', '2026-11-10', '2026-11-12'),
      stage('drilling', 'workshop', '2026-11-11', '2026-11-13'),
      stage('assembly', 'workshop', '2026-11-16', '2026-11-20'),
    ],
    '2026-11-20',
  )

const rows = (now = today, nowakExtra: Partial<ProductionStageRow> = {}) =>
  assignColors([row(nowak(nowakExtra), now), row(lis(), now)])

const stages = (entries: DayEntry[]) => entries.filter((e) => e.kind === 'stage')
const deadlines = (entries: DayEntry[]) => entries.filter((e) => e.kind === 'deadline')

describe('calendar model', () => {
  test('the month grid covers whole weeks and marks days outside the month', () => {
    const november = monthGrid('2026-11-05')
    expect(november.month).toBe('2026-11')
    expect(november.weeks).toHaveLength(6)
    expect(november.weeks[0][0]).toBe('2026-10-26')
    expect(november.weeks[5][6]).toBe('2026-12-06')
    expect(november.weeks.every((w) => w.length === 7)).toBe(true)
    const march = monthGrid('2026-03-10')
    expect(march.weeks).toHaveLength(6)
    expect(march.weeks[0][0]).toBe('2026-02-23')
  })

  test('a day lists the stages running that day with the realization name and counter', () => {
    const entries = stages(dayEntries(rows(), '2026-11-05', today))
    expect(entries).toMatchObject([
      { label: 'Kuchnia Nowak · Oklejanie', counter: '0/40', late: true, continues: true, external: false, color: 1, quoteId: 'q1' },
      { label: 'Kuchnia Nowak · Wiercenie', counter: '30/112', late: false, continues: true },
    ])
    expect(stages(dayEntries(rows(), '2026-11-03', today)).map((e) => e.kind === 'stage' && e.continues)).toEqual([true, false])
  })

  test('a stage shows on a workday but not on a Saturday, a Sunday or a holiday', () => {
    expect(stages(dayEntries(rows(), '2026-11-06', today))).toMatchObject([
      { label: 'Kuchnia Nowak · Wiercenie' },
      { label: 'Kuchnia Nowak · Lakierowanie zewn.', external: true, counter: 'u wykonawcy' },
    ])
    expect(stages(dayEntries(rows(), '2026-11-07', today))).toEqual([])
    expect(stages(dayEntries(rows(), '2026-11-08', today))).toEqual([])
    expect(stages(dayEntries(rows(), '2026-11-11', today))).toEqual([])
  })

  test('deadline markers appear on their day, also on an off day, and turn red when overdue', () => {
    expect(deadlines(dayEntries(rows(), '2026-11-10', today))).toMatchObject([
      { label: '⏰ Kuchnia Nowak: Lakierowanie termin', overdue: false, color: 1 },
    ])
    expect(deadlines(dayEntries(rows(), '2026-11-12', today))).toMatchObject([
      { label: '⏰ Kuchnia Nowak: koniec obiecany', overdue: false },
    ])

    const later = '2026-11-13'
    expect(deadlines(dayEntries(rows(later), '2026-11-10', later))).toMatchObject([{ overdue: true }])
    const returned = rows(later, { returned_at: '2026-11-10' })
    expect(deadlines(dayEntries(returned, '2026-11-10', later))).toMatchObject([{ overdue: false }])
    expect(deadlines(dayEntries(rows(later), '2026-11-12', later))).toMatchObject([{ label: '⏰ Kuchnia Nowak: koniec obiecany', overdue: true }])

    const finished = assignColors([
      row(
        production(
          'q4',
          'Szafa Wrona',
          [
            stage('cutting', 'workshop', '2026-11-02', '2026-11-04', { done: 100 }),
            stage('lacquer', 'external', '2026-11-05', '2026-11-10', { promised_date: '2026-11-10', returned_at: '2026-11-10' }),
            stage('assembly', 'workshop', '2026-11-10', '2026-11-12', { done: 100 }),
          ],
          '2026-11-12',
        ),
        later,
      ),
    ])
    expect(deadlines(dayEntries(finished, '2026-11-12', later))).toMatchObject([{ label: '⏰ Szafa Wrona: koniec obiecany', overdue: false }])

    const sunday = assignColors([row(production('q3', 'Szafa Kot', [stage('cutting', 'workshop', '2026-11-02', '2026-11-06')], '2026-11-08'))])
    expect(deadlines(dayEntries(sunday, '2026-11-08', today))).toMatchObject([{ label: '⏰ Szafa Kot: koniec obiecany' }])
  })

  test('colours are stable per realization regardless of list order', () => {
    const make = (id: string) => row(production(id, id, [stage('cutting', 'workshop', '2026-11-02', '2026-11-03')], '2026-11-03'))
    const forward = assignColors([make('q1'), make('q2'), make('q3')])
    const backward = assignColors([make('q3'), make('q2'), make('q1')])
    expect(forward.map((r) => r.color)).toEqual([1, 2, forward[2].color])
    expect(backward.map((r) => r.color)).toEqual([forward[2].color, 2, 1])
    for (const r of forward) expect(r.color).toBeGreaterThanOrEqual(0)
    for (const r of forward) expect(r.color).toBeLessThan(6)
    expect(Object.values(PALETTE).map((c) => c.bar)).toEqual(['bg-sky-700', 'bg-violet-700', 'bg-teal-700', 'bg-fuchsia-700', 'bg-lime-800', 'bg-slate-600'])
    expect(Object.values(PALETTE).map((c) => c.text)).toEqual([
      'text-sky-700 dark:text-sky-300',
      'text-violet-700 dark:text-violet-300',
      'text-teal-700 dark:text-teal-300',
      'text-fuchsia-700 dark:text-fuchsia-300',
      'text-lime-800 dark:text-lime-300',
      'text-slate-600 dark:text-slate-300',
    ])
    for (const c of Object.values(PALETTE)) expect(c.border).toMatch(/^border-\S+ dark:border-\S+$/)
  })

  test('Saturday and Sunday deadlines show in the Friday cell of the week view', () => {
    const weekend = assignColors([
      row(
        production(
          'q3',
          'Szafa Kot',
          [stage('cutting', 'workshop', '2026-11-02', '2026-11-06'), stage('lacquer', 'external', '2026-11-04', '2026-11-06', { promised_date: '2026-11-07' })],
          '2026-11-08',
        ),
      ),
    ])
    const [{ cells }] = weekRows(weekend, ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'], '2026-11-05')
    expect(deadlines(cells[4]).map((e) => e.label)).toEqual(['⏰ Szafa Kot: Lakierowanie termin (sb)', '⏰ Szafa Kot: koniec obiecany (nd)'])
    expect(cells[3].some((e) => e.kind === 'deadline')).toBe(false)
  })

  test('week rows omit realizations without entries in that week', () => {
    const week1 = ['02', '03', '04', '05', '06'].map((d) => `2026-11-${d}`)
    const result = weekRows(rows(), week1, today)
    expect(result.map((r) => r.row.production.quote_id)).toEqual(['q1'])
    expect(result[0].cells).toHaveLength(5)
    expect(stages(result[0].cells[1]).map((e) => e.kind === 'stage' && e.stage)).toEqual(['cutting', 'banding'])
    expect(stages(result[0].cells[2]).map((e) => e.kind === 'stage' && e.stage)).toEqual(['cutting', 'banding', 'drilling'])

    const week3 = ['16', '17', '18', '19', '20'].map((d) => `2026-11-${d}`)
    expect(weekRows(rows(), week3, today).map((r) => r.row.production.quote_id)).toEqual(['q2'])
  })
})

test('packing shows as the last workshop stage and the promised end falls on its last day', () => {
  const packed = production(
    'q9',
    'Kuchnia Lis',
    [
      stage('assembly', 'workshop', '2026-11-10', '2026-11-12', { total: 14, total_minutes: 300 }),
      stage('packing', 'workshop', '2026-11-12', '2026-11-13', { total: 14 }),
    ],
    '2026-11-13',
  )
  const rows = assignColors([row(packed)])
  expect(dayEntries(rows, '2026-11-12', today).map((e) => e.label)).toEqual(['Kuchnia Lis · Skręcanie', 'Kuchnia Lis · Pakowanie'])
  expect(dayEntries(rows, '2026-11-13', today).map((e) => e.label)).toEqual(['Kuchnia Lis · Pakowanie', '⏰ Kuchnia Lis: koniec obiecany'])
})
