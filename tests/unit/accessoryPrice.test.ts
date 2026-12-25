import { describe, expect, test } from 'vitest'
import { formatPrice, parsePrice } from '../../src/admin/accessories/price'

const normalize = (s: string) => s.replace(/\s/g, ' ')

describe('parsePrice', () => {
  test.each([
    ['12,50', 12.5],
    ['12.5', 12.5],
    [' 7 ', 7],
    ['1 200', 1200],
    ['0', 0],
  ])('%j → %d', (input, expected) => {
    expect(parsePrice(input)).toBe(expected)
  })

  test.each(['abc', '-1', '1,234', '', '1.2.3'])('%j → null', (input) => {
    expect(parsePrice(input)).toBeNull()
  })
})

describe('formatPrice', () => {
  test('formats Polish currency', () => {
    expect(normalize(formatPrice(12.5))).toBe('12,50 zł')
    expect(normalize(formatPrice(1200))).toBe('1200,00 zł')
    expect(normalize(formatPrice(12000))).toBe('12 000,00 zł')
  })
})
