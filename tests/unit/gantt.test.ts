import { describe, expect, test } from 'vitest'
import { assessStage, type StageState } from '../../src/admin/production/model/delays'
import { dayKind, rangeFor, rangeTitle, realizationSpan, shiftAnchor, span, stageFill, stageText, defaultAnchor, shiftWindow, timelineFor, windowDays, windowFor, windowTitle } from '../../src/admin/production/model/gantt'

const drilling = { stage: 'drilling', kind: 'workshop', total: 112, done: 30, planned_start: '2026-11-03', planned_end: '2026-11-05', promised_end: '2026-11-05' } as StageState
const lacquer = { stage: 'lacquer', kind: 'external', total: 38, done: 0, planned_start: '2026-11-05', planned_end: '2026-11-13', promised_end: '2026-11-13' } as StageState

describe('gantt ranges', () => {
  test('ranges cover the week, month and quarter around the anchor', () => {
    const week = rangeFor('2026-11-05', 'week')
    expect(week).toMatchObject({ start: '2026-11-02', end: '2026-11-08' })
    expect(week.days).toHaveLength(7)
    expect(rangeTitle(week, 'week')).toBe('2–8 listopada 2026')
    const month = rangeFor('2026-11-05', 'month')
    expect(month).toMatchObject({ start: '2026-11-01', end: '2026-11-30' })
    expect(month.days).toHaveLength(30)
    expect(rangeTitle(month, 'month')).toBe('listopad 2026')
    const quarter = rangeFor('2026-11-05', 'quarter')
    expect(quarter).toMatchObject({ start: '2026-10-01', end: '2026-12-31' })
    expect(rangeTitle(quarter, 'quarter')).toBe('IV kwartał 2026')
  })

  test('a week title spells out month and year boundaries', () => {
    expect(rangeTitle(rangeFor('2026-12-02', 'week'), 'week')).toBe('30 listopada – 6 grudnia 2026')
    expect(rangeTitle(rangeFor('2025-12-31', 'week'), 'week')).toBe('29 grudnia 2025 – 4 stycznia 2026')
  })

  test('shifting moves by a week, month or quarter', () => {
    expect(shiftAnchor('2026-11-05', 'month', 1)).toBe('2026-12-01')
    expect(shiftAnchor('2026-01-31', 'month', 1)).toBe('2026-02-01')
    expect(shiftAnchor('2026-01-15', 'month', -1)).toBe('2025-12-01')
    expect(shiftAnchor('2026-11-05', 'week', 1)).toBe('2026-11-12')
    expect(shiftAnchor('2026-11-05', 'week', -1)).toBe('2026-10-29')
    expect(shiftAnchor('2026-11-05', 'quarter', 1)).toBe('2027-01-01')
    expect(shiftAnchor('2026-11-05', 'quarter', -1)).toBe('2026-07-01')
  })

  test('a span is clipped to the range and null outside it', () => {
    const { days } = rangeFor('2026-11-05', 'week')
    expect(span(days, '2026-11-03', '2026-11-05')).toMatchObject({ from: 1, to: 3, clippedStart: false, clippedEnd: false })
    expect(span(days, '2026-10-30', '2026-11-03')).toMatchObject({ from: 0, to: 1, clippedStart: true, clippedEnd: false })
    expect(span(days, '2026-11-07', '2026-11-20')).toMatchObject({ from: 5, to: 6, clippedStart: false, clippedEnd: true })
    expect(span(days, '2026-12-01', '2026-12-03')).toBeNull()
    expect(span(days, '2026-10-01', '2026-10-03')).toBeNull()
  })

  test('Saturdays, Sundays and holidays are off days', () => {
    expect(dayKind('2026-11-07')).toBe('off')
    expect(dayKind('2026-11-08')).toBe('off')
    expect(dayKind('2026-11-11')).toBe('off')
    expect(dayKind('2026-11-06')).toBe('work')
  })
})

describe('gantt bars', () => {
  test('a workshop bar shows done and the late stretch', () => {
    const expected = assessStage(drilling, '2026-11-05').expected
    expect(stageFill(drilling, '2026-11-05')).toEqual({ done: 30 / 112, late: { from: 30 / 112, to: expected / 112 } })
    expect(stageFill({ ...drilling, done: 112 }, '2026-11-05')).toEqual({ done: 1, late: null })
    expect(stageFill({ ...drilling, total: 0, done: 0 }, '2026-11-05').done).toBe(0)
  })

  test('an external bar is full only once returned', () => {
    expect(stageFill(lacquer, '2026-11-06')).toEqual({ done: 0, late: null })
    expect(stageFill({ ...lacquer, returned_at: '2026-11-10' }, '2026-11-12')).toEqual({ done: 1, late: null })
  })

  test('bar text reflects progress or the external state', () => {
    expect(stageText(drilling, '2026-11-05')).toBe('30/112')
    expect(stageText({ ...drilling, done: 112 }, '2026-11-05')).toBe('✓')
    expect(stageText({ ...lacquer, returned_at: '2026-11-10' }, '2026-11-12')).toBe('odebrane')
    expect(stageText({ ...lacquer, handed_over_at: '2026-11-05' }, '2026-11-06')).toBe('u wykonawcy')
    expect(stageText({ ...lacquer, promised_date: '2026-11-15' }, '2026-11-06')).toBe('termin 15.11')
    expect(stageText(lacquer, '2026-11-06')).toBe('')
  })

  test('the realization spans its earliest start to its latest end', () => {
    expect(realizationSpan([lacquer, drilling])).toEqual({ start: '2026-11-03', end: '2026-11-13' })
  })
})

describe('gantt sliding window', () => {
  test('a window starts on the Monday of the anchor week and lasts whole weeks', () => {
    expect(windowFor('2026-10-29', 'month')).toMatchObject({ start: '2026-10-26', end: '2026-11-29' })
    expect(windowFor('2026-10-29', 'month').days).toHaveLength(35)
    expect(windowFor('2026-11-01', 'fortnight')).toMatchObject({ start: '2026-10-26', end: '2026-11-08' })
    expect(windowFor('2026-11-01', 'threeweeks')).toMatchObject({ start: '2026-10-26', end: '2026-11-15' })
    expect(windowFor('2026-10-26', 'quarter')).toMatchObject({ start: '2026-10-26', end: '2027-01-24' })
    expect(windowFor('2026-10-26', 'quarter').days).toHaveLength(91)
  })

  test('the timeline starts one window before the anchor window and spans six windows', () => {
    expect(timelineFor('2026-10-29', 'month')).toMatchObject({ start: '2026-09-21', end: '2027-04-18' })
    expect(timelineFor('2026-10-29', 'month').days).toHaveLength(210)
    expect(timelineFor('2026-11-01', 'fortnight')).toMatchObject({ start: '2026-10-12', end: '2027-01-03' })
    expect(windowDays('threeweeks')).toBe(21)
  })

  test('the default anchor shows the week before today and shifting moves by a week', () => {
    expect(defaultAnchor('2026-11-05')).toBe('2026-10-29')
    expect(shiftWindow('2026-10-29', 1)).toBe('2026-11-05')
    expect(shiftWindow('2026-10-29', -1)).toBe('2026-10-22')
  })

  test('a window title shows the dates, with the year once unless it changes', () => {
    expect(windowTitle({ start: '2026-10-26', end: '2026-11-29' })).toBe('26.10 – 29.11.2026')
    expect(windowTitle({ start: '2026-10-26', end: '2027-01-24' })).toBe('26.10.2026 – 24.01.2027')
  })
})
