import { expect, test } from 'vitest'
import { sheetsNeeded } from '../../src/admin/plates/sheet'

test('the sheet estimate rounds the plate area with waste up to whole sheets', () => {
  const sheet = { sheet_length_mm: 2800, sheet_width_mm: 2070 }
  expect(sheetsNeeded(26.08, sheet)).toBe(5)
  expect(sheetsNeeded(31.3, sheet)).toBe(6)
  expect(sheetsNeeded(5.796 * 3, sheet)).toBe(3)
  expect(sheetsNeeded(0, sheet)).toBe(0)
})
