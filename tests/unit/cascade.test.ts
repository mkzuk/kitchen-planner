import { afterEach, describe, expect, it } from 'vitest'
import {
  changedStages,
  durationDays,
  moveStage,
  resizeStage,
  shiftForDaysOff,
  unshiftForDaysOff,
  type KindedDates,
  type StageDates,
} from '../../src/admin/production/model/cascade'
import { setDaysOff } from '../../src/admin/production/model/workdays'

const plan: StageDates[] = [
  { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
  { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05' },
  { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-06' },
  { stage: 'lacquer', planned_start: '2026-11-03', planned_end: '2026-11-09' },
  { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12' },
]
const carcassOnly = plan.filter((s) => s.stage !== 'lacquer')

const dates = (stages: StageDates[]) =>
  stages.map((s) => [s.stage, s.planned_start, s.planned_end])

describe('cascade model', () => {
  it('counts at least one workday per stage', () => {
    expect(durationDays(plan[1])).toBe(3)
    expect(durationDays(plan[3])).toBe(5)
    expect(durationDays({ stage: 'cutting', planned_start: '2026-11-07', planned_end: '2026-11-08' })).toBe(1)
  })

  it('moving a stage later pushes the following stages by the planning rules', () => {
    const result = moveStage(plan, 'banding', '2026-11-06', 1)
    expect(dates(result)).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['banding', '2026-11-06', '2026-11-10'],
      ['drilling', '2026-11-09', '2026-11-12'],
      ['lacquer', '2026-11-03', '2026-11-09'],
      ['assembly', '2026-11-10', '2026-11-13'],
    ])
    expect(plan[1].planned_start).toBe('2026-11-03')
    expect(dates(moveStage(carcassOnly, 'banding', '2026-11-06', 1))).toEqual(dates(result).filter(([stage]) => stage !== 'lacquer'))
  })

  it('moving a stage earlier may start with its predecessor but not before it, and leaves later stages alone', () => {
    const result = moveStage(plan, 'drilling', '2026-11-01', 1)
    expect(result[2]).toEqual({ stage: 'drilling', planned_start: '2026-11-03', planned_end: '2026-11-05' })
    expect([result[0], result[1], ...result.slice(3)]).toEqual([plan[0], plan[1], ...plan.slice(3)])
    expect(moveStage(plan, 'drilling', '2026-11-04', 1)).toEqual(plan)
  })

  it('moving the first stage earlier only moves that stage', () => {
    const result = moveStage(plan, 'cutting', '2026-10-30', 1)
    expect(result[0]).toEqual({ stage: 'cutting', planned_start: '2026-10-30', planned_end: '2026-11-03' })
    expect(result.slice(1)).toEqual(plan.slice(1))
  })

  it('a move onto a Saturday or a Sunday snaps to the next workday', () => {
    for (const day of ['2026-11-14', '2026-11-15']) {
      expect(moveStage(plan, 'assembly', day, 1)[4]).toEqual({ stage: 'assembly', planned_start: '2026-11-16', planned_end: '2026-11-17' })
    }
  })

  it('resizing the end stretches the stage and pushes the end floors of later stages', () => {
    const result = resizeStage(plan, 'banding', '2026-11-06', 1)
    expect(dates(result)).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['banding', '2026-11-03', '2026-11-06'],
      ['drilling', '2026-11-04', '2026-11-09'],
      ['lacquer', '2026-11-03', '2026-11-09'],
      ['assembly', '2026-11-10', '2026-11-12'],
    ])
    expect(dates(resizeStage(carcassOnly, 'banding', '2026-11-06', 1))).toEqual(dates(result).filter(([stage]) => stage !== 'lacquer'))
  })

  it('resizing the end onto a Saturday snaps to Monday', () => {
    expect(dates(resizeStage(plan, 'banding', '2026-11-07', 1))).toEqual([
      ['cutting', '2026-11-02', '2026-11-04'],
      ['banding', '2026-11-03', '2026-11-09'],
      ['drilling', '2026-11-04', '2026-11-10'],
      ['lacquer', '2026-11-03', '2026-11-09'],
      ['assembly', '2026-11-10', '2026-11-12'],
    ])
  })

  it('resizing below the start or below the predecessor end is raised to the later of the two', () => {
    const result = resizeStage(plan, 'banding', '2026-11-01', 1)
    expect(result[1]).toEqual({ stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-04' })
    expect([result[0], ...result.slice(2)]).toEqual([plan[0], ...plan.slice(2)])
    expect(resizeStage(plan, 'cutting', '2026-10-01', 1)[0]).toEqual({ stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-02' })
  })

  it('changedStages lists only stages whose dates differ', () => {
    expect(changedStages(plan, plan)).toEqual([])
    expect(changedStages(plan, resizeStage(plan, 'banding', '2026-11-06', 1))).toEqual(['banding', 'drilling'])
  })
})

describe('boards ordered from the wholesaler', () => {
  const ordered: KindedDates[] = [
    { stage: 'cutting', kind: 'external', planned_start: '2026-11-02', planned_end: '2026-11-16' },
    { stage: 'banding', kind: 'external', planned_start: '2026-11-02', planned_end: '2026-11-16' },
    { stage: 'drilling', kind: 'workshop', planned_start: '2026-11-17', planned_end: '2026-11-19' },
    { stage: 'assembly', kind: 'workshop', planned_start: '2026-11-18', planned_end: '2026-11-20' },
  ]
  const later = [
    ['cutting', '2026-11-04', '2026-11-18'],
    ['banding', '2026-11-04', '2026-11-18'],
    ['drilling', '2026-11-19', '2026-11-23'],
    ['assembly', '2026-11-20', '2026-11-24'],
  ]

  it('drilling cannot be moved before the working day after the boards return', () => {
    expect(dates(moveStage(ordered, 'drilling', '2026-11-10', 1))).toEqual(dates(ordered))
    expect(dates(moveStage(ordered, 'drilling', '2026-11-16', 0))).toEqual(dates(ordered))
    expect(moveStage(ordered, 'drilling', '2026-11-10', 1)[0]).toEqual({ stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-16' })
  })

  it('moving either of the two wholesaler stages moves both and pushes drilling behind them', () => {
    expect(dates(moveStage(ordered, 'cutting', '2026-11-04', 1))).toEqual(later)
    expect(dates(moveStage(ordered, 'banding', '2026-11-04', 1))).toEqual(later)
  })

  it('stretching either of the two wholesaler stages stretches both and pushes drilling behind them', () => {
    const stretched = [['cutting', '2026-11-02', '2026-11-18'], ['banding', '2026-11-02', '2026-11-18'], ...later.slice(2)]
    expect(dates(resizeStage(ordered, 'banding', '2026-11-18', 1))).toEqual(stretched)
    expect(dates(resizeStage(ordered, 'cutting', '2026-11-18', 1))).toEqual(stretched)
  })

  it('the kind of a stage does not change how the carcass stages cascade', () => {
    const lacquered = plan.map((s) => ({ ...s, kind: s.stage === 'lacquer' ? ('external' as const) : ('workshop' as const) }))
    expect(dates(moveStage(lacquered, 'banding', '2026-11-06', 1))).toEqual(dates(moveStage(plan, 'banding', '2026-11-06', 1)))
  })

  it('days off added or removed keep the two stages together and drilling behind them', () => {
    setDaysOff([{ date: '2026-11-10', name: 'Urlop' }])
    const shifted = shiftForDaysOff(ordered.map((s) => ({ ...s, finished: false })), ['2026-11-10'], 1)
    expect(dates(shifted)).toEqual([
      ['cutting', '2026-11-02', '2026-11-17'],
      ['banding', '2026-11-02', '2026-11-17'],
      ['drilling', '2026-11-18', '2026-11-20'],
      ['assembly', '2026-11-19', '2026-11-23'],
    ])
    setDaysOff([])
    const early = ordered.map((s) => (s.stage === 'drilling' ? { ...s, planned_start: '2026-11-13' } : s))
    expect(unshiftForDaysOff(early.map((s) => ({ ...s, finished: false })), ['2026-11-25'], '2026-11-02')[2]).toMatchObject({ stage: 'drilling', planned_start: '2026-11-17', planned_end: '2026-11-19' })
  })
})

describe('lacquer runs beside the carcass', () => {
  // Ten working days at the lacquer shop from Tue 12-01 to Mon 12-14; the carcass is cut just in time.
  const fronts: StageDates[] = [
    { stage: 'cutting', planned_start: '2026-12-10', planned_end: '2026-12-10' },
    { stage: 'banding', planned_start: '2026-12-11', planned_end: '2026-12-11' },
    { stage: 'drilling', planned_start: '2026-12-14', planned_end: '2026-12-14' },
    { stage: 'lacquer', planned_start: '2026-12-01', planned_end: '2026-12-14' },
    { stage: 'assembly', planned_start: '2026-12-15', planned_end: '2026-12-15' },
    { stage: 'packing', planned_start: '2026-12-16', planned_end: '2026-12-16' },
  ]
  const carcass = dates(fronts).slice(0, 3)
  const open = (stages: StageDates[]) => stages.map((s) => ({ ...s, finished: false }))

  afterEach(() => setDaysOff([]))

  it('moving lacquer later pushes only assembly and packing', () => {
    expect(dates(moveStage(fronts, 'lacquer', '2026-12-03', 1))).toEqual([
      ...carcass,
      ['lacquer', '2026-12-03', '2026-12-16'],
      ['assembly', '2026-12-17', '2026-12-17'],
      ['packing', '2026-12-18', '2026-12-18'],
    ])
  })

  it('lacquer may start before cutting, and moving it earlier pulls nothing with it', () => {
    expect(dates(moveStage(fronts, 'lacquer', '2026-11-23', 1))).toEqual([...carcass, ['lacquer', '2026-11-23', '2026-12-04'], ...dates(fronts).slice(4)])
  })

  it('stretching lacquer pushes assembly and packing; shortening it leaves them', () => {
    expect(dates(resizeStage(fronts, 'lacquer', '2026-12-16', 1))).toEqual([
      ...carcass,
      ['lacquer', '2026-12-01', '2026-12-16'],
      ['assembly', '2026-12-17', '2026-12-17'],
      ['packing', '2026-12-18', '2026-12-18'],
    ])
    expect(dates(resizeStage(fronts, 'lacquer', '2026-12-09', 1))).toEqual([...carcass, ['lacquer', '2026-12-01', '2026-12-09'], ...dates(fronts).slice(4)])
    expect(resizeStage(fronts, 'lacquer', '2026-11-20', 1)[3]).toEqual({ stage: 'lacquer', planned_start: '2026-12-01', planned_end: '2026-12-01' })
  })

  it('moving a carcass stage never moves lacquer', () => {
    expect(dates(moveStage(fronts, 'cutting', '2026-12-14', 1))).toEqual([
      ['cutting', '2026-12-14', '2026-12-14'],
      ['banding', '2026-12-15', '2026-12-15'],
      ['drilling', '2026-12-16', '2026-12-16'],
      ['lacquer', '2026-12-01', '2026-12-14'],
      ['assembly', '2026-12-17', '2026-12-17'],
      ['packing', '2026-12-18', '2026-12-18'],
    ])
    expect(dates(resizeStage(fronts, 'drilling', '2026-12-16', 1))).toEqual([
      ...carcass.slice(0, 2),
      ['drilling', '2026-12-14', '2026-12-16'],
      ['lacquer', '2026-12-01', '2026-12-14'],
      ['assembly', '2026-12-15', '2026-12-17'],
      ['packing', '2026-12-16', '2026-12-18'],
    ])
  })

  it('drilling follows banding, not lacquer', () => {
    const moved = moveStage(fronts, 'drilling', '2026-12-01', 1)
    expect(moved[2]).toEqual({ stage: 'drilling', planned_start: '2026-12-11', planned_end: '2026-12-11' })
    expect([...moved.slice(0, 2), ...moved.slice(3)]).toEqual([...fronts.slice(0, 2), ...fronts.slice(3)])
  })

  it('assembly cannot be moved before the working day after the fronts return', () => {
    expect(moveStage(fronts, 'assembly', '2026-12-08', 1)).toEqual(fronts)
    const early = fronts.map((s, i) => (i < 3 ? { ...s, planned_start: `2026-12-0${i + 2}`, planned_end: `2026-12-0${i + 2}` } : s))
    expect(moveStage(early, 'assembly', '2026-12-07', 1)).toEqual(early)
    expect(moveStage(early, 'assembly', '2026-12-18', 1)[4]).toEqual({ stage: 'assembly', planned_start: '2026-12-18', planned_end: '2026-12-18' })
  })

  it('a plan made when assembly could overlap lacquering is only changed by what the move itself requires', () => {
    const overlapping: StageDates[] = [
      { stage: 'cutting', planned_start: '2026-11-02', planned_end: '2026-11-04' },
      { stage: 'banding', planned_start: '2026-11-03', planned_end: '2026-11-05' },
      { stage: 'drilling', planned_start: '2026-11-04', planned_end: '2026-11-06' },
      { stage: 'lacquer', planned_start: '2026-11-06', planned_end: '2026-11-10' },
      { stage: 'assembly', planned_start: '2026-11-10', planned_end: '2026-11-12' },
    ]
    expect(resizeStage(overlapping, 'drilling', '2026-11-06', 1)).toEqual(overlapping)
    expect(moveStage(overlapping, 'lacquer', '2026-11-06', 1)).toEqual(overlapping)
    expect(resizeStage(overlapping, 'lacquer', '2026-11-10', 1)).toEqual(overlapping)
    expect(dates(moveStage(overlapping, 'banding', '2026-11-06', 1)).slice(3)).toEqual([
      ['lacquer', '2026-11-06', '2026-11-10'],
      ['assembly', '2026-11-10', '2026-11-13'],
    ])
    // A later return, or moving assembly itself, puts assembly behind the fronts: Wed 11-11 is a holiday.
    expect(dates(resizeStage(overlapping, 'lacquer', '2026-11-12', 1)).slice(3)).toEqual([
      ['lacquer', '2026-11-06', '2026-11-12'],
      ['assembly', '2026-11-13', '2026-11-16'],
    ])
    expect(moveStage(overlapping, 'assembly', '2026-11-09', 1)[4]).toEqual({ stage: 'assembly', planned_start: '2026-11-12', planned_end: '2026-11-13' })
  })

  it('a day off stretches lacquer and shifts the carcass, each on its own, and removing it puts them back', () => {
    setDaysOff([{ date: '2026-12-08', name: 'Urlop' }])
    const shifted = shiftForDaysOff(open(fronts), ['2026-12-08'], 1)
    expect(dates(shifted)).toEqual([
      ['cutting', '2026-12-11', '2026-12-11'],
      ['banding', '2026-12-14', '2026-12-14'],
      ['drilling', '2026-12-15', '2026-12-15'],
      ['lacquer', '2026-12-01', '2026-12-15'],
      ['assembly', '2026-12-16', '2026-12-16'],
      ['packing', '2026-12-17', '2026-12-17'],
    ])
    setDaysOff([])
    expect(unshiftForDaysOff(open(shifted), ['2026-12-08'], '2026-11-30')).toEqual(fronts)
  })
})
