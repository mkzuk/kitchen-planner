import { describe, expect, test } from 'vitest'
import { formatVat, grossPrice, parseVat } from '../../src/admin/dictionary/vat'

describe('vat', () => {
  test.each([
    ['23', 23],
    ['23,5', 23.5],
    [' 8 ', 8],
    ['0', 0],
    ['100', 100],
  ])('parseVat(%j) → %d', (input, expected) => {
    expect(parseVat(input)).toBe(expected)
  })

  test.each(['101', '-1', 'abc', '', '1,234'])('parseVat(%j) → null', (input) => {
    expect(parseVat(input)).toBeNull()
  })

  test('grossPrice rounds to grosze', () => {
    expect(grossPrice(12.5, 23)).toBe(15.38)
    expect(grossPrice(80, 23)).toBe(98.4)
    expect(grossPrice(9.99, 23)).toBe(12.29)
    expect(grossPrice(2.3, 5)).toBe(2.42)
    expect(grossPrice(1.1, 5)).toBe(1.16)
  })

  test('formatVat', () => {
    expect(formatVat(23.5)).toBe('23,5%')
    expect(formatVat(23)).toBe('23%')
  })
})
