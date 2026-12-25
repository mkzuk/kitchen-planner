import { describe, expect, test } from 'vitest'
import {
  addWorkdays,
  easter,
  holidays,
  isWorkday,
  nextWorkday,
  subtractWorkdays,
  workdaysBetween,
} from '../../src/admin/production/model/workdays'

describe('workdays', () => {
  test('easter and movable holidays', () => {
    expect(easter(2026)).toBe('2026-04-05')
    expect(holidays(2026)).toEqual(expect.arrayContaining(['2026-04-05', '2026-04-06', '2026-05-24', '2026-06-04', '2026-11-11', '2026-12-24', '2026-12-26']))
    expect(holidays(2026)).toHaveLength(14)
  })
  test('monday to friday work; saturday, sunday and holidays do not', () => {
    expect(isWorkday('2026-11-06')).toBe(true)
    expect(isWorkday('2026-11-07')).toBe(false)
    expect(isWorkday('2026-11-08')).toBe(false)
    expect(isWorkday('2026-11-11')).toBe(false)
    expect(isWorkday('2026-12-24')).toBe(false)
    expect(isWorkday('2026-12-23')).toBe(true)
    expect(nextWorkday('2026-11-07')).toBe('2026-11-09')
    expect(nextWorkday('2026-11-08')).toBe('2026-11-09')
    expect(nextWorkday('2026-11-09')).toBe('2026-11-09')
  })
  test('adding, subtracting and counting workdays skips weekends and holidays', () => {
    expect(addWorkdays('2026-11-02', 0)).toBe('2026-11-02')
    expect(addWorkdays('2026-11-02', 4)).toBe('2026-11-06')
    expect(addWorkdays('2026-11-02', 5)).toBe('2026-11-09')
    expect(addWorkdays('2026-11-09', 2)).toBe('2026-11-12')
    expect(addWorkdays('2026-11-07', 0)).toBe('2026-11-09')
    expect(addWorkdays('2026-11-08', 0)).toBe('2026-11-09')
    expect(subtractWorkdays('2026-11-09', 1)).toBe('2026-11-06')
    expect(workdaysBetween('2026-11-02', '2026-11-14')).toBe(9)
    expect(workdaysBetween('2026-11-07', '2026-11-08')).toBe(0)
    expect(workdaysBetween('2026-11-14', '2026-11-02')).toBe(0)
  })
})
