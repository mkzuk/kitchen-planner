import { afterEach, describe, expect, test } from 'vitest'
import { shiftForDaysOff, unshiftForDaysOff, type StageDates } from '../../src/admin/production/model/cascade'
import { groupDaysOff, newDaysOff, rangeError } from '../../src/admin/production/model/daysOff'
import { dayKind } from '../../src/admin/production/model/gantt'
import { DEFAULT_NORMS, planStages } from '../../src/admin/production/model/schedule'
import { addWorkdays, holidayName, isWorkday, setDaysOff, workdaysBetween } from '../../src/admin/production/model/workdays'

afterEach(() => setDaysOff([]))

const dates = (stages: StageDates[]) => stages.map((s) => [s.stage, s.planned_start, s.planned_end])

describe('custom days off in the workday logic', () => {
  test('a custom day off is not a workday and carries its own name', () => {
    expect(dayKind('2026-11-04')).toBe('work')
    setDaysOff([{ date: '2026-11-04', name: 'Inwentaryzacja' }])
    expect(isWorkday('2026-11-04')).toBe(false)
    expect(dayKind('2026-11-04')).toBe('off')
    expect(holidayName('2026-11-04')).toBe('Inwentaryzacja')
    expect(holidayName('2026-11-11')).toBe('Święto')
    expect(holidayName('2026-11-05')).toBeNull()
    expect(workdaysBetween('2026-11-02', '2026-11-06')).toBe(4)
    expect(addWorkdays('2026-11-03', 1)).toBe('2026-11-05')
  })

  test('planning skips a custom day off and keeps every stage length in workdays', () => {
    const totals = { cutting: 112, drilling: 112, banding_m: 90, lacquer: 0, assembly: 14, assembly_minutes: 210, accessories: 60, movento_sides: 0 }
    setDaysOff([{ date: '2026-11-04', name: 'Inwentaryzacja' }])
    const plan = planStages(totals, { ...DEFAULT_NORMS, cutting_minutes: 12, drilling_minutes: 12, banding_m_per_hour: 7.5 }, '2026-11-02', false)
    expect(plan.map((s) => [s.stage, s.planned_start, s.planned_end])).toEqual([
      ['cutting', '2026-11-02', '2026-11-05'],
      ['banding', '2026-11-03', '2026-11-06'],
      ['drilling', '2026-11-05', '2026-11-09'],
      ['assembly', '2026-11-06', '2026-11-10'],
      ['packing', '2026-11-09', '2026-11-12'],
    ])
    expect(workdaysBetween(plan[0].planned_start, plan[0].planned_end)).toBe(3)
  })
})

