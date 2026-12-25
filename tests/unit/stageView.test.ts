import { describe, expect, test } from 'vitest'
import { stageUnit } from '../../src/admin/production/model/stageView'

describe('stageUnit', () => {
  test('stage units follow Polish plurals', () => {
    expect([1, 2, 5, 12, 22].map((n) => `${n} ${stageUnit('cutting', n)}`)).toEqual(['1 formatka', '2 formatki', '5 formatek', '12 formatek', '22 formatki'])
    expect(stageUnit('drilling', 112)).toBe('formatek')
    expect(stageUnit('lacquer', 3)).toBe('formatki')
    expect([1, 3, 14].map((n) => `${n} ${stageUnit('assembly', n)}`)).toEqual(['1 szafka', '3 szafki', '14 szafek'])
    expect(stageUnit('banding', 1)).toBe('mb')
    expect([1, 4, 14].map((n) => `${n} ${stageUnit('packing', n)}`)).toEqual(['1 szafka', '4 szafki', '14 szafek'])
  })
})
