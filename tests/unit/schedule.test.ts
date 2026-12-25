import { describe, expect, test } from 'vitest'
import { workshopLoad } from '../../src/admin/production/model/capacity'
import { workdaysLabel } from '../../src/admin/production/model/dates'
import { DEFAULT_NORMS, delayDays, materialReady, planFrom, planStages, type PlannedStage } from '../../src/admin/production/model/schedule'
import { STAGE_LABELS, STAGES } from '../../src/admin/production/model/stages'

const totals = { cutting: 112, drilling: 112, banding_m: 90, lacquer: 0, assembly: 14, assembly_minutes: 210, accessories: 60, movento_sides: 0 }
const SLOW = { ...DEFAULT_NORMS, cutting_minutes: 12, drilling_minutes: 12, banding_m_per_hour: 7.5 }

const WEEK = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']
const NOTHING = { cutting: 0, drilling: 0, banding_m: 0, lacquer: 0, assembly: 0, assembly_minutes: 0, accessories: 0, movento_sides: 0 }
const daysOf = (stage: 'cutting' | 'banding' | 'drilling' | 'assembly' | 'packing', work: Partial<typeof NOTHING>, norms: Partial<typeof DEFAULT_NORMS> = {}) => {
  const planned = planStages({ ...NOTHING, ...work }, { ...DEFAULT_NORMS, stage_offset_days: 0, ...norms }, WEEK[0], false).find((s) => s.stage === stage)!
  expect(planned.planned_start).toBe(WEEK[0])
  return WEEK.indexOf(planned.planned_end) + 1
}

test('material is ready after the delivery days, counted in working days', () => {
  expect(materialReady('2026-11-30', { ...DEFAULT_NORMS, material_delivery_days: 4 })).toBe('2026-12-04')
  expect(materialReady('2026-11-28', { ...DEFAULT_NORMS, material_delivery_days: 0 })).toBe('2026-11-30')
})