describe('shiftForDaysOff', () => {
  const plan = [
    { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04', finished: false },
    { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05', finished: false },
    { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-06', finished: false },
    { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10', finished: false },
    { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12', finished: false },
  ] as const
  const add = (date: string) => setDaysOff([{ date, name: 'Urlop' }])

  test('a stage spanning the new day off ends one workday later and the following stages cascade', () => {
    add('2026-11-04')
    expect(dates(shiftForDaysOff([...plan], ['2026-11-04'], 1))).toEqual([
      ['cutting', '2026-11-02', '2026-11-05'],
      ['banding', '2026-11-03', '2026-11-06'],
      ['drilling', '2026-11-05', '2026-11-09'],
      ['lacquer', '2026-11-09', '2026-11-12'],
      ['assembly', '2026-11-12', '2026-11-13'],
    ])
  })

  test('a finished stage stays where it is', () => {
    add('2026-11-04')
    const result = shiftForDaysOff([{ ...plan[0], finished: true }, ...plan.slice(1)], ['2026-11-04'], 1)
    expect(dates(result).slice(0, 2)).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['banding', '2026-11-03', '2026-11-06'],
    ])
  })

  test('a production planned entirely before the day off stays', () => {
    add('2026-11-20')
    expect(dates(shiftForDaysOff([...plan], ['2026-11-20'], 1))).toEqual(dates([...plan]))
  })

  test('a day off on a saturday, a sunday or a public holiday moves nothing', () => {
    for (const day of ['2026-11-07', '2026-11-08', '2026-11-11']) {
      add(day)
      expect(dates(shiftForDaysOff([...plan], [day], 1))).toEqual(dates([...plan]))
    }
  })

  test('stages starting after the day off move one workday later', () => {
    add('2026-11-03')
    const later = plan.slice(2)
    expect(dates(shiftForDaysOff([...later], ['2026-11-03'], 1))).toEqual([
      ['drilling', '2026-11-05', '2026-11-09'],
      ['lacquer', '2026-11-09', '2026-11-12'],
      ['assembly', '2026-11-12', '2026-11-13'],
    ])
  })

  test('a stage spanning a five-workday range ends five workdays later and the following stages cascade', () => {
    const range = ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09']
    setDaysOff(range.map((date) => ({ date, name: 'Urlop' })))
    expect(dates(shiftForDaysOff([...plan], range, 1))).toEqual([
      ['cutting', '2026-11-02', '2026-11-12'],
      ['banding', '2026-11-10', '2026-11-13'],
      ['drilling', '2026-11-12', '2026-11-16'],
      ['lacquer', '2026-11-16', '2026-11-18'],
      ['assembly', '2026-11-18', '2026-11-19'],
    ])
  })
})

describe('unshiftForDaysOff', () => {
  const plan = [
    { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04', finished: false },
    { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05', finished: false },
    { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-06', finished: false },
    { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10', finished: false },
    { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12', finished: false },
  ]
  const roundTrip = (days: string[]) => {
    setDaysOff(days.map((date) => ({ date, name: 'Urlop' })))
    const shifted = shiftForDaysOff(plan, days, 1).map((s) => ({ ...s, finished: false }))
    setDaysOff([])
    return unshiftForDaysOff(shifted, days, '2026-11-01')
  }

  test('removing a day off with shifting undoes adding it for a realization entirely in the future', () => {
    expect(dates(roundTrip(['2026-11-04']))).toEqual(dates(plan))
    expect(dates(roundTrip(['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-09']))).toEqual(dates(plan))
    expect(dates(roundTrip(['2026-11-02']))).toEqual(dates(plan))
  })

  test('a stage spanning the removed day ends one workday earlier and the following stages are pulled back', () => {
    const shifted = [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-05', finished: false },
      { stage: 'drilling', planned_start: '2026-11-06', planned_end: '2026-11-09', finished: false },
      { stage: 'assembly', planned_start: '2026-11-12', planned_end: '2026-11-13', finished: false },
    ]
    expect(dates(unshiftForDaysOff(shifted, ['2026-11-04'], '2026-11-01'))).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['drilling', '2026-11-05', '2026-11-06'],
      ['assembly', '2026-11-10', '2026-11-12'],
    ])
  })

  test('a finished stage stays where it is', () => {
    const shifted = [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-05', finished: true },
      { stage: 'assembly', planned_start: '2026-11-06', planned_end: '2026-11-09', finished: false },
    ]
    expect(dates(unshiftForDaysOff(shifted, ['2026-11-04'], '2026-11-01'))).toEqual([
      ['cutting', '2026-11-02', '2026-11-05'],
      ['assembly', '2026-11-05', '2026-11-06'],
    ])
  })

  test('a stage dragged next to its predecessor never moves later', () => {
    const dragged = [
      { stage: 'cutting', planned_start: '2026-11-16', planned_end: '2026-11-17', finished: false },
      { stage: 'drilling', planned_start: '2026-11-17', planned_end: '2026-11-18', finished: false },
      { stage: 'assembly', planned_start: '2026-11-17', planned_end: '2026-11-20', finished: false },
    ]
    expect(dates(unshiftForDaysOff(dragged, ['2026-11-19'], '2026-11-02'))).toEqual([
      ['cutting', '2026-11-16', '2026-11-17'],
      ['drilling', '2026-11-17', '2026-11-18'],
      ['assembly', '2026-11-17', '2026-11-19'],
    ])
  })

  test('a finished stage after a moved one stays and the next stage does not end before it', () => {
    const shifted = [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-05', finished: false },
      { stage: 'drilling', planned_start: '2026-11-03', planned_end: '2026-11-06', finished: true },
      { stage: 'assembly', planned_start: '2026-11-06', planned_end: '2026-11-09', finished: false },
    ]
    expect(dates(unshiftForDaysOff(shifted, ['2026-11-04'], '2026-11-01'))).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['drilling', '2026-11-03', '2026-11-06'],
      ['assembly', '2026-11-05', '2026-11-06'],
    ])
  })

  test('stages ending before the removed day stay', () => {
    expect(dates(unshiftForDaysOff(plan, ['2026-11-20'], '2026-11-01'))).toEqual(dates(plan))
  })

  test('no stage moves to before today and a clamped stage keeps its length', () => {
    const shifted = [{ stage: 'assembly', planned_start: '2026-11-12', planned_end: '2026-11-13', finished: false }]
    expect(dates(unshiftForDaysOff(shifted, ['2026-11-03', '2026-11-04'], '2026-11-10'))).toEqual([['assembly', '2026-11-10', '2026-11-12']])
    const started = [{ stage: 'assembly', planned_start: '2026-11-05', planned_end: '2026-11-13', finished: false }]
    expect(dates(unshiftForDaysOff(started, ['2026-11-03', '2026-11-04'], '2026-11-10'))).toEqual(dates(started))
  })
})

describe('days off added as a range', () => {
  test('the range must not end before it starts and spans at most 31 calendar days', () => {
    expect(rangeError('2026-11-10', '2026-11-09')).toBe('Data „Do” nie może być wcześniejsza niż „Od”.')
    expect(rangeError('2026-11-10', '2026-11-10')).toBeNull()
    expect(rangeError('2026-11-01', '2026-12-01')).toBeNull()
    expect(rangeError('2026-11-01', '2026-12-02')).toBe('Zakres może obejmować najwyżej 31 dni.')
  })

  test('only workdays that are not days off yet are stored; weekends are skipped', () => {
    setDaysOff([{ date: '2026-11-13', name: 'Inwentaryzacja' }])
    expect(newDaysOff('2026-11-06', '2026-11-16')).toEqual(['2026-11-06', '2026-11-09', '2026-11-10', '2026-11-12', '2026-11-16'])
    expect(newDaysOff('2026-11-07', '2026-11-08')).toEqual([])
    expect(newDaysOff('2026-11-11', '2026-11-11')).toEqual([])
    expect(newDaysOff('2026-11-13', '2026-11-13')).toEqual([])
  })

  test('consecutive workdays with the same name form one group across weekends and holidays', () => {
    const list = ['2026-11-06', '2026-11-09', '2026-11-10', '2026-11-12'].map((date) => ({ date, name: 'Urlop' }))
    const groups = groupDaysOff([...list, { date: '2026-11-13', name: 'Inwentaryzacja' }, { date: '2026-11-16', name: 'Urlop' }, { date: '2026-11-18', name: 'Urlop' }])
    expect(groups).toEqual([
      { name: 'Urlop', from: '2026-11-06', to: '2026-11-12', dates: list.map((d) => d.date) },
      { name: 'Inwentaryzacja', from: '2026-11-13', to: '2026-11-13', dates: ['2026-11-13'] },
      { name: 'Urlop', from: '2026-11-16', to: '2026-11-16', dates: ['2026-11-16'] },
      { name: 'Urlop', from: '2026-11-18', to: '2026-11-18', dates: ['2026-11-18'] },
    ])
  })
})
