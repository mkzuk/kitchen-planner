import { beforeEach, describe, expect, test } from 'vitest'
import { placeWork, workMinutes, workshopLoad, type OpenStage } from '../../src/admin/production/model/capacity'
import { DEFAULT_NORMS } from '../../src/admin/production/model/schedule'
import { addWorkdays, setDaysOff } from '../../src/admin/production/model/workdays'

const MON = '2026-12-07'
const DAY = 480

const stage = (over: Partial<OpenStage> = {}): OpenStage => ({ stage: 'cutting', kind: 'workshop', total: 0, done: 0, planned_start: MON, planned_end: MON, ...over })

beforeEach(() => setDaysOff([]))

test('cutting and drilling take minutes per panel, banding its metres over the metres per hour, packing minutes per cabinet and assembly its own minutes', () => {
  const norms = { ...DEFAULT_NORMS, cutting_minutes: 3, drilling_minutes: 1.5, banding_m_per_hour: 50, packing_minutes: 4 }
  expect(workMinutes('cutting', 112, norms)).toBe(336)
  expect(workMinutes('drilling', 112, norms)).toBe(168)
  expect(workMinutes('banding', 100, norms)).toBe(120)
  expect(workMinutes('assembly', 210, norms)).toBe(210)
  expect(workMinutes('packing', 14, norms)).toBe(56)
})

describe('load from open productions', () => {
  const today = '2026-12-02'
  const loadOf = (stages: OpenStage[], norms = DEFAULT_NORMS, on = today) => workshopLoad([{ stages }], norms, on)

  test('a stage that has not started spreads its minutes evenly over its planned working days', () => {
    // 120 panels at 2 minutes are 240 minutes over Friday, Monday and Tuesday.
    expect(loadOf([stage({ total: 120, planned_start: '2026-12-04', planned_end: '2026-12-08' })])).toEqual({
      cutting: { '2026-12-04': 80, '2026-12-07': 80, '2026-12-08': 80 },
    })
  })

  test('a stage in progress spreads only what is left over the days from today to its planned end', () => {
    // 90 panels left at 2 minutes are 180 minutes over Wednesday and Thursday.
    expect(loadOf([stage({ total: 120, done: 30, planned_start: '2026-11-30', planned_end: '2026-12-03' })])).toEqual({
      cutting: { '2026-12-02': 90, '2026-12-03': 90 },
    })
  })

  test('a late stage puts everything that is left on the next working day counted from today', () => {
    const late = stage({ stage: 'drilling', total: 100, done: 40, planned_start: '2026-11-30', planned_end: '2026-12-01' })
    expect(loadOf([late])).toEqual({ drilling: { '2026-12-02': 120 } })
    expect(loadOf([late], DEFAULT_NORMS, '2026-12-05')).toEqual({ drilling: { '2026-12-07': 120 } })
  })

  test('a stage planned only on days off lands on the next working day', () => {
    expect(loadOf([stage({ total: 30, planned_start: '2026-12-05', planned_end: '2026-12-06' })])).toEqual({ cutting: { [MON]: 60 } })
  })

  test('finished and external stages add nothing', () => {
    expect(
      loadOf([
        stage({ total: 50, done: 50 }),
        stage({ stage: 'banding', kind: 'external', total: 90 }),
        stage({ stage: 'lacquer', kind: 'external', total: 38 }),
      ]),
    ).toEqual({})
    expect(workshopLoad([], DEFAULT_NORMS, today)).toEqual({})
    expect(workshopLoad([{ stages: [] }], DEFAULT_NORMS, today)).toEqual({})
  })

  test('what is left is turned into minutes with the current norms of each stage', () => {
    const norms = { ...DEFAULT_NORMS, cutting_minutes: 3, drilling_minutes: 1.5, banding_m_per_hour: 50, custom_assembly_minutes: 15, packing_minutes: 5 }
    const left = (over: Partial<OpenStage>) => loadOf([stage({ total: 10, done: 4, ...over })], norms)
    expect(left({ stage: 'cutting' })).toEqual({ cutting: { [MON]: 18 } })
    expect(left({ stage: 'drilling' })).toEqual({ drilling: { [MON]: 9 } })
    expect(left({ stage: 'banding', total: 120, done: 20 })).toEqual({ banding: { [MON]: 120 } })
    expect(left({ stage: 'assembly', total_minutes: 300 })).toEqual({ assembly: { [MON]: 180 } })
    expect(left({ stage: 'assembly', total_minutes: null })).toEqual({ assembly: { [MON]: 90 } })
    expect(left({ stage: 'assembly' })).toEqual({ assembly: { [MON]: 90 } })
    expect(left({ stage: 'packing' })).toEqual({ packing: { [MON]: 30 } })
  })

  test('the loads of several productions add up per stage and day', () => {
    const job = { stages: [stage({ total: 30 }), stage({ stage: 'packing', total: 6 })] }
    expect(workshopLoad([job, job, job], DEFAULT_NORMS, today)).toEqual({ cutting: { [MON]: 180 }, packing: { [MON]: 90 } })
  })
})

