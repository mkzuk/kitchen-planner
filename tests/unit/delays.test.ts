import { describe, expect, test } from 'vitest'
import { assessProduction, assessStage, type StageState } from '../../src/admin/production/model/delays'

const drilling = { stage: 'drilling', kind: 'workshop', total: 112, done: 30, planned_start: '2026-11-03', planned_end: '2026-11-05', promised_end: '2026-11-05' } as StageState

describe('delays', () => {
  test('a workshop stage behind the planned pace is late with a forecast', () => {
    const behind = assessStage(drilling, '2026-11-05')
    expect(behind).toMatchObject({ behindDays: 1, late: true, reason: 'Wiercenie: 1 dzień za planem', forecastEnd: '2026-11-09' })
    expect(behind.expected).toBeCloseTo(74.67, 2)
    expect(assessStage({ ...drilling, done: 112 }, '2026-11-05')).toMatchObject({ late: false, finished: true, reason: null })
    expect(assessStage(drilling, '2026-11-02')).toMatchObject({ expected: 0, late: false })
  })

  test('a stage exactly on pace at the start of a day is not late', () => {
    expect(assessStage({ ...drilling, done: 75 }, '2026-11-05')).toMatchObject({ late: false, behindDays: 0 })
    expect(assessStage({ ...drilling, done: 0 }, '2026-11-03')).toMatchObject({ late: false, expected: 0 })
  })

  test('whole workdays behind are not lost to floating-point rounding', () => {
    const slow = { ...drilling, total: 7, done: 0, planned_start: '2026-11-02', planned_end: '2026-11-06' } as StageState
    expect(assessStage(slow, '2026-11-05').behindDays).toBe(3)
  })

  test('after the planned end the reason counts workdays after the plan', () => {
    expect(assessStage(drilling, '2026-11-09').reason).toBe('Wiercenie: 2 dni po planie')
    expect(assessStage(drilling, '2026-11-07').reason).toBe('Wiercenie: 1 dzień po planie')
  })

  test('a non-working today neither divides by zero nor counts as a late day', () => {
    expect(assessStage({ ...drilling, planned_start: '2026-11-09', planned_end: '2026-11-09', total: 40, done: 0 }, '2026-11-08')).toMatchObject({ late: false, expected: 0 })
    expect(assessStage({ ...drilling, done: 100 }, '2026-11-08').forecastEnd).toBe('2026-11-09')
  })

  test('an external stage is late only past its promised date without a return', () => {
    const lacquer = { stage: 'lacquer', kind: 'external', total: 38, done: 0, planned_start: '2026-11-05', planned_end: '2026-11-13', promised_end: '2026-11-13', promised_date: '2026-11-15', handed_over_at: '2026-11-05', returned_at: null } as StageState
    expect(assessStage(lacquer, '2026-11-16')).toMatchObject({ late: true, reason: 'Lakierowanie: termin 15.11 minął' })
    expect(assessStage({ ...lacquer, returned_at: '2026-11-16' }, '2026-11-16').late).toBe(false)
  })

  test('the realization reports the first late stage, otherwise the end dates', () => {
    const stages = [
      { ...drilling, stage: 'cutting', done: 112, planned_start: '2026-11-02', planned_end: '2026-11-04' },
      drilling,
      { ...drilling, stage: 'assembly', total: 14, done: 0, planned_start: '2026-11-05', planned_end: '2026-11-07', promised_end: '2026-11-07' },
    ] as StageState[]
    expect(assessProduction(stages, '2026-11-07', '2026-11-05')).toMatchObject({ late: true, kind: 'late', reason: 'Wiercenie: 1 dzień za planem' })
    expect(assessProduction(stages.map((s) => ({ ...s, done: s.total })), '2026-11-07', '2026-11-05')).toMatchObject({ late: false, kind: 'on_time' })
    expect(assessProduction(stages.map((s) => ({ ...s, done: 0 })), '2026-11-07', '2026-11-01')).toMatchObject({ kind: 'not_started', reason: 'start 02.11' })
    expect(assessProduction(stages.map((s) => ({ ...s, done: 0 })).reverse(), '2026-11-07', '2026-11-01')).toMatchObject({ kind: 'not_started', reason: 'start 02.11' })
  })
})
