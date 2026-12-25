import { describe, expect, test } from 'vitest'
import { nextChange, priceOn, priceStatus, type PriceEntry } from '../../src/admin/dictionary/prices'

const entry = (id: string, item_id: string, price: number, valid_from: string, is_active = true): PriceEntry => ({ id, item_id, price, valid_from, is_active })
const entries = [
  entry('1', 'a', 10, '2000-01-01'),
  entry('2', 'a', 12, '2026-03-01'),
  entry('3', 'a', 99, '2026-05-01', false),
  entry('4', 'a', 15, '2026-11-01'),
  entry('5', 'b', 7, '2000-01-01'),
]

describe('priceOn', () => {
  test('takes the latest active entry valid on the date, ignoring cancelled ones; before the first entry the earliest applies', () => {
    expect(priceOn(entries, 'a', '2025-12-31')).toBe(10)
    expect(priceOn(entries, 'a', '2026-03-01')).toBe(12)
    expect(priceOn(entries, 'a', '2026-06-15')).toBe(12)
    expect(priceOn(entries, 'a', '2026-11-01')).toBe(15)
    expect(priceOn(entries, 'b', '2026-11-01')).toBe(7)
    expect(priceOn(entries, 'c', '2026-11-01')).toBeNull()
    expect(priceOn([entry('9', 'd', 5, '2030-01-01')], 'd', '2026-01-01')).toBe(5)
  })
})

describe('nextChange', () => {
  test('finds the first active entry after the date', () => {
    expect(nextChange(entries, 'a', '2026-06-15')).toEqual(entries[3])
    expect(nextChange(entries, 'a', '2026-11-01')).toBeNull()
    expect(nextChange(entries, 'b', '2026-01-01')).toBeNull()
  })
})

describe('priceStatus', () => {
  test('marks each entry current, planned, archived with its end day, or replaced', () => {
    const today = '2026-06-15'
    expect(priceStatus(entries, entries[0], today)).toEqual({ kind: 'archived', until: '2026-02-28' })
    expect(priceStatus(entries, entries[1], today)).toEqual({ kind: 'current' })
    expect(priceStatus(entries, entries[2], today)).toEqual({ kind: 'replaced' })
    expect(priceStatus(entries, entries[3], today)).toEqual({ kind: 'planned' })
    expect(priceStatus(entries, entries[4], today)).toEqual({ kind: 'current' })
  })
})