describe('placing work in the free capacity', () => {
  test('in an empty workshop the work starts on its earliest day and takes its share of the capacity, rounded up to whole days', () => {
    expect(placeWork(224, MON, DAY)).toEqual({ start: MON, end: MON })
    expect(placeWork(480, MON, DAY)).toEqual({ start: MON, end: MON })
    expect(placeWork(481, MON, DAY)).toEqual({ start: MON, end: '2026-12-08' })
    expect(placeWork(1440, MON, DAY)).toEqual({ start: MON, end: '2026-12-09' })
  })

  test('with nothing else planned the length is exactly the rounded-up share the plan used before', () => {
    const days = (minutes: number, capacity: number) => Math.max(1, Math.ceil(Number((minutes / capacity).toFixed(9))))
    for (const capacity of [480, 450, 33.3 * 7.5 * 1.8]) {
      for (let quarter = 0; quarter <= 6000; quarter++) {
        const minutes = quarter / 4
        expect(placeWork(minutes, MON, capacity), `${minutes} min of ${capacity}`).toEqual({ start: MON, end: addWorkdays(MON, days(minutes, capacity) - 1) })
      }
    }
    for (const metres of [249.75, 499.5, 749.25, 1000 / 3]) {
      const minutes = (metres / 33.3) * 60
      expect(placeWork(minutes, MON, 450), `${metres} m`).toEqual({ start: MON, end: addWorkdays(MON, days(metres, 33.3 * 7.5) - 1) })
    }
  })

  test('it uses up what the other productions leave free, day by day', () => {
    expect(placeWork(224, MON, DAY, { [MON]: 400 })).toEqual({ start: MON, end: '2026-12-08' })
    expect(placeWork(80, MON, DAY, { [MON]: 400 })).toEqual({ start: MON, end: MON })
    expect(placeWork(81, MON, DAY, { [MON]: 400 })).toEqual({ start: MON, end: '2026-12-08' })
    // 80 free on Monday, 380 on Tuesday and 180 on Wednesday.
    const used = { [MON]: 400, '2026-12-08': 100, '2026-12-09': 300 }
    expect(placeWork(640, MON, DAY, used)).toEqual({ start: MON, end: '2026-12-09' })
    expect(placeWork(641, MON, DAY, used)).toEqual({ start: MON, end: '2026-12-10' })
  })

  test('it starts on the first working day with free capacity; a full or overbooked day is skipped', () => {
    expect(placeWork(100, MON, DAY, { [MON]: 480, '2026-12-08': 500 })).toEqual({ start: '2026-12-09', end: '2026-12-09' })
  })

  test('parts of a day that add up to the capacity still fit that day', () => {
    expect(placeWork(320, MON, DAY, { [MON]: 160 })).toEqual({ start: MON, end: MON })
    expect(placeWork(160, MON, DAY, { [MON]: 320 })).toEqual({ start: MON, end: MON })
    const seventh = DAY / 7
    const six = [1, 2, 3, 4, 5, 6].reduce((sum) => sum + seventh, 0)
    expect(placeWork(seventh, MON, DAY, { [MON]: six })).toEqual({ start: MON, end: MON })
    expect(placeWork(seventh, MON, DAY, { [MON]: six + seventh })).toEqual({ start: '2026-12-08', end: '2026-12-08' })
  })

  test('weekends, holidays and company days off carry no work', () => {
    expect(placeWork(100, '2026-12-05', DAY)).toEqual({ start: MON, end: MON })
    // Wednesday before Christmas Eve, then the next working day is Monday the 28th.
    expect(placeWork(600, '2026-12-23', DAY)).toEqual({ start: '2026-12-23', end: '2026-12-28' })
    setDaysOff([{ date: '2026-12-08', name: 'Urlop' }])
    expect(placeWork(600, MON, DAY)).toEqual({ start: MON, end: '2026-12-09' })
    expect(placeWork(100, MON, DAY, { [MON]: 480 })).toEqual({ start: '2026-12-09', end: '2026-12-09' })
  })

  test('work of zero minutes keeps one day on the first working day, even a full one', () => {
    expect(placeWork(0, MON, DAY)).toEqual({ start: MON, end: MON })
    expect(placeWork(0, '2026-12-05', DAY, { [MON]: 480 })).toEqual({ start: MON, end: MON })
    expect(placeWork(Number.NaN, MON, DAY)).toEqual({ start: MON, end: MON })
  })

  test('the search stops after 400 working days and ends there', () => {
    const days: string[] = []
    for (let day = MON; days.length <= 450; day = addWorkdays(day, 1)) days.push(day)
    const bound = addWorkdays(MON, 400)
    expect(days[400]).toBe(bound)
    const full = Object.fromEntries(days.map((day) => [day, DAY]))
    expect(placeWork(10, MON, DAY, full)).toEqual({ start: bound, end: bound })
    // One free minute a day: 400 minutes fit in the 400 days searched, 401 do not.
    const nearlyFull = Object.fromEntries(days.map((day) => [day, DAY - 1]))
    expect(placeWork(400, MON, DAY, nearlyFull)).toEqual({ start: MON, end: days[399] })
    expect(placeWork(401, MON, DAY, nearlyFull)).toEqual({ start: MON, end: bound })
  })
})