describe('planStages', () => {
  test('drilling comes after banding in the stage order and packing closes it', () => {
    expect(STAGES).toEqual(['cutting', 'banding', 'drilling', 'lacquer', 'assembly', 'packing'])
    expect(STAGE_LABELS.packing).toBe('Pakowanie')
  })

  test('stages run cutting, banding, drilling, assembly, packing, overlap by the offset and never end before the previous one', () => {
    expect(planStages(totals, SLOW, '2026-11-02', false).map((s) => [s.stage, s.kind, s.total, s.planned_start, s.planned_end])).toEqual([
      ['cutting', 'workshop', 112, '2026-11-02', '2026-11-04'],
      ['banding', 'workshop', 90, '2026-11-03', '2026-11-05'],
      ['drilling', 'workshop', 112, '2026-11-04', '2026-11-06'],
      ['assembly', 'workshop', 14, '2026-11-05', '2026-11-09'],
      ['packing', 'workshop', 14, '2026-11-06', '2026-11-10'],
    ])
  })

  test('boards ordered from the wholesaler make cutting and banding one external period; drilling waits for them; a weekend start moves to monday', () => {
    const plan = planStages({ ...totals, lacquer: 38 }, SLOW, '2026-11-01', true)
    // The 38 fronts take 912 minutes, two days, so they are at the lacquer shop from Wed 11-04 for ten working days.
    expect(plan.map((s) => [s.stage, s.kind, s.planned_start, s.planned_end])).toEqual([
      ['cutting', 'external', '2026-11-02', '2026-11-16'],
      ['banding', 'external', '2026-11-02', '2026-11-16'],
      ['drilling', 'workshop', '2026-11-17', '2026-11-19'],
      ['lacquer', 'external', '2026-11-04', '2026-11-18'],
      ['assembly', 'workshop', '2026-11-19', '2026-11-20'],
      ['packing', 'workshop', '2026-11-20', '2026-11-23'],
    ])
    expect(plan.map((s) => s.total)).toEqual([112, 90, 112, 38, 14, 14])
    expect(plan.map((s) => s.total_minutes)).toEqual([undefined, undefined, undefined, undefined, 210, undefined])
    expect(plan.find((s) => s.stage === 'assembly')!.total_minutes).toBe(210)
    expect(planStages({ ...totals, lacquer: 38 }, SLOW, '2026-10-31', true)).toEqual(plan)
    expect(DEFAULT_NORMS.external_banding_days).toBe(10)
  })

  test('drilling starts the working day after the wholesaler boards return, whatever the stage offset is', () => {
    const starts = (offset: number) => planStages(totals, { ...DEFAULT_NORMS, stage_offset_days: offset, external_banding_days: 5 }, '2026-11-02', true).map((s) => [s.stage, s.planned_start, s.planned_end])
    expect(starts(0)).toEqual([
      ['cutting', '2026-11-02', '2026-11-06'],
      ['banding', '2026-11-02', '2026-11-06'],
      ['drilling', '2026-11-09', '2026-11-09'],
      ['assembly', '2026-11-09', '2026-11-09'],
      ['packing', '2026-11-09', '2026-11-09'],
    ])
    expect(starts(7).slice(0, 3)).toEqual([
      ['cutting', '2026-11-02', '2026-11-06'],
      ['banding', '2026-11-02', '2026-11-06'],
      ['drilling', '2026-11-12', '2026-11-18'],
    ])
  })

  test('assembly waits for the fronts to return from the lacquer shop', () => {
    const plan = planStages({ ...totals, lacquer: 38 }, DEFAULT_NORMS, '2026-11-02', false)
    expect(plan.map((s) => [s.stage, s.kind, s.planned_start, s.planned_end])).toEqual([
      ['cutting', 'workshop', '2026-11-13', '2026-11-13'],
      ['banding', 'workshop', '2026-11-16', '2026-11-16'],
      ['drilling', 'workshop', '2026-11-17', '2026-11-17'],
      ['lacquer', 'external', '2026-11-03', '2026-11-17'],
      ['assembly', 'workshop', '2026-11-18', '2026-11-18'],
      ['packing', 'workshop', '2026-11-19', '2026-11-19'],
    ])
  })

  test('the two milled sides of every Movento wooden drawer add drilling time but not drilling pieces', () => {
    expect(daysOf('drilling', { drilling: 240 })).toBe(1)
    expect(daysOf('drilling', { drilling: 239, movento_sides: 2 })).toBe(2)
    expect(daysOf('drilling', { drilling: 0, movento_sides: 241 })).toBe(2)
    const drilling = planStages({ ...NOTHING, drilling: 239, movento_sides: 2 }, DEFAULT_NORMS, WEEK[0], false).find((s) => s.stage === 'drilling')!
    expect(drilling.total).toBe(239)
    expect(daysOf('cutting', { cutting: 239, movento_sides: 2 })).toBe(1)
  })

  test('the default norms are 2 minutes a panel, 80 metres of banding an hour and an 8-hour day', () => {
    expect(DEFAULT_NORMS).toMatchObject({ cutting_minutes: 2, drilling_minutes: 2, banding_m_per_hour: 80, assembly_hours_per_day: 8 })
    expect(DEFAULT_NORMS).not.toHaveProperty('cutting_per_day')
    expect(DEFAULT_NORMS).not.toHaveProperty('drilling_per_day')
    expect(DEFAULT_NORMS).not.toHaveProperty('banding_m_per_day')
    expect(planStages(totals, DEFAULT_NORMS, '2026-11-02', false).map((s) => [s.stage, s.planned_start, s.planned_end])).toEqual([
      ['cutting', '2026-11-02', '2026-11-02'],
      ['banding', '2026-11-03', '2026-11-03'],
      ['drilling', '2026-11-04', '2026-11-04'],
      ['assembly', '2026-11-05', '2026-11-05'],
      ['packing', '2026-11-06', '2026-11-06'],
    ])
  })

  test('cutting and drilling take their minutes per panel out of the working hours, rounded up to whole days', () => {
    expect(daysOf('cutting', { cutting: 240 })).toBe(1)
    expect(daysOf('cutting', { cutting: 241 })).toBe(2)
    expect(daysOf('cutting', { cutting: 960 })).toBe(4)
    expect(daysOf('cutting', { cutting: 225 }, { assembly_hours_per_day: 7.5 })).toBe(1)
    expect(daysOf('cutting', { cutting: 226 }, { assembly_hours_per_day: 7.5 })).toBe(2)
    expect(daysOf('drilling', { drilling: 160 }, { drilling_minutes: 3 })).toBe(1)
    expect(daysOf('drilling', { drilling: 161 }, { drilling_minutes: 3 })).toBe(2)
    expect(daysOf('drilling', { drilling: 240 }, { assembly_hours_per_day: 4 })).toBe(2)
  })

  test('minutes per panel may be a fraction', () => {
    expect(daysOf('cutting', { cutting: 320 }, { cutting_minutes: 1.5 })).toBe(1)
    expect(daysOf('cutting', { cutting: 321 }, { cutting_minutes: 1.5 })).toBe(2)
    expect(daysOf('drilling', { drilling: 960 }, { drilling_minutes: 0.5 })).toBe(1)
    expect(daysOf('drilling', { drilling: 961 }, { drilling_minutes: 0.5 })).toBe(2)
  })

  test('workshop banding takes its metres out of the metres per hour times the working hours', () => {
    expect(daysOf('banding', { banding_m: 640 })).toBe(1)
    expect(daysOf('banding', { banding_m: 640.5 })).toBe(2)
    expect(daysOf('banding', { banding_m: 1920 })).toBe(3)
    expect(daysOf('banding', { banding_m: 100 }, { banding_m_per_hour: 12.5 })).toBe(1)
    expect(daysOf('banding', { banding_m: 101 }, { banding_m_per_hour: 12.5 })).toBe(2)
    expect(daysOf('banding', { banding_m: 600 }, { assembly_hours_per_day: 7.5 })).toBe(1)
    expect(daysOf('banding', { banding_m: 601 }, { assembly_hours_per_day: 7.5 })).toBe(2)
    expect(daysOf('banding', { banding_m: 249.75 }, { banding_m_per_hour: 33.3, assembly_hours_per_day: 7.5 })).toBe(1)
  })

  test('every workshop stage takes at least one day, and assembly keeps its minutes over the working hours', () => {
    for (const stage of ['cutting', 'banding', 'drilling', 'assembly', 'packing'] as const) expect(daysOf(stage, {}), stage).toBe(1)
    expect(daysOf('assembly', { assembly_minutes: 480 })).toBe(1)
    expect(daysOf('assembly', { assembly_minutes: 481 })).toBe(2)
  })

  test('packing takes its minutes per cabinet out of the working hours, rounded up, and at least one day', () => {
    expect(DEFAULT_NORMS.packing_minutes).toBe(5)
    expect(daysOf('packing', { assembly: 1 })).toBe(1)
    expect(daysOf('packing', { assembly: 96 })).toBe(1)
    expect(daysOf('packing', { assembly: 97 })).toBe(2)
    expect(daysOf('packing', { assembly: 288 })).toBe(3)
    expect(daysOf('packing', { assembly: 960 }, { packing_minutes: 0.5 })).toBe(1)
    expect(daysOf('packing', { assembly: 961 }, { packing_minutes: 0.5 })).toBe(2)
    expect(daysOf('packing', { assembly: 90 }, { assembly_hours_per_day: 7.5 })).toBe(1)
    expect(daysOf('packing', { assembly: 91 }, { assembly_hours_per_day: 7.5 })).toBe(2)
    const packing = planStages({ ...NOTHING, assembly: 97 }, DEFAULT_NORMS, WEEK[0], false).at(-1)!
    expect(packing).toEqual({ stage: 'packing', kind: 'workshop', total: 97, planned_start: '2026-11-06', planned_end: '2026-11-09' })
  })

  test('the wholesaler order and lacquer keep their fixed days whatever the workshop norms are', () => {
    const fast = planStages({ ...totals, lacquer: 38 }, DEFAULT_NORMS, '2026-11-02', true)
    expect(fast.map((s) => [s.stage, s.planned_start, s.planned_end])).toEqual([
      ['cutting', '2026-11-02', '2026-11-16'],
      ['banding', '2026-11-02', '2026-11-16'],
      ['drilling', '2026-11-17', '2026-11-17'],
      ['lacquer', '2026-11-03', '2026-11-17'],
      ['assembly', '2026-11-18', '2026-11-18'],
      ['packing', '2026-11-19', '2026-11-19'],
    ])
  })
})

describe('planStages in a workshop with other open productions', () => {
  const MON = '2026-12-07'
  const dates = (plan: PlannedStage[]) => plan.map((s) => [s.stage, s.planned_start, s.planned_end])
  const EMPTY = [
    ['cutting', '2026-12-07', '2026-12-07'],
    ['banding', '2026-12-08', '2026-12-08'],
    ['drilling', '2026-12-09', '2026-12-09'],
    ['assembly', '2026-12-10', '2026-12-10'],
    ['packing', '2026-12-11', '2026-12-11'],
  ]

  test('the norms no longer count realizations at once', () => {
    expect(DEFAULT_NORMS).not.toHaveProperty('max_concurrent_productions')
  })

  test('a stage takes what the others leave free on its days, and the stages behind it keep their order rules', () => {
    // Cutting needs 224 minutes: 80 fit on Monday beside the 400 already there, the other 144 on Tuesday.
    const plan = planStages(totals, DEFAULT_NORMS, MON, false, { cutting: { [MON]: 400 } })
    expect(dates(plan)).toEqual([
      ['cutting', '2026-12-07', '2026-12-08'],
      ['banding', '2026-12-08', '2026-12-09'],
      ['drilling', '2026-12-09', '2026-12-10'],
      ['assembly', '2026-12-10', '2026-12-11'],
      ['packing', '2026-12-11', '2026-12-14'],
    ])
    const empty = planStages(totals, DEFAULT_NORMS, MON, false)
    expect(dates(empty)).toEqual(EMPTY)
    expect(delayDays(plan, empty)).toBe(1)
    expect(delayDays(empty, empty)).toBe(0)
  })

  test('seven open jobs of 30 panels cut on one day leave room for an eighth that day', () => {
    const job = { stages: [{ stage: 'cutting' as const, kind: 'workshop' as const, total: 30, done: 0, planned_start: MON, planned_end: MON }] }
    const load = workshopLoad(Array.from({ length: 7 }, () => job), DEFAULT_NORMS, '2026-12-04')
    expect(load).toEqual({ cutting: { [MON]: 420 } })
    const small = { ...NOTHING, drilling: 30, assembly: 2, assembly_minutes: 30 }
    expect(planStages({ ...small, cutting: 30 }, DEFAULT_NORMS, MON, false, load)[0]).toMatchObject({ stage: 'cutting', planned_start: MON, planned_end: MON })
    expect(planStages({ ...small, cutting: 31 }, DEFAULT_NORMS, MON, false, load)[0]).toMatchObject({ stage: 'cutting', planned_start: MON, planned_end: '2026-12-08' })
  })

  test('every stage has its own capacity, and a stage that starts later moves the start of the next one', () => {
    expect(dates(planStages(totals, DEFAULT_NORMS, MON, false, { banding: { '2026-12-08': 480 } }))).toEqual([
      ['cutting', '2026-12-07', '2026-12-07'],
      ['banding', '2026-12-09', '2026-12-09'],
      ['drilling', '2026-12-10', '2026-12-10'],
      ['assembly', '2026-12-11', '2026-12-11'],
      ['packing', '2026-12-14', '2026-12-14'],
    ])
    expect(dates(planStages(totals, DEFAULT_NORMS, MON, false, { banding: { [MON]: 480, '2026-12-09': 480 }, cutting: { '2026-12-08': 480 } }))).toEqual(EMPTY)
  })

  test('stages done outside have no capacity, and drilling behind the wholesaler boards waits for a free drilling day', () => {
    const lacquered = { ...totals, lacquer: 38 }
    const elsewhere = { cutting: { '2026-11-30': 480 }, banding: { '2026-11-30': 480 }, lacquer: { '2026-12-08': 480, '2026-12-09': 480 } }
    expect(planStages(lacquered, DEFAULT_NORMS, '2026-11-30', true, elsewhere)).toEqual(planStages(lacquered, DEFAULT_NORMS, '2026-11-30', true))
    expect(planStages(lacquered, DEFAULT_NORMS, '2026-11-30', false, { lacquer: elsewhere.lacquer })).toEqual(planStages(lacquered, DEFAULT_NORMS, '2026-11-30', false))

    const norms = { ...DEFAULT_NORMS, external_banding_days: 5 }
    expect(dates(planStages(totals, norms, '2026-11-30', true, { ...elsewhere, drilling: { [MON]: 480 } }))).toEqual([
      ['cutting', '2026-11-30', '2026-12-04'],
      ['banding', '2026-11-30', '2026-12-04'],
      ['drilling', '2026-12-08', '2026-12-08'],
      ['assembly', '2026-12-09', '2026-12-09'],
      ['packing', '2026-12-10', '2026-12-10'],
    ])
  })

  test('an empty load, or one that leaves the needed days free, gives exactly the plan of an empty workshop', () => {
    const free = { cutting: { '2026-10-30': 480, '2026-11-02': 0 }, assembly: {}, packing: { '2027-01-04': 480 } }
    for (const norms of [DEFAULT_NORMS, SLOW, { ...DEFAULT_NORMS, assembly_hours_per_day: 7.5, banding_m_per_hour: 33.3, stage_offset_days: 0 }]) {
      for (const external of [false, true]) {
        for (const work of [totals, { ...totals, lacquer: 38 }, { ...totals, banding_m: 249.75, movento_sides: 6 }, { ...NOTHING, assembly: 1 }]) {
          const plain = planStages(work, norms, '2026-11-02', external)
          expect(planStages(work, norms, '2026-11-02', external, {})).toEqual(plain)
          expect(planStages(work, norms, '2026-11-02', external, free)).toEqual(plain)
        }
      }
    }
  })
})

describe('planStages with lacquered fronts', () => {
  const MON = '2026-12-07'
  const lacquered = { ...totals, lacquer: 38 }
  const dates = (plan: PlannedStage[]) => plan.map((s) => [s.stage, s.planned_start, s.planned_end])

  test('the fronts go to the lacquer shop first and the carcass is cut just in time for their return', () => {
    // Fronts: 38 x (2 + 2) = 152 minutes, one day on Monday; ten working days at the lacquer shop from Tuesday.
    // Material is ready Fri 12-11; planned forward drilling would end Tue 12-15, four working days before the fronts return.
    const plan = planFrom(lacquered, DEFAULT_NORMS, MON, false)
    expect(plan.map((s) => [s.stage, s.kind, s.planned_start, s.planned_end])).toEqual([
      ['cutting', 'workshop', '2026-12-17', '2026-12-17'],
      ['banding', 'workshop', '2026-12-18', '2026-12-18'],
      ['drilling', 'workshop', '2026-12-21', '2026-12-21'],
      ['lacquer', 'external', '2026-12-08', '2026-12-21'],
      ['assembly', 'workshop', '2026-12-22', '2026-12-22'],
      ['packing', 'workshop', '2026-12-23', '2026-12-23'],
    ])
    expect(plan.map((s) => s.total)).toEqual([112, 90, 112, 38, 14, 14])
    expect(planStages(lacquered, DEFAULT_NORMS, '2026-12-11', false, {}, MON)).toEqual(plan)
    expect(planFrom(lacquered, DEFAULT_NORMS, '2026-12-05', false)).toEqual(plan)
  })

  test('the lacquer shop gets the fronts after as many days as their cutting and drilling take', () => {
    const slow = { ...DEFAULT_NORMS, cutting_minutes: 12, drilling_minutes: 13.5 }
    // 38 x 25.5 = 969 minutes: three days from Monday, so the fronts leave on Thursday.
    expect(planFrom(lacquered, slow, MON, false).find((s) => s.stage === 'lacquer')).toMatchObject({ planned_start: '2026-12-10', planned_end: '2026-12-23' })
    // The other productions do not slow the fronts down.
    const busy = { cutting: { [MON]: 480, '2026-12-08': 480 }, drilling: { [MON]: 480 }, lacquer: { [MON]: 480 } }
    expect(planFrom(lacquered, DEFAULT_NORMS, MON, false, busy).find((s) => s.stage === 'lacquer')).toMatchObject({ planned_start: '2026-12-08', planned_end: '2026-12-21' })
  })

  test('boards from the wholesaler are ordered late too, counted from the base day without a material delivery', () => {
    expect(dates(planFrom(lacquered, DEFAULT_NORMS, MON, true))).toEqual([
      ['cutting', '2026-12-07', '2026-12-18'],
      ['banding', '2026-12-07', '2026-12-18'],
      ['drilling', '2026-12-21', '2026-12-21'],
      ['lacquer', '2026-12-08', '2026-12-21'],
      ['assembly', '2026-12-22', '2026-12-22'],
      ['packing', '2026-12-23', '2026-12-23'],
    ])
    expect(dates(planFrom(lacquered, { ...DEFAULT_NORMS, external_banding_days: 5 }, MON, true))).toEqual([
      ['cutting', '2026-12-14', '2026-12-18'],
      ['banding', '2026-12-14', '2026-12-18'],
      ['drilling', '2026-12-21', '2026-12-21'],
      ['lacquer', '2026-12-08', '2026-12-21'],
      ['assembly', '2026-12-22', '2026-12-22'],
      ['packing', '2026-12-23', '2026-12-23'],
    ])
  })

  test('a carcass that takes longer than the lacquering starts as early as it can and is not shifted', () => {
    // Fronts take two days, lacquering two more, ending Thu 12-10, a day before the material arrives.
    expect(dates(planFrom(lacquered, { ...SLOW, lacquer_days: 2 }, MON, false))).toEqual([
      ['cutting', '2026-12-11', '2026-12-15'],
      ['banding', '2026-12-14', '2026-12-16'],
      ['drilling', '2026-12-15', '2026-12-17'],
      ['lacquer', '2026-12-09', '2026-12-10'],
      ['assembly', '2026-12-16', '2026-12-18'],
      ['packing', '2026-12-17', '2026-12-21'],
    ])
  })

  test('a busy workshop makes the carcass start earlier than the latest day that would fit an empty one', () => {
    // Drilling is full on the day the fronts return, so starting on Thu 12-17 would end a day late; Wed 12-16 fits.
    expect(dates(planFrom(lacquered, DEFAULT_NORMS, MON, false, { drilling: { '2026-12-21': 480 } }))).toEqual([
      ['cutting', '2026-12-16', '2026-12-16'],
      ['banding', '2026-12-17', '2026-12-17'],
      ['drilling', '2026-12-18', '2026-12-18'],
      ['lacquer', '2026-12-08', '2026-12-21'],
      ['assembly', '2026-12-22', '2026-12-22'],
      ['packing', '2026-12-23', '2026-12-23'],
    ])
    // When even the earliest start ends after the fronts return, the carcass keeps it.
    const full = Object.fromEntries(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21'].map((day) => [day, 480]))
    expect(dates(planFrom(lacquered, DEFAULT_NORMS, MON, false, { banding: full })).slice(0, 3)).toEqual([
      ['cutting', '2026-12-11', '2026-12-11'],
      ['banding', '2026-12-22', '2026-12-22'],
      ['drilling', '2026-12-23', '2026-12-23'],
    ])
  })

  test('assembly never starts before the working day after the fronts return, whatever the stage offset is', () => {
    expect(dates(planFrom(lacquered, { ...DEFAULT_NORMS, stage_offset_days: 0 }, MON, false))).toEqual([
      ['cutting', '2026-12-21', '2026-12-21'],
      ['banding', '2026-12-21', '2026-12-21'],
      ['drilling', '2026-12-21', '2026-12-21'],
      ['lacquer', '2026-12-08', '2026-12-21'],
      ['assembly', '2026-12-22', '2026-12-22'],
      ['packing', '2026-12-22', '2026-12-22'],
    ])
  })

  test('without lacquered fronts the base day changes nothing', () => {
    for (const external of [false, true]) {
      for (const norms of [DEFAULT_NORMS, SLOW]) {
        const ready = external ? MON : materialReady(MON, norms)
        const plain = planStages(totals, norms, ready, external)
        expect(planStages(totals, norms, ready, external, {}, MON)).toEqual(plain)
        expect(planFrom(totals, norms, MON, external)).toEqual(plain)
        expect(planFrom(totals, norms, '2026-12-06', external)).toEqual(plain)
      }
    }
    expect(dates(planFrom(totals, DEFAULT_NORMS, MON, false))).toEqual([
      ['cutting', '2026-12-11', '2026-12-11'],
      ['banding', '2026-12-14', '2026-12-14'],
      ['drilling', '2026-12-15', '2026-12-15'],
      ['assembly', '2026-12-16', '2026-12-16'],
      ['packing', '2026-12-17', '2026-12-17'],
    ])
  })
})

test('working days are counted in Polish', () => {
  expect([1, 2, 4, 5, 12, 22, 25].map(workdaysLabel)).toEqual(['1 dzień roboczy', '2 dni robocze', '4 dni robocze', '5 dni roboczych', '12 dni roboczych', '22 dni robocze', '25 dni roboczych'])
})
